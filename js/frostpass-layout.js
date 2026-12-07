import { groundSamplesClear, groundSlope } from './ground-slope.js';

export const frostpassBounds = { w: 2080, h: 3720 };
export const playableBounds = { minX: 84, maxX: 1660, minY: 60, maxY: 3555 };
export const frostpassExpansion = 2;
export const frostpassScale = Math.sqrt(17 / 7) * 1.12 * frostpassExpansion;

const { w, h } = frostpassBounds;
// Reference elevations use the simulation's three world units per yard, with a common datum.
const datumYards = 20;
const worldUnitsPerYard = 3;
const heightForYards = yards => Math.round((yards - datumYards) * worldUnitsPerYard / frostpassScale);
export const yardsForHeight = height => datumYards + height * frostpassScale / worldUnitsPerYard;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const point = (x, y) => ({ x, y });
const unitFraction = value => Math.max(0, Math.min(1, value));
const smooth = value => {
  const t = unitFraction(value);
  return t * t * (3 - 2 * t);
};
const grades = new Map();
function atGrade(location, elevation) {
  grades.set(location, elevation);
  return location;
}

const waypoint = (x, y, elevation) => atGrade(point(x, y), elevation);

function makeBridge(id, name, a, b, width, focusRange) {
  const span = distance(a, b);
  return {
    id, name, a, b, span, width, focusRange, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
    axis: point((b.x - a.x) / span, (b.y - a.y) / span), bounds: rectangle(a.x, a.y, b.x, b.y),
  };
}

export const northBridge = makeBridge('pine-bridge', '松脊大桥', waypoint(667, 396, 164), waypoint(910, 451, 135), 52, 1.6);
export const snowlineBridge = makeBridge('snowline-bridge', '雪线木桥', waypoint(888, 2807, 206), waypoint(998, 2816, 210), 24, 1.3);
const bridges = [northBridge, snowlineBridge];
const { a: bridgeStart, b: bridgeEnd } = northBridge;

function bridgeAlong({ a, axis, span }, x, y) {
  return ((x - a.x) * axis.x + (y - a.y) * axis.y) / span;
}

function bridgeAcross({ a, axis }, x, y) {
  return (y - a.y) * axis.x - (x - a.x) * axis.y;
}

export function bridgePoint({ a, axis, span }, fraction, offset = 0) {
  return point(a.x + fraction * span * axis.x - offset * axis.y,
    a.y + fraction * span * axis.y + offset * axis.x);
}

export const northBridgePoint = (fraction, offset) => bridgePoint(northBridge, fraction, offset);

function onBridge(bridge, x, y) {
  const { minX, maxX, minY, maxY } = bridge.bounds;
  const edge = bridge.width / 2;
  if (y < minY - edge || y > maxY + edge || x < minX - edge || x > maxX + edge) return false;
  const along = bridgeAlong(bridge, x, y);
  return along >= -1e-6 && along <= 1 + 1e-6 && Math.abs(bridgeAcross(bridge, x, y)) <= edge;
}

export const onNorthBridge = (x, y) => onBridge(northBridge, x, y);

function bridgeAt(x, y) {
  if (onNorthBridge(x, y)) return northBridge;
  return onBridge(snowlineBridge, x, y) ? snowlineBridge : null;
}

export function bridgeDeckAt(x, y, bridge = northBridge) {
  const start = grades.get(bridge.a);
  return start + (grades.get(bridge.b) - start) * unitFraction(bridgeAlong(bridge, x, y));
}

// y, center x, mean half-width, floor, and the extra width toward the west bank.
const valleySections = [
  [0, 733, 306, 155, 42], [210, 724, 362, 159, 54], [385, 808, 357, 145, 32],
  [525, 920, 315, 124, 38], [645, 982, 226, 92, 17], [765, 950, 173, 54, 7],
  [899, 872, 169, 39, -12], [1005, 936, 222, 33, 10], [1125, 934, 302, 25, 48],
  [1275, 876, 419, 18, 64], [1440, 839, 428, 19, 96], [1565, 869, 340, 27, 76],
  [1670, 938, 217, 35, 34], [1790, 954, 149, 36, -10], [1870, 942, 167, 34, -28],
  [1970, 983, 245, 29, -89], [2075, 1030, 289, 27, -78], [2180, 1003, 269, 42, -81],
  [2255, 927, 230, 65, -59], [2355, 832, 222, 118, 5], [2452, 790, 235, 169, 35],
  [2530, 782, 202, 200, 27], [2670, 794, 171, 207, -17], [2780, 866, 169, 202, -18],
  [2890, 928, 207, 209, -29], [2985, 1000, 251, 214, -44], [3080, 1080, 306, 194, -27],
  [3210, 1118, 361, 168, -37], [3340, 1072, 350, 171, 28], [3465, 1077, 282, 191, 31],
  [3555, 1138, 205, 207, 2], [3720, 1160, 120, 254, 0],
];

function profileAt(sections, y, column) {
  if (y <= sections[0][0]) return sections[0][column];
  for (let i = 1; i < sections.length; i++) {
    const end = sections[i];
    if (y > end[0]) continue;
    const start = sections[i - 1];
    const t = smooth((y - start[0]) / (end[0] - start[0]));
    return start[column] + (end[column] - start[column]) * t;
  }
  return sections.at(-1)[column];
}

export const valleyCenterAt = y => profileAt(valleySections, y, 1);
export const valleyHalfWidthAt = y => profileAt(valleySections, y, 2);
export const valleySideWidthAt = (y, side) => valleyHalfWidthAt(y) - side * profileAt(valleySections, y, 4);
const valleyFloorAt = y => profileAt(valleySections, y, 3);

const pineGorge = atGrade({ id: 'pine-gorge', name: '松脊关道', x: 1007, y: 642 }, 88);
export const passes = [
  atGrade({ id: 'west-ridge', name: '鸦梁山道', x: 533, y: 1190 }, 74),
  atGrade({ id: 'east-ledge', name: '霜壁栈道', x: 1316, y: 1319 }, 70),
  pineGorge,
];
export const ledgeBoardwalk = [
  waypoint(1277, 1198, 55), waypoint(1312, 1265, 66), passes[1],
  waypoint(1300, 1380, 64), waypoint(1256, 1439, 57),
];

function rectangle(x1, y1, x2, y2) {
  return { minX: Math.min(x1, x2), minY: Math.min(y1, y2), maxX: Math.max(x1, x2), maxY: Math.max(y1, y2) };
}

export function beveledFootprint({ minX, minY, maxX, maxY }, bevel) {
  return [
    point(minX + bevel, minY), point(maxX - bevel, minY),
    point(maxX, minY + bevel), point(maxX, maxY - bevel),
    point(maxX - bevel, maxY), point(minX + bevel, maxY),
    point(minX, maxY - bevel), point(minX, minY + bevel),
  ];
}

function wallSegment(a, b, height, thickness, gateSide) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const wall = { a, b, height, thickness, gateSide, bounds: rectangle(a.x, a.y, b.x, b.y) };
  if (dx && dy) {
    const length = Math.hypot(dx, dy);
    wall.diagonal = { ux: dx / length, uy: dy / length, bounds: rectangle(0, 0, length, 0) };
  }
  return wall;
}

function perimeter(bounds, height, thickness, doorFace, bevel = 0) {
  const { minX, minY, maxX, maxY } = bounds;
  const walls = [];
  function edge(vertical, fixed, start, end) {
    const at = value => vertical ? point(fixed, value) : point(value, fixed);
    const doors = doorFace?.vertical === vertical && doorFace?.fixed === fixed ? doorFace.doors : [];
    for (const { center, width, gateSide } of doors) {
      const left = center - width / 2, right = center + width / 2;
      walls.push(wallSegment(at(start), at(left), height, thickness));
      if (gateSide) walls.push(wallSegment(at(left), at(right), 26, thickness, gateSide));
      start = right;
    }
    walls.push(wallSegment(at(start), at(end), height, thickness));
  }
  edge(true, minX, minY + bevel, maxY - bevel);
  edge(true, maxX, minY + bevel, maxY - bevel);
  edge(false, minY, minX + bevel, maxX - bevel);
  edge(false, maxY, minX + bevel, maxX - bevel);
  if (bevel) {
    const corners = beveledFootprint(bounds, bevel);
    for (let i = 1; i < corners.length; i += 2) {
      walls.push(wallSegment(corners[i], corners[(i + 1) % corners.length], height, thickness));
    }
  }
  return walls;
}

function makeFort(side, name, x, y, direction, { width, depth, base, spawn, rally, supply }) {
  const alongScale = width / 200;
  const acrossScale = depth / 196;
  const at = (along, across = 0) => point(x + along * alongScale * direction, y + across * acrossScale);
  const footprint = (left, top, right, bottom) => {
    const a = at(left, top), b = at(right, bottom);
    return rectangle(a.x, a.y, b.x, b.y);
  };
  const id = side + '-fort';
  const bounds = rectangle(x - width / 2, y - depth / 2, x + width / 2, y + depth / 2);
  const gate = { ...at(100), width: 68 * acrossScale };
  const hall = footprint(-88, -70, -20, 70);
  const gallery = footprint(-20, -65, 16, 65);
  const masonry = side === 'p';
  const bevel = masonry ? 0 : depth * 0.15;
  const hallHeight = masonry ? 44 : 54;
  const galleryHeight = masonry ? 28 : 33;
  const galleryPosts = [-57, -13, 13, 57].map(across => at(13, across));
  const doors = [-36, 36].map(across => ({ center: at(-20, across).y, width: 32 * acrossScale }));
  const corners = masonry ? [
    [80, -72, 35, 33, 51], [80, 72, 35, 33, 51], [-80, -85, 31, 23, 43], [-80, 85, 31, 23, 43],
  ] : [
    [78, -69, 39, 34, 61], [79, 70, 42, 37, 73], [-80, -86, 34, 24, 49], [-76, 85, 33, 25, 55],
  ];
  const bastions = corners.map(([along, across, span, length, height]) => {
    const center = at(along, across);
    const width = span * alongScale, depth = length * acrossScale;
    const bounds = rectangle(center.x - width / 2, center.y - depth / 2, center.x + width / 2, center.y + depth / 2);
    const bevel = depth * 0.24;
    return { ...center, width, depth, height, walls: perimeter(bounds, height, 1, null, bevel) };
  });
  return {
    id, side, name, x, y, direction, width, depth, base, bounds, bevel, gate, hall, gallery, hallHeight, galleryHeight,
    bastions, galleryPosts,
    walls: perimeter(bounds, masonry ? 32 : 35, 8, {
      vertical: true, fixed: gate.x, doors: [{ center: y, width: gate.width, gateSide: side }],
    }, bevel),
    hallWalls: perimeter(hall, hallHeight, 6, { vertical: true, fixed: at(-20).x, doors }),
    galleryWall: wallSegment(at(12, -17), at(12, 17), 16, 6),
    approach: at(120), yard: at(57),
    entries: [-36, 36].map(across => [at(29, across), at(-6, across), at(-34, across)]),
    commander: { ...at(-65), building: id },
    spawn: { ...point(...spawn), spread: 15 },
    rally: point(...rally),
    supply: { ...point(...supply), id: side + '-supply', name: name + '补给营', radius: 38 },
    guardPosts: [
      { ...at(82, -32), id: side + '-gate-guard', name: '隘门卫长', range: 87 },
      { ...at(-28, 36), id: side + '-hall-guard', name: '军帐副卫', range: 108, hall: true },
    ],
  };
}

export const forts = {
  p: makeFort('p', '松脊堡', 475, 245, 1, {
    width: 240, depth: 208, base: heightForYards(220), spawn: [666, 290], rally: [635, 245], supply: [691, 230],
  }),
  e: makeFort('e', '霜砾堡', 558, 2928, 1, {
    width: 336, depth: 288, base: heightForYards(260), spawn: [916, 2459], rally: [776, 2928], supply: [949, 2509],
  }),
};

const towerDimensions = {
  p: {
    front: { width: 90, depth: 82, rise: 42, upperHeight: 30, roofRise: 0 },
    rear: { width: 76, depth: 68, rise: 32, upperHeight: 20, roofRise: 0 },
  },
  e: {
    front: { width: 82, depth: 78, rise: 44, upperHeight: 32, roofRise: 34 },
    rear: { width: 62, depth: 58, rise: 31, upperHeight: 23, roofRise: 24 },
  },
};

function makeTower(id, name, side, x, y, {
  base, crownYards, supplyTower = false, bypassSide = 1, front = side === 'p' ? -1 : 1,
  stairLandingDepth = 0,
}) {
  const { width, depth, rise, upperHeight, roofRise } = towerDimensions[side][supplyTower ? 'rear' : 'front'];
  const scaleX = width / 80, scaleY = depth / 76;
  const at = (dx, dy) => point(x + dx * scaleX, y + dy * scaleY);
  const footprint = (left, top, right, bottom) => {
    const a = at(left, top), b = at(right, bottom);
    return rectangle(a.x, a.y, b.x, b.y);
  };
  const bounds = rectangle(x - width / 2, y - depth / 2, x + width / 2, y + depth / 2);
  const platform = footprint(-37, -35, 37, 35);
  const opening = footprint(-37, -22, -15, 25);
  const bevel = (side === 'p' ? 16 : 13) * scaleX;
  const platformBevel = bevel - 3 * scaleX;
  const crown = rise + upperHeight + (side === 'p' ? 15 : roofRise + 5);
  if (crownYards !== undefined) base = heightForYards(crownYards) - crown;
  const door = { x, y: y + front * depth / 2, width: 40 * scaleX, front };
  const lowerLanding = 27 + stairLandingDepth;
  const upperLanding = -24 - stairLandingDepth;
  return {
    id, name, side, x, y, base, bounds, door, platform, opening, bevel, platformBevel, rise, roofRise,
    crownElevation: base + crown, supplyTower,
    walls: perimeter(bounds, rise, 5, {
      vertical: false, fixed: door.y, doors: [{ center: x, width: door.width }],
    }, bevel),
    upperWalls: perimeter(bounds, upperHeight, 5, null, bevel),
    stair: {
      id, a: at(-26, lowerLanding), b: { ...at(-26, upperLanding), floor: id },
      slopeStart: at(-26, 27), slopeEnd: at(-26, -24), width: 20 * scaleX,
    },
    stairApproach: at(4, Math.max(29, lowerLanding)),
    landing: { ...at(2, upperLanding), floor: id },
    approach: at(0, front * 58),
    entry: at(0, front * 25),
    bypass: [at(bypassSide * 54, -54), at(bypassSide * 54, 54)],
    sentry: { ...at(24, 12), floor: id, range: 52 },
    flag: { id, name, kind: 'tower', owner: side, ...at(14, 0), radius: 22, floor: id, building: id, supplyTower },
  };
}

export const towerBuildings = Object.fromEntries([
  makeTower('pine-beacon', '风钩哨塔', 'p', 1123, 771, { base: 77, bypassSide: -1 }),
  makeTower('slate-beacon', '折岩哨塔', 'e', 653, 1704, { base: 72, stairLandingDepth: 4 }),
  makeTower('snow-beacon', '雪垛哨塔', 'p', 695, 942, { crownYards: 180 }),
  makeTower('rime-beacon', '雾凇哨塔', 'e', 1166, 1591, { base: 60, bypassSide: -1 }),
  makeTower('drift-guard', '雪门堡垒', 'p', 488, 438, { base: 160, supplyTower: true, front: 1 }),
  makeTower('flint-guard', '火石哨塔', 'e', 679, 2280, { base: 101, supplyTower: true }),
  makeTower('cairn-guard', '石垒堡垒', 'p', 789, 234, { base: 164, supplyTower: true, bypassSide: -1 }),
  makeTower('ember-guard', '余烬哨塔', 'e', 968, 2597, { base: 201, supplyTower: true, bypassSide: -1 }),
].map(tower => [tower.id, tower]));

function objective(id, name, kind, owner, x, y, radius, elevation, options) {
  return atGrade({ id, name, kind, owner, x, y, radius, ...options }, elevation);
}

export const northBunkers = Object.values(towerBuildings).filter(tower => tower.side === 'p' && tower.supplyTower);

export const objectives = [
  ...Object.values(towerBuildings).map(tower => tower.flag),
  objective('pine-camp', '松根营地', 'graveyard', 'p', 1050, 534, 45, 124),
  objective('shale-camp', '砾尾营地', 'graveyard', 'e', 1065, 2390, 45, 161),
  objective('bridge-camp', '谷心救护站', 'graveyard', null, 785, 1385, 44, heightForYards(80)),
  objective('north-frontline', '白杉前哨', 'graveyard', 'p', 958, 841, 43, 51, { frontline: true }),
  objective('south-frontline', '玄石前哨', 'graveyard', 'e', 1003, 1806, 43, 44, { frontline: true }),
  objective('iron-mine', '铁脊矿场', 'mine', null, 1160, 471, 49, 132, { homeSide: 'p' }),
  objective('silver-mine', '银凿矿场', 'mine', null, 682, 2126, 49, 74, { homeSide: 'e' }),
  objective('bridge-armory', '谷心军械站', 'armory', null, 1074, 1399, 48, 29),
];

function captainPost(side, name, x, y, elevation) {
  return atGrade({ id: side + '-captain', side, name, x, y, range: 64,
    bounds: rectangle(x - 32, y - 32, x + 32, y + 32) }, elevation);
}

export const captainPosts = {
  p: captainPost('p', '白杉队长', 1002, 857, 49),
  e: captainPost('e', '玄石队长', 961, 1806, 39),
};

export const snowfield = atGrade({
  id: 'windplain', name: '风凇战场平原', x: 718, y: 1465, halfWidth: 319, halfLength: 255,
}, heightForYards(50));
export const plainTerrace = atGrade({ id: 'plain-terrace', name: '平原西缘台地', x: 337, y: 1411, focusRange: 1.6 }, 67);
export const plainSouthSlope = atGrade({ id: 'plain-south-slope', name: '平原南坡', x: 612, y: 1619, focusRange: 1.7 }, 61);
const ridgeShelf = atGrade({ id: 'ashridge', name: '灰岩眺台', x: 1285, y: 1824 }, 66);
export const glacier = {
  id: 'south-glacier', name: '南坡冰原', x: 1102, y: 2190, halfWidth: 167, halfLength: 199, drift: -78, bend: 27, focusRange: 2.5,
};
export const frostPool = { id: 'frost-pool', name: '松谷冰潭', x: 840, y: 895, focusRange: 2.2 };
export const eastSaddle = atGrade({ id: 'east-saddle', name: '风切垭口', x: 1330, y: 1749, focusRange: 2.2 }, 66);
export const blueLake = {
  id: 'blue-lake', name: '蓝砾冰湖', x: 1210, y: 2008, halfWidth: 214, halfLength: 220, drift: -54, bend: -22, focusRange: 3.2,
};
export const cirqueIce = { x: 942, y: 2813, halfWidth: 46, halfLength: 151, drift: -34, bend: 17 };
export const lowerBasin = {
  id: 'lower-basin', name: '沉冰谷', x: 1139, y: 3245,
  halfWidth: 118, halfLength: 177, drift: -94, bend: 46, focusRange: 3.1,
};
const lowerIce = [lowerBasin,
  { x: 1224, y: 3143, halfWidth: 79, halfLength: 103, drift: -30, bend: 18 },
  { x: 1061, y: 3333, halfWidth: 87, halfLength: 101, drift: -59, bend: -20 },
];
export const iceBasins = [[blueLake, glacier], [cirqueIce], lowerIce];
export const iceFields = iceBasins.flat();
export const rimeFalls = atGrade({
  id: 'rime-falls', name: '霜流冰瀑', x: 975, y: 2894, foot: point(945, 2914), crest: point(1001, 2961), focusRange: 1.65,
}, 218);

function house(x, y, width, depth, base, height, roofRise, name, id) {
  const bounds = rectangle(x - width / 2, y - depth / 2, x + width / 2, y + depth / 2);
  return { id, x, y, name, location: waypoint(x, y, base), bounds, base, height, roofRise,
    walls: perimeter(bounds, height, 2, null) };
}

function hamlet(id, name, x, y, base, focusRange, footprints) {
  const houses = footprints.map(dimensions => house(...dimensions));
  return atGrade({ id, name, x, y, focusRange, houses }, base);
}

export const shaleHamlet = hamlet('shale-hamlet', '砾尾聚落', 1020, 2460, 193, 1.85, [
  [1040, 2427, 27, 20, 181, 15, 11], [1072, 2489, 49, 34, 192, 23, 20, '砾尾长屋'],
  [1003, 2502, 27, 23, 197, 16, 12], [1105, 2451, 25, 19, 185, 12, 9],
  [1009, 2530, 23, 18, 197, 14, 11], [1107, 2419, 22, 17, 176, 13, 10],
]);
export const cirqueHamlet = hamlet('cirque-hamlet', '雪线驿站', 789, 2792, 204, 2.4, [
  [731, 2767, 25, 20, 202, 14, 11], [739, 2821, 33, 25, 204, 17, 14],
  [809, 2841, 52, 35, 205, 23, 22, '雪线货栈'], [840, 2753, 28, 22, 207, 15, 12],
  [865, 2838, 26, 22, 203, 13, 10],
]);
const leeHamlet = hamlet('lee-hamlet', '背风工棚', 907, 3246, 175, 1.7, [
  [844, 3158, 30, 23, 186, 15, 12], [817, 3281, 35, 25, 185, 17, 13],
  [870, 3341, 27, 21, 184, 14, 12],
]);
export const ridgeLodge = house(1499, 3218, 114, 64, 201, 38, 28, '岚脊驿堡', 'ridge-lodge');
export const stoneWorkshop = house(819, 3218, 68, 47, 182, 23, 25, '砾岩工坊', 'stone-workshop');
export const southBuildings = [ridgeLodge, stoneWorkshop];
export const hamlets = [shaleHamlet, cirqueHamlet, leeHamlet];
export const houses = [...hamlets.flatMap(hamlet => hamlet.houses), ...southBuildings];
export const landmarks = [
  snowfield, ridgeShelf, glacier, frostPool, shaleHamlet, plainTerrace, plainSouthSlope,
  eastSaddle, blueLake, cirqueHamlet, rimeFalls, lowerBasin,
];
export const westSummit = { id: 'west-summit', name: '西脊峰', x: 186, y: 1536, height: heightForYards(360), focusRange: 2.6 };

const redoubtBase = 75;
const redoubtBounds = rectangle(555, 1228, 673, 1328);
const redoubtDoor = { x: redoubtBounds.minX, y: 1278, width: 26 };
const redoubtBevel = 14;
const blockhouseBounds = rectangle(610, 1245, 655, 1311);
const blockhouseHeight = 26;
export const ridgeRedoubt = {
  id: 'ridge-redoubt', name: '鸦梁要塞', x: 614, y: redoubtDoor.y, side: 'p', direction: -1, base: redoubtBase,
  bounds: redoubtBounds, gate: redoubtDoor, bevel: redoubtBevel,
  approach: waypoint(542, redoubtDoor.y, 73), yard: waypoint(587, redoubtDoor.y, redoubtBase),
  exteriorHeight: 49,
  walls: perimeter(redoubtBounds, 21, 6, {
    vertical: true, fixed: redoubtDoor.x, doors: [{ center: redoubtDoor.y, width: redoubtDoor.width }],
  }, redoubtBevel),
  blockhouse: {
    bounds: blockhouseBounds, height: blockhouseHeight,
    walls: perimeter(blockhouseBounds, blockhouseHeight, 4, {
      vertical: true, fixed: blockhouseBounds.minX, doors: [{ center: redoubtDoor.y, width: 15 }],
    }),
  },
};

const mineEntrances = {
  'iron-mine': { x: 1223, y: 472, facing: -1 },
  'silver-mine': { x: 621, y: 2125, facing: 1 },
};

function makeCave({ id, name, entrance, base, height, entranceHeight, halfWidth }, turns, chamber) {
  const floor = id + '-interior';
  const at = (depth, offset) => point(entrance.x - entrance.facing * depth, entrance.y + offset);
  const volume = (start, left, end, right) => {
    const a = at(start, left), b = at(end, right);
    return rectangle(a.x, a.y, b.x, b.y);
  };
  const path = turns.map(([depth, offset]) => ({ ...at(depth, offset), floor }));
  const tunnels = turns.slice(1).map(([depth, offset], i) => {
    const [previous, lateral] = turns[i];
    return volume(Math.max(11, Math.min(previous, depth) - halfWidth),
      Math.min(lateral, offset) - halfWidth, Math.max(previous, depth) + halfWidth,
      Math.max(lateral, offset) + halfWidth);
  });
  const room = volume(...chamber);
  const spaces = [...tunnels, room];
  const mouth = volume(-12, -halfWidth, 12, halfWidth);
  const bounds = {
    minX: Math.min(mouth.minX, ...spaces.map(space => space.minX)),
    maxX: Math.max(mouth.maxX, ...spaces.map(space => space.maxX)),
    minY: Math.min(mouth.minY, ...spaces.map(space => space.minY)),
    maxY: Math.max(mouth.maxY, ...spaces.map(space => space.maxY)),
  };
  const cover = rectangle(bounds.minX - 6, bounds.minY - 7, bounds.maxX + 6, bounds.maxY + 7);
  return {
    id, name, entrance, floor, base, bounds, cover, mouth, room, spaces, path,
    height, entranceWidth: halfWidth * 2 + 27, entranceHeight,
    chamber: path.at(-1),
    portal: { id: floor, a: atGrade(at(-12, 0), base), b: path[0] },
  };
}

function makeMine(id, turns, chamber, halfWidth) {
  const entrance = mineEntrances[id];
  const { x, y, facing } = entrance;
  const site = objectives.find(node => node.id === id);
  const base = grades.get(site);
  const cave = makeCave({ id, name: site.name, entrance, base, halfWidth, height: 29,
    entranceHeight: facing > 0 ? 38 : 43 }, turns, chamber);
  return {
    ...cave,
    loading: waypoint(x + facing * 39, y, base),
    loadingBounds: rectangle(x + facing * 65, y - 32, x + facing * 12, y + 32),
    attendant: point(x + facing * 55, y + facing * 15),
  };
}

export const mineInteriors = Object.fromEntries([
  makeMine('iron-mine', [[12, 0], [64, 0], [64, 49], [105, 49], [105, 72], [143, 72]],
    [125, 46, 173, 103], 13),
  makeMine('silver-mine', [[12, 0], [66, 0], [66, -53], [119, -53], [119, -79], [159, -79]],
    [137, -116, 189, -43], 15),
].map(mine => [mine.id, mine]));

export const frostCave = makeCave({
  id: 'frost-cave', name: '霜隙洞穴', entrance: { x: 1384, y: 3105, facing: -1 },
  base: 213, halfWidth: 16, height: 32, entranceHeight: 41,
}, [[12, 0], [47, 0], [47, -24], [78, -24], [78, -56], [126, -56]], [105, -96, 159, -34]);

const mines = Object.values(mineInteriors);
export const caves = [...mines, frostCave];
const caveFloors = Object.fromEntries(caves.map(cave => [cave.floor, cave]));
const frostCaveThreshold = rectangle(frostCave.portal.a.x + 1, frostCave.mouth.minY,
  frostCave.portal.b.x, frostCave.mouth.maxY);

export function mineFloorAt(mine, x) {
  const depth = (mine.entrance.x - x) * mine.entrance.facing;
  return mine.base - Math.min(26, Math.max(0, depth + 12) * 0.17);
}

function bump(x, y, cx, cy, rx, ry, height) {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return height * smooth(1 - dx * dx - dy * dy);
}

export function reliefNoise(x, y) {
  const col = Math.floor(x), row = Math.floor(y);
  const u = smooth(x - col), v = smooth(y - row);
  function sample(i, j) {
    const key = Math.imul(i, 0x45d9f3b) ^ Math.imul(j, 0x119de1f3);
    return (Math.imul(key ^ (key >>> 16), 0x45d9f3b) >>> 0) / 2147483648 - 1;
  }
  const a = sample(col, row) * (1 - u) + sample(col + 1, row) * u;
  const b = sample(col, row + 1) * (1 - u) + sample(col + 1, row + 1) * u;
  return a * (1 - v) + b * v;
}

export function iceCenterAt(field, along) {
  return field.x + field.drift * along + (field.bend ?? 0) * Math.sin(along * Math.PI);
}

export function iceFieldAt(field, x, y) {
  const along = (y - field.y) / field.halfLength;
  if (Math.abs(along) > 1.1) return 0;
  const across = (x - iceCenterAt(field, along)) / field.halfWidth;
  const edge = Math.hypot(across, along);
  if (edge > 1.10) return 0;
  const shore = 0.094 * reliefNoise(x / 53, y / 64) + 0.035 * reliefNoise(x / 21, y / 28);
  return 1 - smooth((edge + shore - 0.60) / 0.40);
}

export const glacierAt = (x, y) => iceFieldAt(glacier, x, y);

export function snowfieldAt(x, y) {
  const { x: cx, y: cy, halfWidth, halfLength } = snowfield;
  const along = (y - cy) / halfLength;
  const bend = 37 * along + 27 * Math.sin(along * Math.PI);
  const width = halfWidth * (1 + 0.10 * Math.cos(along * Math.PI * 1.4));
  const edge = Math.hypot((x - cx - bend) / width, along);
  if (edge > 1.32) return 0;
  const rim = 0.094 * reliefNoise(x / 76, y / 91) + 0.035 * reliefNoise(x / 32, y / 46);
  return 1 - smooth((edge + rim - 0.74) / 0.44);
}

export function frostPoolAt(x, y) {
  const dx = x - frostPool.x, dy = y - frostPool.y;
  const shore = Math.min(Math.hypot((dx - dy * 0.34) / 29, dy / 41),
    Math.hypot((dx - 21 + dy * 0.12) / 18, (dy - 25) / 36));
  return 1 - smooth((shore + reliefNoise(x / 17, y / 23) * 0.11 - 0.55) / 0.45);
}

function ridgeSegments(lines) {
  return lines.flatMap(line => line.slice(1).map(([endX, endY, endWidth, endRise], i) => {
    const [x, y, width, rise] = line[i];
    const dx = endX - x, dy = endY - y;
    const reach = Math.max(width, endWidth);
    return { x, y, dx, dy, lengthSquared: dx * dx + dy * dy, width, rise,
      taper: endWidth - width, riseChange: endRise - rise,
      minX: Math.min(x, endX) - reach, maxX: Math.max(x, endX) + reach,
      minY: Math.min(y, endY) - reach, maxY: Math.max(y, endY) + reach,
    };
  }));
}

function ridgeHeightAt(segments, x, y) {
  let peak = 0;
  for (const ridge of segments) {
    if (y < ridge.minY || y > ridge.maxY || x < ridge.minX || x > ridge.maxX) continue;
    const dx = x - ridge.x, dy = y - ridge.y;
    const along = unitFraction((dx * ridge.dx + dy * ridge.dy) / ridge.lengthSquared);
    const gap = Math.hypot(dx - ridge.dx * along, dy - ridge.dy * along);
    const shoulder = unitFraction(1 - gap / (ridge.width + ridge.taper * along));
    const crest = 0.45 * shoulder + 0.55 * smooth(shoulder);
    peak = Math.max(peak, crest * (ridge.rise + ridge.riseChange * along));
  }
  return peak;
}

// Crests around the valley and the shorter spurs that step down toward the snowfields.
const alpineCrests = ridgeSegments([
  [[237, -260, 195, 116], [175, 86, 247, 165], [219, 308, 227, 188], [261, 543, 238, 165],
    [315, 771, 214, 186], [388, 984, 186, 145], [341, 1134, 146, 109]],
  [[1135, -215, 230, 128], [1259, 102, 222, 163], [1394, 330, 225, 181], [1363, 540, 180, 159],
    [1334, 750, 208, 175], [1473, 969, 245, 168], [1476, 1163, 208, 113]],
  [[172, 1014, 207, 127], [104, 1238, 178, 169], [141, 1490, 212, 189], [226, 1756, 216, 159],
    [343, 1986, 216, 163], [296, 2199, 217, 176], [381, 2492, 204, 148]],
  [[1513, 1070, 227, 123], [1559, 1321, 229, 176], [1650, 1542, 216, 187], [1516, 1772, 177, 143],
    [1570, 1984, 216, 166], [1539, 2194, 208, 174], [1392, 2437, 212, 166]],
  [[363, 2296, 196, 113], [405, 2472, 217, 154], [472, 2668, 186, 161], [457, 2850, 191, 177],
    [521, 3052, 199, 174], [638, 3180, 185, 162], [680, 3384, 198, 173],
    [844, 3547, 195, 154], [972, 3682, 177, 155], [1119, 3825, 196, 124]],
  [[1361, 2291, 195, 118], [1324, 2509, 187, 153], [1233, 2696, 197, 132], [1280, 2863, 213, 177],
    [1487, 2999, 204, 160], [1653, 3154, 212, 201], [1660, 3370, 235, 176],
    [1500, 3528, 207, 178], [1410, 3670, 180, 139], [1119, 3825, 196, 124]],
]);
// The surrounding massifs run crosswise to the valley and end in separate foothills.
const outerMassifs = ridgeSegments([
  [[-555, -110, 284, 172], [-303, 72, 242, 164], [-61, 190, 205, 126], [176, 251, 151, 83]],
  [[-637, 543, 309, 190], [-372, 726, 268, 215], [-147, 779, 196, 152], [59, 730, 165, 96]],
  [[-531, 1178, 286, 214], [-314, 1069, 228, 169], [-90, 1139, 208, 125], [105, 1227, 171, 99]],
  [[-785, 1761, 360, 227], [-516, 1567, 281, 211], [-318, 1565, 242, 172], [-106, 1660, 184, 122]],
  [[-436, 2209, 242, 188], [-192, 2196, 224, 194], [35, 2087, 170, 124], [212, 2184, 152, 88]],
  [[-242, 2679, 221, 188], [38, 2674, 233, 159], [195, 2783, 177, 141], [413, 2700, 143, 94]],
  [[15, 3254, 252, 211], [245, 3091, 193, 184], [444, 3156, 184, 114], [597, 3280, 138, 82]],
  [[1996, -156, 277, 158], [1921, 114, 239, 199], [1706, 244, 210, 164], [1506, 205, 177, 101]],
  [[2203, 747, 328, 211], [1936, 692, 255, 181], [1777, 819, 218, 154], [1547, 905, 158, 91]],
  [[2298, 1395, 302, 208], [2047, 1436, 249, 179], [1820, 1370, 194, 138], [1633, 1453, 144, 89]],
  [[2310, 1971, 301, 213], [2020, 2062, 271, 206], [1847, 1919, 201, 137], [1659, 1877, 147, 103]],
  [[1986, 2530, 250, 174], [1788, 2627, 222, 190], [1553, 2512, 189, 124], [1398, 2572, 132, 89]],
  [[2164, 3138, 279, 217], [1998, 3280, 237, 167], [1808, 3264, 176, 123], [1641, 3385, 158, 92]],
]);
const valleySpurs = ridgeSegments([
  [[289, 329, 99, 54], [396, 436, 109, 61], [474, 549, 91, 76], [574, 594, 83, 65], [660, 720, 71, 37]],
  [[1215, 320, 105, 56], [1286, 439, 94, 75], [1272, 581, 99, 83], [1139, 702, 68, 58]],
  [[506, 768, 98, 56], [602, 885, 107, 69], [647, 1012, 90, 76], [616, 1105, 88, 58]],
  [[299, 1238, 93, 46], [351, 1341, 96, 52], [437, 1457, 80, 45], [473, 1553, 62, 32]],
  [[1392, 1001, 84, 59], [1323, 1139, 89, 64], [1265, 1282, 67, 62], [1298, 1373, 62, 57]],
  [[616, 1634, 84, 36], [700, 1729, 73, 59], [759, 1829, 75, 78], [731, 1941, 83, 91], [663, 2028, 73, 41]],
  [[731, 1941, 83, 91], [797, 1981, 59, 61], [812, 2038, 37, 31]],
  [[1430, 1751, 80, 51], [1488, 1892, 97, 74], [1454, 2036, 78, 67], [1396, 2169, 88, 63], [1365, 2261, 76, 56]],
  [[1510, 1855, 100, 71], [1459, 1940, 67, 69], [1418, 1983, 46, 42]],
  [[1523, 2089, 104, 82], [1450, 2186, 80, 66], [1352, 2225, 56, 44], [1303, 2302, 52, 33]],
  [[508, 2052, 106, 82], [536, 2199, 97, 75], [588, 2331, 81, 54], [522, 2403, 91, 36]],
  [[472, 2668, 121, 72], [578, 2718, 91, 63], [648, 2790, 68, 48]],
  [[1130, 2525, 82, 54], [1112, 2631, 92, 65], [1088, 2741, 72, 51], [1144, 2811, 91, 66],
    [1092, 2891, 87, 72], [1017, 2957, 71, 43]],
  [[780, 2991, 74, 77], [863, 3009, 69, 87], [908, 3063, 63, 77], [909, 3107, 61, 57]],
  [[580, 2981, 116, 78], [701, 3056, 104, 85], [784, 3106, 72, 67], [768, 3174, 54, 38]],
  [[1487, 3004, 104, 78], [1419, 3065, 83, 71], [1375, 3089, 45, 41]],
  [[1642, 3258, 104, 89], [1566, 3323, 102, 74], [1522, 3395, 77, 56], [1404, 3459, 73, 40]],
  [[857, 3509, 94, 55], [936, 3478, 78, 44], [1011, 3504, 44, 22]],
]);

// Low, elongated deposits left between the road and the ice.
const basinMoraines = ridgeSegments([
  [[1050, 1898, 59, 20], [1038, 1958, 52, 31], [1052, 2011, 38, 16]],
  [[1009, 2041, 39, 16], [1019, 2082, 45, 28], [983, 2144, 35, 19]],
  [[1101, 2314, 37, 16], [1152, 2315, 43, 22], [1207, 2274, 39, 14]],
  [[982, 3029, 43, 25], [1068, 3059, 58, 32], [1117, 3092, 47, 18]],
  [[950, 3289, 38, 19], [984, 3318, 48, 23], [1024, 3310, 33, 16]],
  [[1260, 3291, 55, 31], [1228, 3345, 69, 41], [1186, 3391, 47, 25]],
  [[1275, 3178, 38, 17], [1311, 3223, 47, 24], [1335, 3283, 35, 16]],
]);

function alpineElevation(x, y, floor, folds, gullies, rock) {
  const crest = ridgeHeightAt(alpineCrests, x + 31 * folds, y + 23 * gullies);
  const massif = ridgeHeightAt(outerMassifs, x + 39 * gullies, y + 34 * folds);
  const relief = Math.max(crest, massif) + Math.min(crest, massif) * 0.2;
  const { minX, maxX, minY, maxY } = playableBounds;
  const outside = Math.max(minX - x, x - maxX, minY - y, y - maxY);
  const detail = 1 - 0.84 * smooth((outside - 270) / 530);
  return 84 + floor * 0.16 + 27 * reliefNoise(x / 262, y / 307)
    + (24 * folds + 23 * gullies + 14 * rock) * detail + relief;
}

// Rounded knolls interrupt the ridges near passes and terraces.
const landforms = [
  [338, 230, 178, 211, 64], [804, 147, 155, 130, 47], [1087, 298, 191, 159, 62],
  [468, 518, 156, 187, 91], [641, 544, 116, 166, 66], [1258, 506, 162, 139, 100],
  [885, 603, 96, 134, 133], [1060, 620, 95, 139, 136], [1158, 654, 95, 118, 68],
  [766, 760, 129, 157, 109], [803, 826, 82, 101, 48], [1052, 904, 105, 142, 114],
  [595, 1006, 130, 162, 91], [694, 1134, 105, 130, 102], [1232, 1082, 126, 134, 92],
  [454, 1252, 121, 184, 83], [555, 1340, 118, 132, 49], [1223, 1307, 105, 151, 113],
  [437, 1580, 129, 142, 81], [683, 1612, 98, 126, 73], [1050, 1614, 94, 122, 83],
  [1387, 1602, 154, 155, 119], [731, 1775, 119, 181, 80], [1211, 1788, 94, 141, 87],
  [568, 2107, 180, 205, 125], [1381, 2252, 92, 125, 70],
  [650, 2263, 132, 126, 84], [827, 2276, 82, 113, 43], [917, 2304, 116, 117, 48],
  [1166, 2412, 109, 122, 76], [427, 2481, 147, 183, 74],
  [1055, 2631, 118, 143, 61], [621, 2844, 106, 159, 63], [1010, 2950, 103, 101, 77],
];
function valleyTerrain(x, y) {
  const center = valleyCenterAt(y);
  const half = valleySideWidthAt(y, x < center ? -1 : 1);
  const floor = valleyFloorAt(y);
  const folds = reliefNoise(x / 117, y / 152);
  const gullies = reliefNoise((x + y * 0.21) / 48, y / 93);
  const rock = reliefNoise((x + y * 0.36) / 28, y / 57);
  const outcrop = reliefNoise((x - y * 0.34) / 64, (y + x * 0.23) / 118);
  const shoulder = Math.abs(x - center) - half + 34 * folds + 20 * gullies + 10 * rock + 22 * outcrop;
  const scree = smooth((shoulder + 46) / 139) * (55 + 20 * gullies + 12 * rock);
  const ridge = smooth((shoulder - 16) / 173) * (106 + 42 * folds + 21 * gullies + 43 * outcrop);
  let foothills = 0;
  for (const feature of landforms) foothills += bump(x + 19 * gullies, y + 13 * folds, ...feature);
  const spur = ridgeHeightAt(valleySpurs, x + 14 * gullies, y + 8 * folds);
  const rockBand = smooth((shoulder + 100) / 221);
  const moraine = reliefNoise(x / 39, y / 58) * 7 + gullies * (5 + 10 * smooth(foothills / 90))
    + (16 * rock + 17 * reliefNoise((x + y * 0.63) / 29, (y - x * 0.21) / 37)) * rockBand;
  let terrain = floor + moraine + scree + ridge + Math.max(foothills, spur) + Math.min(foothills, spur) * 0.30;
  const highland = Math.max(smooth((shoulder - 75) / 258), smooth((-45 - y) / 310), smooth((y - h + 75) / 290));
  if (highland > 0) terrain += (alpineElevation(x, y, floor, folds, gullies, rock) - terrain) * highland;
  const notch = bump(x - 0.36 * (y - eastSaddle.y), y, eastSaddle.x, eastSaddle.y - 44, 126, 153, 1);
  terrain += (64 + 8 * gullies - terrain) * smooth(notch * 1.24);
  const basinX = blueLake.x + 13 - 0.43 * (y - blueLake.y) + 14 * Math.sin((y - blueLake.y) / 93);
  const basin = bump(x + 19 * gullies, y, basinX, blueLake.y + 65, 318, 355, 1);
  terrain += (floor - 5 + 5 * gullies - terrain) * smooth(basin * 1.47);
  if (Math.abs(y - lowerBasin.y) < 247) {
    const lowerCenter = iceCenterAt(lowerBasin, (y - lowerBasin.y) / lowerBasin.halfLength);
    const lowerBowl = bump(x + 16 * gullies, y, lowerCenter, lowerBasin.y, 219, 247, 1);
    terrain += (floor - 11 + 5 * gullies - terrain) * smooth(lowerBowl * 1.25);
    const lodgeBench = bump(x, y, ridgeLodge.x + 12, ridgeLodge.y, 143, 122, 1);
    const benchGrade = ridgeLodge.base + 0.25 * (x - ridgeLodge.x) + 4 * gullies;
    terrain += (benchGrade - terrain) * smooth(lodgeBench * 1.28);
  }
  terrain += ridgeHeightAt(basinMoraines, x + 12 * gullies, y + 8 * folds);
  const northFort = forts.p;
  const shelf = 1 - smooth((Math.hypot((x - northFort.x - 126) / 281, (y - northFort.y - 30) / 192) - 0.64) / 0.40);
  terrain += (northFort.base - 3 - 0.034 * (y - northFort.y) - terrain) * shelf;
  const cutAcross = bridgeAcross(northBridge, x, y);
  const cutBend = 0.11 * Math.sin(cutAcross / 109) + 0.062 * gullies;
  const cutAlong = (bridgeAlong(northBridge, x, y) - 0.5 + cutBend) / 0.50;
  const ravine = smooth(1 - cutAlong * cutAlong) * (1 - smooth((Math.abs(cutAcross) - 39) / 218));
  terrain -= 137 * ravine + bump(x, y, 735, 586, 57, 105, 34);
  const poolBowl = bump(x + 9 * gullies, y, frostPool.x, frostPool.y, 85, 91, 1);
  terrain += (floor + 2 + 5 * gullies - terrain) * smooth(poolBowl * 1.32);
  terrain -= 10 * frostPoolAt(x, y);
  const southFort = forts.e;
  const terraceX = southFort.x + 29 - 0.23 * (y - southFort.y);
  const terrace = Math.hypot((x - terraceX) / 275, (y - southFort.y - 5) / 219) + 0.078 * folds;
  const terraceGrade = southFort.base + 0.042 * (x - southFort.x) + 0.024 * (y - southFort.y) + 4 * gullies;
  terrain += (terraceGrade - terrain) * (1 - smooth((terrace - 0.58) / 0.58)) * 0.88;
  const village = bump(x, y, shaleHamlet.x + 6, shaleHamlet.y, 157, 116, 1);
  const villageSlope = grades.get(shaleHamlet) + (y - shaleHamlet.y) * 0.26 - (x - shaleHamlet.x) * 0.088;
  terrain += (villageSlope - terrain) * village;
  const plain = snowfieldAt(x, y);
  const driftBank = reliefNoise((x + y * 0.28) / 102, y / 124);
  const plainHeight = grades.get(snowfield) + (y - snowfield.y) * 0.015 + 3 * gullies + 5 * driftBank;
  terrain += (plainHeight - terrain) * plain;
  const cirqueX = cirqueHamlet.x + 62 + 0.25 * (y - cirqueHamlet.y);
  const cirque = bump(x + 18 * gullies, y, cirqueX, cirqueHamlet.y - 15, 178, 184, 1);
  terrain += (205 + 8 * gullies + (y - cirqueHamlet.y) * 0.046 - terrain) * cirque;
  let iceCover = 0;
  for (const field of iceFields) iceCover = Math.max(iceCover, iceFieldAt(field, x, y));
  const iceBed = floor - (y > 2630 ? 15 : 9) + 4 * gullies;
  return terrain + (iceBed - terrain) * iceCover * 0.9;
}

const byId = Object.fromEntries(objectives.map(node => [node.id, node]));
const roads = [];
const gradedRoads = [];
const footpaths = [];
function addRoad(a, b, width, { deck = false, shoulder = 26 } = {}) {
  roads.push({ a, b, width, deck });
  if (deck) return;
  const dx = b.x - a.x, dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const core = width * 0.50;
  const limits = rectangle(a.x, a.y, b.x, b.y);
  gradedRoads.push({
    a, dx, dy, lengthSquared, core, shoulder, limits, reach: core + shoulder,
    elevation: grades.get(a), rise: grades.get(b) - grades.get(a),
  });
}

function addFootpath(a, b, options) {
  footpaths.push({ a, b, ...options });
}

for (const bridge of bridges) addRoad(bridge.a, bridge.b, bridge.width - 5, { deck: true });
for (const fort of Object.values(forts)) {
  atGrade(fort.approach, fort.base);
  atGrade(fort.rally, fort.base - 1);
  atGrade(fort.spawn, fort.base - 3);
  atGrade(fort.supply, fort.base - 8);
  addRoad(fort.approach, fort.rally, 43);
  addRoad(fort.spawn, fort.supply, 31);
  addFootpath(fort.approach, fort.yard, { gateSide: fort.side });
  for (const [court, gallery, hall] of fort.entries) {
    addFootpath(fort.yard, court);
    addFootpath(court, gallery);
    addFootpath(gallery, hall);
    addFootpath(hall, fort.commander);
  }
}
addRoad(forts.p.rally, forts.p.spawn, 42);
for (const tower of Object.values(towerBuildings)) {
  const { approach, entry, bypass, stairApproach, stair, landing, flag, door } = tower;
  const front = bypass[door.front < 0 ? 0 : 1];
  for (const location of [approach, ...bypass]) atGrade(location, tower.base);
  addRoad(front, approach, 34);
  addFootpath(approach, entry);
  addFootpath(entry, stairApproach);
  addFootpath(stairApproach, stair.a);
  addFootpath(stair.a, stair.b, { stair: true });
  addFootpath(stair.b, landing);
  addFootpath(landing, flag);
}

for (const mine of mines) {
  addRoad(byId[mine.id], mine.loading, 44);
  addRoad(mine.loading, mine.portal.a, 38);
}
for (const cave of caves) {
  addFootpath(cave.portal.a, cave.portal.b, { stair: true });
  for (let i = 1; i < cave.path.length; i++) addFootpath(cave.path[i - 1], cave.path[i]);
}

function addTrail(points, width, options) {
  for (let i = 1; i < points.length; i++) addRoad(points[i - 1], points[i], width, options);
}

const { 'drift-guard': drift, 'pine-beacon': pine, 'snow-beacon': snowBank, 'rime-beacon': rime,
  'slate-beacon': slate, 'flint-guard': flint, 'cairn-guard': cairn, 'ember-guard': ember } = towerBuildings;

// The northern shelf divides into the bridge approach, the mine road and the outer pass.
const northBend = waypoint(969, 580, 104);
const northCampFork = waypoint(957, 513, 125);
const northMineFork = waypoint(1097, 443, 134);
const northMouth = waypoint(923, 785, 49);
export const pineGorgeRoad = [northBend, pineGorge, waypoint(984, 710, 67)];
const gorgeExit = pineGorgeRoad.at(-1);
addTrail([forts.p.spawn, waypoint(654, 349, 166), bridgeStart], 46);
addTrail([forts.p.spawn, waypoint(721, 297, 163), cairn.bypass[1], cairn.bypass[0]], 29);
addTrail([bridgeStart, waypoint(606, 404, 161), drift.bypass[1]], 29);
addTrail([bridgeEnd, northCampFork, ...pineGorgeRoad, northMouth], 46);
addRoad(northCampFork, byId['pine-camp'], 29);
addTrail([bridgeEnd, waypoint(1018, 425, 137), northMineFork, byId['iron-mine']], 34);
addTrail([byId['iron-mine'], waypoint(1176, 552, 122), waypoint(1219, 641, 107),
  waypoint(1194, 704, 87), pine.approach], 24);
addTrail([gorgeExit, waypoint(1029, 682, 72), pine.bypass[0]], 27);
addTrail([northMouth, byId['north-frontline'], captainPosts.p], 29);

// The central field has a winding trunk road and two flanking paths on different elevations.
const northFork = waypoint(936, 1022, 33);
const plainApproach = waypoint(895, 1267, 25);
const rescueRamp = waypoint(835, 1336, 30);
const plainExit = waypoint(828, 1497, 27);
const southApproach = waypoint(931, 1744, 38);
const poolFork = waypoint(930, 882, 39);
addTrail([northMouth, poolFork, northFork, waypoint(972, 1093, 30),
  waypoint(956, 1175, 27), plainApproach, rescueRamp, waypoint(849, 1417, 28), plainExit,
  waypoint(864, 1577, 32), waypoint(917, 1657, 34), southApproach], 46);
addTrail([rescueRamp, waypoint(785, 1333, 34), byId['bridge-camp']], 30);
addRoad(plainExit, snowfield, 22);
addRoad(poolFork, waypoint(880, 914, 35), 19);

const westRidgeBend = waypoint(518, 1308, 67);
const terraceFork = waypoint(426, 1431, 43);
addTrail([northMouth, waypoint(846, 815, 51), ...snowBank.bypass, waypoint(676, 1033, 58),
  waypoint(602, 1093, 69), passes[0], westRidgeBend, waypoint(482, 1368, 53), terraceFork,
  waypoint(485, 1493, 34), waypoint(587, 1496, 29), snowfield], 26);
addTrail([passes[0], ridgeRedoubt.approach, ridgeRedoubt.yard], ridgeRedoubt.gate.width - 6);
addRoad(terraceFork, plainTerrace, 21);
addTrail([snowfield, waypoint(693, 1550, 32), plainSouthSlope, waypoint(665, 1624, 59),
  ...slate.bypass, waypoint(798, 1804, 44), southApproach], 27);
addTrail([slate.bypass[0],
  waypoint(slate.bounds.minX - 14, slate.y - 54, slate.base),
  waypoint(slate.bounds.minX - 14, slate.y + 54, slate.base),
  slate.approach], 22);

export const eastLedgeApproach = waypoint(1136, 1120, 40);
const ledgeTurn = waypoint(1246, 1565, 55);
addTrail([northFork, waypoint(1059, 1039, 37), eastLedgeApproach, waypoint(1161, 1216, 34),
  waypoint(1112, 1304, 28), byId['bridge-armory'], waypoint(1079, 1476, 35), ...rime.bypass,
  waypoint(1028, 1696, 43), southApproach], 35);
addTrail([eastLedgeApproach, waypoint(1232, 1145, 49), ...ledgeBoardwalk,
  waypoint(1241, 1500, 52), ledgeTurn, waypoint(1228, 1665, 55), rime.approach], 28);

// Both shores of the connected ice basin lead to the ramp up to the southern fort.
const southFork = waypoint(933, 1862, 33);
const slopeFoot = waypoint(829, 2204, 66);
const upperRamp = waypoint(875, 2340, 139);
const shaleTurn = waypoint(935, 2374, 162);
const southSwitchback = waypoint(736, 2264, 91);
export const southRampRoad = [slopeFoot, waypoint(772, 2225, 78), southSwitchback,
  waypoint(744, 2300, 104), waypoint(788, 2332, 117), upperRamp, shaleTurn, waypoint(937, 2416, 183), forts.e.spawn];
addTrail([southApproach, southFork, waypoint(920, 1919, 32), waypoint(879, 1978, 30), waypoint(896, 2026, 33),
  waypoint(927, 2069, 39), waypoint(895, 2132, 50), waypoint(867, 2174, 59), slopeFoot], 46, { shoulder: 38 });
addTrail(southRampRoad, 46, { shoulder: 42 });
addTrail([southApproach, captainPosts.e, byId['south-frontline'], southFork], 28);
addTrail([byId['south-frontline'], waypoint(1109, 1838, 42), waypoint(1187, 1851, 53),
  ridgeShelf, eastSaddle], 25);
addTrail([ledgeTurn, waypoint(1304, 1631, 61), eastSaddle, waypoint(1382, 1845, 51),
  waypoint(1445, 1938, 38), waypoint(1465, 2016, 35), waypoint(1430, 2093, 39), waypoint(1371, 2165, 46),
  waypoint(1310, 2227, 55), waypoint(1261, 2283, 65), waypoint(1206, 2314, 77), waypoint(1144, 2320, 88),
  waypoint(1080, 2315, 102), waypoint(1007, 2304, 118), upperRamp], 32, { shoulder: 40 });
addTrail([slopeFoot, waypoint(763, 2158, 70), byId['silver-mine']], 31);
addTrail([southSwitchback, ...flint.bypass], 28);
addTrail([shaleTurn, byId['shale-camp'], waypoint(1074, 2422, 176), waypoint(1051, 2455, 188),
  shaleHamlet, waypoint(970, 2447, 197), forts.e.spawn], 24);

const villageBend = waypoint(875, 2558, 204);
const cirqueFork = waypoint(802, 2713, 204);
const snowlineTurn = waypoint(776, 2752, 203);
const rimeTurn = waypoint(1023, 2853, 212);
addTrail([forts.e.supply, villageBend, waypoint(856, 2639, 205), cirqueFork,
  snowlineTurn, cirqueHamlet, waypoint(842, 2797, 204), snowlineBridge.a], 25, { shoulder: 31 });
addTrail([snowlineTurn, waypoint(768, 2813, 204), waypoint(775, 2859, 207), forts.e.rally], 34, { shoulder: 37 });
addTrail([snowlineBridge.b, rimeTurn, rimeFalls], 23, { shoulder: 34 });
addTrail([villageBend, ...ember.bypass, waypoint(899, 2693, 205), cirqueFork], 23);

// A descent past the falls leads to two shores that meet below the ice.
const lowerFork = waypoint(1161, 3022, 195);
const lowerJunction = waypoint(1135, 3454, 191);
const lowerEastShelf = waypoint(1411, 3243, 189);
const iceEastBend = waypoint(1326, 3119, 194);
export const lowerBasinRoads = [
  [lowerFork, waypoint(1071, 3081, 190), waypoint(995, 3118, 181), waypoint(921, 3184, 175),
    leeHamlet, waypoint(938, 3324, 176), waypoint(923, 3377, 181), waypoint(1027, 3412, 186), lowerJunction],
  [lowerFork, waypoint(1275, 3057, 193), iceEastBend, waypoint(1389, 3175, 190),
    lowerEastShelf, waypoint(1434, 3300, 196), waypoint(1394, 3367, 195), waypoint(1308, 3397, 190),
    waypoint(1249, 3457, 189), lowerJunction],
];
addTrail([rimeTurn, waypoint(1073, 2893, 208), waypoint(1119, 2955, 202), lowerFork], 28, { shoulder: 34 });
const [westShore, eastShore] = lowerBasinRoads;
addTrail(westShore, 25, { shoulder: 35 });
addTrail(eastShore, 21, { shoulder: 45 });
addTrail([iceEastBend, waypoint(1348, 3105, 207), frostCave.portal.a], 21, { shoulder: 26 });
addRoad(leeHamlet, waypoint(874, 3216, 181), 18);
addRoad(lowerEastShelf, waypoint(1428, 3219, 197), 19);
addRoad(lowerEastShelf, waypoint(1343, 3243, 172), 18);
addTrail([lowerJunction, waypoint(1169, 3484, 198), waypoint(1205, 3519, 206)], 20);

export const roadSegments = roads;

const buildings = [...Object.values(forts), ...Object.values(towerBuildings), ridgeRedoubt];
const gradedPads = [
  { location: northMouth, radius: 43 },
  { location: bridgeStart, radius: 29, shoulder: 19 },
  { location: bridgeEnd, radius: 29, shoulder: 19 },
  ...[snowlineBridge.a, snowlineBridge.b].map(location => ({ location, radius: 16, shoulder: 22 })),
  { location: southApproach, radius: 43 },
  { location: snowfield, radius: 15, shoulder: 12 },
  { location: plainTerrace, radius: 39, shoulder: 40 },
  { location: plainSouthSlope, radius: 31, shoulder: 35 },
  { location: eastSaddle, radius: 21, shoulder: 21 },
  { location: rimeFalls, radius: 16, shoulder: 20 },
  { location: frostCave.portal.a, radius: 12, shoulder: 21 },
  ...houses.map(({ id, location, bounds }) => ({
    location, radius: Math.hypot(bounds.maxX - location.x, bounds.maxY - location.y) + (id ? 8 : 1), shoulder: id ? 22 : 12,
  })),
  ...Object.values(towerBuildings).map(tower => ({ location: tower.approach, radius: 26 })),
  ...Object.values(captainPosts).map(location => ({ location, radius: 22 })),
  ...objectives.filter(node => node.kind === 'mine').map(location => ({ location, radius: 25 })),
  ...mines.map(mine => ({ location: mine.loading, radius: 59, shoulder: 40 })),
  ...objectives.filter(node => node.kind === 'graveyard').map(node => ({
    location: node, radius: node.owner ? node.radius * 0.62 : node.radius + 4,
    shoulder: node.owner ? 22 : 60,
  })),
  ...Object.values(forts).map(fort => ({ location: fort.spawn, radius: 30 })),
];

function roadGround(x, y, elevation) {
  const location = point(x, y);
  let strength = 0, total = 0, weight = 0;
  for (const road of gradedRoads) {
    if (!contains(road.limits, location, -road.reach)) continue;
    const dx = x - road.a.x, dy = y - road.a.y;
    const along = unitFraction((dx * road.dx + dy * road.dy) / road.lengthSquared);
    const gap = Math.hypot(dx - along * road.dx, dy - along * road.dy);
    const blend = 1 - smooth((gap - road.core) / road.shoulder);
    const share = blend / (1 + gap * gap);
    total += (road.elevation + road.rise * along) * share;
    weight += share;
    strength = Math.max(strength, blend);
  }
  return weight ? elevation + (total / weight - elevation) * strength : elevation;
}

function valleyGround(x, y) {
  let elevation = roadGround(x, y, valleyTerrain(x, y));
  for (const { location, radius, shoulder = 22 } of gradedPads) {
    const gap = Math.hypot(x - location.x, y - location.y);
    if (gap >= radius + shoulder) continue;
    const base = grades.get(location);
    elevation = base + (elevation - base) * smooth((gap - radius) / shoulder);
  }
  for (const cave of caves) {
    const depth = (cave.entrance.x - x) * cave.entrance.facing;
    if (depth <= 0 || !contains(cave.cover, { x, y }, -64)) continue;
    const { minX, maxX, minY, maxY } = cave.cover;
    const edge = Math.hypot(Math.max(0, minX - x, x - maxX), Math.max(0, minY - y, y - maxY));
    const rock = mineFloorAt(cave, x) + cave.height + 9 + 5 * reliefNoise(x / 48, y / 57);
    elevation += Math.max(0, rock - elevation) * smooth(depth / 11) * (1 - smooth(edge / 64));
  }
  for (const bridge of bridges) {
    if (!contains(bridge.bounds, { x, y }, -bridge.width)) continue;
    const along = bridgeAlong(bridge, x, y);
    if (along <= 0 || along >= 1) continue;
    const shoulder = 1 - smooth((Math.abs(bridgeAcross(bridge, x, y)) - bridge.width / 2 - 3) / 14);
    elevation -= Math.max(0, elevation - bridgeDeckAt(x, y, bridge)) * shoulder;
  }
  for (const { base, bounds } of buildings) {
    const edge = Math.max(bounds.minX - x, x - bounds.maxX, bounds.minY - y, y - bounds.maxY);
    if (edge < 39) return base + (elevation - base) * smooth((edge - 8) / 31);
  }
  const alpineShoulder = 224;
  if (elevation <= alpineShoulder) return elevation;
  const headroom = westSummit.height - alpineShoulder;
  return alpineShoulder - headroom * Math.expm1((alpineShoulder - elevation) / headroom);
}

// A shared height grid keeps ray and navigation queries cheap during battles.
export const groundGridSpacing = 7;
const gridSize = groundGridSpacing;
const columns = Math.ceil(w / gridSize) + 1;
const rows = Math.ceil(h / gridSize) + 1;
const heights = new Float32Array(columns * rows);
const valleyFloors = new Float32Array(h + 1);
for (let row = 0; row < rows; row++) {
  for (let column = 0; column < columns; column++) {
    heights[row * columns + column] = valleyGround(column * gridSize, row * gridSize);
  }
}
for (let y = 0; y <= h; y++) valleyFloors[y] = valleyFloorAt(y);

function sampledGround(x, y) {
  if (x < 0 || x >= (columns - 1) * gridSize || y < 0 || y >= (rows - 1) * gridSize) return valleyGround(x, y);
  const column = Math.floor(x / gridSize), row = Math.floor(y / gridSize);
  const dx = x / gridSize - column, dy = y / gridSize - row;
  const index = row * columns + column;
  const near = heights[index] + (heights[index + 1] - heights[index]) * dx;
  const far = heights[index + columns] + (heights[index + columns + 1] - heights[index + columns]) * dx;
  return near + (far - near) * dy;
}

export function groundAt(x, y) {
  const ground = sampledGround(x, y);
  if (Math.abs(x - westSummit.x) >= 155 || Math.abs(y - westSummit.y) >= 212) return ground;
  const toSummit = Math.hypot((x - westSummit.x) / 155, (y - westSummit.y) / 212);
  const summit = unitFraction(1 - toSummit) ** 1.2;
  return ground + (westSummit.height - ground) * summit;
}

export const terrainElevationAt = groundAt;

const structures = [...buildings, ...houses].map(building => ({
  base: building.base,
  stairs: building.opening,
  walls: building.hall ? [
    ...building.walls, ...building.hallWalls, building.galleryWall, ...building.bastions.flatMap(bastion => bastion.walls),
    ...building.galleryPosts.map(({ x, y }) => wallSegment(point(x, y - 1), point(x, y + 1), building.galleryHeight, 5)),
  ] : [...building.walls, ...(building.blockhouse?.walls ?? [])],
  slabs: building.hall ? [
    { bounds: building.hall, y: building.base + building.hallHeight },
    { bounds: building.gallery, y: building.base + building.galleryHeight },
  ] : building.platform ? [
    { bounds: building.platform, bevel: building.platformBevel, opening: building.opening, y: building.base + building.rise },
  ] : building.blockhouse ? [
    { bounds: building.blockhouse.bounds, y: building.base + building.blockhouse.height },
  ] : building.roofRise ? [{ bounds: building.bounds, y: building.base + building.height }] : [],
})).map(structure => {
  const endpoints = structure.walls.flatMap(({ a, b }) => [a, b]);
  return { ...structure, bounds: rectangle(
    Math.min(...endpoints.map(p => p.x)), Math.min(...endpoints.map(p => p.y)),
    Math.max(...endpoints.map(p => p.x)), Math.max(...endpoints.map(p => p.y)),
  ) };
});
const bothOpen = { p: true, e: true };

export function contains(bounds, point, inset = 0) {
  return point.x >= bounds.minX + inset && point.x <= bounds.maxX - inset
    && point.y >= bounds.minY + inset && point.y <= bounds.maxY - inset;
}

export function containsBeveled(bounds, bevel, location) {
  return contains(bounds, location) && Math.min(location.x - bounds.minX, bounds.maxX - location.x)
    + Math.min(location.y - bounds.minY, bounds.maxY - location.y) >= bevel;
}

export function elevationAt(x, y, entity) {
  if (entity?.ramp) {
    const mine = caveFloors[entity.ramp];
    if (mine) {
      const t = transitionFraction(mine.portal, { x, y });
      const start = groundAt(mine.portal.a.x, mine.portal.a.y);
      return start + (mineFloorAt(mine, mine.portal.b.x) - start) * t;
    }
    const { base, rise, stair: { slopeStart, slopeEnd } } = towerBuildings[entity.ramp];
    return base + rise * unitFraction((y - slopeStart.y) / (slopeEnd.y - slopeStart.y));
  }
  const mine = caveFloors[entity?.floor];
  if (mine) return mineFloorAt(mine, x);
  const tower = towerBuildings[entity?.floor];
  if (tower) return tower.base + tower.rise;
  const ground = groundAt(x, y);
  const bridge = bridgeAt(x, y);
  return bridge ? Math.max(ground, bridgeDeckAt(x, y, bridge)) : ground;
}

export function transitionFraction({ a, b }, location) {
  const dx = b.x - a.x, dy = b.y - a.y;
  return unitFraction(((location.x - a.x) * dx + (location.y - a.y) * dy) / (dx * dx + dy * dy));
}

export function minePassageClear(mine, a, b, inset = 0) {
  const coverage = [];
  for (const space of mine.spaces) {
    let entry = 0, exit = 1;
    for (const [axis, low, high] of [['x', space.minX, space.maxX], ['y', space.minY, space.maxY]]) {
      const delta = b[axis] - a[axis];
      if (delta === 0) {
        if (a[axis] < low + inset || a[axis] > high - inset) entry = Infinity;
        continue;
      }
      const u = (low + inset - a[axis]) / delta, v = (high - inset - a[axis]) / delta;
      entry = Math.max(entry, Math.min(u, v));
      exit = Math.min(exit, Math.max(u, v));
    }
    if (entry <= exit) coverage.push([entry, exit]);
  }
  let reached = 0;
  for (const [entry, exit] of coverage.sort((left, right) => left[0] - right[0])) {
    if (entry > reached + 1e-8) break;
    reached = Math.max(reached, exit);
    if (reached >= 1) return true;
  }
  return false;
}

// Entry fraction for a segment crossing a wall's thickness or the stairwell opening.
function enters(a, b, box, padding) {
  const left = box.minX - padding, right = box.maxX + padding;
  const top = box.minY - padding, bottom = box.maxY + padding;
  if (Math.max(a.x, b.x) < left || Math.min(a.x, b.x) > right
      || Math.max(a.y, b.y) < top || Math.min(a.y, b.y) > bottom) return null;
  const dx = b.x - a.x, dy = b.y - a.y;
  const nearX = dx ? ((dx > 0 ? left : right) - a.x) / dx : 0;
  const farX = dx ? ((dx > 0 ? right : left) - a.x) / dx : 1;
  const nearY = dy ? ((dy > 0 ? top : bottom) - a.y) / dy : 0;
  const farY = dy ? ((dy > 0 ? bottom : top) - a.y) / dy : 1;
  const entry = Math.max(0, nearX, nearY);
  return entry <= Math.min(1, farX, farY) ? entry : null;
}

function entersWall(a, b, wall, padding) {
  const broad = enters(a, b, wall.bounds, padding * (wall.diagonal ? Math.SQRT2 : 1));
  if (broad === null || !wall.diagonal) return broad;
  const { ux, uy, bounds } = wall.diagonal;
  const local = location => {
    const x = location.x - wall.a.x, y = location.y - wall.a.y;
    return point(x * ux + y * uy, y * ux - x * uy);
  };
  return enters(local(a), local(b), bounds, padding);
}

const walkCorridors = [...roads, ...footpaths]
  .filter(({ a, b, stair }) => !a.floor && !b.floor && !stair)
  .map(({ a, b, width }) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    return { a, dx, dy, lengthSquared: dx * dx + dy * dy, half: width ? width / 2 + 4 : 9,
      bounds: rectangle(a.x, a.y, b.x, b.y) };
  });
const steepGround = groundSlope(w, h, groundAt, (x, y) => {
  if (bridgeAt(x, y)) return true;
  const location = point(x, y);
  if (buildings.some(({ bounds }) => contains(bounds, location, -12))) return true;
  if (gradedPads.some(({ location: center, radius }) => distance(location, center) <= radius)) return true;
  return walkCorridors.some(({ a, dx, dy, lengthSquared, half, bounds }) => {
    if (!contains(bounds, location, -half)) return false;
    const px = x - a.x, py = y - a.y;
    const t = unitFraction((px * dx + py * dy) / (lengthSquared || 1));
    return (px - dx * t) ** 2 + (py - dy * t) ** 2 <= half ** 2;
  });
});
const clearGroundSlope = (x, y) => !steepGround(x, y);

export function canWalk(a, b, gates = bothOpen) {
  const { minX, maxX, minY, maxY } = playableBounds;
  if (a.ramp || b.ramp || (a.floor || null) !== (b.floor || null)) return false;
  if (a.floor) {
    const mine = caveFloors[a.floor];
    if (mine) return minePassageClear(mine, a, b, 0.55);
    const tower = towerBuildings[a.floor];
    return !!tower && containsBeveled(tower.platform, tower.platformBevel, a)
      && containsBeveled(tower.platform, tower.platformBevel, b)
      && enters(a, b, tower.opening, 1) === null;
  }
  if (b.x < minX || b.x > maxX || b.y < minY || b.y > maxY) return false;
  if (enters(a, b, frostCaveThreshold, 0) !== null) return false;
  for (const structure of structures) {
    if (enters(a, b, structure.bounds, 10) === null) continue;
    if (structure.stairs && enters(a, b, structure.stairs, 1) !== null) return false;
    for (const wall of structure.walls) {
      if (wall.gateSide && gates[wall.gateSide]) continue;
      if (entersWall(a, b, wall, wall.thickness / 2 + 2) !== null) return false;
    }
  }
  const steps = Math.max(1, Math.ceil(distance(a, b) / 12));
  const dx = (b.x - a.x) / steps, dy = (b.y - a.y) / steps;
  let previousDeck = bridgeAt(a.x, a.y);
  for (let i = 1; i <= steps; i++) {
    const x = a.x + dx * i, y = a.y + dy * i;
    const deck = bridgeAt(x, y);
    if (!deck && groundAt(x, y) - valleyFloors[Math.round(y)] > 62) return false;
    if (deck !== previousDeck && Math.abs(elevationAt(x, y) - elevationAt(x - dx, y - dy)) > 20) return false;
    previousDeck = deck;
  }
  return groundSamplesClear(a, b, clearGroundSlope);
}

export function sight(x, y, height, tx, ty, targetHeight, gates = bothOpen) {
  const a = { x, y }, b = { x: tx, y: ty };
  for (const structure of structures) {
    if (enters(a, b, structure.bounds, 5) === null) continue;
    for (const slab of structure.slabs) {
      if ((height >= slab.y) === (targetHeight >= slab.y)) continue;
      const t = (slab.y - height) / (targetHeight - height);
      const cross = point(x + (tx - x) * t, y + (ty - y) * t);
      if (containsBeveled(slab.bounds, slab.bevel ?? 0, cross)
          && (!slab.opening || !contains(slab.opening, cross))) return false;
    }
    for (const wall of structure.walls) {
      if (wall.gateSide && gates[wall.gateSide]) continue;
      const t = entersWall(a, b, wall, wall.thickness / 2);
      if (t === null) continue;
      if (height + (targetHeight - height) * t < structure.base + wall.height) return false;
    }
  }
  const steps = Math.ceil(distance(a, b) / 34);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (groundAt(x + (tx - x) * t, y + (ty - y) * t)
      > height + (targetHeight - height) * t) return false;
  }
  return true;
}

const segments = [...roads, ...footpaths];
const vertices = [...new Set(segments.flatMap(({ a, b }) => [a, b]))];
const roadVertices = new Set(roads.flatMap(({ a, b }) => [a, b]));
const links = vertices.map(() => []);
const routeGoalCosts = new Map();
for (const { a, b, gateSide, stair, width } of segments) {
  if (!stair && !canWalk(a, b, bothOpen)) continue;
  const start = vertices.indexOf(a), end = vertices.indexOf(b);
  const edge = { cost: distance(a, b) + (stair ? 24 : 0), gateSide, foot: !width };
  links[start].push({ next: end, ...edge });
  links[end].push({ next: start, ...edge });
}

export function routeBetween(origin, goal, gates = bothOpen, followRoads = false) {
  if (!followRoads && canWalk(origin, goal, gates)) return [goal];
  const originId = vertices.indexOf(origin), goalId = vertices.indexOf(goal);
  const costs = vertices.map((vertex, i) => {
    if (followRoads && !roadVertices.has(vertex)) return Infinity;
    if (followRoads && originId >= 0) return i === originId ? 0 : Infinity;
    return canWalk(origin, vertex, gates) ? distance(origin, vertex) : Infinity;
  });
  // Formation slots and objectives are stable across frames even when different
  // soldiers approach them. Only the connections from their current positions change.
  const goalKey = [goal.x, goal.y, goal.floor || '', goal.ramp || '',
    Number(!!gates.p), Number(!!gates.e), followRoads ? goalId : 'direct'].join(':');
  let remaining = routeGoalCosts.get(goalKey);
  if (!remaining) {
    remaining = vertices.map((vertex, i) => {
      if (followRoads && !roadVertices.has(vertex)) return Infinity;
      if (followRoads && goalId >= 0) return i === goalId ? 0 : Infinity;
      return canWalk(vertex, goal, gates) ? distance(vertex, goal) : Infinity;
    });
    if (routeGoalCosts.size >= 384) routeGoalCosts.delete(routeGoalCosts.keys().next().value);
    routeGoalCosts.set(goalKey, remaining);
  }
  const previous = vertices.map(() => -1);
  const visited = vertices.map(() => false);
  let best = -1, bestCost = Infinity;
  for (;;) {
    let next = -1, low = bestCost;
    for (let i = 0; i < costs.length; i++) {
      if (!visited[i] && costs[i] < low) { next = i; low = costs[i]; }
    }
    if (next < 0) break;
    visited[next] = true;
    if (low + remaining[next] < bestCost) {
      best = next;
      bestCost = low + remaining[next];
    }
    for (const edge of links[next]) {
      if (followRoads && edge.foot) continue;
      if (edge.gateSide && !gates[edge.gateSide]) continue;
      if (visited[edge.next] || low + edge.cost >= costs[edge.next]) continue;
      costs[edge.next] = low + edge.cost;
      previous[edge.next] = next;
    }
  }
  if (best < 0) return [];
  const path = goalId === best ? [] : [goal];
  for (let i = best; i >= 0; i = previous[i]) {
    if (distance(vertices[i], origin) > 0.01) path.push(vertices[i]);
  }
  return path.reverse();
}
