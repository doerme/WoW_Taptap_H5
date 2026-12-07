import { groundSamplesClear, groundSlope } from './ground-slope.js';

// 地形、建筑和寻路网格使用同一套原始布局坐标。
export const canyonBounds = { w: 1280, h: 1680 };
export const canyonYard = 3;
export const canyonLevels = { tunnel: 2, hut: 4, grave: 8, flag: 14, loft: 34 };
const { w: width, h: depth } = canyonBounds;
const middle = depth / 2;
const endWall = 84;
const { tunnel, hut, grave, flag, loft } = canyonLevels;

const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const smooth = value => value * value * (3 - 2 * value);
const blend = (value, from, to) => smooth(clamp((value - from) / (to - from), 0, 1));
const mix = (a, b, t) => a + (b - a) * t;
const within = (point, rect) => point.x >= rect.left && point.x <= rect.right
  && point.y >= rect.top && point.y <= rect.bottom;

export function segmentDistance(point, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(point.x - a.x - dx * t, point.y - a.y - dy * t);
}

function intersection(a, b, c, d) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const wx = d.x - c.x, wy = d.y - c.y;
  const denom = dx * wy - dy * wx;
  if (Math.abs(denom) < 1e-6) return null;
  const x = c.x - a.x, y = c.y - a.y;
  const t = (x * wy - y * wx) / denom;
  const along = (x * dy - y * dx) / denom;
  return t >= 0 && t <= 1 && along >= 0 && along <= 1 ? t : null;
}

function edge(a, b, height, base, thickness = 8) {
  const length = distance(a, b);
  const margin = thickness / 2 + 1;
  const bounds = { left: Math.min(a.x, b.x) - margin, right: Math.max(a.x, b.x) + margin,
    top: Math.min(a.y, b.y) - margin, bottom: Math.max(a.y, b.y) + margin };
  return { a, b, height, thickness, baseA: base, baseB: base, length, bounds,
    ux: (b.x - a.x) / length, uy: (b.y - a.y) / length };
}

function buildHeadquarters(side) {
  const direction = side === 'p' ? 1 : -1;
  const mirror = y => direction === 1 ? y : depth - y;
  const point = (x, y, level = '') => ({ x, y: mirror(y), floor: level ? side + level : null });
  const rect = (left, right, a, b) => ({ left, right, top: Math.min(mirror(a), mirror(b)),
    bottom: Math.max(mirror(a), mirror(b)) });
  const decks = [
    { ...rect(548, 736, 164, 316), height: tunnel * canyonYard, level: 1, floor: null, openings: [] },
    { ...rect(520, 764, 164, 316), height: flag * canyonYard, level: 2, floor: side + '2', openings: [] },
    { ...rect(560, 724, 164, 228), height: loft * canyonYard, level: 3, floor: side + '3', openings: [] },
  ];
  const { left: flagLeft, right: flagRight } = decks[1];
  const link = (a, b, width, options = {}) => ({ a: point(...a), b: point(...b), width, ...options });
  const branch = link([580, 286], [580, 202, 2], 34, { slope: true });
  const loftStair = link([700, 274, 2], [700, 184, 3], 25);
  const ramp = link([710, 316, 2], [710, 550], 80, { outer: true });
  const flankWidth = 42, flankX = flagLeft + flankWidth / 2 + 2;
  const flankRamp = link([flankX, 316, 2], [flankX, 483], flankWidth, { outer: true });
  const graveRamp = link([444, 324, 'g'], [444, 245], 44, { slope: true });
  const tunnelX = 640, tunnelWidth = 70;
  const tunnelLeft = tunnelX - tunnelWidth / 2, tunnelRight = tunnelX + tunnelWidth / 2;
  const rampLeft = ramp.a.x - ramp.width / 2 - 2, rampRight = ramp.a.x + ramp.width / 2 + 2;
  const flankRight = flankRamp.a.x + flankRamp.width / 2 + 2;
  for (const [transition, deck] of [[branch, decks[1]], [loftStair, decks[2]]]) {
    const { a, b, width } = transition;
    const opening = rect(b.x - width / 2 - 2, b.x + width / 2 + 2, mirror(b.y), mirror(a.y) + 5);
    opening.top = Math.max(deck.top, opening.top);
    opening.bottom = Math.min(deck.bottom, opening.bottom);
    deck.openings.push(opening);
  }
  const walls = [
    [[548, 164, 736, 164], [548, 164, 548, 316], [736, 164, 736, 316],
      [548, 316, tunnelLeft, 316], [tunnelRight, 316, 736, 316]],
    [[flagLeft, 164, flagRight, 164], [flagLeft, 164, flagLeft, 316], [flagRight, 164, flagRight, 316],
      [flankRight, 316, rampLeft, 316], [rampRight, 316, flagRight, 316]],
    [[560, 164, 724, 164], [560, 164, 560, 228], [724, 164, 724, 228],
      [560, 228, 610, 228], [648, 228, 685, 228], [715, 228, 724, 228]],
  ].flatMap((segments, i) => segments.map(([x1, y1, x2, y2]) => ({
    ...edge(point(x1, y1), point(x2, y2), [35, 16, 16][i], decks[i].height, i === 0 ? 8 : 5),
    level: i + 1, kind: i === 0 ? 'wall' : 'rail',
  })));
  const tunnelPoints = [point(tunnelX, 316), point(tunnelX, 505), point(tunnelX, 545)];
  for (const x of [tunnelLeft, tunnelRight]) {
    walls.push({ ...edge(point(x, 316), point(x, 505), 34, tunnel * canyonYard), level: 1, kind: 'tunnel' });
  }
  const branchApproach = point(branch.b.x + branch.width / 2 + 3, mirror(branch.b.y) - 12, 2);
  const tunnelRoute = [branchApproach, branch.b, branch.a, ...tunnelPoints,
    point(621, 601), point(608, 660), point(628, 713), point(662, 760), point(660, 797)];
  const ridge = [ramp.a, ramp.b, point(778, 579), point(853, 633), point(911, 678),
    point(924, 740), point(905, 795)];
  const flank = [point(607, 303, 2), flankRamp.a, flankRamp.b, point(507, 526), point(451, 559),
    point(405, 605), point(364, 664), point(354, 734), point(370, 789)];
  const hutBuff = (x, y, kind, name, pickupName, color) => ({
    ...point(x, y), kind, name, pickupName, color, height: hut * canyonYard,
    hut: rect(x - 34, x + 34, y - 26, y + 26),
  });

  const supplies = [
    { ...point(tunnelX, 408), kind: 'spd', name: '隧道加速', color: '#7cc7ff', height: tunnel * canyonYard },
    hutBuff(306, 534, 'heal', '恢复小屋', '恢复增益', '#7be07b'),
    hutBuff(970, 694, 'dmg', '狂暴小屋', '狂暴增益', '#ff9a5c'),
  ].map(buff => ({ ...buff, id: side + '-' + buff.kind, side }));
  const sideRoads = [
    [flank[5], point(369, 585), point(329, 585), point(306, 568), supplies[1]],
    [ridge[5], point(950, 758), point(970, 737), supplies[2]],
    [tunnelRoute.at(-3), point(701, 688), point(762, 663), point(818, 662), ridge[4]],
  ];
  const jumps = [
    link([629, 224, 3], [629, 251, 2], 26, { jump: true }),
    link([444, 404, 'g'], [444, 436], 48, { jump: true }),
  ];
  const building = ({ kind, name, x, y, w, d, pad, wallHeight, doorHalf }) => ({
    ...point(x, y), id: side + '-' + kind, kind, name, side, wallHeight, doorHalf, height: pad * canyonYard,
    footprint: rect(x - w / 2, x + w / 2, y - d / 2, y + d / 2), entry: point(x, y + d / 2 + 13),
  });
  const outbuildings = (side === 'p' ? [
    { kind: 'watchhouse', name: '西侧岗屋', x: 332, y: 286, w: 64, d: 48, pad: 4, wallHeight: 31, doorHalf: 15 },
    { kind: 'armory', name: '东侧军械库', x: 858, y: 343, w: 82, d: 52, pad: 6, wallHeight: 34, doorHalf: 19 },
  ] : [
    { kind: 'storehouse', name: '木料仓', x: 378, y: 451, w: 66, d: 52, pad: 3, wallHeight: 28, doorHalf: 18 },
    { kind: 'sawmill', name: '锯木棚', x: 832, y: 463, w: 82, d: 70, pad: 5, wallHeight: 33, doorHalf: 26 },
  ]).map(building);
  const [west, east] = outbuildings;
  const landing = jumps[1].b;
  const yardRoads = side === 'p' ? [
    [flank[3], point(464, 498), point(445, 471), landing],
    [landing, point(389, 436), point(338, 409), point(327, 364), west.entry, west],
    [graveRamp.b, point(410, 252), point(379, 285), point(379, 314), west.entry],
    [ramp.b, point(772, 522), point(833, 493), point(873, 448), point(881, 414), east.entry, east],
  ] : [
    [flank[3], point(470, 534), point(427, 525), point(395, 508), west.entry, west],
    [landing, point(453, 473), point(470, 504), flank[3]],
    [graveRamp.b, point(467, 279), point(535, 306), point(531, 417), flank[3]],
  ];
  yardRoads.push([tunnelPoints[2], point(663, 557), point(685, 554), ramp.b]);
  const gradedRoad = side === 'e' ? {
    path: [ramp.b, point(773, 569), point(834, 583), point(895, 558), point(929, 519),
      point(916, 482), point(894, 486), point(865, 519), east.entry, east],
    elevations: [4, 3, 2.6, 4, 7, 8.5, 7.5, 5.7, 5, 5],
  } : null;
  if (gradedRoad) yardRoads.push(gradedRoad.path);

  return {
    side, direction, decks, walls,
    links: [branch, loftStair, ramp, graveRamp, flankRamp],
    jumps,
    tunnel: { points: tunnelPoints, path: tunnelRoute, branch, width: tunnelWidth },
    ridge, flank, sideRoads, yardRoads, gradedRoad, outbuildings,
    flag: { ...point(642, 244, 2), r: 38 },
    start: { ...point(641, 270), spread: 12 },
    grave: { ...point(444, 369, 'g'), spread: 16, serviceId: 'canyon-grave-' + side },
    graveDeck: { ...rect(354, 519, 324, 406), height: grave * canyonYard, floor: side + 'g' },
    altar: point(384, 359, 'g'),
    holding: point(623, 289, 2),
    guard: point(671, 277, 2),
    lookouts: [point(630, 207, 3), point(582, 204, 3)],
    corners: [point(595, 295), point(640, 298), point(683, 303),
      point(601, 299, 2), point(674, 192, 2),
      point(719, 182, 3), point(677, 181, 3),
      point(598, 525), point(682, 525), point(531, 434), point(765, 418),
      point(337, 313), point(337, 417), point(533, 313), point(533, 417)],
    buffs: supplies,
  };
}

export const headquarters = { p: buildHeadquarters('p'), e: buildHeadquarters('e') };
const camps = Object.values(headquarters);
export const canyonBuffs = camps.flatMap(camp => camp.buffs);
export const canyonOutbuildings = camps.flatMap(camp => camp.outbuildings);
const north = headquarters.p, south = headquarters.e;
export const midfield = [{ x: 640, y: middle }, { x: 889, y: middle }, { x: 393, y: middle }];
export const routes = [
  [north.tunnel.path, south.tunnel.path],
  [north.ridge, south.ridge],
  [north.flank, south.flank],
].map(([from, to], lane) => [north.flag, ...from, midfield[lane], ...to.slice().reverse(), south.flag]);

const surfacePaths = [
  ...routes.map((path, lane) => ({ path, width: [35, 25, 26][lane] })),
  ...camps.flatMap(camp => camp.sideRoads.map(path => ({ path, width: 18 }))),
  ...camps.flatMap(camp => camp.yardRoads.map(path => ({ path, width: 21 }))),
];
const roadSegments = surfacePaths.flatMap(({ path, width }) => path.slice(1).flatMap((b, i) => {
  const a = path[i];
  return a.floor || b.floor ? [] : [{
    a, b, width,
    left: Math.min(a.x, b.x) - width, right: Math.max(a.x, b.x) + width,
    top: Math.min(a.y, b.y) - width, bottom: Math.max(a.y, b.y) + width,
  }];
}));

export function roadStrengthAt(x, y, shoulder = 0) {
  const point = { x, y };
  let strength = 0;
  for (const road of roadSegments) {
    if (x < road.left - shoulder || x > road.right + shoulder
        || y < road.top - shoulder || y > road.bottom + shoulder) continue;
    strength = Math.max(strength, 1 - segmentDistance(point, road.a, road.b) / (road.width + shoulder));
  }
  return strength;
}

const { path: gradePath, elevations: gradeHeights } = south.gradedRoad;
const gradeShoulder = 49;
const gradeBounds = {
  left: Math.min(...gradePath.map(p => p.x)) - gradeShoulder,
  right: Math.max(...gradePath.map(p => p.x)) + gradeShoulder,
  top: Math.min(...gradePath.map(p => p.y)) - gradeShoulder,
  bottom: Math.max(...gradePath.map(p => p.y)) + gradeShoulder,
};
const gradeSegments = gradePath.slice(1).map((b, i) => ({
  a: gradePath[i], b, from: gradeHeights[i], to: gradeHeights[i + 1],
}));

function gradeRoadbed(x, y, ground, rampFoot) {
  if (x < gradeBounds.left || x > gradeBounds.right || y < gradeBounds.top || y > gradeBounds.bottom) return ground;
  let nearest = gradeShoulder, elevation = ground;
  for (const { a, b, from, to } of gradeSegments) {
    if (x < Math.min(a.x, b.x) - nearest || x > Math.max(a.x, b.x) + nearest
        || y < Math.min(a.y, b.y) - nearest || y > Math.max(a.y, b.y) + nearest) continue;
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
    const offset = Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
    if (offset >= nearest) continue;
    nearest = offset;
    elevation = mix(from, to, t);
  }
  return mix(ground, Math.max(rampFoot, elevation), 1 - blend(nearest, 12, gradeShoulder));
}

export const canyonHollows = [
  { x: 526, y: 702, rx: 49, ry: 62, height: -4 },
  { x: 765, y: 759, rx: 55, ry: 57, height: -6 },
];
export const canyonCover = [
  { x: 284, y: 565, rx: 30, ry: 24, height: 2, kind: 'stump' },
  { x: 371, y: 577, rx: 28, ry: 26, height: 3, kind: 'rock' },
  { x: 274, y: 667, rx: 44, ry: 52, height: 2, kind: 'tree' },
  { x: 456, y: 535, rx: 42, ry: 35, height: 2, kind: 'tree' },
  { x: 491, y: 764, rx: 26, ry: 28, height: 2, kind: 'rock' },
  { x: 893, y: 696, rx: 24, ry: 28, height: 1, kind: 'stump' },
  { x: 998, y: 753, rx: 27, ry: 24, height: 3, kind: 'rock' },
  { x: 841, y: 725, rx: 37, ry: 26, height: 2, kind: 'tree' },
  { x: 389, y: 446, rx: 26, ry: 20, height: 1, kind: 'tree' },
  { x: 503, y: 446, rx: 31, ry: 24, height: 2, kind: 'stump' },
];

const foothills = [
  { x: 238, y: 356, rx: 114, ry: 129, height: 8 },
  { x: 249, y: 730, rx: 102, ry: 134, height: 8 },
  { x: 1034, y: 361, rx: 165, ry: 133, height: 11 },
  { x: 1118, y: 765, rx: 146, ry: 119, height: 9 },
  { x: 546, y: 581, rx: 80, ry: 62, height: 7 },
  { x: 804, y: 583, rx: 78, ry: 81, height: 8 },
  { x: 450, y: 731, rx: 69, ry: 81, height: 6 },
  { x: 836, y: 763, rx: 63, ry: 67, height: 6 },
];

function rectDistance(x, y, rect) {
  return Math.hypot(Math.max(rect.left - x, x - rect.right, 0), Math.max(rect.top - y, y - rect.bottom, 0));
}

function ovalProfile(x, y, feature) {
  const r = Math.hypot((x - feature.x) / feature.rx, (y - feature.y) / feature.ry);
  return 1 - blend(r, 0.12, 1);
}

export function canyonRim(y) {
  const z = Math.min(y, depth - y);
  return {
    west: 151 + 22 * Math.cos(z / 112) + 9 * Math.sin(z / 48),
    east: width - 154 - 19 * Math.cos(z / 123) - 11 * Math.sin(z / 64),
  };
}

// Positive outside the walkable valley. All three routes stay below the rock faces.
export function canyonEdgeOffset(x, y) {
  const { west, east } = canyonRim(y);
  return Math.max(west - x, x - east, endWall - Math.min(y, depth - y));
}

export function dryGroundAt(x, y) {
  return blend(y + 32 * Math.sin(x * 0.017) + 19 * Math.cos(x * 0.031), 702, 974);
}

function cliffHeight(x, y, edge) {
  const shoulder = 11 * blend(edge, -115, 0);
  if (edge <= 0) return shoulder;

  const folds = 17 * Math.sin(y * 0.022 + x * 0.014) + 10 * Math.cos(y * 0.051 - x * 0.035);
  const slate = 36 * blend(edge + folds, 7, 66) + 29 * blend(edge - folds, 58, 132);
  const shelves = 24 * blend(edge + folds, 5, 38) + 17 * blend(edge + folds * 0.5, 44, 84)
    + 22 * blend(edge - folds, 92, 155);
  const ribs = (7 + 8 * Math.sin(x * 0.035 + y * 0.025)) * blend(edge, 25, 92);
  const endRidge = 0.55 + 0.45 * blend(Math.abs(x - width / 2), 122, 410);
  return shoulder + (mix(slate, shelves, dryGroundAt(x, y)) + ribs) * endRidge * blend(edge, 0, 25) + edge * 0.035;
}

export function groundAt(x, y) {
  const z = Math.min(y, depth - y);
  const mountain = cliffHeight(x, y, canyonEdgeOffset(x, y));
  const camp = headquarters.p;
  const [tunnelDoor, tunnelExit, tunnelEnd] = camp.tunnel.points;
  const tunnelHalf = camp.tunnel.width / 2;
  const tunnelFloor = (1 - blend(Math.abs(x - tunnelDoor.x), tunnelHalf + 4, tunnelHalf + 22))
    * (1 - blend(z, tunnelExit.y, tunnelEnd.y)) * blend(z, camp.decks[0].top - 27, camp.decks[0].top) * tunnel;
  const hallFloor = (1 - blend(rectDistance(x, z, camp.decks[0]), 0, 25)) * tunnel;
  const ridgeFoot = camp.ridge[1];
  const shoulder = (1 - blend(Math.hypot(x - ridgeFoot.x, z - ridgeFoot.y), 42, 69)) * hut;
  let hillHeight = 0;
  for (const hill of foothills) {
    if (Math.abs(x - hill.x) < hill.rx && Math.abs(z - hill.y) < hill.ry) {
      hillHeight = Math.max(hillHeight, hill.height * ovalProfile(x, z, hill));
    }
  }
  if (hillHeight) hillHeight *= 1 - 0.64 * blend(roadStrengthAt(x, y, 15), 0.25, 0.88);
  let height = Math.max(mountain, tunnelFloor, hallFloor, shoulder, hillHeight);
  for (const feature of canyonCover) height = Math.max(height, feature.height * ovalProfile(x, z, feature));
  for (const buff of camp.buffs) {
    if (buff.hut) height = Math.max(height, hut * (1 - blend(rectDistance(x, z, buff.hut), 0, 34)));
  }
  for (const hollow of canyonHollows) height += hollow.height * ovalProfile(x, z, hollow);
  height = gradeRoadbed(x, y, height, shoulder);
  for (const { footprint, height: floor } of headquarters[y < middle ? 'p' : 'e'].outbuildings) {
    const offset = rectDistance(x, y, footprint);
    if (offset < 38) height = mix(height, floor / canyonYard, 1 - blend(offset, 0, 38));
  }
  return height * canyonYard;
}

const floorOf = point => point?.floor || null;
function floorRect(floor) {
  const camp = floor && headquarters[floor[0]];
  return floor?.[1] === 'g' ? camp?.graveDeck : camp?.decks[Number(floor?.[1]) - 1];
}
const staticElevation = point => floorRect(floorOf(point))?.height ?? groundAt(point.x, point.y);

export function elevationAt(x, y, entity) {
  if (!entity?.ramp) return staticElevation({ x, y, floor: floorOf(entity) });
  const { a, b, jump } = entity.ramp;
  const dx = b.x - a.x, dy = b.y - a.y;
  const progress = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
  return mix(staticElevation(a), staticElevation(b), jump ? progress ** 2 : progress)
    + (jump ? 5 * 4 * progress * (1 - progress) : 0);
}

function outside(a, b, rect) {
  return Math.min(a.x, b.x) > rect.right || Math.max(a.x, b.x) < rect.left
    || Math.min(a.y, b.y) > rect.bottom || Math.max(a.y, b.y) < rect.top;
}

function crossesInterior(a, b, bounds) {
  // Endpoints on a floor opening's rim can stand there to enter a transition.
  const rect = { left: bounds.left + 0.01, right: bounds.right - 0.01,
    top: bounds.top + 0.01, bottom: bounds.bottom - 0.01 };
  if (outside(a, b, rect)) return false;
  if (within(a, rect) || within(b, rect)) return true;
  const corners = [{ x: rect.left, y: rect.top }, { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom }, { x: rect.left, y: rect.bottom }];
  return corners.some((point, i) => intersection(a, b, point, corners[(i + 1) % 4]) != null);
}

function crossesWall(a, b, wall) {
  const half = wall.thickness / 2 + 1;
  if (outside(a, b, wall.bounds)) return false;
  const local = point => {
    const x = point.x - wall.a.x, y = point.y - wall.a.y;
    return { x: x * wall.ux + y * wall.uy, y: y * wall.ux - x * wall.uy };
  };
  return crossesInterior(local(a), local(b), { left: -half, right: wall.length + half, top: -half, bottom: half });
}

function roomWalls(site, footprint, doorHalf, height) {
  const { left, right, top, bottom } = footprint;
  const front = site.side === 'p' ? bottom : top, back = site.side === 'p' ? top : bottom;
  const point = (x, y) => ({ x, y });
  return [[left, back, right, back], [left, back, left, front], [right, back, right, front],
    [left, front, site.x - doorHalf, front], [site.x + doorHalf, front, right, front]]
    .map(([x1, y1, x2, y2]) => edge(point(x1, y1), point(x2, y2), height, site.height, 5));
}

export const hutWalls = buff => roomWalls(buff, buff.hut, 16, 26);
export const outbuildingWalls = site => roomWalls(site, site.footprint, site.doorHalf, site.wallHeight);

const graveDecks = camps.map(camp => camp.graveDeck);
const coveredRooms = [...canyonBuffs.flatMap(buff => buff.hut ? [buff.hut] : []),
  ...canyonOutbuildings.map(site => site.footprint)];
const groundWalls = [...camps.flatMap(camp => camp.walls.filter(wall => wall.level === 1)),
  ...canyonBuffs.filter(buff => buff.hut).flatMap(hutWalls), ...canyonOutbuildings.flatMap(outbuildingWalls)];
const sightWalls = [...groundWalls, ...camps.flatMap(camp => camp.walls.filter(wall => wall.level > 1))];
const upperWalls = Object.fromEntries(camps.flatMap(camp => camp.decks.slice(1).map(deck =>
  [deck.floor, camp.walls.filter(wall => wall.level === deck.level)])));
const steepGround = groundSlope(width, depth, groundAt, () => false);
const clearGround = (x, y) => canyonEdgeOffset(x, y) <= 0 && !steepGround(x, y);

export function canWalk(a, b) {
  if (floorOf(a) !== floorOf(b)) return false;
  const rect = floorRect(floorOf(a));
  if (rect) return within(a, rect) && within(b, rect)
    && !rect.openings?.some(hole => crossesInterior(a, b, hole))
    && !upperWalls[a.floor]?.some(wall => crossesWall(a, b, wall));
  return !graveDecks.some(grave => crossesInterior(a, b, grave))
    && !groundWalls.some(wall => crossesWall(a, b, wall))
    && groundSamplesClear(a, b, clearGround);
}

export function canMountAt(unit) {
  if (unit.ramp) return Boolean(unit.ramp.outer);
  if (unit.floor) {
    const camp = headquarters[unit.floor[0]];
    return unit.floor === camp?.decks[1].floor && unit.x >= 683 && (unit.y - camp.flag.y) * camp.direction >= 45;
  }
  return !camps.some(camp => within(unit, camp.decks[0]) || (
    Math.abs(unit.x - 640) <= camp.tunnel.width / 2
    && (unit.y - camp.tunnel.points[0].y) * camp.direction >= 0
    && (unit.y - camp.tunnel.points[1].y) * camp.direction <= 0))
    && !coveredRooms.some(room => within(unit, room));
}

export function sight(x, y, height, tx, ty, targetHeight) {
  const a = { x, y }, b = { x: tx, y: ty };
  for (const wall of sightWalls) {
    if (outside(a, b, wall.bounds)) continue;
    const t = intersection(a, b, wall.a, wall.b);
    if (t !== null && mix(height, targetHeight, t) >= wall.baseA - 3
      && mix(height, targetHeight, t) < wall.baseA + wall.height) return false;
  }
  const steps = Math.ceil(distance(a, b) / 10);
  for (let i = 1; i < steps; i++) {
    const t = i / steps, px = mix(x, tx, t), py = mix(y, ty, t), ray = mix(height, targetHeight, t);
    if (groundAt(px, py) > ray || graveDecks.some(deck => ray < deck.height && within({ x: px, y: py }, deck))) {
      return false;
    }
  }
  return true;
}

export function onSameFloor(a, b) {
  return a.ramp || b.ramp ? a.ramp === b.ramp : floorOf(a) === floorOf(b);
}

const links = camps.flatMap(camp => [...camp.links, ...camp.jumps]);

export function findLink(a, b) {
  return links.find(link => (link.a === a && link.b === b) || (!link.jump && link.a === b && link.b === a));
}

const nearby = camps.flatMap(camp => [
  camp.flag, camp.start, ...camp.tunnel.path, ...camp.flank, ...camp.ridge, ...camp.corners,
  camp.grave, camp.guard, camp.holding, ...camp.lookouts,
  ...camp.sideRoads.flat(), ...camp.yardRoads.flat(), camp.buffs[0],
  ...[...camp.links, ...camp.jumps].flatMap(link => [link.a, link.b]),
  ...camp.decks.flatMap(deck => deck.openings.flatMap(hole =>
    [hole.left - 2, hole.right + 2].flatMap(x => [hole.top - 2, hole.bottom + 2]
      .map(y => ({ x, y, floor: deck.floor })).filter(point => within(point, deck))))),
]);
const vertices = [...new Set([...nearby, ...midfield])];
const edges = vertices.map((a, i) => vertices.flatMap((b, j) => {
  if (i === j) return [];
  const link = findLink(a, b);
  if (!link && !canWalk(a, b)) return [];
  return [{ j, cost: distance(a, b) + (link && !link.jump ? 20 : 0) }];
}));

export function routeBetween(origin, goal) {
  if (canWalk(origin, goal)) return [goal];
  const costs = vertices.map(point => canWalk(origin, point) ? distance(origin, point) : Infinity);
  const prev = vertices.map(() => -1);
  const closed = new Set();
  let best = -1, bestCost = Infinity;
  for (let count = 0; count < vertices.length; count++) {
    let next = -1, low = bestCost;
    for (let i = 0; i < costs.length; i++) {
      if (!closed.has(i) && costs[i] < low) { next = i; low = costs[i]; }
    }
    if (next < 0) break;
    closed.add(next);
    if (canWalk(vertices[next], goal) && low + distance(vertices[next], goal) < bestCost) {
      best = next;
      bestCost = low + distance(vertices[next], goal);
    }
    for (const edge of edges[next]) {
      if (low + edge.cost >= costs[edge.j]) continue;
      costs[edge.j] = low + edge.cost;
      prev[edge.j] = next;
    }
  }
  if (best < 0) return [];
  const path = [goal];
  for (let i = best; i >= 0; i = prev[i]) path.push(vertices[i]);
  return path.reverse();
}
