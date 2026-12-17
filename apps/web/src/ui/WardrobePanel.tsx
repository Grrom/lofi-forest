import React, { useState, useEffect } from 'react';
import { StorageManager, usePrefs } from '../systems/StorageManager';
import { COLOR_RAMPS, SKIN_RAMPS, swatchHex } from '../engine/character/look';
import {
  COLOR_LABELS, ITEM_LABELS, randomOutfit, resetOutfit, topColorOf, withGender, withHat, withTopColor, withWear,
} from '../engine/character/outfitChoices';
import { CLIPS } from '../engine/character/poses';
import {
  BANGS_IDS, BOTTOM_IDS, COLOR_CHOICES, COLOR_IDS, FACIAL_IDS, GENDER_IDS, GLASSES_IDS, HAIR_IDS, HAT_IDS, PUBLIC_ROOM_CODE, SHOE_IDS, SKIN_IDS, TOP_IDS,
  decodeWear, sanitizeName, type ColorChoice, type Facing, type Outfit, type PlayerAction,
} from '@lofi/shared';
import { parseRoomParam } from '../net/createTransport';
import { gameEngine } from '../engine/game';
import { CharacterSprite, CROPS, type Crop } from './wardrobe/CharacterSprite';

type Tab = 'body' | 'top' | 'bottom' | 'shoes' | 'hat' | 'glasses';
const TABS: { id: Tab; label: string }[] = [
  { id: 'body', label: 'Body' },
  { id: 'top', label: 'Top' },
  { id: 'bottom', label: 'Bottom' },
  { id: 'shoes', label: 'Shoes' },
  { id: 'hat', label: 'Hat' },
  { id: 'glasses', label: 'Glasses' },
];

/** Clockwise from facing the viewer. */
const TURN: Facing[] = ['down', 'down-left', 'left', 'up-left', 'up', 'up-right', 'right', 'down-right'];

/** Field by field: storage may normalise an outfit (key order, a missing `wear`), so comparing JSON would never settle. */
function sameOutfit(a: Outfit, b: Outfit): boolean {
  return a.baseId === b.baseId && a.hatId === b.hatId && a.colorHex === b.colorHex && (a.wear ?? '') === (b.wear ?? '');
}

function Items<T extends string>({ label, ids, selected, preview, crop, onPick }: {
  label: string;
  ids: readonly T[];
  selected: string;
  preview: (id: T) => Outfit;
  crop: Crop;
  onPick: (id: T) => void;
}) {
  return (
    <fieldset className="wardrobe-group">
      <legend>{label}</legend>
      <div className="wardrobe-items">
        {ids.map((id) => (
          <button
            key={id}
            type="button"
            className="hud-btn wardrobe-item"
            aria-pressed={selected === id}
            aria-label={`${label}: ${ITEM_LABELS[id]}`}
            onClick={() => onPick(id)}
          >
            <CharacterSprite outfit={preview(id)} crop={crop} scale={2} />
            <span>{ITEM_LABELS[id]}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Swatches<T extends ColorChoice>({ label, choices, selected, onPick }: {
  label: string;
  choices: readonly T[];
  selected: string;
  onPick: (id: T) => void;
}) {
  return (
    <fieldset className="wardrobe-group">
      <legend>{label}</legend>
      <div className="hud-wrap">
        {choices.map((id) => (
          <button
            key={id}
            type="button"
            className={id === 'auto' ? 'hud-swatch wardrobe-swatch-auto' : 'hud-swatch'}
            aria-pressed={selected === id}
            aria-label={`${label}: ${COLOR_LABELS[id]}`}
            title={COLOR_LABELS[id]}
            style={id === 'auto' ? undefined : { backgroundColor: swatchHex(COLOR_RAMPS[id as Exclude<ColorChoice, 'auto'>]) }}
            onClick={() => onPick(id)}
          >
            {id === 'auto' ? '↺' : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Preview({ outfit, setOutfit }: { outfit: Outfit; setOutfit: (change: (outfit: Outfit) => Outfit) => void }) {
  const [turn, setTurn] = useState(0);
  const [action, setAction] = useState<PlayerAction>('idle');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 50);
    return () => window.clearInterval(timer);
  }, []);
  const clip = CLIPS[action];
  const step = (by: number) => setTurn((t) => (t + by + TURN.length) % TURN.length);
  return (
    <div className="wardrobe-preview">
      <div className="wardrobe-stage">
        <CharacterSprite
          outfit={outfit}
          action={action}
          facing={TURN[turn]}
          frame={Math.floor(now / clip.frameMs) % clip.frames}
          scale={3}
        />
      </div>
      <div className="wardrobe-controls">
        <button type="button" className="hud-btn" onClick={() => step(-1)} aria-label="Turn left">◀</button>
        <button
          type="button"
          className="hud-btn wardrobe-walk"
          aria-pressed={action === 'walk'}
          onClick={() => setAction(action === 'walk' ? 'idle' : 'walk')}
        >
          Walk
        </button>
        <button type="button" className="hud-btn" onClick={() => step(1)} aria-label="Turn right">▶</button>
      </div>
      <div className="wardrobe-controls">
        <button type="button" className="hud-btn" onClick={() => setOutfit((o) => randomOutfit(o))}>Randomize</button>
        <button type="button" className="hud-btn" onClick={() => setOutfit(resetOutfit)}>Reset</button>
      </div>
    </div>
  );
}

export interface WardrobePanelProps {
  onClose?: () => void;
  isLobby?: boolean;
  serverName?: string | null;
}

export function WardrobePanel({
  onClose,
  isLobby: propIsLobby,
}: WardrobePanelProps) {
  const prefs = usePrefs();
  const saved = prefs.profile;
  // Everything here is a draft: nothing reaches storage (or the game) until Save
  const [name, setName] = useState(saved.name);
  const [outfit, setDraft] = useState<Outfit>(saved.outfit);
  const [tab, setTab] = useState<Tab>('top');
  const setOutfit = (change: (outfit: Outfit) => Outfit) => setDraft(change);

  const isLobby =
    propIsLobby ??
    (parseRoomParam() === PUBLIC_ROOM_CODE ||
      gameEngine?.transport?.mode === 'public');

  const wear = decodeWear(outfit.wear);
  const draftName = name.trim().length > 0 ? sanitizeName(name) : 'Wanderer';
  const dirty = draftName !== saved.name || !sameOutfit(outfit, saved.outfit);
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => { if (dirty) setJustSaved(false); }, [dirty]);

  const handleSave = () => {
    StorageManager.update((prev) => ({ profile: { ...prev.profile, name: draftName, outfit } }));
    setName(draftName);
    setJustSaved(true);
  };

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    // Block invalid characters as you type: letters, digits, and spaces only, max 16 chars
    setName(raw.replace(/[^a-zA-Z0-9 ]/g, '').slice(0, 16));
  };

  const handleNameBlur = () => setName(draftName);

  // Thumbnails show each choice on you, without whatever would hide it
  const bare: Outfit = { ...outfit, hatId: 'none' };

  return (
    <div
      className="wardrobe-panel"
      role="dialog"
      aria-label="Wardrobe"
    >
      <div className="hud-title">
        <h2 style={{ margin: 0, fontSize: 22, fontWeight: 400 }}>
          Wardrobe
        </h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="hud-btn"
            aria-label="Close Wardrobe"
          >
            ✕
          </button>
        )}
      </div>

      <div className="wardrobe-body">
        <div className="wardrobe-side">
          <Preview outfit={outfit} setOutfit={setOutfit} />
          <div>
            <label htmlFor="wardrobe-name-input">
              Character Name
            </label>
            <input
              id="wardrobe-name-input"
              className="hud-input"
              type="text"
              value={name}
              maxLength={16}
              onChange={handleNameChange}
              onBlur={handleNameBlur}
              aria-label="Character Name"
              placeholder="Wanderer"
            />
            {isLobby && (
              <div className="wardrobe-name-hint hud-muted">
                Custom names appear in your own rooms only
              </div>
            )}
          </div>
        </div>

        <div className="wardrobe-main">
          <div className="wardrobe-tabs" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className={tab === t.id ? 'hud-btn selected' : 'hud-btn'}
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="wardrobe-choices" role="tabpanel">
            {tab === 'body' && (
              <>
                <Items label="Gender" ids={GENDER_IDS} selected={wear.gender} crop={CROPS.body}
                  preview={(gender) => withWear(withGender(bare, gender), { glasses: 'none' })}
                  onPick={(gender) => setOutfit((o) => withGender(o, gender))} />
                <fieldset className="wardrobe-group">
                  <legend>Skin</legend>
                  <div className="hud-wrap">
                    {SKIN_IDS.map((id) => (
                      <button
                        key={id}
                        type="button"
                        className="hud-swatch"
                        aria-pressed={wear.skin === id}
                        aria-label={`Skin: ${ITEM_LABELS[id]}`}
                        title={ITEM_LABELS[id]}
                        style={{ backgroundColor: swatchHex(SKIN_RAMPS[id]) }}
                        onClick={() => setOutfit((o) => withWear(o, { skin: id }))}
                      />
                    ))}
                  </div>
                </fieldset>
                {wear.gender === 'male' && (
                  <Items label="Facial hair" ids={FACIAL_IDS} selected={wear.facial} crop={CROPS.head}
                    preview={(facial) => withWear(bare, { facial, glasses: 'none' })}
                    onPick={(facial) => setOutfit((o) => withWear(o, { facial }))} />
                )}
                {wear.gender === 'female' && (
                  <Items label="Bangs" ids={BANGS_IDS} selected={wear.bangs} crop={CROPS.head}
                    preview={(bangs) => withWear(bare, { bangs, glasses: 'none' })}
                    onPick={(bangs) => setOutfit((o) => withWear(o, { bangs }))} />
                )}
                <Items label="Hair" ids={HAIR_IDS} selected={wear.hair} crop={CROPS.head}
                  preview={(hair) => withWear(bare, { hair })}
                  onPick={(hair) => setOutfit((o) => withWear(o, { hair }))} />
                <Swatches label="Hair color" choices={COLOR_CHOICES} selected={wear.hairColor}
                  onPick={(hairColor) => setOutfit((o) => withWear(o, { hairColor }))} />
              </>
            )}
            {tab === 'top' && (
              <>
                <Items label="Top" ids={TOP_IDS} selected={wear.top} crop={CROPS.torso}
                  preview={(top) => withWear(outfit, { top, bottom: wear.bottom === 'overalls' ? 'sweatpants' : wear.bottom })}
                  onPick={(top) => setOutfit((o) => withWear(o, { top }))} />
                <Swatches label="Top color" choices={COLOR_IDS} selected={topColorOf(outfit)}
                  onPick={(color) => setOutfit((o) => withTopColor(o, color as (typeof COLOR_IDS)[number]))} />
                <Swatches label="Top accent" choices={COLOR_CHOICES} selected={wear.topAccent}
                  onPick={(topAccent) => setOutfit((o) => withWear(o, { topAccent }))} />
              </>
            )}
            {tab === 'bottom' && (
              <>
                <Items label="Bottom" ids={BOTTOM_IDS} selected={wear.bottom} crop={CROPS.legs}
                  preview={(bottom) => withWear(outfit, { bottom })}
                  onPick={(bottom) => setOutfit((o) => withWear(o, { bottom }))} />
                <Swatches label="Bottom color" choices={COLOR_CHOICES} selected={wear.bottomColor}
                  onPick={(bottomColor) => setOutfit((o) => withWear(o, { bottomColor }))} />
              </>
            )}
            {tab === 'shoes' && (
              <>
                <Items label="Shoes" ids={SHOE_IDS} selected={wear.shoes} crop={CROPS.feet}
                  preview={(shoes) => withWear(outfit, { shoes })}
                  onPick={(shoes) => setOutfit((o) => withWear(o, { shoes }))} />
                <Swatches label="Shoe color" choices={COLOR_CHOICES} selected={wear.shoesColor}
                  onPick={(shoesColor) => setOutfit((o) => withWear(o, { shoesColor }))} />
              </>
            )}
            {tab === 'hat' && (
              <>
                <Items label="Hat" ids={HAT_IDS} selected={outfit.hatId} crop={CROPS.head}
                  preview={(hatId) => (hatId === outfit.hatId ? outfit : withHat(outfit, hatId))}
                  onPick={(hatId) => setOutfit((o) => (o.hatId === hatId ? o : withHat(o, hatId)))} />
                {outfit.hatId !== 'none' && (
                  <>
                    <Swatches label="Hat color" choices={COLOR_CHOICES} selected={wear.hatColor}
                      onPick={(hatColor) => setOutfit((o) => withWear(o, { hatColor }))} />
                    <Swatches label="Hat accent" choices={COLOR_CHOICES} selected={wear.hatAccent}
                      onPick={(hatAccent) => setOutfit((o) => withWear(o, { hatAccent }))} />
                  </>
                )}
              </>
            )}
            {tab === 'glasses' && (
              <>
                <Items label="Glasses" ids={GLASSES_IDS} selected={wear.glasses} crop={CROPS.head}
                  preview={(glasses) => withWear(bare, { glasses })}
                  onPick={(glasses) => setOutfit((o) => withWear(o, { glasses }))} />
                {wear.glasses !== 'none' && (
                  <Swatches label="Frame color" choices={COLOR_CHOICES} selected={wear.glassesColor}
                    onPick={(glassesColor) => setOutfit((o) => withWear(o, { glassesColor }))} />
                )}
              </>
            )}
          </div>
          <div className="wardrobe-save">
            <span className="hud-muted" role="status">
              {dirty ? 'Unsaved changes' : justSaved ? 'Saved' : ''}
            </span>
            <button type="button" className="hud-btn wardrobe-save-btn" disabled={!dirty} onClick={handleSave}>
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default WardrobePanel;
