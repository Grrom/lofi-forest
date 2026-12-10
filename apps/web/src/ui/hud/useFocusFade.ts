import { useEffect, useState } from 'react';

export const FOCUS_FADE_DELAY_MS = 4000;

/** True once `active` has gone `delayMs` without the pointer moving. Walking with the keys doesn't wake the HUD. */
export function useFocusFade(active: boolean, delayMs: number = FOCUS_FADE_DELAY_MS): boolean {
  const [faded, setFaded] = useState(false);

  useEffect(() => {
    setFaded(false);
    if (!active) return;
    let timer = setTimeout(() => setFaded(true), delayMs);
    const wake = () => {
      setFaded(false);
      clearTimeout(timer);
      timer = setTimeout(() => setFaded(true), delayMs);
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
    };
  }, [active, delayMs]);

  return faded;
}
