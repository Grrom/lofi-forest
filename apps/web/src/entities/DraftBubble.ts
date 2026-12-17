import { Container, Graphics, Text } from 'pixi.js';
import { ART_PALETTE } from '@lofi/shared';
import { getActiveChatBubble } from './ChatBubble';
import { getActiveEmoteBubble, resolveWorldUiLayer, type ClockFn } from './EmoteBubble';

const WRAP_WIDTH = 104;
const PAD_X = 6;
const PAD_Y = 4;
const BLINK_MS = 500;
const EMOTE_CLEARANCE = 26;

const activeDrafts = new Map<Container, DraftBubble>();

/** Whether the typing caret is showing `nowMs` into a draft: on for half a second, off for half a second. */
export function isCaretOn(nowMs: number): boolean {
  return Math.floor(nowMs / BLINK_MS) % 2 === 0;
}

/**
 * What you are typing, shown over your own head and nowhere else. It is drawn as paper with a stitched edge
 * (the sent bubbles are wooden boards), keeps a blinking caret, and stays until you send or cancel.
 */
export class DraftBubble extends Container {
  public readonly avatar: Container;
  public readonly clock: ClockFn;
  public isRemoved = false;
  public text = '';
  public readonly bg = new Graphics();
  public textNode: Text | null = null;
  private intervalId: ReturnType<typeof setInterval> | null = null;

  constructor(avatar: Container, text: string, targetLayer: Container, clock: ClockFn = () => Date.now()) {
    super();
    this.label = 'draftBubble';
    this.avatar = avatar;
    this.clock = clock;
    this.bg.label = 'draftBubbleBg';
    this.addChild(this.bg);
    this.setText(text);
    targetLayer.addChild(this);
    this.update(this.clock());
    this.intervalId = setInterval(() => this.update(this.clock()), 16);
  }

  public setText(text: string): void {
    this.text = text;
    this.textNode?.destroy();
    // The caret is a character so the bubble is always wide enough for it; it blinks by swapping with a space
    this.textNode = new Text({
      text: `${text}_`,
      resolution: 1,
      style: {
        fontFamily: 'Jersey 10, monospace',
        fontSize: 16,
        fill: ART_PALETTE.wood.deep,
        wordWrap: true,
        wordWrapWidth: WRAP_WIDTH,
        breakWords: true,
        whiteSpace: 'pre',
        align: 'left',
      },
    });
    this.textNode.label = 'draftBubbleText';

    const w = Math.max(24, Math.ceil(this.textNode.width)) + PAD_X * 2;
    const h = Math.max(10, Math.ceil(this.textNode.height)) + PAD_Y * 2;
    const left = -Math.floor(w / 2);
    const top = -h;
    const line = ART_PALETTE.wood.deep;
    const paper = ART_PALETTE.swatch.cream;
    const stitch = ART_PALETTE.dirt.highlight;

    const g = this.bg.clear();
    const rounded = (x: number, y: number, bw: number, bh: number, color: string) =>
      g.rect(x + 1, y, bw - 2, bh).fill({ color }).rect(x, y + 1, bw, bh - 2).fill({ color });
    rounded(left - 1, top - 1, w + 2, h + 2, line);
    rounded(left, top, w, h, paper);
    // Stitches just inside the edge, a pixel on and a pixel off: it is not sent yet
    for (let x = left + 3; x < left + w - 3; x += 2) {
      g.rect(x, top + 1, 1, 1).fill({ color: stitch }).rect(x, top + h - 2, 1, 1).fill({ color: stitch });
    }
    for (let y = top + 3; y < top + h - 3; y += 2) {
      g.rect(left + 1, y, 1, 1).fill({ color: stitch }).rect(left + w - 2, y, 1, 1).fill({ color: stitch });
    }
    g.rect(-3, 0, 6, 1).fill({ color: line })
      .rect(-2, 1, 4, 1).fill({ color: line })
      .rect(-1, 2, 2, 1).fill({ color: line })
      .rect(-2, -2, 4, 3).fill({ color: paper });

    this.textNode.position.set(left + PAD_X, top + PAD_Y);
    this.addChild(this.textNode);
    this.update(this.clock());
  }

  public update(now: number = this.clock()): void {
    if (this.isRemoved) return;
    if (!this.avatar || (this.avatar as any).destroyed) {
      this.destroy();
      return;
    }
    if (this.textNode) this.textNode.text = `${this.text}${isCaretOn(now) ? '_' : ' '}`;

    const headX = (this.avatar as any).headAnchor?.x ?? 0;
    const headY = (this.avatar as any).headAnchor?.y ?? 0;
    // Sit above anything already showing over the head
    const sent = getActiveChatBubble(this.avatar);
    const lift = sent ? sent.height + 6 : getActiveEmoteBubble(this.avatar) ? EMOTE_CLEARANCE : 0;
    this.position.set(
      Math.round(this.avatar.x + headX),
      Math.round(this.avatar.y - 28 + headY - lift)
    );
  }

  public override destroy(options?: Parameters<Container['destroy']>[0]): void {
    if (this.isRemoved) return;
    this.isRemoved = true;
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (this.parent) this.parent.removeChild(this);
    if (activeDrafts.get(this.avatar) === this) activeDrafts.delete(this.avatar);
    super.destroy(options ?? { children: true });
  }
}

/** Show or update the draft over `avatar`; `null` takes it away. */
export function setDraft(
  avatar: Container,
  text: string | null,
  worldUiLayer?: Container,
  clock?: ClockFn
): DraftBubble | null {
  const existing = activeDrafts.get(avatar);
  if (text === null) {
    existing?.destroy();
    return null;
  }
  if (existing) {
    if (existing.text !== text) existing.setText(text);
    return existing;
  }
  const bubble = new DraftBubble(avatar, text, resolveWorldUiLayer(avatar, worldUiLayer), clock);
  activeDrafts.set(avatar, bubble);
  return bubble;
}

export function getActiveDraft(avatar: Container): DraftBubble | undefined {
  return activeDrafts.get(avatar);
}

export function updateDraftBubbles(now: number = Date.now()): void {
  for (const bubble of Array.from(activeDrafts.values())) bubble.update(now);
}

export function clearAllDraftBubbles(): void {
  for (const bubble of Array.from(activeDrafts.values())) bubble.destroy();
  activeDrafts.clear();
}
