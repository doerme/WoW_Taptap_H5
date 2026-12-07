import { MathUtils } from '../lib/three/three.module.min.js';

const LOADOUTS = {
  warrior: { grip: 'twoHanded', weapon: 'sword' },
  retpal: { grip: 'twoHanded', weapon: 'mace' },
  bdk: { grip: 'twoHanded', weapon: 'axe' },
  udk: { grip: 'twoHanded', weapon: 'axe' },
  pwar: { grip: 'shield', weapon: 'sword' },
  ppal: { grip: 'shield', weapon: 'sword' },
  hpal: { grip: 'shield', weapon: 'mace' },
  paladin: { grip: 'shield', weapon: 'mace' },
  fdk: { grip: 'dual', weapon: 'sword' },
  dk: { grip: 'dual', weapon: 'sword' },
  ensham: { grip: 'dual', weapon: 'axe' },
  rogue: { grip: 'dual', weapon: 'dagger' },
  assassin: { grip: 'dual', weapon: 'dagger' },
  subtlety: { grip: 'dual', weapon: 'dagger' },
  dh: { grip: 'dual', weapon: 'glaive' },
  havoc: { grip: 'dual', weapon: 'glaive' },
  vengeance: { grip: 'dual', weapon: 'glaive' },
  monk: { grip: 'fists' },
  wwmonk: { grip: 'fists' },
  mwmonk: { grip: 'fists' },
};

const FISTS = { grip: 'fists' };
const RECOVERY = { twoHanded: 0.42, staff: 0.42, shield: 0.31, single: 0.31, dual: 0.27, fists: 0.25 };

export function meleeLoadout(unit) {
  return LOADOUTS[unit.cls] || FISTS;
}

export function strikeMotion(strike, time, grip) {
  if (!strike) return { force: 0, sweep: 0, reach: 0, arc: 0, hand: 1 };
  const progress = Math.min(1, Math.max(0, (time - strike.time) / (RECOVERY[grip] ?? RECOVERY.fists)));
  const force = (1 - progress) ** 2;
  const reach = 1 - MathUtils.smoothstep(progress, 0.24, 1);
  const arc = (0.68 - 1.65 * MathUtils.smoothstep(progress, 0, 0.44)) * reach;
  return { force, sweep: force * (0.37 + progress * 3.2), reach, arc, hand: strike.hand };
}
