import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { EMOTE_IDS, HAT_IDS, type PlayerAction } from '@lofi/shared';
import { assetLoader } from '../engine/assets/AssetLoader';
import { SHIRT_COLORS } from '../engine/character/look';
import { TIME_OF_DAY_ORDER, type TimeOfDaySetting } from '../engine/dayNight';
import { WEATHER_SETTINGS, type WeatherSetting } from '../engine/weather';
import type { DirectorController } from './controller';
import { ASPECTS, CRITTER_KINDS, type Aspect, type CameraKey, type CaptionPosition, type SceneEvent } from './scene';

type Tab = 'Cast' | 'Scene' | 'Camera' | 'Map';
type Tool = 'select' | 'actor' | 'walk' | 'run' | 'sit' | 'place' | 'critter' | 'paint' | 'erase' | 'wall' | 'unwall';

const ACTIONS: PlayerAction[] = ['idle', 'sit', 'vibe', 'sleep', 'celebrate', 'jump'];
const HINTS: Record<Tool, string> = {
  select: 'Click an actor to pick them. Drag to pan, scroll to zoom.',
  actor: 'Click to add someone to the cast.',
  walk: 'Click where the picked actor should walk, starting at the playhead.',
  run: 'Click where the picked actor should run, starting at the playhead.',
  sit: 'Click a bench, log or stool: they walk over and sit.',
  place: 'Click to move the picked actor there instantly (at 0 s, this is where they start).',
  critter: 'Click near their habitat to add one.',
  paint: 'Click or drag to place the chosen piece.',
  erase: 'Click to remove what is on a tile.',
  wall: 'Click to make tiles solid.',
  unwall: 'Click to make tiles walkable.',
};

const seconds = (ms: number) => (ms / 1000).toFixed(1);

export function describeEvent(event: SceneEvent, nameOf: (id: string) => string): string {
  switch (event.type) {
    case 'move': return `${nameOf(event.actor)} ${event.gait}s to ${event.x}, ${event.y}`;
    case 'action': return `${nameOf(event.actor)}: ${event.action}`;
    case 'place': return `${nameOf(event.actor)} → ${Math.round(event.x)}, ${Math.round(event.y)}${event.action ? ` (${event.action})` : ''}`;
    case 'emote': return `${nameOf(event.actor)} emotes ${event.emote}`;
    case 'status': return `${nameOf(event.actor)} status ${event.status}`;
    case 'visible': return `${nameOf(event.actor)} ${event.visible ? 'appears' : 'disappears'}`;
    case 'time': return `time of day: ${event.value}`;
    case 'weather': return `weather: ${event.value}`;
    case 'caption': return `caption “${event.text}” (${seconds(event.durationMs)} s)`;
    case 'fade': return `fade ${event.to === 'black' ? 'to black' : 'in'}`;
    case 'shake': return 'camera shake';
  }
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly T[]; onChange: (v: T) => void }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

export function DirectorApp({ controller, canvas }: { controller: DirectorController; canvas: HTMLCanvasElement }) {
  useSyncExternalStore(controller.subscribe, controller.getVersion);
  const [tab, setTab] = useState<Tab>('Cast');
  const [tool, setTool] = useState<Tool>('select');
  const [brush, setBrush] = useState('dirt_path');
  const [critter, setCritter] = useState(CRITTER_KINDS[0]!);
  const [caption, setCaption] = useState({ text: '', seconds: 3, position: 'bottom' as CaptionPosition });
  const [size, setSize] = useState({ w: 30, h: 20 });
  const [ease, setEase] = useState<CameraKey['ease']>('smooth');
  const stageRef = useRef<HTMLDivElement>(null);
  const live = useRef({ tool, brush, critter });
  live.current = { tool, brush, critter };

  const { scene, selected } = controller;
  const actor = scene.actors.find((a) => a.id === selected);
  const nameOf = (id: string) => scene.actors.find((a) => a.id === id)?.name ?? id;
  const assets = assetLoader.getCatalog()?.assets ?? [];

  useEffect(() => {
    const holder = stageRef.current!;
    holder.appendChild(canvas);
    let drag: { x: number; y: number; moved: boolean; button: number; lastTile: string } | null = null;

    const scale = () => canvas.width / canvas.getBoundingClientRect().width;
    const worldAt = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const camera = controller.engineCamera();
      return {
        x: camera.x + ((e.clientX - rect.left) * scale()) / camera.zoom,
        y: camera.y + ((e.clientY - rect.top) * scale()) / camera.zoom,
      };
    };
    const brushing = () => ['paint', 'erase', 'wall', 'unwall'].includes(live.current.tool);
    const brushAt = (e: PointerEvent) => {
      const at = worldAt(e);
      const key = `${Math.floor(at.x / 32)},${Math.floor(at.y / 32)}`;
      if (!drag || drag.lastTile === key) return;
      drag.lastTile = key;
      const { tool, brush } = live.current;
      if (tool === 'paint') void controller.paint(brush, at);
      else if (tool === 'erase') void controller.erase(at);
      else void controller.block(at, tool === 'wall');
    };

    const down = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      void controller.unlockAudio();
      drag = { x: e.clientX, y: e.clientY, moved: false, button: e.button, lastTile: '' };
      if (e.button === 0 && brushing()) brushAt(e);
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      if (drag.button === 0 && brushing()) return brushAt(e);
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      const perPixel = scale() / controller.engineCamera().zoom;
      controller.pan(-dx * perPixel, -dy * perPixel);
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    const up = (e: PointerEvent) => {
      const click = drag && !drag.moved && drag.button === 0;
      drag = null;
      if (!click || brushing()) return;
      const at = worldAt(e);
      const { tool, critter } = live.current;
      const who = controller.selected;
      if (tool === 'actor') controller.addActor(at);
      else if (tool === 'critter') controller.addCritter(critter, at);
      else if (tool === 'select') controller.select(controller.actorAt(at));
      else if (!who) controller.select(controller.actorAt(at));
      else if (tool === 'walk' || tool === 'run') controller.walk(who, at, tool);
      else if (tool === 'sit') controller.sit(who, at);
      else if (tool === 'place') controller.moveTo(who, at);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      controller.zoomBy(e.deltaY < 0 ? 1 : -1);
    };
    const hidden = () => {
      if (document.hidden) controller.cancelRecording('Recording stopped: the tab was hidden');
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    document.addEventListener('visibilitychange', hidden);
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('wheel', wheel);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [controller, canvas]);

  const toolButton = (id: Tool, text: string) => (
    <button className={tool === id ? 'on' : ''} onClick={() => setTool(id)}>{text}</button>
  );

  const addCaption = () => {
    if (!caption.text.trim()) return;
    controller.addEvent({ type: 'caption', text: caption.text.trim(), durationMs: caption.seconds * 1000, position: caption.position });
  };

  return (
    <div className="director">
      <header>
        <strong>Director</strong>
        <input value={scene.name} aria-label="Scene name" onChange={(e) => controller.update((s) => ({ ...s, name: e.target.value }))} />
        <button onClick={() => void controller.load({ version: 1, name: 'untitled', aspect: scene.aspect })}>New</button>
        <label className="file">
          Open
          <input type="file" accept=".json" hidden onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void file.text().then((t) => controller.load(JSON.parse(t))).catch((err) => alert(String(err)));
            e.target.value = '';
          }} />
        </label>
        <button onClick={() => controller.saveFile()}>Save</button>
        <button onClick={() => controller.undo()}>Undo</button>
        <span className="message">{controller.message}</span>
      </header>

      <main>
        <div className="stage" ref={stageRef} />
        <p className="hint">{HINTS[tool]}</p>
      </main>

      <aside>
        <nav>
          {(['Cast', 'Scene', 'Camera', 'Map'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => { setTab(t); setTool('select'); }}>{t}</button>
          ))}
        </nav>

        {tab === 'Cast' && (
          <section>
            <div className="row">{toolButton('select', 'Select')}{toolButton('actor', '+ Actor')}</div>
            <ul className="list">
              {scene.actors.map((a) => (
                <li key={a.id}>
                  <button className={a.id === selected ? 'on' : ''} onClick={() => controller.select(a.id)}>{a.name}</button>
                </li>
              ))}
            </ul>
            {actor && (
              <>
                <label>Name<input value={actor.name} onChange={(e) => controller.setActor(actor.id, { name: e.target.value })} /></label>
                <label className="check"><input type="checkbox" checked={actor.showName} onChange={(e) => controller.setActor(actor.id, { showName: e.target.checked })} />Show name tag</label>
                <div className="row">
                  {Object.entries(SHIRT_COLORS).map(([key, hex]) => (
                    <button key={key} className={`swatch ${actor.outfit.colorHex === hex ? 'on' : ''}`} style={{ background: hex }} title={key}
                      onClick={() => controller.setActor(actor.id, { outfit: { ...actor.outfit, colorHex: hex } })} />
                  ))}
                </div>
                <Choice label="Hat" value={actor.outfit.hatId} options={HAT_IDS} onChange={(hatId) => controller.setActor(actor.id, { outfit: { ...actor.outfit, hatId } })} />
                <h4>Move (from the playhead)</h4>
                <div className="row">{toolButton('walk', 'Walk')}{toolButton('run', 'Run')}{toolButton('sit', 'Sit on…')}{toolButton('place', 'Place')}</div>
                <h4>Do</h4>
                <div className="row">{ACTIONS.map((a) => <button key={a} onClick={() => controller.perform(actor.id, a)}>{a}</button>)}</div>
                <h4>Emote</h4>
                <div className="row">{EMOTE_IDS.map((e) => <button key={e} onClick={() => controller.emote(actor.id, e)}>{e}</button>)}</div>
                <h4>Badge</h4>
                <div className="row">{(['none', 'focus', 'break'] as const).map((status) => <button key={status} onClick={() => controller.addEvent({ type: 'status', actor: actor.id, status })}>{status}</button>)}</div>
                <div className="row">
                  <button onClick={() => controller.addEvent({ type: 'visible', actor: actor.id, visible: false })}>Hide</button>
                  <button onClick={() => controller.addEvent({ type: 'visible', actor: actor.id, visible: true })}>Show</button>
                  <button className="danger" onClick={() => controller.removeActor(actor.id)}>Remove</button>
                </div>
              </>
            )}
          </section>
        )}

        {tab === 'Scene' && (
          <section>
            <Choice label="Shape" value={scene.aspect} options={Object.keys(ASPECTS) as Aspect[]} onChange={(aspect) => controller.update((s) => ({ ...s, aspect }))} />
            <label>Length (s)<input type="number" min={1} max={600} value={scene.durationMs / 1000} onChange={(e) => controller.update((s) => ({ ...s, durationMs: Math.max(1000, Number(e.target.value) * 1000) }))} /></label>
            <Choice<TimeOfDaySetting> label="Time of day" value={scene.timeOfDay} options={TIME_OF_DAY_ORDER} onChange={(timeOfDay) => controller.update((s) => ({ ...s, timeOfDay }))} />
            <Choice<WeatherSetting> label="Weather" value={scene.weather} options={WEATHER_SETTINGS} onChange={(weather) => controller.update((s) => ({ ...s, weather }))} />
            <h4>Change at the playhead</h4>
            <div className="row">{TIME_OF_DAY_ORDER.map((value) => <button key={value} onClick={() => controller.addEvent({ type: 'time', value })}>{value}</button>)}</div>
            <div className="row">{WEATHER_SETTINGS.map((value) => <button key={value} onClick={() => controller.addEvent({ type: 'weather', value })}>{value}</button>)}</div>
            <h4>Caption</h4>
            <textarea rows={2} value={caption.text} placeholder="Words on screen" onChange={(e) => setCaption({ ...caption, text: e.target.value })} />
            <label>Seconds<input type="number" min={0.5} step={0.5} value={caption.seconds} onChange={(e) => setCaption({ ...caption, seconds: Number(e.target.value) })} /></label>
            <Choice<CaptionPosition> label="Where" value={caption.position} options={['top', 'middle', 'bottom']} onChange={(position) => setCaption({ ...caption, position })} />
            <div className="row">
              <button onClick={addCaption}>Add caption</button>
              <button onClick={() => controller.addEvent({ type: 'fade', to: 'clear', durationMs: 800 })}>Fade in</button>
              <button onClick={() => controller.addEvent({ type: 'fade', to: 'black', durationMs: 800 })}>Fade out</button>
              <button onClick={() => controller.addEvent({ type: 'shake', durationMs: 400, amp: 4 })}>Shake</button>
            </div>
            <h4>Critters</h4>
            {CRITTER_KINDS.map((kind) => (
              <label key={kind} className="check">
                <input type="checkbox" checked={scene.critters.ambient[kind]} onChange={(e) => controller.update((s) => ({ ...s, critters: { ...s.critters, ambient: { ...s.critters.ambient, [kind]: e.target.checked } } }))} />
                map’s own {kind}
              </label>
            ))}
            <Choice label="Add" value={critter} options={CRITTER_KINDS} onChange={setCritter} />
            <div className="row">
              {toolButton('critter', 'Drop on map')}
              <button onClick={() => controller.update((s) => ({ ...s, critters: { ...s.critters, added: [] } }))}>Clear {scene.critters.added.length} added</button>
            </div>
            {controller.stage.homeless.length > 0 && <p className="warn">{controller.stage.homeless.length} added critter(s) have no habitat where they were dropped.</p>}
            <h4>Music</h4>
            <input type="file" accept="audio/*" onChange={(e) => void controller.loadMusic(e.target.files?.[0] ?? null)} />
            <p className="hint">{controller.musicName ? `Playing under the scene: ${controller.musicName}` : 'Only the game’s own sounds. Add a track you have the rights to.'}</p>
          </section>
        )}

        {tab === 'Camera' && (
          <section>
            <p className="hint">Frame the picture (drag, scroll), move the playhead, then add a key.</p>
            <label className="check"><input type="checkbox" checked={controller.throughShot} onChange={(e) => { controller.throughShot = e.target.checked; controller.seek(controller.time); }} />Preview through the camera while paused</label>
            <Choice<CameraKey['ease']> label="Arrive by" value={ease} options={['smooth', 'linear', 'cut']} onChange={setEase} />
            <div className="row">
              <button onClick={() => controller.keyCamera(ease)}>Key this framing</button>
              {actor && <button onClick={() => controller.keyCamera(ease, actor.id)}>Key following {actor.name}</button>}
            </div>
            <ul className="list">
              {scene.camera.map((k) => (
                <li key={k.id}>
                  <button onClick={() => controller.seek(k.t)}>{seconds(k.t)} s · {k.follow ? `follow ${nameOf(k.follow)}` : `${k.x}, ${k.y}`} · {k.zoom}× · {k.ease}</button>
                  <button className="danger" aria-label="Remove camera key" onClick={() => controller.removeCameraKey(k.id)}>×</button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tab === 'Map' && (
          <section>
            <div className="row">
              <button onClick={() => void controller.setMap({ source: 'starter' })}>Forest map</button>
              <button onClick={() => void controller.setMap({ source: 'cabin' })}>Cabin map</button>
            </div>
            <div className="row">
              <input type="number" aria-label="Width in tiles" value={size.w} onChange={(e) => setSize({ ...size, w: Number(e.target.value) })} />
              ×
              <input type="number" aria-label="Height in tiles" value={size.h} onChange={(e) => setSize({ ...size, h: Number(e.target.value) })} />
              <button onClick={() => void controller.newMap(size.w, size.h)}>New blank map</button>
            </div>
            <div className="row">{toolButton('select', 'Pan')}{toolButton('paint', 'Paint')}{toolButton('erase', 'Erase')}{toolButton('wall', 'Solid')}{toolButton('unwall', 'Walkable')}</div>
            {[...new Set(assets.map((a) => a.category))].map((category) => (
              <div key={category}>
                <h4>{category.replace('_', ' ')}</h4>
                <div className="row">
                  {assets.filter((a) => a.category === category && a.id !== 'tree_canopy').map((a) => (
                    <button key={a.id} className={tool === 'paint' && brush === a.id ? 'on' : ''} onClick={() => { setBrush(a.id); setTool('paint'); }}>{a.id === 'tree_trunk' ? 'tree' : a.name}</button>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}
      </aside>

      <footer>
        <div className="transport">
          <button onClick={() => { if (controller.playing) controller.pause(); else void controller.unlockAudio().then(() => controller.play()); }}>{controller.playing ? 'Pause' : 'Play'}</button>
          {controller.recording === 'off'
            ? <button className="record" onClick={() => void controller.record()}>● Record</button>
            : <button className="record on" onClick={() => controller.cancelRecording()}>Cancel take</button>}
          <input type="range" aria-label="Playhead" min={0} max={scene.durationMs} step={100} value={controller.time} onChange={(e) => controller.seek(Number(e.target.value))} />
          <span>{seconds(controller.time)} / {seconds(scene.durationMs)} s</span>
        </div>
        <ol className="events">
          {[...scene.events].sort((a, b) => a.t - b.t).map((event) => (
            <li key={event.id}>
              <input type="number" step={0.1} min={0} aria-label="Starts at (seconds)" value={event.t / 1000} onChange={(e) => controller.moveEvent(event.id, Number(e.target.value) * 1000)} />
              <button onClick={() => controller.seek(event.t)}>{describeEvent(event, nameOf)}</button>
              <button className="danger" aria-label="Remove" onClick={() => controller.removeEvent(event.id)}>×</button>
            </li>
          ))}
          {scene.events.length === 0 && <li className="hint">Nothing happens yet. Add an actor, move the playhead and give them something to do.</li>}
        </ol>
      </footer>
    </div>
  );
}
