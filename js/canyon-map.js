import * as layout from './canyon-layout.js';

export { canyonYard, onSameFloor, segmentDistance } from './canyon-layout.js';
export const canyonScale = 2;

const toWorld = value => value * canyonScale;
const toLayout = value => value / canyonScale;

export const canyonBounds = { w: toWorld(layout.canyonBounds.w), h: toWorld(layout.canyonBounds.h) };
export const canyonLevels = Object.fromEntries(
  Object.entries(layout.canyonLevels).map(([name, height]) => [name, toWorld(height)]),
);

function scaleRect(rect, scale = canyonScale) {
  return { left: rect.left * scale, right: rect.right * scale,
    top: rect.top * scale, bottom: rect.bottom * scale };
}

// 坡道端点、旗座路线和寻路网格共享同一个世界坐标路点。
const worldPoints = new WeakMap();
const layoutPoints = new WeakMap();
function worldPoint(point) {
  const cached = worldPoints.get(point);
  if (cached) return cached;
  const world = {
    ...point, x: toWorld(point.x), y: toWorld(point.y),
    ...(point.r != null && { r: toWorld(point.r) }),
    ...(point.spread != null && { spread: toWorld(point.spread) }),
    ...(point.height != null && { height: toWorld(point.height) }),
    ...(point.hut && { hut: scaleRect(point.hut) }),
    ...(point.footprint && { footprint: scaleRect(point.footprint), entry: worldPoint(point.entry),
      wallHeight: toWorld(point.wallHeight), doorHalf: toWorld(point.doorHalf) }),
  };
  worldPoints.set(point, world);
  layoutPoints.set(world, point);
  return world;
}

function layoutPoint(point) {
  return layoutPoints.get(point) ?? { x: toLayout(point.x), y: toLayout(point.y), floor: point.floor };
}

function worldDeck(deck) {
  return {
    ...deck, ...scaleRect(deck), height: toWorld(deck.height),
    ...(deck.openings && { openings: deck.openings.map(hole => scaleRect(hole)) }),
  };
}

function worldWall(wall) {
  return {
    ...wall, a: worldPoint(wall.a), b: worldPoint(wall.b), bounds: scaleRect(wall.bounds),
    baseA: toWorld(wall.baseA), baseB: toWorld(wall.baseB), height: toWorld(wall.height),
    thickness: toWorld(wall.thickness), length: toWorld(wall.length),
  };
}

const worldLinks = new Map();
const layoutLinks = new WeakMap();
function worldLink(link) {
  const world = { ...link, a: worldPoint(link.a), b: worldPoint(link.b), width: toWorld(link.width) };
  worldLinks.set(link, world);
  layoutLinks.set(world, link);
  return world;
}

function worldHeadquarters(camp) {
  const links = camp.links.map(worldLink);
  const yardRoads = camp.yardRoads.map(path => path.map(worldPoint));
  return {
    ...camp, links, jumps: camp.jumps.map(worldLink),
    decks: camp.decks.map(worldDeck), walls: camp.walls.map(worldWall), graveDeck: worldDeck(camp.graveDeck),
    tunnel: {
      ...camp.tunnel, width: toWorld(camp.tunnel.width), branch: worldLinks.get(camp.tunnel.branch),
      points: camp.tunnel.points.map(worldPoint), path: camp.tunnel.path.map(worldPoint),
    },
    ridge: camp.ridge.map(worldPoint), flank: camp.flank.map(worldPoint), corners: camp.corners.map(worldPoint),
    sideRoads: camp.sideRoads.map(path => path.map(worldPoint)),
    yardRoads, outbuildings: camp.outbuildings.map(worldPoint),
    gradedRoad: camp.gradedRoad && { ...camp.gradedRoad, path: yardRoads.at(-1) },
    flag: worldPoint(camp.flag), start: worldPoint(camp.start), grave: worldPoint(camp.grave),
    altar: worldPoint(camp.altar), holding: worldPoint(camp.holding), guard: worldPoint(camp.guard),
    lookouts: camp.lookouts.map(worldPoint), buffs: camp.buffs.map(worldPoint),
  };
}

export const headquarters = { p: worldHeadquarters(layout.headquarters.p), e: worldHeadquarters(layout.headquarters.e) };
export const canyonBuffs = layout.canyonBuffs.map(worldPoint);
const worldFeature = feature => ({ ...worldPoint(feature), rx: toWorld(feature.rx), ry: toWorld(feature.ry) });
export const canyonHollows = layout.canyonHollows.map(worldFeature);
export const canyonCover = layout.canyonCover.map(worldFeature);
export const midfield = layout.midfield.map(worldPoint);
export const routes = layout.routes.map(route => route.map(worldPoint));

export function canyonRim(y) {
  const { west, east } = layout.canyonRim(toLayout(y));
  return { west: toWorld(west), east: toWorld(east) };
}

export const dryGroundAt = (x, y) => layout.dryGroundAt(toLayout(x), toLayout(y));
export const groundAt = (x, y) => toWorld(layout.groundAt(toLayout(x), toLayout(y)));
export const roadStrengthAt = (x, y) => layout.roadStrengthAt(toLayout(x), toLayout(y));

export function elevationAt(x, y, entity) {
  const ramp = entity?.ramp;
  const surface = ramp ? { ramp: layoutLinks.get(ramp) ?? {
    a: layoutPoint(ramp.a), b: layoutPoint(ramp.b), jump: ramp.jump,
  } } : entity;
  return toWorld(layout.elevationAt(toLayout(x), toLayout(y), surface));
}

export function hutWalls(buff) {
  const site = layoutPoints.get(buff) ?? {
    ...layoutPoint(buff), side: buff.side, height: toLayout(buff.height), hut: scaleRect(buff.hut, 1 / canyonScale),
  };
  return layout.hutWalls(site).map(worldWall);
}

export const canWalk = (a, b) => layout.canWalk(layoutPoint(a), layoutPoint(b));
export const canMountAt = unit => unit.ramp ? Boolean(unit.ramp.outer) : layout.canMountAt(layoutPoint(unit));
export const sight = (x, y, height, tx, ty, targetHeight) => layout.sight(
  toLayout(x), toLayout(y), toLayout(height), toLayout(tx), toLayout(ty), toLayout(targetHeight),
);

export const findLink = (a, b) => worldLinks.get(layout.findLink(layoutPoints.get(a), layoutPoints.get(b)));

export function routeBetween(origin, goal) {
  const destination = layoutPoint(goal);
  return layout.routeBetween(layoutPoint(origin), destination)
    .map(point => point === destination ? goal : worldPoint(point));
}
