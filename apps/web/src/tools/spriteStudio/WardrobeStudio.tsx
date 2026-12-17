// The wardrobe tab: dress the rigged character and check every garment, hair style and hat in all eight facings and
// every action, without going through the game.
import React, { useEffect, useRef, useState } from 'react';
import {
  COLOR_IDS, HAT_IDS, SKIN_IDS, WEAR_OPTIONS, decodeWear,
  type ColorChoice, type ColorId, type Facing, type HatId, type Outfit, type PlayerAction, type Wear,
} from '@lofi/shared';
import { COLOR_RAMPS, SHIRT_COLORS, SKIN_RAMPS, swatchHex } from '../../engine/character/look';
import {
  COLOR_LABELS, ITEM_LABELS, randomOutfit, resetOutfit, topColorOf, withHat, withTopColor, withWear,
} from '../../engine/character/outfitChoices';
import { CLIPS } from '../../engine/character/poses';
import { StorageManager } from '../../systems/StorageManager';
import { CharacterSprite, CROPS } from '../../ui/wardrobe/CharacterSprite';
import { ALL_ACTIONS, ALL_FACINGS } from './spriteSheetModel';

type Slot = 'gender' | 'facial' | 'bangs' | 'top' | 'bottom' | 'shoes' | 'hat' | 'hair' | 'glasses' | 'skin';

interface ColorField {
  label: string;
  field: keyof Wear;
}

const SLOTS: { id: Slot; label: string; colors: ColorField[] }[] = [
  { id: 'gender', label: 'Gender', colors: [] },
  { id: 'facial', label: 'Facial hair (male)', colors: [] },
  { id: 'bangs', label: 'Bangs (female)', colors: [] },
  { id: 'top', label: 'Top', colors: [{ label: 'Color', field: 'topColor' }, { label: 'Accent', field: 'topAccent' }] },
  { id: 'bottom', label: 'Bottom', colors: [{ label: 'Color', field: 'bottomColor' }] },
  { id: 'shoes', label: 'Shoes', colors: [{ label: 'Color', field: 'shoesColor' }] },
  { id: 'hat', label: 'Hat', colors: [{ label: 'Color', field: 'hatColor' }, { label: 'Accent', field: 'hatAccent' }] },
  { id: 'hair', label: 'Hair', colors: [{ label: 'Color', field: 'hairColor' }] },
  { id: 'glasses', label: 'Glasses', colors: [{ label: 'Frame', field: 'glassesColor' }] },
  { id: 'skin', label: 'Skin', colors: [] },
];

export function choicesFor(slot: Slot): readonly string[] {
  return slot === 'hat' ? HAT_IDS : WEAR_OPTIONS[slot];
}

export function chosen(outfit: Outfit, slot: Slot): string {
  return slot === 'hat' ? outfit.hatId : decodeWear(outfit.wear)[slot];
}

export function choose(outfit: Outfit, slot: Slot, id: string): Outfit {
  return slot === 'hat' ? withHat(outfit, id as HatId) : withWear(outfit, { [slot]: id });
}

const chip = (active: boolean): React.CSSProperties => ({
  padding: '4px 8px',
  fontSize: 11,
  borderRadius: 4,
  border: active ? '1px solid #ffc45c' : '1px solid #3b404a',
  background: active ? '#573826' : '#2a2d38',
  color: active ? '#fff3a8' : '#e3dac9',
  cursor: 'pointer',
  fontFamily: 'inherit',
});

const s: Record<string, React.CSSProperties> = {
  shell: { display: 'grid', gridTemplateColumns: '330px 1fr', height: '100%', minHeight: 0 },
  side: { padding: 14, borderRight: '1px solid #2b303a', overflowY: 'auto', background: '#1a1c23' },
  main: { padding: 12, overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 },
  card: { background: '#1a1c23', border: '1px solid #2b303a', borderRadius: 8, padding: 10 },
  head: { fontSize: 11, color: '#ffc45c', margin: '14px 0 6px', textTransform: 'uppercase' },
  wrap: { display: 'flex', flexWrap: 'wrap', gap: 5 },
  label: { fontSize: 11, color: '#9ca3ab', margin: '6px 0 4px' },
  grid: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  cell: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: 6,
    background: '#3b5944', border: '1px solid #2b303a', borderRadius: 6, color: '#e3dac9', fontSize: 10,
  },
};

const ColorRow: React.FC<{
  label: string;
  choices: readonly ColorChoice[];
  selected: string;
  onPick: (id: ColorChoice) => void;
}> = ({ label, choices, selected, onPick }) => (
  <div>
    <div style={s.label}>{label}: {COLOR_LABELS[selected as ColorChoice]}</div>
    <div style={s.wrap}>
      {choices.map((id) => (
        <button
          key={id}
          type="button"
          title={COLOR_LABELS[id]}
          aria-label={`${label}: ${COLOR_LABELS[id]}`}
          aria-pressed={selected === id}
          onClick={() => onPick(id)}
          style={{
            width: 22, height: 22, borderRadius: 4, cursor: 'pointer', border: 'none', padding: 0,
            color: '#e3dac9',
            background: id === 'auto' ? '#2a2d38' : swatchHex(COLOR_RAMPS[id]),
            outline: selected === id ? '2px solid #ffc45c' : '1px solid #3b404a',
          }}
        >
          {id === 'auto' ? '↺' : null}
        </button>
      ))}
    </div>
  </div>
);

export const WardrobeStudio: React.FC = () => {
  const [outfit, setOutfit] = useState<Outfit>(() => ({ ...StorageManager.get().profile.outfit }));
  const [slot, setSlot] = useState<Slot>('top');
  const [action, setAction] = useState<PlayerAction>('idle');
  const [compareFacing, setCompareFacing] = useState<Facing>('down');
  const [playing, setPlaying] = useState(true);
  const [frame, setFrame] = useState(0);
  const [notice, setNotice] = useState('');
  const startedAt = useRef(Date.now());

  const clip = CLIPS[action];
  useEffect(() => {
    if (!playing) return;
    startedAt.current = Date.now();
    const timer = window.setInterval(() => {
      setFrame(Math.floor((Date.now() - startedAt.current) / clip.frameMs) % clip.frames);
    }, 30);
    return () => window.clearInterval(timer);
  }, [playing, clip]);
  const shown = frame % clip.frames;

  const current = SLOTS.find((x) => x.id === slot)!;
  const wear = decodeWear(outfit.wear);

  const wearInGame = () => {
    StorageManager.update((prev) => ({ profile: { ...prev.profile, outfit } }));
    setNotice('Saved as your outfit on this origin.');
  };
  const copy = async () => {
    const json = JSON.stringify(outfit, null, 2);
    try {
      await navigator.clipboard.writeText(json);
      setNotice('Outfit JSON copied.');
    } catch {
      setNotice(json);
    }
  };

  return (
    <div style={s.shell}>
      <aside style={s.side}>
        <div style={{ ...s.head, marginTop: 0 }}>Slot</div>
        <div style={s.wrap}>
          {SLOTS.map((x) => (
            <button key={x.id} type="button" style={chip(slot === x.id)} onClick={() => setSlot(x.id)}>
              {x.label}
            </button>
          ))}
        </div>

        <div style={s.head}>{current.label}</div>
        <div style={s.wrap}>
          {choicesFor(slot).map((id) => (
            <button key={id} type="button" style={chip(chosen(outfit, slot) === id)} onClick={() => setOutfit(choose(outfit, slot, id))}>
              {slot === 'skin' && (
                <span style={{ display: 'inline-block', width: 9, height: 9, marginRight: 5, borderRadius: 2, background: swatchHex(SKIN_RAMPS[id as (typeof SKIN_IDS)[number]]) }} />
              )}
              {ITEM_LABELS[id]}
            </button>
          ))}
        </div>
        {current.colors.map(({ label, field }) =>
          field === 'topColor' ? (
            <ColorRow key={field} label={label} choices={COLOR_IDS} selected={topColorOf(outfit)}
              onPick={(id) => setOutfit(withTopColor(outfit, id as ColorId))} />
          ) : (
            <ColorRow key={field} label={label} choices={WEAR_OPTIONS[field] as readonly ColorChoice[]} selected={wear[field]}
              onPick={(id) => setOutfit(withWear(outfit, { [field]: id }))} />
          )
        )}

        <div style={s.head}>Action</div>
        <div style={s.wrap}>
          {ALL_ACTIONS.map((a) => (
            <button key={a} type="button" style={chip(action === a)} onClick={() => { setAction(a); setFrame(0); }}>
              {a}
            </button>
          ))}
        </div>
        <div style={{ ...s.wrap, marginTop: 8, alignItems: 'center' }}>
          <button type="button" style={chip(false)} onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
          <button type="button" style={chip(false)} onClick={() => { setPlaying(false); setFrame((shown + clip.frames - 1) % clip.frames); }}>Prev</button>
          <button type="button" style={chip(false)} onClick={() => { setPlaying(false); setFrame((shown + 1) % clip.frames); }}>Next</button>
          <span style={{ fontSize: 11, color: '#9ca3ab' }}>frame {shown + 1}/{clip.frames}</span>
        </div>

        <div style={s.head}>Outfit</div>
        <div style={s.wrap}>
          <button type="button" style={chip(false)} onClick={() => setOutfit(randomOutfit(outfit))}>Randomize</button>
          <button type="button" style={chip(false)} onClick={() => setOutfit(resetOutfit(outfit))}>Reset</button>
          <button type="button" style={chip(false)} onClick={() => setOutfit({ ...StorageManager.get().profile.outfit })}>Load from game</button>
          <button type="button" style={chip(false)} onClick={wearInGame}>Wear in game</button>
          <button type="button" style={chip(false)} onClick={copy}>Copy JSON</button>
        </div>
        {notice && <pre role="status" style={{ fontSize: 11, color: '#9ca3ab', whiteSpace: 'pre-wrap' }}>{notice}</pre>}
        <pre style={{ fontSize: 10, color: '#737b85', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
          {outfit.hatId} · {outfit.colorHex || SHIRT_COLORS.default} · {outfit.wear ?? 'default wear'}
        </pre>
      </aside>

      <main style={s.main}>
        <section style={s.card}>
          <strong style={{ fontSize: 13 }}>All 8 facings · {action}</strong>
          <div style={{ ...s.grid, marginTop: 8 }}>
            {ALL_FACINGS.map((f) => (
              <div key={f} style={s.cell}>
                <CharacterSprite outfit={outfit} action={action} facing={f} frame={shown} crop={CROPS.frame} scale={3} />
                {f}
              </div>
            ))}
          </div>
        </section>
        <section style={s.card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13, marginRight: 6 }}>Every {current.label.toLowerCase()} option</strong>
            {ALL_FACINGS.map((f) => (
              <button key={f} type="button" style={chip(compareFacing === f)} onClick={() => setCompareFacing(f)}>{f}</button>
            ))}
          </div>
          <div style={{ ...s.grid, marginTop: 8 }}>
            {choicesFor(slot).map((id) => (
              <div key={id} style={{ ...s.cell, outline: chosen(outfit, slot) === id ? '2px solid #ffc45c' : 'none' }}>
                <CharacterSprite outfit={choose(outfit, slot, id)} action={action} facing={compareFacing} frame={shown} crop={CROPS.frame} scale={2} />
                {ITEM_LABELS[id]}
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
};
