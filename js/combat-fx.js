import * as BluntHit from '../lib/pixelfx/fx/impacts/blunt-hit.js';
import * as GroundSlam from '../lib/pixelfx/fx/impacts/ground-slam.js';
import * as SwordSlash from '../lib/pixelfx/fx/melee/sword-slash.js';
import * as FireImpact from '../lib/pixelfx/fx/explosions/small-explosion.js';
import * as FireRing from '../lib/pixelfx/fx/fire/fire-ring.js';
import * as ZapHit from '../lib/pixelfx/fx/lightning/zap-hit.js';
import * as Thunderclap from '../lib/pixelfx/fx/lightning/thunderclap.js';
import * as IceShatter from '../lib/pixelfx/fx/ice/ice-shatter.js';
import * as FrostNova from '../lib/pixelfx/fx/ice/frost-nova.js';
import * as Splash from '../lib/pixelfx/fx/water/splash.js';
import * as Geyser from '../lib/pixelfx/fx/water/geyser.js';
import * as ManaBurst from '../lib/pixelfx/fx/arcane/mana-burst.js';
import * as SpellCharge from '../lib/pixelfx/fx/arcane/spell-charge.js';
import * as Smite from '../lib/pixelfx/fx/holy/smite.js';
import * as Heal from '../lib/pixelfx/fx/holy/heal.js';
import * as HealRing from '../lib/pixelfx/fx/holy/heal-aoe.js';
import * as DarkExplosion from '../lib/pixelfx/fx/shadow/dark-explosion.js';
import * as Quake from '../lib/pixelfx/fx/nature/quake.js';
import * as Roots from '../lib/pixelfx/fx/nature/root-snare.js';
import * as Bloom from '../lib/pixelfx/fx/nature/healing-bloom.js';
import * as Poof from '../lib/pixelfx/fx/spawn/poof.js';
import * as BlinkIn from '../lib/pixelfx/fx/arcane/blink-in.js';
import * as Portal from '../lib/pixelfx/fx/arcane/portal.js';
import * as RuneCircle from '../lib/pixelfx/fx/arcane/rune-circle.js';
import * as TimeStop from '../lib/pixelfx/fx/arcane/time-stop.js';
import * as SmokeBomb from '../lib/pixelfx/fx/explosions/smoke-bomb.js';
import * as FlamePillar from '../lib/pixelfx/fx/fire/flame-pillar.js';
import * as SpiritFlame from '../lib/pixelfx/fx/fire/spirit-flame.js';
import * as Blessing from '../lib/pixelfx/fx/holy/blessing.js';
import * as DivineShield from '../lib/pixelfx/fx/holy/divine-shield.js';
import * as Halo from '../lib/pixelfx/fx/holy/halo.js';
import * as HolyPillar from '../lib/pixelfx/fx/holy/holy-pillar.js';
import * as Freeze from '../lib/pixelfx/fx/ice/freeze.js';
import * as FrostBreath from '../lib/pixelfx/fx/ice/frost-breath.js';
import * as IceSpikes from '../lib/pixelfx/fx/ice/ice-spikes.js';
import * as SnowflakeBurst from '../lib/pixelfx/fx/ice/snowflake-burst.js';
import * as CritHit from '../lib/pixelfx/fx/impacts/crit-hit.js';
import * as Parry from '../lib/pixelfx/fx/impacts/parry.js';
import * as ShieldBlock from '../lib/pixelfx/fx/impacts/shield-block.js';
import * as SparkArc from '../lib/pixelfx/fx/lightning/spark-arc.js';
import * as ClawSwipe from '../lib/pixelfx/fx/melee/claw-swipe.js';
import * as DaggerFlurry from '../lib/pixelfx/fx/melee/dagger-flurry.js';
import * as DoubleSlash from '../lib/pixelfx/fx/melee/double-slash.js';
import * as HammerSmash from '../lib/pixelfx/fx/melee/hammer-smash.js';
import * as HeavyCleave from '../lib/pixelfx/fx/melee/heavy-cleave.js';
import * as SpinSlash from '../lib/pixelfx/fx/melee/spin-slash.js';
import * as Thrust from '../lib/pixelfx/fx/melee/thrust.js';
import * as Uppercut from '../lib/pixelfx/fx/melee/uppercut.js';
import * as AcidSplash from '../lib/pixelfx/fx/nature/acid-splash.js';
import * as LeafStorm from '../lib/pixelfx/fx/nature/leaf-storm.js';
import * as Thorns from '../lib/pixelfx/fx/nature/thorns.js';
import * as Tornado from '../lib/pixelfx/fx/nature/tornado.js';
import * as Curse from '../lib/pixelfx/fx/shadow/curse.js';
import * as HexSigil from '../lib/pixelfx/fx/shadow/hex-sigil.js';
import * as LifeSteal from '../lib/pixelfx/fx/shadow/life-steal.js';
import * as ShadowFlames from '../lib/pixelfx/fx/shadow/shadow-flames.js';
import * as ShadowTendrils from '../lib/pixelfx/fx/shadow/shadow-tendrils.js';
import * as SummonRise from '../lib/pixelfx/fx/spawn/summon-rise.js';
import * as Bleeding from '../lib/pixelfx/fx/status/bleeding.js';
import * as Haste from '../lib/pixelfx/fx/status/haste.js';
import * as Rage from '../lib/pixelfx/fx/status/rage.js';
import * as Stunned from '../lib/pixelfx/fx/status/stunned.js';
import * as Ripples from '../lib/pixelfx/fx/water/ripples.js';

import { skillEffectDefaults } from './skill-effect-defaults.js';
import { effectOverride } from './visual-config.js';

export const pixelEffects = {
  'impacts/blunt-hit': BluntHit,
  'impacts/ground-slam': GroundSlam,
  'melee/sword-slash': SwordSlash,
  'explosions/small-explosion': FireImpact,
  'fire/fire-ring': FireRing,
  'lightning/zap-hit': ZapHit,
  'lightning/thunderclap': Thunderclap,
  'ice/ice-shatter': IceShatter,
  'ice/frost-nova': FrostNova,
  'water/splash': Splash,
  'water/geyser': Geyser,
  'arcane/mana-burst': ManaBurst,
  'arcane/spell-charge': SpellCharge,
  'holy/smite': Smite,
  'holy/heal': Heal,
  'holy/heal-aoe': HealRing,
  'shadow/dark-explosion': DarkExplosion,
  'nature/quake': Quake,
  'nature/root-snare': Roots,
  'nature/healing-bloom': Bloom,
  'spawn/poof': Poof,
  'arcane/blink-in': BlinkIn,
  'arcane/portal': Portal,
  'arcane/rune-circle': RuneCircle,
  'arcane/time-stop': TimeStop,
  'explosions/smoke-bomb': SmokeBomb,
  'fire/flame-pillar': FlamePillar,
  'fire/spirit-flame': SpiritFlame,
  'holy/blessing': Blessing,
  'holy/divine-shield': DivineShield,
  'holy/halo': Halo,
  'holy/holy-pillar': HolyPillar,
  'ice/freeze': Freeze,
  'ice/frost-breath': FrostBreath,
  'ice/ice-spikes': IceSpikes,
  'ice/snowflake-burst': SnowflakeBurst,
  'impacts/crit-hit': CritHit,
  'impacts/parry': Parry,
  'impacts/shield-block': ShieldBlock,
  'lightning/spark-arc': SparkArc,
  'melee/claw-swipe': ClawSwipe,
  'melee/dagger-flurry': DaggerFlurry,
  'melee/double-slash': DoubleSlash,
  'melee/hammer-smash': HammerSmash,
  'melee/heavy-cleave': HeavyCleave,
  'melee/spin-slash': SpinSlash,
  'melee/thrust': Thrust,
  'melee/uppercut': Uppercut,
  'nature/acid-splash': AcidSplash,
  'nature/leaf-storm': LeafStorm,
  'nature/thorns': Thorns,
  'nature/tornado': Tornado,
  'shadow/curse': Curse,
  'shadow/hex-sigil': HexSigil,
  'shadow/life-steal': LifeSteal,
  'shadow/shadow-flames': ShadowFlames,
  'shadow/shadow-tendrils': ShadowTendrils,
  'spawn/summon-rise': SummonRise,
  'status/bleeding': Bleeding,
  'status/haste': Haste,
  'status/rage': Rage,
  'status/stunned': Stunned,
  'water/ripples': Ripples,
};

const fel = ['#152015', '#354819', '#557a22', '#85bf36', '#c9f576', '#f3ffd7'];
const capture = {
  p: ['#0a1a2e', '#295380', '#5b9bd8', '#a8daf8', '#eefaff'],
  e: ['#2e1510', '#843c31', '#c4553c', '#ee9c81', '#fff1dd'],
};
const water = { stone: false };
const fireCharge = { palette: ['#391715', '#84301c', '#d75c2a', '#ff9b42', '#ffd273', '#fff1c6'] };
const effects = {
  hit: {
    physical: [BluntHit, 0.36, 1.5], slash: [SwordSlash, 0.44, 1.65],
    fire: [FireImpact, 0.28, 5.5], lightning: [ZapHit, 0.44, 1.45],
    frost: [IceShatter, 0.39, 3], water: [Splash, 0.40, 2.25, water],
    arcane: [ManaBurst, 0.35, 2.2], holy: [Smite, 0.32, 3],
    shadow: [DarkExplosion, 0.28, 4], fel: [DarkExplosion, 0.28, 4, { palette: fel }],
    earth: [GroundSlam, 0.35, 2.7], nature: [Roots, 0.44, 2.4],
  },
  aoe: {
    physical: [GroundSlam, 0.49, 2.4], fire: [FireRing, 0.60, 3.4],
    lightning: [Thunderclap, 0.53, 1.05, {}, 1.03], frost: [FrostNova, 0.54, 2.8],
    water: [Splash, 0.58, 2.1, water], arcane: [ManaBurst, 0.56, 2],
    holy: [HealRing, 0.53, 2.4], shadow: [DarkExplosion, 0.53, 3.5],
    fel: [DarkExplosion, 0.53, 3.5, { palette: fel }], earth: [Quake, 0.54, 2.6],
    nature: [Roots, 0.62, 2.2],
  },
  heal: { holy: [Heal, 0.47, 2], water: [Geyser, 0.48, 4.6, { height: 49 }], nature: [Bloom, 0.51, 3] },
};

export function spellSchool(event) {
  const school = event.school || event.style || 'physical';
  if (school === 'bolt' || school === 'storm') return 'lightning';
  if (school === 'arrow') return 'physical';
  return school;
}

function defaultPixelEffect(event) {
  const school = spellSchool(event);
  if (event.kind === 'hit' || event.kind === 'aoe' || event.kind === 'heal') {
    const bank = effects[event.kind];
    return (Object.hasOwn(bank, school) && bank[school]) || (event.kind === 'heal' ? bank.holy : bank.physical);
  }
  if (event.kind === 'cast' && school === 'fire') return [SpellCharge, 0.41, 1.6, fireCharge, 0.52];
  if (event.kind === 'splash') return effects.hit.water;
  if (event.kind === 'petBite') return [ClawSwipe, 0.31, 2.8];
  if (event.kind === 'drop') return effects.hit.earth;
  if (event.kind === 'cap') return [HealRing, 0.50, 2.5, { palette: capture[event.side] || capture.p }];
  if (event.kind === 'rise') return [HealRing, 0.45, 2.8];
  if (event.kind === 'down') return [Poof, 0.39, 2.2];
}

function pixelOverride(override, base) {
  if (!Object.hasOwn(pixelEffects, override.effect)) return base;
  const effect = pixelEffects[override.effect];
  const sameEffect = base?.[0] === effect;
  const scale = override.scale ?? base?.[1] ?? 0.4;
  const speed = override.speed ?? base?.[2] ?? 2;
  const options = sameEffect ? base[3] : undefined;
  const life = sameEffect && override.speed === undefined ? base[4] : undefined;
  return [effect, scale, speed, override.palette ? { ...options, palette: override.palette } : options, life];
}

export function pixelEffectFor(event, settings) {
  if (event.kind === 'aoe' && event.fxScene && effectOverride(event, settings, 'scene') !== undefined) return;
  const override = effectOverride(event, settings);
  if (override === null) return;
  const fallback = defaultPixelEffect(event);
  const preset = effectOverride(event, skillEffectDefaults);
  const base = preset ? pixelOverride(preset, fallback) : fallback;
  return override === undefined ? base : pixelOverride(override, base);
}

export function sceneEffectFor(event, settings) {
  if (!event.fxScene) return;
  const override = effectOverride(event, settings, 'scene');
  if (override === null) return;
  if (override === undefined) return { effect: event.fxScene, original: true };
  const pixel = pixelOverride(override);
  return pixel ? { effect: override.effect, pixel } : override;
}

export const projectileColors = {
  physical: 0xd9c8a8, fire: 0xffa43a, lightning: 0xa6c3ff, frost: 0x71edff,
  water: 0x45a9fa, arcane: 0xdc91ff, holy: 0xffeb9e, shadow: 0xb869e3,
  fel: 0xb7f557, earth: 0xc69258, nature: 0x8de690,
};
