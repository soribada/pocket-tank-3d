import { WeaponBehavior, WeaponSpec } from './TankSpecs';

/** What a weapon looks like in flight and on impact. */
export type WeaponElement = 'kinetic' | 'fire' | 'earth' | 'plasma' | 'ice' | 'electric' | 'gravity';

const ELEMENT: Record<WeaponBehavior, WeaponElement> = {
  standard_ap: 'kinetic',
  spread_3: 'kinetic',
  mega_he: 'fire',
  drill_dig: 'earth',
  quake_cascade: 'earth',
  shockwave_push: 'kinetic',
  twin_rocket: 'fire',
  meteor_split_5: 'fire',
  napalm_burn: 'fire',
  plasma_low_wind: 'plasma',
  ricochet_2: 'plasma',
  orbital_laser: 'plasma',
  cryo_slow: 'ice',
  freeze_jitter: 'ice',
  icicle_rain_3: 'ice',
  arc_homing: 'electric',
  emp_seal: 'electric',
  thunder_synergy: 'electric',
  siege_hop: 'earth',
  carpet_cluster_6: 'fire',
  bunker_buster: 'fire',
  laser_dive: 'plasma',
  blackhole_pull: 'gravity',
  valkyrie_airstrike: 'fire',
};

export const elementOf = (b: WeaponBehavior): WeaponElement => ELEMENT[b];

/** Model scale per weapon slot: basic, special, ultimate. Hit areas do not depend on it. */
const MISSILE_SCALE: Record<1 | 2 | 3, number> = { 1: 2.45, 2: 3, 3: 3.6 };

/** Weapons whose sub-munitions are a different, smaller object than the round that carried them. */
const RELEASES: ReadonlySet<WeaponBehavior> = new Set<WeaponBehavior>([
  'meteor_split_5', 'carpet_cluster_6', 'icicle_rain_3', 'valkyrie_airstrike',
]);

export function missileLook(w: WeaponSpec, isSub: boolean, vertical: boolean): { sub: boolean; scale: number } {
  if (isSub && RELEASES.has(w.behavior)) return { sub: true, scale: vertical ? 2.3 : 1.9 };
  if (w.behavior === 'spread_3') return { sub: false, scale: 2.3 };
  return { sub: false, scale: MISSILE_SCALE[w.slot] };
}
