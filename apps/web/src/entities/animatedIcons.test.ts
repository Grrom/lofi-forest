import { describe, it, expect, afterEach } from 'vitest';
import { Container, Texture } from 'pixi.js';
import { EMOTE_IDS } from '@lofi/shared';
import { PlayerAvatar } from './PlayerAvatar';
import { clearAllEmoteBubbles, showEmote } from './EmoteBubble';
import { assetLoader } from '../engine/assets/AssetLoader';
import { animFrameAt, emoteAnim, statusAnim } from '../engine/art/artTextures';

afterEach(() => clearAllEmoteBubbles());

describe('animated emotes and status icons', () => {
  it('every emote has an animation whose first frame is its still placeholder', () => {
    for (const id of EMOTE_IDS) {
      const anim = assetLoader.getEmoteAnimationSync(id);
      expect(anim, id).not.toBeNull();
      expect(anim!.textures[0], id).toBe(assetLoader.getEmoteTextureSync(id));
      expect(anim!.textures.length, id).toBeGreaterThan(1);
    }
    expect(assetLoader.getEmoteAnimationSync('not_an_emote')).toBeNull();
  });

  it('a sprite supplied by the manifest is shown as it is, not animated', () => {
    const custom = new Texture();
    const cache = (assetLoader as unknown as { textureCache: Map<string, Texture> }).textureCache;
    cache.set('emote_heart', custom);
    try {
      expect(assetLoader.getEmoteAnimationSync('heart')).toBeNull();
      expect(assetLoader.getEmoteAnimationSync('music')).not.toBeNull();
    } finally {
      cache.delete('emote_heart');
    }
  });

  it('status icons animate too: book and coffee', () => {
    expect(assetLoader.getStatusAnimationSync('book')!.textures[0]).toBe(assetLoader.getTextureSync('book'));
    expect(assetLoader.getStatusAnimationSync('coffee')!.textures[0]).toBe(assetLoader.getTextureSync('coffee'));
    expect(assetLoader.getStatusAnimationSync('nothing')).toBeNull();
  });

  it('the emote bubble draws its icon at its own size and plays its animation on the bubble clock', () => {
    let now = 5000;
    const avatar = new PlayerAvatar();
    const layer = new Container();
    layer.label = 'worldUiLayer';
    const bubble = showEmote(avatar, 'wave', layer, () => now);

    expect(bubble.icon.width).toBe(16);
    expect(bubble.icon.height).toBe(16);

    const anim = emoteAnim('wave');
    const seen = new Set<Texture>();
    for (let t = 0; t < 1200; t += 50) {
      now = 5000 + t;
      bubble.update(now);
      seen.add(bubble.icon.texture);
      expect(bubble.icon.texture).toBe(animFrameAt(anim, t));
    }
    expect(seen.size).toBeGreaterThan(1);
    avatar.destroy();
  });

  it("a status icon plays while it's showing, on wall-clock time", () => {
    const avatar = new PlayerAvatar({ status: 'break' });
    const anim = statusAnim('coffee');
    expect(avatar.statusSprite.texture).toBe(anim.textures[0]);
    const seen = new Set<Texture>();
    for (let t = 0; t < 2000; t += 100) {
      avatar.update(0.016, t);
      seen.add(avatar.statusSprite.texture);
      expect(avatar.statusSprite.texture).toBe(animFrameAt(anim, t));
    }
    expect(seen.size).toBeGreaterThan(1);

    avatar.setStatus('focus');
    avatar.update(0.016, 0);
    expect(avatar.statusSprite.texture).toBe(statusAnim('book').textures[0]);
    avatar.destroy();
  });

  it('Zzz and celebrate particles are drawn at whole-number scales', () => {
    const avatar = new PlayerAvatar();
    avatar.setAction('sleep');
    avatar.update(0.016, Date.now() + 5000);
    avatar.celebrate();
    const scales = avatar.particlesContainer.children.map((c) => c.scale.x);
    expect(scales.length).toBeGreaterThan(0);
    for (const s of scales) expect([0.5, 1]).toContain(s);
    avatar.destroy();
  });
});
