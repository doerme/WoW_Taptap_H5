import * as layout from './frostpass-layout.js';

export const { frostpassExpansion, frostpassScale } = layout;

export const frostpassBounds = {
  w: layout.frostpassBounds.w * frostpassScale,
  h: layout.frostpassBounds.h * frostpassScale,
};
export const playableBounds = {
  minX: layout.playableBounds.minX * frostpassScale,
  maxX: layout.playableBounds.maxX * frostpassScale,
  minY: layout.playableBounds.minY * frostpassScale,
  maxY: layout.playableBounds.maxY * frostpassScale,
};

// Preserve waypoint identity when a wagon is routed between authored road vertices.
const authoredPoints = new WeakMap();
function worldPoint(point, dimensions) {
  const world = { ...point, ...dimensions, x: point.x * frostpassScale, y: point.y * frostpassScale };
  authoredPoints.set(world, point);
  return world;
}

function layoutPoint(point) {
  return authoredPoints.get(point) ?? {
    x: point.x / frostpassScale, y: point.y / frostpassScale, floor: point.floor, ramp: point.ramp,
  };
}

function worldBounds(bounds) {
  return {
    minX: bounds.minX * frostpassScale, maxX: bounds.maxX * frostpassScale,
    minY: bounds.minY * frostpassScale, maxY: bounds.maxY * frostpassScale,
  };
}

export const forts = Object.fromEntries(Object.entries(layout.forts).map(([side, fort]) => [
  side, worldPoint(fort, {
    width: fort.width * frostpassScale,
    depth: fort.depth * frostpassScale,
    bounds: worldBounds(fort.bounds),
    hall: worldBounds(fort.hall),
    gate: worldPoint(fort.gate, { width: fort.gate.width * frostpassScale }),
    commander: worldPoint(fort.commander),
    approach: worldPoint(fort.approach),
    spawn: worldPoint(fort.spawn, { spread: fort.spawn.spread * frostpassScale, serviceId: 'frostpass-base-' + side }),
    rally: worldPoint(fort.rally),
    supply: worldPoint(fort.supply, { radius: fort.supply.radius * frostpassScale }),
    guardPosts: fort.guardPosts.map(post => worldPoint(post, { range: post.range * frostpassScale })),
  }),
]));

export const towerBuildings = Object.fromEntries(Object.entries(layout.towerBuildings).map(([id, tower]) => [
  id, {
    bounds: worldBounds(tower.bounds),
    approach: worldPoint(tower.approach),
    stair: { id, a: worldPoint(tower.stair.a), b: worldPoint(tower.stair.b) },
    sentry: worldPoint(tower.sentry, { range: tower.sentry.range * frostpassScale }),
  },
]));

export const mineInteriors = Object.fromEntries(Object.entries(layout.mineInteriors).map(([id, mine]) => [
  id, {
    floor: mine.floor,
    chamber: worldPoint(mine.chamber),
    attendant: worldPoint(mine.attendant),
    path: mine.path.map(point => worldPoint(point)),
    portal: { id: mine.floor, a: worldPoint(mine.portal.a), b: worldPoint(mine.portal.b) },
  },
]));
const caveFloors = Object.fromEntries(Object.values(layout.mineInteriors).map(mine => [mine.floor, mine]));
export const isMineFloor = floor => Boolean(caveFloors[floor]);
export const transitions = Object.fromEntries([
  ...Object.values(towerBuildings).map(tower => tower.stair),
  ...Object.values(mineInteriors).map(mine => mine.portal),
].map(transition => [transition.id, transition]));
export const transitionFraction = layout.transitionFraction;

export const objectives = layout.objectives.map(node => worldPoint(node, {
  radius: node.radius * frostpassScale,
  ...(node.kind === 'graveyard' && { serviceId: 'frostpass-grave-' + node.id }),
}));
export const captainPosts = Object.fromEntries(Object.entries(layout.captainPosts).map(([side, post]) => [
  side, worldPoint(post, { range: post.range * frostpassScale, bounds: worldBounds(post.bounds) }),
]));
export const landmarks = layout.landmarks.map(site => worldPoint(site));
export const westSummit = worldPoint(layout.westSummit, {
  height: layout.terrainElevationAt(layout.westSummit.x, layout.westSummit.y) * frostpassScale,
});
export const passes = layout.passes.map(pass => worldPoint(pass));
export const crossings = layout.crossings.map(crossing => worldPoint(crossing, {
  width: crossing.width * frostpassScale,
  span: crossing.span * frostpassScale,
}));
export const roadSegments = layout.roadSegments.map(road => ({
  ...road, a: worldPoint(road.a), b: worldPoint(road.b), width: road.width * frostpassScale,
}));

export const riverHalfWidth = layout.riverHalfWidth * frostpassScale;
export const valleyCenterAt = y => layout.valleyCenterAt(y / frostpassScale) * frostpassScale;
export const valleyHalfWidthAt = y => layout.valleyHalfWidthAt(y / frostpassScale) * frostpassScale;
export const riverCenterAt = y => layout.riverCenterAt(y / frostpassScale) * frostpassScale;
export const riverHalfWidthAt = y => layout.riverHalfWidthAt(y / frostpassScale) * frostpassScale;
export const iceAt = (x, y) => layout.iceAt(x / frostpassScale, y / frostpassScale);
export const groundAt = (x, y) => layout.groundAt(x / frostpassScale, y / frostpassScale) * frostpassScale;
export const elevationAt = (x, y, entity) =>
  layout.elevationAt(x / frostpassScale, y / frostpassScale, entity) * frostpassScale;
export const contains = layout.contains;

export function referenceElevation(site) {
  const point = layoutPoint(site);
  const elevation = site.id === westSummit.id ? layout.terrainElevationAt(point.x, point.y)
    : layout.towerBuildings[site.id]?.crownElevation ?? layout.elevationAt(point.x, point.y, point);
  return layout.yardsForHeight(elevation);
}

export function sameLevel(a, b) {
  return a?.ramp || b?.ramp ? a?.ramp === b?.ramp : (a?.floor || null) === (b?.floor || null);
}

export function stairBetween(a, b) {
  return isMineFloor(a.floor || b.floor) ? null : transitionBetween(a, b);
}

export function transitionBetween(a, b) {
  const transition = transitions[a.floor || b.floor];
  if (!transition || sameLevel(a, b) || a.ramp || b.ramp) return null;
  const from = a.floor ? transition.b : transition.a;
  const to = a.floor ? transition.a : transition.b;
  if ((a.floor || null) !== (from.floor || null) || (b.floor || null) !== (to.floor || null)) return null;
  return Math.hypot(a.x - from.x, a.y - from.y) <= 1 && Math.hypot(b.x - to.x, b.y - to.y) <= 1 ? transition : null;
}

export function canWalk(a, b, gates) {
  return layout.canWalk(layoutPoint(a), layoutPoint(b), gates);
}

export function sight(x, y, height, tx, ty, targetHeight, gates) {
  return layout.sight(x / frostpassScale, y / frostpassScale, height / frostpassScale,
    tx / frostpassScale, ty / frostpassScale, targetHeight / frostpassScale, gates);
}

export function combatSight(a, b, height, targetHeight, gates) {
  if (!sameLevel(a, b)) return false;
  const mine = caveFloors[a.floor];
  if (mine) return layout.minePassageClear(mine, layoutPoint(a), layoutPoint(b));
  if (isMineFloor(a.ramp)) return true;
  return sight(a.x, a.y, height, b.x, b.y, targetHeight, gates);
}

export function routeBetween(origin, goal, gates, followRoads) {
  const localGoal = layoutPoint(goal);
  return layout.routeBetween(layoutPoint(origin), localGoal, gates, followRoads)
    .map(point => point === localGoal ? goal : worldPoint(point));
}

function marchLength(origin, goal, followRoads) {
  const route = routeBetween(origin, goal, undefined, followRoads);
  if (route.at(-1) !== goal) return Infinity;
  return route.reduce((sum, point, i) => {
    const previous = route[i - 1] ?? origin;
    return sum + Math.hypot(point.x - previous.x, point.y - previous.y);
  }, 0);
}

const keeps = Object.entries(forts).map(([side, fort]) => ({
  id: 'commander-' + side, approach: fort.approach,
  interior: marchLength(fort.approach, fort.commander, false),
}));
const roadDestinations = [...objectives, ...Object.values(captainPosts), ...landmarks, ...passes, ...crossings,
  ...Object.values(forts).map(fort => fort.supply)];

export const approachDistances = Object.fromEntries(Object.entries(forts).map(([side, { spawn }]) => [
  side, new Map([
    ...roadDestinations.map(site => [site.id, marchLength(spawn, towerBuildings[site.id]?.approach ?? site, true)]),
    ...keeps.map(keep => [keep.id, marchLength(spawn, keep.approach, true) + keep.interior]),
  ]),
]));
