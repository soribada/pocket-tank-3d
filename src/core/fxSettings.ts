const KEY = 'pt3d_fx';

/** "Reduced effects": fewer particles, no flashes, slow motion, shake or vibration. */
export const fxSettings = {
  low:
    (localStorage.getItem(KEY) ??
      (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'low' : 'full')) === 'low',
};

export function toggleLowFx(): boolean {
  fxSettings.low = !fxSettings.low;
  localStorage.setItem(KEY, fxSettings.low ? 'low' : 'full');
  return fxSettings.low;
}
