import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PlayerAvatar } from './PlayerAvatar';
import { StorageManager } from '../systems/StorageManager';
import { assetLoader } from '../engine/assets/AssetLoader';
import { getCharacterFrame } from '../engine/character/characterTextures';
import { CLIPS, RUNJUMP_STEPS } from '../engine/character/poses';
import { Graphics, Sprite, Text } from 'pixi.js';
import { PLAYER_JUMP_HEIGHT_PX, PLAYER_JUMP_MS } from '@lofi/shared';

describe('PlayerAvatar', () => {
  beforeEach(() => {
    StorageManager.reset();
  });

  afterEach(() => {
    StorageManager.reset();
  });

  // Acceptance criterion:
  // Test: setStatus('focus') shows the book icon; setStatus('none') hides it.
  it("setStatus('focus') shows the book icon; setStatus('none') hides it", () => {
    const avatar = new PlayerAvatar({ status: 'none' });
    expect(avatar.statusSprite.visible).toBe(false);
    expect(avatar.statusContainer.visible).toBe(false);

    // Call setStatus('focus') -> shows book icon
    avatar.setStatus('focus');
    expect(avatar.status).toBe('focus');
    expect(avatar.statusSprite.visible).toBe(true);
    expect(avatar.statusContainer.visible).toBe(true);
    expect(avatar.statusSprite.texture).toBe(assetLoader.getTextureSync('book'));

    // Call setStatus('none') -> hides it
    avatar.setStatus('none');
    expect(avatar.status).toBe('none');
    expect(avatar.statusSprite.visible).toBe(false);
    expect(avatar.statusContainer.visible).toBe(false);

    // Call setStatus('break') -> shows coffee icon
    avatar.setStatus('break');
    expect(avatar.status).toBe('break');
    expect(avatar.statusSprite.visible).toBe(true);
    expect(avatar.statusContainer.visible).toBe(true);
    expect(avatar.statusSprite.texture).toBe(assetLoader.getTextureSync('coffee'));

    avatar.destroy();
  });

  it('renders required layers in proper order: shadow, baseSprite, hatLayer, clothingLayer', () => {
    const avatar = new PlayerAvatar({
      outfit: { baseId: 'char_base', hatId: 'beanie', colorHex: '#4a7c59' },
    });

    expect(avatar.shadow).toBeInstanceOf(Graphics);
    expect(avatar.baseSprite).toBeInstanceOf(Sprite);
    expect(avatar.hatLayer).toBeInstanceOf(Sprite);
    expect(avatar.clothingLayer).toBeInstanceOf(Sprite);
    expect(avatar.nameplate).toBeInstanceOf(Text);

    // Verify container child hierarchy
    expect(avatar.children[0]).toBe(avatar.shadow);
    expect(avatar.children[1]).toBe(avatar.baseSprite);
    expect(avatar.children[2]).toBe(avatar.hatLayer);
    expect(avatar.children[3]).toBe(avatar.clothingLayer);

    // The default body is rigged: it draws the beanie itself, so the overlay sprite stays hidden
    expect(avatar.isRigged).toBe(true);
    expect(avatar.hatLayer.visible).toBe(false);

    avatar.destroy();
  });

  it('setOutfit() on a custom body updates the hat overlay, texture and clothing tint', () => {
    const avatar = new PlayerAvatar({
      outfit: { baseId: 'tileset_forest', hatId: 'none', colorHex: '#ffffff' },
    });

    expect(avatar.hatLayer.visible).toBe(false);

    avatar.setOutfit({
      baseId: 'tileset_forest',
      hatId: 'cap',
      colorHex: '#c2410c',
    });

    expect(avatar.outfit.hatId).toBe('cap');
    expect(avatar.hatLayer.visible).toBe(true);
    expect(avatar.hatLayer.texture).toBe(assetLoader.getHatTextureSync('cap'));
    expect(avatar.outfit.colorHex).toBe('#c2410c');

    avatar.destroy();
  });

  it('PlayerAvatar with default StorageManager prefs draws the rigged body and keeps it on setOutfit', () => {
    // new PlayerAvatar() with default StorageManager prefs (where outfit.baseId === 'default')
    const avatar = new PlayerAvatar();
    const outfit = StorageManager.get().profile.outfit;
    expect(avatar.isRigged).toBe(true);
    expect(avatar.baseSprite.texture).toBe(getCharacterFrame(outfit, 'idle', 'front', 0).texture);
    expect(avatar.clothingLayer.visible).toBe(false);

    // setOutfit with default outfit and new hat keeps the rigged body
    avatar.setOutfit({ ...outfit, hatId: 'cap' });
    expect(avatar.isRigged).toBe(true);
    // the cap is part of the drawing now, not an overlay
    expect(avatar.baseSprite.texture).toBe(getCharacterFrame({ ...outfit, hatId: 'cap' }, 'idle', 'front', 0).texture);
    expect(avatar.baseSprite.texture).not.toBe(getCharacterFrame({ ...outfit, hatId: 'none' }, 'idle', 'front', 0).texture);
    expect(avatar.hatLayer.visible).toBe(false);

    avatar.destroy();
  });

  it('a custom base keeps the single sprite and the tinted clothing layer', () => {
    const avatar = new PlayerAvatar({ outfit: { baseId: 'tileset_forest', hatId: 'none', colorHex: '#ffffff' } });
    expect(avatar.isRigged).toBe(false);
    expect(avatar.baseSprite.texture).toBe(assetLoader.getTextureSync('tileset_forest'));
    expect(avatar.clothingLayer.visible).toBe(true);
    avatar.destroy();
  });

  it('the rigged body shows the walk frame for the time and facing, and the shirt follows the outfit colour', () => {
    const avatar = new PlayerAvatar({ outfit: { baseId: 'default', hatId: 'cap', colorHex: '#c2410c' } });
    const t0 = Date.now();
    avatar.setFacing('up');
    avatar.setAction('walk');
    const start = (avatar as unknown as { actionStartTime: number }).actionStartTime;
    avatar.update(0.016, start + CLIPS.walk.frameMs * 3 + 1);
    expect(avatar.baseSprite.texture).toBe(getCharacterFrame({ baseId: 'default', hatId: 'cap', colorHex: '#c2410c' }, 'walk', 'back', 3).texture);
    expect(avatar.baseSprite.texture).not.toBe(getCharacterFrame({ baseId: 'default', hatId: 'cap', colorHex: '#4a90e2' }, 'walk', 'back', 3).texture);
    expect(start).toBeGreaterThanOrEqual(t0);
    avatar.destroy();
  });

  it('each hat is drawn onto the rigged head, differently for each hat', () => {
    const frames = ['none', 'beanie', 'cap', 'flower'].map((hat) => getCharacterFrame({ baseId: 'default', hatId: hat, colorHex: '#c2410c' }, 'idle', 'side', 0).texture);
    expect(new Set(frames).size).toBe(4);
  });

  it('the emote bubble anchor rises when a hat needs clearing', () => {
    const bare = new PlayerAvatar({ outfit: { baseId: 'default', hatId: 'none', colorHex: '#c2410c' } });
    const hatted = new PlayerAvatar({ outfit: { baseId: 'default', hatId: 'beanie', colorHex: '#c2410c' } });
    bare.update(0.016);
    hatted.update(0.016);
    expect(hatted.headAnchor.y).toBeLessThan(bare.headAnchor.y);
    bare.destroy();
    hatted.destroy();
  });

  it('setFacing() mirrors base, clothing, and hat layers', () => {
    const avatar = new PlayerAvatar();

    avatar.setFacing('left');
    expect(avatar.baseSprite.scale.x).toBeLessThan(0);
    expect(avatar.clothingLayer.scale.x).toBeLessThan(0);
    expect(avatar.hatLayer.scale.x).toBeLessThan(0);

    avatar.setFacing('right');
    expect(avatar.baseSprite.scale.x).toBeGreaterThan(0);
    expect(avatar.clothingLayer.scale.x).toBeGreaterThan(0);
    expect(avatar.hatLayer.scale.x).toBeGreaterThan(0);

    avatar.destroy();
  });

  it('setName() updates nameplate and respects showNames', () => {
    const avatar = new PlayerAvatar({ name: 'Wanderer', showNames: true });
    expect(avatar.nameplate.text).toBe('Wanderer');
    expect(avatar.nameplate.visible).toBe(true);

    // Hide names
    avatar.setShowNames(false);
    expect(avatar.nameplate.visible).toBe(false);

    // Show names again
    avatar.setShowNames(true);
    expect(avatar.nameplate.visible).toBe(true);

    // Setting null name hides nameplate
    avatar.setName(null);
    expect(avatar.nameplate.visible).toBe(false);

    avatar.destroy();
  });

  it('a jump that follows straight on from another rises as high as the first', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000);
      const avatar = new PlayerAvatar({ action: 'idle' });
      avatar.setAction('jump');
      const peakAt = (t: number) => {
        vi.setSystemTime(t);
        avatar.update(0.016, t);
        return -avatar.baseSprite.position.y;
      };
      const first = peakAt(1_000 + PLAYER_JUMP_MS / 2);
      expect(first).toBeGreaterThan(PLAYER_JUMP_HEIGHT_PX - 1);

      // the next jump begins as the last lands, with no other action in between (Space held down)
      vi.setSystemTime(1_000 + PLAYER_JUMP_MS);
      avatar.setAction('jump');
      avatar.restartAction();
      const second = peakAt(1_000 + PLAYER_JUMP_MS * 1.5);
      expect(second).toBeCloseTo(first, 0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cycles through all three runjump variations across back-to-back and repeated running jumps', () => {
    vi.useFakeTimers();
    try {
      const outfit = { baseId: 'default', hatId: 'none', colorHex: '#b85344' };
      vi.setSystemTime(2_000);
      const avatar = new PlayerAvatar({ outfit, action: 'run', facing: 'right' });

      // Jump 1 (transition run -> runjump): plays variant 0 (apex step 2 = frame 2)
      avatar.restartAction(); // called by LocalPlayer.tryJump while avatar is still 'run'
      avatar.setAction('runjump');
      avatar.update(0.016, 2_000 + CLIPS.runjump.frameMs * 2 + 10);
      expect(avatar.baseSprite.texture).toBe(getCharacterFrame({ baseId: 'default', hatId: 'none', colorHex: '#b85344' }, 'runjump', 'side', 2).texture);

      // Jump 2 (back-to-back Space held while already in 'runjump'): advances to variant 1 (frame 6 + 2 = 8)
      vi.setSystemTime(2_000 + PLAYER_JUMP_MS);
      avatar.restartAction();
      avatar.setAction('runjump');
      avatar.update(0.016, 2_000 + PLAYER_JUMP_MS + CLIPS.runjump.frameMs * 2 + 10);
      expect(avatar.baseSprite.texture).toBe(
        getCharacterFrame({ baseId: 'default', hatId: 'none', colorHex: '#b85344' }, 'runjump', 'side', RUNJUMP_STEPS + 2).texture
      );

      // Jump 3 (after returning to 'run'): advances to variant 2 (frame 12 + 2 = 14)
      vi.setSystemTime(2_000 + PLAYER_JUMP_MS * 2);
      avatar.setAction('run');
      vi.setSystemTime(2_000 + PLAYER_JUMP_MS * 2 + 160);
      avatar.restartAction();
      avatar.setAction('runjump');
      avatar.update(0.016, 2_000 + PLAYER_JUMP_MS * 2 + 160 + CLIPS.runjump.frameMs * 2 + 10);
      expect(avatar.baseSprite.texture).toBe(
        getCharacterFrame({ baseId: 'default', hatId: 'none', colorHex: '#b85344' }, 'runjump', 'side', RUNJUMP_STEPS * 2 + 2).texture
      );

      avatar.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('celebrate() triggers 3 s bounce animation and returns to previous action', () => {
    const avatar = new PlayerAvatar({ action: 'idle' });
    expect(avatar.action).toBe('idle');

    const start = 10000;
    vi.spyOn(Date, 'now').mockReturnValue(start);

    avatar.celebrate();
    expect(avatar.action).toBe('celebrate');

    // Midway through first celebrate jump (350 ms elapsed): lifted off ground and shadow shrinks
    avatar.update(0.016, start + 350);
    expect(avatar.action).toBe('celebrate');
    expect(avatar.baseSprite.position.y).toBeLessThan(-10);
    expect(avatar.shadow.scale.x).toBeLessThan(1);

    // Midway through celebrate (1500 ms elapsed)
    avatar.update(0.016, start + 1500);
    expect(avatar.action).toBe('celebrate');

    // After 3000 ms elapsed, reverts to previous action ('idle') and shadow restores to 1
    avatar.update(0.016, start + 3001);
    expect(avatar.action).toBe('idle');
    expect(avatar.shadow.scale.x).toBe(1);

    avatar.destroy();
  });

  it('setAction("celebrate") on remote avatars also starts the bounce clock and confetti burst', () => {
    const start = 20000;
    vi.spyOn(Date, 'now').mockReturnValue(start);

    const avatar = new PlayerAvatar({ action: 'idle' });
    avatar.setAction('celebrate');
    expect(avatar.action).toBe('celebrate');
    expect(avatar.particlesContainer.children.length).toBeGreaterThan(0);

    avatar.update(0.016, start + 350);
    expect(avatar.action).toBe('celebrate');
    expect(avatar.baseSprite.position.y).toBeLessThan(-10);

    avatar.destroy();
  });

  it('keeps the status icon and emote bubble above the nameplate', () => {
    const avatar = new PlayerAvatar({ status: 'focus', name: 'Wanderer', showNames: true });
    avatar.update(0.016, 0);
    const nameTop = avatar.nameplate.y - 12;
    // 16 px status icon (plus 2 px of bobbing) and the bubble, whose tail ends 11 px below its centre
    expect(avatar.statusContainer.y + 8).toBeLessThanOrEqual(nameTop + 2);
    expect(-28 + avatar.headAnchor.y + 11).toBeLessThanOrEqual(nameTop);
    avatar.destroy();
  });
});
