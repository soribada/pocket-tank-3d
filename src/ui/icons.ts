import { WarheadVisualType } from '../entities/TankSpecs';

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  prev: svg('<path d="M15 5l-7 7 7 7"/>'),
  next: svg('<path d="M9 5l7 7-7 7"/>'),
  share: svg('<path d="M12 15V4M8 8l4-4 4 4M5 13v6h14v-6"/>'),
  trophy: svg('<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4c0 3 1.500 5 4 5M16 6h4c0 3-1.500 5-4 5M12 14v4M8 20h8"/>'),
  rotate: svg('<rect x="3" y="8" width="18" height="10" rx="2"/><path d="M8 4h7l-2-2M15 4l-2 2"/>'),
  settings: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  overview: svg('<path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4"/><circle cx="12" cy="12" r="2"/>'),
  target: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  sound: svg('<path d="M4 10v4h4l5 4V6l-5 4zM16.500 9a4 4 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11"/>'),
  mute: svg('<path d="M4 10v4h4l5 4V6l-5 4zM17 10l4 4M21 10l-4 4"/>'),
  exit: svg('<path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9"/>'),
  smile: svg('<circle cx="12" cy="12" r="8.500"/><path d="M8.500 14.500c1.800 2.200 5.200 2.200 7 0M9 9.500v.5M15 9.500v.5"/>'),
};

const missile = (nose: string) =>
  svg(`<g transform="rotate(45 12 12)"><path d="M9.500 9v9h5V9"/>${nose}<path d="M9.500 14l-3 4v2l3-1M14.500 14l3 4v2l-3-1"/></g>`);

const WEAPON: Record<WarheadVisualType, string> = {
  ap_shell: svg('<g transform="rotate(45 12 12)"><path d="M9 20V10c0-4 1.500-6.500 3-8 1.500 1.500 3 4 3 8v10zM9 16h6"/></g>'),
  heavy_siege: svg('<g transform="rotate(45 12 12)"><path d="M7.500 19v-8C7.500 6 10 3 12 2c2 1 4.500 4 4.500 9v8zM7.500 15h9M7.500 11h9"/></g>'),
  drill_head: missile('<path d="M9 9h6l-3-7zM10 6.500l3.500 1M11 4.500l2 .7"/>'),
  rocket_pod: missile('<path d="M9.500 9c0-3 1.200-5.500 2.500-7 1.300 1.500 2.500 4 2.500 7z"/>'),
  guided_fin: missile('<path d="M9.500 9V6a2.500 2.500 0 0 1 5 0v3M9.500 8h5"/>'),
  plasma_bolt: svg('<path d="M3 21l9-9M12 12l8-9-2 8-6 1zM6 13l-2 2M11 18l-2 2"/>'),
  bounce_disc: svg('<path d="M3 6l5 11 4-7 4 7 5-5"/><circle cx="3.500" cy="5" r="1.500"/>'),
  cryo_crystal: svg('<path d="M12 2v20M3.300 7l17.400 10M20.700 7L3.300 17M9.500 3.500L12 6l2.500-2.500M9.500 20.500L12 18l2.500 2.500"/>'),
  tesla_orb: svg('<path d="M13 2L5 13.500h6L10 22l9-12h-6.500z"/>'),
  graviton_core: svg('<circle cx="12" cy="12" r="3.200"/><path d="M12 3c6 0 9 4 9 8M12 21c-6 0-9-4-9-8M3.500 8c2-3 5-4 8-3M20.500 16c-2 3-5 4-8 3"/>'),
};

export const weaponIcon = (v: WarheadVisualType): string => WEAPON[v];
