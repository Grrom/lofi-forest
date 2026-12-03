import {
  VIRTUAL_WIDTH_PX,
  VIRTUAL_HEIGHT_PX,
  WORLD_WIDTH_PX,
  WORLD_HEIGHT_PX,
} from '@lofi/shared';
import { StorageManager, type ZoomSetting } from '../systems/StorageManager';

/**
 * Pure function: the world-to-CSS scale for 'auto' zoom. Picks the largest whole number of device pixels per art
 * pixel that still fits the 640x360 virtual viewport (2x at 720p, 3x at 1080p, 4x at 1440p, 6x at 4K), never below
 * 1. Windows that are not 16:9 show extra world rather than letterboxing.
 */
export function pickZoom(viewportW: number, viewportH: number, dpr = 1): number {
  const deviceScale = Math.floor(
    Math.min((viewportW * dpr) / VIRTUAL_WIDTH_PX, (viewportH * dpr) / VIRTUAL_HEIGHT_PX)
  );
  return Math.max(1, deviceScale) / dpr;
}

/** A manual zoom choice, snapped to whole device pixels. */
export function snapZoom(zoom: number, dpr = 1): number {
  return Math.max(1, Math.round(zoom * dpr)) / dpr;
}

export function devicePixelRatioNow(): number {
  return typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
}

export class Camera {
  public x = 0;
  public y = 0;
  public zoom = 2;
  public zoomSetting: ZoomSetting = 'auto';
  public viewportW = 0;
  public viewportH = 0;
  public worldWidthPx = WORLD_WIDTH_PX;
  public worldHeightPx = WORLD_HEIGHT_PX;
  public target: { x: number; y: number; [key: string]: any } | null = null;

  constructor() {
    this.zoomSetting = StorageManager.get().zoom;
  }

  public updateViewport(w: number, h: number): void {
    this.viewportW = w;
    this.viewportH = h;
    this.recalculateZoom();
    this.clamp();
  }

  public setWorldBounds(widthPx: number, heightPx: number): void {
    if (widthPx > 0) this.worldWidthPx = widthPx;
    if (heightPx > 0) this.worldHeightPx = heightPx;
    this.clamp();
  }

  public setZoomSetting(setting: ZoomSetting): void {
    this.zoomSetting = setting;
    StorageManager.update({ zoom: setting });
    this.recalculateZoom();
    this.clamp();
  }

  public cycleZoom(): ZoomSetting {
    const cycle: ZoomSetting[] = ['auto', 2, 3, 4];
    const currentIndex = cycle.indexOf(this.zoomSetting);
    const nextSetting = cycle[(currentIndex + 1) % cycle.length];
    this.setZoomSetting(nextSetting);
    return nextSetting;
  }

  public recalculateZoom(): void {
    if (this.zoomSetting === 'auto') {
      this.zoom = pickZoom(this.viewportW, this.viewportH, devicePixelRatioNow());
    } else {
      this.zoom = snapZoom(this.zoomSetting, devicePixelRatioNow());
    }
  }

  public lookAt(targetX: number, targetY: number): void {
    if (!this.target || this.target.x !== targetX || this.target.y !== targetY) {
      this.target = { x: targetX, y: targetY };
    }
    const viewW = this.viewportW / this.zoom;
    const viewH = this.viewportH / this.zoom;
    this.x = targetX - viewW / 2;
    this.y = targetY - viewH / 2;
    this.clamp();
  }

  public setTarget(target: { x: number; y: number; [key: string]: any }): void {
    this.target = target;
    this.lookAt(target.x, target.y);
  }

  public clamp(): void {
    const viewW = this.viewportW / this.zoom;
    const viewH = this.viewportH / this.zoom;

    if (viewW >= this.worldWidthPx) {
      this.x = (this.worldWidthPx - viewW) / 2;
    } else {
      this.x = Math.max(0, Math.min(this.x, this.worldWidthPx - viewW));
    }

    if (viewH >= this.worldHeightPx) {
      this.y = (this.worldHeightPx - viewH) / 2;
    } else {
      this.y = Math.max(0, Math.min(this.y, this.worldHeightPx - viewH));
    }
  }

  /**
   * Integer rounded X coordinate for zero-subpixel artifact rendering.
   */
  public get roundedX(): number {
    return Math.round(this.x);
  }

  /**
   * Integer rounded Y coordinate for zero-subpixel artifact rendering.
   */
  public get roundedY(): number {
    return Math.round(this.y);
  }
}
