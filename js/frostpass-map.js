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
    bevel: tower.bevel * frostpassScale,
    approach: worldPoint(tower.approach),
    entry: worldPoint(tower.entry),
    stairApproach: worldPoint(tower.stairApproach),
    landing: worldPoint(tower.landing),
    stair: {
      id, a: worldPoint(tower.stair.a), b: worldPoint(tower.stair.b),
      ...(id === 'slate-beacon' && { entryTolerance: 12 }),
    },
    sentry: worldPoint(tower.sentry, { range: tower.sentry.range * frostpassScale }),
  },
]));

function worldCave(cave) {
  return {
    floor: cave.floor,
    chamber: worldPoint(cave.chamber),
    path: cave.path.map(point => worldPoint(point)),
    portal: { id: cave.floor, a: worldPoint(cave.portal.a), b: worldPoint(cave.portal.b) },
  };
}

export const mineInteriors = Object.fromEntries(Object.entries(layout.mineInteriors).map(([id, mine]) => [
  id, { ...worldCave(mine), attendant: worldPoint(mine.attendant) },
]));
export const frostCave = {
  ...worldCave(layout.frostCave),
  entrance: worldPoint(layout.frostCave.portal.a, {
    id: layout.frostCave.id, name: layout.frostCave.name, cameraBuilding: layout.frostCave.id,
  }),
};
const caveFloors = Object.fromEntries(layout.caves.map(cave => [cave.floor, cave]));
export const isCaveFloor = floor => Object.hasOwn(caveFloors, floor);
export const transitions = Object.fromEntries([
  ...Object.values(towerBuildings).map(tower => tower.stair),
  ...Object.values(mineInteriors).map(mine => mine.portal),
  frostCave.portal,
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
export const southBuildingViews = layout.southBuildings.map(({ id, name, x, y }) =>
  worldPoint({ id, name, x, y }, { cameraBuilding: id }));
export const ridgeRedoubt = worldPoint(layout.ridgeRedoubt.yard, {
  id: layout.ridgeRedoubt.id, name: layout.ridgeRedoubt.name, cameraBuilding: layout.ridgeRedoubt.id,
});
export const westSummit = worldPoint(layout.westSummit, {
  height: layout.terrainElevationAt(layout.westSummit.x, layout.westSummit.y) * frostpassScale,
});
export const passes = layout.passes.map(pass => worldPoint(pass));
function worldBridge(bridge) {
  return worldPoint(bridge, {
    a: worldPoint(bridge.a), b: worldPoint(bridge.b),
    width: bridge.width * frostpassScale, span: bridge.span * frostpassScale,
  });
}
export const northBridge = worldBridge(layout.northBridge);
export const snowlineBridge = worldBridge(layout.snowlineBridge);
export const roadSegments = layout.roadSegments.map(road => ({
  ...road, a: worldPoint(road.a), b: worldPoint(road.b), width: road.width * frostpassScale,
}));

export const valleyCenterAt = y => layout.valleyCenterAt(y / frostpassScale) * frostpassScale;
export const valleyHalfWidthAt = y => layout.valleyHalfWidthAt(y / frostpassScale) * frostpassScale;
export const groundAt = (x, y) => layout.groundAt(x / frostpassScale, y / frostpassScale) * frostpassScale;
export const elevationAt = (x, y, entity) =>
  layout.elevationAt(x / frostpassScale, y / frostpassScale, entity) * frostpassScale;
export const { contains, containsBeveled } = layout;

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
  return isCaveFloor(a.floor || b.floor) ? null : transitionBetween(a, b);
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
  const cave = caveFloors[a.floor];
  if (cave) return layout.minePassageClear(cave, layoutPoint(a), layoutPoint(b));
  if (isCaveFloor(a.ramp)) return true;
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
const roadDestinations = [...objectives, ...Object.values(captainPosts), ...landmarks, ridgeRedoubt,
  northBridge, snowlineBridge, frostCave.entrance, ...passes,
  ...Object.values(forts).map(fort => fort.supply)];

export const approachDistances = Object.fromEntries(Object.entries(forts).map(([side, { spawn }]) => [
  side, new Map([
    ...roadDestinations.map(site => [site.id, marchLength(spawn, towerBuildings[site.id]?.approach ?? site, true)]),
    ...keeps.map(keep => [keep.id, marchLength(spawn, keep.approach, true) + keep.interior]),
  ]),
]));
