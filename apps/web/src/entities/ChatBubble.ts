import { Container, Graphics, Text } from 'pixi.js';
import { ART_PALETTE, CHAT_BUBBLE_MS } from '@lofi/shared';
import { getActiveEmoteBubble, resolveWorldUiLayer, getEmoteScale, type ClockFn } from './EmoteBubble';

const FADE_MS = 300;
const WRAP_WIDTH = 104;
const PAD_X = 6;
const PAD_Y = 4;
/** Lift above an emote bubble that is showing on the same character */
const EMOTE_CLEARANCE = 26;

const activeChatBubbles = new Map<Container, ChatBubble>();

/** Opacity of a speech bubble `elapsedMs` after it appeared: full, then a short fade at the end. */
export function getChatAlpha(elapsedMs: number, holdMs: number = CHAT_BUBBLE_MS): number {
  if (elapsedMs < 0) return 0;
  if (elapsedMs <= holdMs) return 1;
  return Math.max(0, 1 - (elapsedMs - holdMs) / FADE_MS);
}

export class ChatBubble extends Container {
  public readonly message: string;
  public readonly avatar: Container;
  public readonly clock: ClockFn;
  public readonly startTime: number;
  public isRemoved = false;
  public readonly bg: Graphics;
  public readonly textNode: Text;
  private intervalId: ReturnType<typeof setInterval> | null = null;

  constructor(avatar: Container, message: string, targetLayer: Container, clock: ClockFn = () => Date.now()) {
    super();
    this.label = 'chatBubble';
    this.avatar = avatar;
    this.message = message;
    this.clock = clock;
    this.startTime = clock();

    this.textNode = new Text({
      text: message,
      resolution: 1,
      style: {
        fontFamily: 'Jersey 10, monospace',
        fontSize: 16,
        fill: ART_PALETTE.swatch.cream,
        wordWrap: true,
        wordWrapWidth: WRAP_WIDTH,
        breakWords: true,
        align: 'center',
      },
    });
    this.textNode.label = 'chatBubbleText';
    this.textNode.anchor.set(0.5, 0.5);

    const w = Math.max(16, Math.ceil(this.textNode.width)) + PAD_X * 2;
    const h = Math.max(10, Math.ceil(this.textNode.height)) + PAD_Y * 2;
    const left = -Math.floor(w / 2);
    const top = -h;
    // The same wooden board as the HUD: dark outline, a lit top-left edge, a shaded bottom-right edge, board fill
    const wood = ART_PALETTE.pubWood;
    const line = ART_PALETTE.wood.deep;
    const rounded = (x: number, y: number, bw: number, bh: number, color: string) =>
      this.bg
        .rect(x + 1, y, bw - 2, bh).fill({ color })
        .rect(x, y + 1, bw, bh - 2).fill({ color });

    this.bg = new Graphics();
    this.bg.label = 'chatBubbleBg';
    rounded(left - 1, top - 1, w + 2, h + 2, line);
    rounded(left, top, w, h, wood.highlight);
    rounded(left + 1, top + 1, w - 1, h - 1, wood.shadow);
    rounded(left + 1, top + 1, w - 2, h - 2, wood.deep);
    // stepped tail pointing down at the speaker's head
    this.bg
      .rect(-3, 0, 6, 1).fill({ color: line })
      .rect(-2, 1, 4, 1).fill({ color: line })
      .rect(-1, 2, 2, 1).fill({ color: line })
      .rect(-2, -2, 4, 3).fill({ color: wood.deep });
    this.addChild(this.bg);

    this.textNode.position.set(0, top + h / 2);
    this.addChild(this.textNode);

    targetLayer.addChild(this);
    this.update(this.startTime);
    this.intervalId = setInterval(() => this.update(this.clock()), 16);
  }

  public update(now: number = this.clock()): void {
    if (this.isRemoved) return;
    if (!this.avatar || (this.avatar as any).destroyed) {
      this.destroy();
      return;
    }
    const elapsed = now - this.startTime;
    if (elapsed >= CHAT_BUBBLE_MS + FADE_MS) {
      this.destroy();
      return;
    }

    const headX = (this.avatar as any).headAnchor?.x ?? 0;
    const headY = (this.avatar as any).headAnchor?.y ?? 0;
    const lift = getActiveEmoteBubble(this.avatar) ? EMOTE_CLEARANCE : 0;
    this.position.set(
      Math.round(this.avatar.x + headX),
      Math.round(this.avatar.y - 28 + headY - lift)
    );

    const scale = getEmoteScale(elapsed);
    this.scale.set(scale, scale);
    this.alpha = getChatAlpha(elapsed);
    this.visible = this.alpha > 0;
  }

  public override destroy(options?: Parameters<Container['destroy']>[0]): void {
    if (this.isRemoved) return;
    this.isRemoved = true;
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.parent) this.parent.removeChild(this);
    if (activeChatBubbles.get(this.avatar) === this) activeChatBubbles.delete(this.avatar);
    super.destroy(options ?? { children: true });
  }
}

/** Show a speech bubble over `avatar`. A new message replaces the one still showing. */
export function showChat(
  avatar: Container,
  message: string,
  worldUiLayer?: Container,
  clock?: ClockFn
): ChatBubble {
  activeChatBubbles.get(avatar)?.destroy();
  const bubble = new ChatBubble(avatar, message, resolveWorldUiLayer(avatar, worldUiLayer), clock);
  activeChatBubbles.set(avatar, bubble);
  return bubble;
}

export function updateChatBubbles(now: number = Date.now()): void {
  for (const bubble of Array.from(activeChatBubbles.values())) bubble.update(now);
}

export function destroyChatBubble(avatar: Container): void {
  activeChatBubbles.get(avatar)?.destroy();
}

export function getActiveChatBubble(avatar: Container): ChatBubble | undefined {
  return activeChatBubbles.get(avatar);
}

export function clearAllChatBubbles(): void {
  for (const bubble of Array.from(activeChatBubbles.values())) bubble.destroy();
  activeChatBubbles.clear();
}
