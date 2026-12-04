const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const { Frostpass, createFrostpassRules } = require('../frostpass.js');
const {
  approachDistances, canWalk, captainPosts, contains, crossings, elevationAt, forts, frostpassBounds, groundAt,
  landmarks, mineInteriors, objectives, passes, playableBounds, referenceElevation, riverCenterAt, riverHalfWidthAt,
  roadSegments, routeBetween, stairBetween, towerBuildings, transitionBetween, valleyCenterAt, valleyHalfWidthAt, westSummit,
} = require('../js/frostpass-map.js');
const layout = require('../js/frostpass-layout.js');
const previousScale = Math.sqrt(17 / 7) * 1.12;

const source = ['data.js', 'arathi-terrain.js', 'sim.js']
  .map(file => readFileSync(join(__dirname, '..', file), 'utf8')).join('\n');
const { createSimulation, lineupForMode, makeSquad } = new Function(source + '\nreturn { createSimulation, lineupForMode, makeSquad };')();

function start(profile) {
  const sim = createSimulation(createFrostpassRules(profile));
  sim.reset();
  return sim;
}

function add(sim, side) {
  return sim.add(side, 'melee', 'steady', null, 'warrior');
}

function place(unit, point) {
  unit.x = point.x;
  unit.y = point.y;
  unit.floor = point.floor || null;
  unit.ramp = point.ramp || null;
  unit.transit = unit.frostRoute = null;
}

function tickObjectives(sim, seconds) {
  for (let i = 0; i < seconds; i++) {
    sim.t++;
    sim.afterProjectiles(1);
  }
}

test('3.3.5a 参考援军应用于矿场、哨塔和前线队长', () => {
  const sim = start('wotlk');
  assert.deepEqual(sim.score, { p: 600, e: 600 });
  assert.equal(sim.scoreTarget, 600);
  const mine = sim.mines.find(node => node.owner === 'p');
  assert.equal(mine.reinforceAt, 45);
  sim.score.p = 599;
  sim.t = 44;
  sim.afterProjectiles(0);
  assert.equal(sim.score.p, 599);
  sim.t = 45;
  sim.afterProjectiles(0);
  assert.equal(sim.score.p, 600);

  const tower = sim.towers.find(node => node.owner === 'p');
  assert.equal(sim.reinforcementRules.burnTime, 240);
  tower.burningBy = 'e';
  tower.burningUntil = sim.t;
  sim.afterProjectiles(0);
  assert.equal(tower.destroyed, true);
  assert.equal(sim.score.p, 525);
  sim.kill(sim.captains.p, null);
  assert.equal(sim.score.p, 425);
});

function pathLength(path) {
  return path.slice(1).reduce((total, point, i) =>
    total + Math.hypot(point.x - path[i].x, point.y - path[i].y), 0);
}

function claimPoint(sim, unit, point) {
  if (point.sentry && !point.sentry.dead) sim.kill(point.sentry, null);
  place(unit, point);
  sim.afterProjectiles(0);
  assert.equal(point.channeler, unit);
  tickObjectives(sim, Frostpass.captureTime);
}

function addRatedArmies(sim, rng) {
  for (const side of Frostpass.sides) {
    const lineup = lineupForMode('rated', rng, Frostpass.size, [10, 8, 6, 10, 6]);
    for (const u of makeSquad(null, rng, lineup, Frostpass.size)) sim.add(side, u.role, u.trait, null, u.cls);
  }
  sim.interleave();
}

function seededRandom(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function playThrough(sim, maxTime, onSnapshot) {
  const events = new Set();
  let nextSample = 0;
  while (sim.t < maxTime && !sim.over) {
    sim.step(1 / 20);
    if (sim.t < nextSample && !sim.over) continue;
    nextSample = Math.floor(sim.t) + 1;
    for (const event of sim.frostEvents) events.add(event.text);
    onSnapshot?.(sim);
  }
  return events;
}

function walkTo(sim, unit, goal, seconds = 30) {
  const heights = [];
  for (let i = 0; i < seconds * 30; i++) {
    if ((unit.floor || null) === (goal.floor || null) && !unit.ramp
        && Math.hypot(unit.x - goal.x, unit.y - goal.y) < 1) return heights;
    sim.t += 1 / 30;
    sim.goTo(unit, goal, 1 / 30);
    if (unit.ramp) heights.push(elevationAt(unit.x, unit.y, unit));
  }
  assert.fail('单位未抵达目标楼层和坐标 ' + (goal.name ?? JSON.stringify(goal)));
}

test('霜狼山谷南北扩展，堡垒和两类哨塔按各自尺寸生成', () => {
  const previousHeight = 2320 * previousScale;
  const scale = 2 * previousScale;
  assert.deepEqual(frostpassBounds, { w: 1520 * scale, h: 2600 * scale });
  const fortDimensions = { p: [250, 245], e: [260, 235] };
  for (const side of Frostpass.sides) {
    const { gate, hall } = forts[side];
    const authored = layout.forts[side];
    assert.deepEqual([authored.width, authored.depth], fortDimensions[side]);
    assert.equal(groundAt(forts[side].x, forts[side].y), authored.base * scale);
    assert.equal(gate.width, authored.gate.width * scale);
    assert.ok(Math.abs(hall.maxX - hall.minX - (authored.hall.maxX - authored.hall.minX) * scale) < 1e-9);
    assert.ok(Math.abs(hall.maxY - hall.minY - (authored.hall.maxY - authored.hall.minY) * scale) < 1e-9);
  }
  for (const flag of objectives.filter(node => node.kind === 'tower')) {
    const authored = layout.towerBuildings[flag.id];
    const { approach, stair } = towerBuildings[flag.id];
    const { bounds, door, rise } = authored;
    assert.deepEqual([bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, rise],
      flag.supplyTower ? [72, 68, 34] : [92, 88, 46]);
    assert.ok(Math.abs(pathLength([stair.a, stair.b]) - pathLength([authored.stair.a, authored.stair.b]) * scale) < 1e-9);
    assert.equal(elevationAt(flag.x, flag.y, flag), (authored.base + authored.rise) * scale);
    assert.ok(Math.abs(groundAt(flag.x, flag.y) - layout.groundAt(authored.flag.x, authored.flag.y) * scale) < 1e-9);
    const crossesDoor = offset => canWalk({ x: approach.x + offset * scale, y: approach.y },
      { x: approach.x + offset * scale, y: authored.entry.y * scale });
    assert.equal(crossesDoor(door.width / 2 - 6), true, flag.name);
    assert.equal(crossesDoor(door.width / 2 - 2), false, flag.name);
  }
  const sim = start();
  assert.equal(sim.timeLimit, 900);
  const unit = add(sim, 'e');
  place(unit, forts.e.spawn);
  assert.ok(unit.y > previousHeight);
  assert.ok(canWalk(unit, forts.e.spawn, sim.fortGates));
  const from = { x: unit.x, y: unit.y };
  sim.clampBounds();
  assert.equal(unit.y, from.y);
  sim.goTo(unit, forts.e.rally, 1);
  assert.ok(unit.y > previousHeight, '南端行军超出了旧地图边界');
  assert.ok(Math.abs(pathLength([from, unit]) - 40.74) < 1e-9);
  for (let i = 0; i < (sim.mountCastTime + 1) * 20; i++) sim.step(1 / 20);
  assert.ok(unit.y > previousHeight);
  assert.ok(pathLength([from, unit]) > 1);
});

test('谷底、复活高台、塔顶、堡垒大厅和西脊峰采用同一参考高程', () => {
  const sites = [
    [landmarks[0], 50],
    [objectives.find(node => node.id === 'bridge-camp'), 80],
    [objectives.find(node => node.id === 'snow-beacon'), 180],
    [forts.p.commander, 220],
    [forts.e.commander, 260],
    [westSummit, 360],
  ];
  for (const [site, target] of sites) {
    const actual = referenceElevation(site);
    assert.ok(Math.abs(actual - target) < 1, (site.name ?? '大厅') + '高程为 ' + actual);
  }
  const peak = layout.westSummit;
  assert.equal(layout.terrainElevationAt(peak.x, peak.y), peak.height);
  for (const offset of [-32, 32]) {
    assert.ok(layout.terrainElevationAt(peak.x + offset, peak.y) < peak.height);
    assert.ok(layout.terrainElevationAt(peak.x, peak.y + offset) < peak.height);
  }
  assert.equal(layout.canWalk(layout.landmarks[0], peak), false);
});

test('双方从出生区沿实际寻路到谷心的开局耗时差不超过 15%', () => {
  const sim = start();
  const unit = add(sim, 'p');
  const center = sim.graveyards.find(node => node.id === 'bridge-camp');
  const snowfield = layout.landmarks.find(site => site.id === 'windplain');
  const scale = 2 * previousScale;
  assert.ok(groundAt(center.x, center.y) - groundAt(snowfield.x * scale, snowfield.y * scale) > 50);
  const times = Object.values(forts).map(({ spawn }) => {
    place(unit, spawn);
    const startAt = sim.t;
    walkTo(sim, unit, center, 150);
    return sim.t - startAt;
  });
  assert.ok(Math.max(...times) <= Math.min(...times) * 1.15, `双方行军耗时为 ${times.join(' 和 ')} 秒`);
});

test('五处复活营地和两端出生区的落点均为可通行平地', () => {
  const graveyards = objectives.filter(node => node.kind === 'graveyard');
  assert.equal(graveyards.length, 5);
  const spawns = [...graveyards.map(node => ({ ...node, spread: 15 })), forts.p.spawn, forts.e.spawn];
  const gates = { p: false, e: false };
  for (const spawn of spawns) {
    const floor = groundAt(spawn.x, spawn.y);
    for (let i = 0; i < 32; i++) {
      const angle = i * Math.PI / 16, radius = 12 + spawn.spread;
      const spot = { x: spawn.x + Math.cos(angle) * radius, y: spawn.y + Math.sin(angle) * radius };
      assert.ok(canWalk(spawn, spot, gates) && canWalk(spot, spawn, gates), spawn.name);
      assert.ok(Math.abs(groundAt(spot.x, spot.y) - floor) < 0.2, spawn.name);
    }
  }
});

test('两翼通道能绕过谷心，双向连接各自河岸的战术据点', () => {
  const upper = crossings[0];
  const eastBank = { x: upper.x + upper.span / 2, y: upper.y };
  const routes = [
    [passes[0], towerBuildings['snow-beacon'].approach, landmarks[0], -1],
    [passes[1], eastBank, towerBuildings['rime-beacon'].approach, 1],
  ];
  for (const [pass, north, south, bank] of routes) {
    for (const [from, to] of [[north, pass], [pass, south], [south, pass], [pass, north]]) {
      const path = routeBetween(from, to, undefined, true);
      assert.equal(path.at(-1), to);
      assert.ok(path.every((p, i) => canWalk(path[i - 1] ?? from, p)));
      assert.ok(path.every(p => bank * (p.x - riverCenterAt(p.y)) > riverHalfWidthAt(p.y)));
    }
  }
});

test('八塔、五处复活点、两矿和两座队长岗均可达，开局矿道距离相近', () => {
  const mineLengths = [];
  for (const side of Frostpass.sides) {
    const distances = approachDistances[side];
    assert.ok([...distances.values()].every(Number.isFinite));
    const towers = objectives.filter(node => node.kind === 'tower' && node.owner === side);
    assert.equal(towers.length, 4);
    const rear = towers.filter(node => node.supplyTower).map(node => distances.get(node.id));
    const front = towers.filter(node => !node.supplyTower).map(node => distances.get(node.id));
    assert.equal(rear.length, 2);
    assert.ok(Math.max(...rear) < Math.min(...front));
    const mine = objectives.find(node => node.homeSide === side);
    mineLengths.push(distances.get(mine.id));
    const captain = captainPosts[side];
    const outpost = objectives.find(node => node.frontline && node.owner === side);
    assert.ok(pathLength([captain, outpost]) < 275);
    assert.ok(canWalk(captain, outpost));
  }
  assert.ok(Math.max(...mineLengths) <= Math.min(...mineLengths) * 1.05);
  const [snowfield, ridge] = landmarks;
  assert.ok(groundAt(ridge.x, ridge.y) - groundAt(snowfield.x, snowfield.y) > 120);
});

test('松脊关道接通谷口主路，入口两侧岩坡阻挡直穿', () => {
  const [north, pass, south] = layout.pineGorgeRoad;
  assert.equal(layout.passes.find(({ id }) => id === 'pine-gorge'), pass);
  for (const [from, to] of [[north, south], [south, north]]) {
    assert.deepEqual(layout.routeBetween(from, to, undefined, true), [pass, to]);
  }
  const approachGrade = layout.groundAt(north.x, north.y);
  for (const offset of [-66, 66]) {
    const ridge = { x: north.x + offset, y: north.y };
    assert.ok(layout.groundAt(ridge.x, ridge.y) - approachGrade > 75);
    assert.equal(layout.canWalk(north, ridge), false);
  }
});

test('两端营地通过纵深谷道相通，两侧山岭高出谷底并阻挡通行', () => {
  const { p: { spawn: north }, e: { spawn: south } } = forts;
  const length = south.y - north.y;
  assert.ok(length > frostpassBounds.h / 2);
  assert.ok(length > Math.abs(south.x - north.x) * 2);
  const valleyLength = playableBounds.maxY - playableBounds.minY;
  assert.ok(forts.p.y < playableBounds.minY + valleyLength * 0.11);
  assert.ok(forts.e.y > playableBounds.maxY - valleyLength * 0.11);
  for (const { a, b } of roadSegments) {
    assert.ok(canWalk(a, b) && canWalk(b, a), `道路中断：${a.x},${a.y} → ${b.x},${b.y}`);
  }

  assert.equal(canWalk(north, south), false);
  const path = routeBetween(north, south, undefined, true);
  assert.deepEqual(path.at(-1), south);
  assert.ok(path.filter(point => point.y > north.y + length / 4 && point.y < south.y - length / 4).length >= 2);
  assert.ok(path.every((point, i) => canWalk(path[i - 1] ?? north, point)));
  for (const site of objectives) {
    for (const from of [south, north]) {
      assert.equal(routeBetween(from, site, undefined, !site.floor).at(-1), site, `营地无法到达${site.name}`);
    }
  }

  const valley = crossings[1];
  const center = valleyCenterAt(valley.y);
  const slopeOffset = valleyHalfWidthAt(valley.y) + 2 * 115;
  for (const direction of [-1, 1]) {
    const ridge = { x: center + slopeOffset * direction, y: valley.y };
    assert.ok(groundAt(ridge.x, ridge.y) - groundAt(valley.x, valley.y) > 100);
    assert.equal(canWalk(valley, ridge), false);
  }
});

test('南北前哨可被夺取，复活资格跟随当前控制方', () => {
  for (const profile of ['standard', 'classic']) {
    const sim = start(profile);
    const frontlines = sim.graveyards.filter(node => node.frontline);
    assert.deepEqual(frontlines.map(node => [node.id, node.owner]), [['north-frontline', 'p'], ['south-frontline', 'e']]);
    const previousOwner = add(sim, 'p');
    const attacker = add(sim, 'e');
    const [site] = frontlines;

    place(previousOwner, site);
    sim.kill(previousOwner, attacker);
    assert.equal(sim.spawnPoint(previousOwner).id, site.id);
    claimPoint(sim, attacker, site);
    assert.equal(site.owner, 'e');
    assert.notEqual(sim.spawnPoint(previousOwner).id, site.id);

    place(attacker, site);
    sim.kill(attacker, null);
    assert.equal(sim.spawnPoint(attacker).id, site.id);
  }
});

test('谷心高台是唯一中立复活点，控制方改变时交接复活资格', () => {
  for (const side of Frostpass.sides) {
    const sim = start();
    const neutral = sim.graveyards.filter(node => !node.owner);
    assert.deepEqual(neutral.map(node => node.id), ['bridge-camp']);
    const [camp] = neutral;
    const unit = add(sim, side);
    claimPoint(sim, unit, camp);
    sim.kill(unit, null);
    assert.equal(sim.spawnPoint(unit).id, camp.id);
    camp.contested = true;
    assert.notEqual(sim.spawnPoint(unit).id, camp.id);
  }
});

test('冰沟经桥面或冰渡穿越，隔岸寻路会绕开冰面', () => {
  for (const crossing of crossings) {
    const { x, y, span, width, kind } = crossing;
    const banks = [{ x: x - span / 2, y }, { x: x + span / 2, y }];
    assert.ok(canWalk(...banks));
    const aboveBed = elevationAt(x, y) - groundAt(x, y);
    if (kind === 'ford') assert.equal(aboveBed, 0);
    else assert.ok(aboveBed > 50, crossing.name + '桥面应架在冰沟上方');
    for (const bank of banks) assert.ok(elevationAt(bank.x, bank.y) - groundAt(bank.x, bank.y) < 3);
    const beyondDeck = y + width / 2 + 1;
    assert.equal(elevationAt(x, beyondDeck), groundAt(x, beyondDeck));
  }

  const [upstream, middle] = crossings;
  const end = upstream.y + upstream.width / 2;
  const start = middle.y - middle.width / 2;
  assert.ok(end < start);
  const y = (start + end) / 2;
  const x = riverCenterAt(y);
  const ice = riverHalfWidthAt(y);
  assert.ok(ice > 0);
  const west = { x: x - ice - 12, y };
  const east = { x: x + ice + 12, y };
  assert.equal(canWalk(west, east), false);
  const path = routeBetween(west, east);
  assert.ok(path.length > 1);
  assert.deepEqual(path.at(-1), east);
  assert.ok(path.every((point, i) => canWalk(path[i - 1] ?? west, point)));
});

test('两座矿洞从地面双向通行，转角能挡弹，宠物跟随单位进出', () => {
  for (const [id, cave] of Object.entries(mineInteriors)) {
    const sim = start();
    const site = sim.mines.find(node => node.id === id);
    const hunter = sim.add('p', 'ranged', 'steady', null, 'bmhunter');
    const foe = add(sim, 'e');
    const { portal, chamber } = cave;
    const home = { x: site.x, y: site.y };
    for (const [from, to] of [[home, chamber], [chamber, home]]) {
      const path = routeBetween(from, to, sim.fortGates);
      assert.equal(path.at(-1), to);
      assert.ok(path.length > 3);
      assert.ok(path.some((next, i) => transitionBetween(path[i - 1] ?? from, next)?.id === cave.floor));
      assert.ok(path.every((next, i) =>
        canWalk(path[i - 1] ?? from, next, sim.fortGates) || transitionBetween(path[i - 1] ?? from, next)));
    }
    place(hunter, home);
    hunter.mounted = true;
    const entering = walkTo(sim, hunter, chamber, 60);
    assert.ok(entering.length > 2 && entering.at(-1) < entering[0]);
    assert.equal(hunter.mounted, false);
    assert.equal(sim.canMountAt(hunter), false);
    const pet = hunter.pet;
    const follow = goal => {
      for (let step = 0; step < 600 && (pet.floor !== (goal.floor ?? null) || pet.ramp
          || pathLength([pet, goal]) > 2); step++) {
        sim.t += 1 / 30;
        sim.movePet(pet, goal, goal.x, goal.y, 1 / 30);
      }
      assert.equal(pet.floor, goal.floor ?? null);
      assert.ok(pathLength([pet, goal]) < 2);
    };
    place(pet, home);
    follow(hunter);

    place(foe, portal.b);
    const shot = {
      origin: sim.mapPosition(foe), originX: foe.x, originY: foe.y,
      originHeight: elevationAt(foe.x, foe.y, foe) + 12,
    };
    assert.equal(canWalk(foe, hunter), false);
    assert.equal(sim.canAffect(foe, hunter), false);
    assert.equal(sim.projectileSight(shot, hunter), false);
    sim.displace(foe, hunter.x, hunter.y);
    assert.ok(pathLength([foe, hunter]) > 100);
    place(foe, { ...chamber, y: chamber.y + 8 });
    assert.equal(sim.canHit(hunter, foe), true);
    assert.equal(sim.canAffect(hunter, foe), true);
    hunter.frostOrder = { label: '巡查', point: chamber };
    sim.act(hunter, 1 / 30);
    assert.equal(hunter.tgt, foe);
    assert.equal(hunter.state, 'fight');
    place(foe, { ...chamber, floor: null });
    assert.equal(sim.canAffect(hunter, foe), false);
    assert.equal(sim.canHit(hunter, foe), false);

    walkTo(sim, hunter, home, 60);
    follow(hunter);
    assert.equal(sim.canMountAt(hunter), true);
  }
});

test('矿室军资保持洞层，可拾取运出，洞内单位没有夺矿资格', () => {
  const sim = start();
  const site = sim.mines[0];
  const { chamber } = mineInteriors[site.id];
  const collector = add(sim, 'e'), defender = add(sim, 'p');
  place(defender, chamber);
  place(collector, chamber);
  sim.kill(defender, collector);
  const [cargo] = sim.salvage;
  assert.equal(cargo.floor, chamber.floor);
  place(collector, { ...chamber, floor: null });
  collector.frostOrder = { point: cargo, salvage: cargo };
  sim.afterProjectiles(0);
  assert.equal(cargo.carrier, null);
  place(collector, chamber);
  sim.afterProjectiles(0);
  assert.equal(cargo.carrier, collector);
  assert.equal(site.channeler, null);
  walkTo(sim, collector, site, 60);
  sim.afterProjectiles(0);
  assert.equal(cargo.floor, null);
  place(collector, forts.e.supply);
  sim.afterProjectiles(0);
  assert.equal(sim.salvageDelivered.e, 1);
  assert.equal(sim.salvage.includes(cargo), false);
});

test('后勤巡查单位在矿室和洞口往返，并可改派附近争夺中的矿洞', () => {
  const sim = start();
  const roster = Array.from({ length: 40 }, () => add(sim, 'p'));
  const [home, disputed] = sim.mines;
  const scout = roster[27];
  const { chamber, portal } = mineInteriors[home.id];
  sim.allocate();
  assert.equal(scout.frostOrder.point, chamber);
  place(scout, chamber);
  sim.allocate();
  sim.t += 10;
  sim.allocate();
  assert.equal(scout.frostOrder.point, portal.a);
  walkTo(sim, scout, portal.a, 60);
  sim.allocate();
  sim.t += 6;
  sim.allocate();
  assert.equal(scout.frostOrder.point, chamber);
  place(scout, disputed);
  disputed.contested = true;
  sim.allocate();
  assert.equal(scout.frostOrder.point, mineInteriors[disputed.id].chamber);
});

test('完整堡门封锁行军，破门后绕过回廊进入大厅且墙体仍挡住视线', () => {
  const sim = start();
  for (const side of Frostpass.sides) {
    const { rally, commander } = forts[side];
    assert.deepEqual(routeBetween(rally, commander, sim.fortGates), []);
    assert.equal(sim.canAffect(rally, commander), false);
    sim.fortGates[side] = true;
    const path = routeBetween(rally, commander, sim.fortGates);
    assert.equal(path.at(-1), commander);
    assert.ok(path.length > 1 && path.every((p, i) => canWalk(path[i - 1] ?? rally, p, sim.fortGates)));
    assert.equal(sim.canAffect(rally, commander), false);
    const authored = layout.forts[side];
    assert.equal(layout.canWalk(authored.yard, authored.bastions[0]), false);
    for (const [court, gallery, hall] of authored.entries) {
      assert.ok(layout.canWalk(court, gallery) && layout.canWalk(gallery, hall));
    }
  }
});

test('所有哨塔都能由塔门进出并沿楼梯双向连续升降', () => {
  const sim = start();
  const unit = add(sim, 'p');
  for (const tower of sim.towers) {
    const authored = layout.towerBuildings[tower.id];
    const { maxX, minY } = authored.bounds;
    const corner = { x: maxX - 1, y: minY + 1 };
    const room = { x: maxX - 21, y: minY + 21 };
    assert.ok(layout.canWalk(corner, { x: maxX + 6, y: minY - 3 }), tower.name);
    assert.equal(layout.canWalk(corner, room), false, tower.name);
    assert.equal(layout.sight(corner.x, corner.y, authored.base + 8,
      room.x, room.y, authored.base + 8), false, tower.name);
    const clippedDeck = { x: authored.platform.maxX - 1, y: authored.platform.minY + 1, floor: tower.id };
    assert.equal(layout.canWalk(authored.flag, clippedDeck), false, tower.name);
    const { approach, stair } = towerBuildings[tower.id];
    const path = routeBetween(approach, tower, sim.fortGates);
    assert.ok(path.some((point, i) => stairBetween(path[i - 1] ?? approach, point)), tower.name);
    assert.ok(path.every((point, i) => canWalk(path[i - 1] ?? approach, point, sim.fortGates)
      || stairBetween(path[i - 1] ?? approach, point)));
    assert.equal(canWalk(stair.a, stair.b, sim.fortGates), false);
    place(unit, approach);
    const up = walkTo(sim, unit, tower);
    assert.equal(unit.floor, tower.id);
    assert.ok(up.length > 8 && up.every((height, i) => i === 0 || height >= up[i - 1]));
    assert.ok(elevationAt(tower.x, tower.y, unit) - groundAt(tower.x, tower.y) > 60);
    const down = walkTo(sim, unit, approach);
    assert.equal(unit.floor, null);
    assert.ok(down.length > 8 && down.every((height, i) => i === 0 || height <= down[i - 1]));
  }
});

test('AI 从塔门登楼击败守卫并在二楼点火，烧毁后仍能下楼撤离', () => {
  const sim = start();
  const tower = sim.towers.find(node => node.id === 'rime-beacon');
  const { approach } = towerBuildings[tower.id];
  for (let i = 0; i < 8; i++) add(sim, 'p');
  const attacker = sim.add('p', 'melee', 'steady', { hp: 5, atk: 12 }, 'warrior');
  const defender = add(sim, 'e');
  place(attacker, { x: tower.x, y: tower.y });
  place(defender, { x: tower.x + 1, y: tower.y });
  sim.afterProjectiles(0);
  assert.equal(tower.channeler, null);
  place(attacker, tower);
  sim.afterProjectiles(0);
  assert.equal(tower.contested, true);
  assert.equal(tower.channeler, null);
  place(attacker, approach);
  sim.allocate();
  assert.equal(attacker.frostOrder.point.id, tower.id);

  let reachedStairs = false, foughtSentry = false;
  for (let i = 0; i < 900 && !tower.burningBy; i++) {
    sim.step(1 / 30);
    reachedStairs ||= attacker.ramp === tower.id;
    foughtSentry ||= attacker.floor === tower.id && tower.sentry.lastHitId === attacker.id;
  }
  assert.ok(reachedStairs && foughtSentry && tower.sentry.dead);
  assert.equal(attacker.floor, tower.id);
  assert.equal(tower.burningBy, 'p');
  tickObjectives(sim, Frostpass.burnTime);
  assert.equal(tower.destroyed, true);
  assert.equal(tower.channeler, null);
  assert.ok(walkTo(sim, attacker, approach).length > 8);
});

test('守军接到着火警报后从室外上楼灭火', () => {
  const sim = start();
  const tower = sim.towers[0];
  const attacker = add(sim, 'e');
  const defender = add(sim, 'p');
  claimPoint(sim, attacker, tower);
  place(attacker, forts.e.spawn);
  place(defender, towerBuildings[tower.id].approach);
  sim.allocate();
  assert.equal(defender.frostOrder.point, tower);
  while (sim.t < tower.burningUntil && tower.burningBy) sim.step(1 / 30);
  assert.equal(tower.burningBy, null);
  assert.equal(tower.destroyed, false);
  assert.equal(defender.floor, tower.id);
  assert.ok(sim.frostEvents.some(event => event.text.includes('扑灭' + tower.name)));
});

test('楼层隔开伤害、治疗和弹道，击退受墙和楼板约束', () => {
  const sim = start();
  const tower = sim.towers[0];
  const { bounds, stair } = towerBuildings[tower.id];
  const upper = add(sim, 'p');
  const lower = add(sim, 'e');
  place(upper, tower);
  place(lower, { x: upper.x, y: upper.y });
  assert.equal(sim.canAffect(lower, upper), false);
  assert.equal(sim.canHit(lower, upper), false);
  assert.equal(sim.distanceBetween(lower, upper), Infinity);
  const shot = { origin: sim.mapPosition(lower), originX: lower.x, originY: lower.y,
    originHeight: elevationAt(lower.x, lower.y, lower) + 12 };
  assert.equal(sim.projectileSight(shot, upper), false);
  assert.equal(sim.sight(shot.originX, shot.originY, shot.originHeight,
    upper.x, upper.y, elevationAt(upper.x, upper.y, upper) + 12), false);
  place(lower, { ...tower, x: tower.x - 8 });
  assert.equal(sim.canHit(lower, upper), true);
  sim.displace(upper, bounds.maxX + 35, upper.y);
  assert.ok(upper.x < bounds.maxX && upper.floor === tower.id);
  place(upper, stair.b);
  sim.displace(upper, stair.a.x, stair.a.y);
  assert.ok(upper.y < stair.a.y - 20);
  place(lower, { x: tower.x, y: tower.y });
  sim.displace(lower, bounds.maxX + 35, lower.y);
  assert.ok(lower.x < bounds.maxX && lower.floor === null);
});

test('军资按楼层回收，楼梯掉落落在最近平台，宠物可以走楼梯跟随', () => {
  const sim = start();
  const tower = sim.towers[0];
  const { approach, stair } = towerBuildings[tower.id];
  const hunter = sim.add('e', 'ranged', 'steady', null, 'bmhunter');
  const upstairs = add(sim, 'p');
  const downstairs = add(sim, 'p');
  place(upstairs, tower);
  place(downstairs, { x: tower.x, y: tower.y });
  sim.kill(upstairs, hunter);
  sim.kill(downstairs, hunter);
  assert.deepEqual(sim.salvage.map(piece => piece.floor), [tower.id, null]);
  const rider = add(sim, 'p');
  place(rider, { ...stair.b, y: stair.b.y + 4, ramp: tower.id });
  sim.kill(rider, hunter);
  const landingCargo = sim.salvage.find(piece => piece.x === stair.b.x && piece.y === stair.b.y);
  assert.equal(landingCargo?.floor, tower.id);

  place(hunter, approach);
  const pet = sim.summonPet(hunter);
  place(hunter, tower);
  for (let i = 0; i < 180 && pet.floor !== tower.id; i++) {
    sim.t += 1 / 30;
    sim.movePet(pet, hunter, pet.x, pet.y, 1 / 30);
  }
  assert.equal(pet.floor, tower.id);
  const cargo = sim.salvage[0];
  hunter.frostOrder = { point: cargo, salvage: cargo };
  place(hunter, { x: cargo.x, y: cargo.y });
  sim.afterProjectiles(0);
  assert.equal(cargo.carrier, null);
  place(hunter, cargo);
  sim.afterProjectiles(0);
  assert.equal(cargo.carrier, hunter);
});

test('后防哨塔焚毁消耗援军，攻坚哨塔控制堡门和指挥官防护', () => {
  const sim = start();
  const rearTower = sim.towers.find(node => node.owner === 'p' && node.supplyTower);
  const outerTower = sim.towers.find(node => node.owner === 'p' && !node.supplyTower);
  const attacker = add(sim, 'e');
  claimPoint(sim, attacker, rearTower);
  tickObjectives(sim, Frostpass.burnTime);
  assert.equal(rearTower.destroyed, true);
  assert.equal(sim.score.p, Frostpass.reinforcements - Frostpass.towerLoss);
  assert.equal(sim.fortGates.p, false);
  assert.equal(sim.commanders.p.pDr, 2 * Frostpass.towerProtection);
  claimPoint(sim, attacker, outerTower);
  tickObjectives(sim, Frostpass.burnTime);
  assert.equal(sim.fortGates.p, true);
  assert.equal(sim.commanders.p.pDr, Frostpass.towerProtection);
});

test('旗手受伤、受控、离开或受到争夺时重置读条', () => {
  const sim = start();
  const [tower] = sim.towers;
  const attacker = add(sim, 'e');
  const defender = add(sim, 'p');
  sim.kill(tower.sentry, null);
  place(attacker, tower);
  sim.afterProjectiles(0);
  assert.equal(tower.channeler, attacker);
  tickObjectives(sim, 2);
  assert.equal(tower.progress, 0.4);
  sim.hurt(attacker, 1, defender);
  assert.equal(tower.progress, 0);
  assert.equal(attacker.capNode, null);

  tickObjectives(sim, 2);
  assert.equal(tower.channeler, attacker);
  sim.stun(attacker, 2, defender);
  sim.afterProjectiles(0);
  assert.equal(tower.channeler, null);

  tickObjectives(sim, 3);
  assert.equal(tower.channeler, attacker);
  place(attacker, towerBuildings[tower.id].stair.b);
  sim.afterProjectiles(0);
  assert.equal(tower.channeler, null);

  tickObjectives(sim, 1);
  place(attacker, tower);
  place(defender, tower);
  tickObjectives(sim, 5);
  assert.equal(tower.contested, true);
  assert.equal(tower.burningBy, null);
});

test('守方可为攻坚哨塔灭火，焚毁扣 50 援军并移除 30% 指挥官减伤', () => {
  const sim = start();
  const [tower, secondTower] = sim.towers.filter(node => node.owner === 'p');
  const attacker = add(sim, 'e');
  const defender = add(sim, 'p');
  sim.kill(tower.sentry, null);
  sim.kill(secondTower.sentry, null);
  place(attacker, tower);
  sim.afterProjectiles(0);
  tickObjectives(sim, 4);
  assert.equal(tower.burningBy, null);
  tickObjectives(sim, 1);
  assert.equal(tower.burningUntil - sim.t, 30);
  assert.equal(sim.fortGates.p, false);

  place(attacker, forts.e.spawn);
  place(defender, tower);
  sim.afterProjectiles(0);
  tickObjectives(sim, 5);
  assert.equal(tower.burningUntil, 0);
  assert.equal(sim.score.p, 400);

  place(defender, forts.p.spawn);
  place(attacker, tower);
  sim.afterProjectiles(0);
  tickObjectives(sim, 5);
  place(attacker, secondTower);
  tickObjectives(sim, 29);
  assert.equal(tower.destroyed, false);
  tickObjectives(sim, 1);
  assert.equal(tower.destroyed, true);
  assert.equal(sim.fortGates.p, true);
  assert.equal(sim.score.p, 350);
  assert.equal(sim.commanders.p.pDr, 0.30);
  tickObjectives(sim, 6);
  assert.equal(secondTower.destroyed, true);
  assert.equal(sim.commanders.p.pDr, 0);
  assert.equal(sim.score.p, 300);
});

test('指挥官能承伤、免硬控和位移，阵亡后优先结算且没有复活', () => {
  const sim = start();
  const leader = sim.commanders.p;
  const enemy = add(sim, 'e');
  const hp = leader.hp;
  sim.hurt(leader, 100, enemy);
  sim.hurt(leader, 100, enemy, 'frost');
  assert.equal(leader.hp, hp - 80);
  assert.equal(sim.stun(leader, 3, enemy), 0);
  sim.castTactical(enemy, leader, { kind: 'cyclone', dur: 4 });
  assert.equal(leader.cycloneT, 0);
  sim.displace(leader, leader.x + 70, leader.y);
  assert.equal(leader.x, forts.p.commander.x);

  sim.kill(leader, enemy);
  sim.score.e = 0;
  sim.checkEnd();
  assert.deepEqual([sim.reason, sim.winner, leader.respawnAt], ['commander', 'e', Infinity]);
});

test('堡内近卫可选敌交战，阵亡不会复活或增加正式损失', () => {
  const sim = start();
  const enemy = add(sim, 'e');
  for (const side of Frostpass.sides) {
    assert.equal(sim.guards[side].length, 2);
    for (const guard of sim.guards[side]) {
      assert.equal(guard.npc, 'guard');
      assert.equal(guard.side, side);
      assert.deepEqual([guard.x, guard.y], [guard.guardPost.x, guard.guardPost.y]);
    }
  }
  const [guard] = sim.guards.p;
  place(enemy, { x: guard.x - 9, y: guard.y });
  sim.allocate();
  sim.act(guard, 1 / 30);
  assert.equal(guard.tgt, enemy);
  assert.equal(guard.state, 'fight');
  const protection = sim.commanders.p.pDr;
  sim.kill(guard, enemy);
  assert.equal(sim.score.p, Frostpass.reinforcements);
  assert.equal(sim.commanders.p.pDr, protection);
  assert.equal(sim.salvage.length, 0);
  assert.match(sim.frostEvents.at(-1).text, /黑松战团击败.+隘门卫长/);
  sim.step(Frostpass.respawn);
  assert.equal(guard.dead, true);
});

test('前线队长守卫各自岗哨，常规阵亡损失援军，经典围攻仍由指挥官决胜', () => {
  for (const profile of ['standard', 'classic']) {
    const sim = start(profile);
    for (const side of Frostpass.sides) {
      const captain = sim.captains[side];
      const post = captainPosts[side];
      assert.deepEqual([captain.x, captain.y], [post.x, post.y]);
      const attacker = add(sim, side === 'p' ? 'e' : 'p');
      place(attacker, { x: post.x + 8, y: post.y });
      sim.act(captain, 1 / 30);
      assert.equal(captain.tgt, attacker);
      assert.equal(captain.state, 'fight');
      const score = sim.score[side];
      sim.kill(captain, attacker);
      sim.kill(captain, attacker);
      assert.equal(sim.score[side], score - (sim.isClassic ? 0 : Frostpass.captainLoss));
      assert.equal(captain.respawnAt, Infinity);
      sim.checkEnd();
      assert.equal(sim.over, false);
    }
  }
});

test('攻城组破门后途经前院进入大厅并在室内攻击指挥官或近卫', () => {
  const sim = start();
  const attackers = Array.from({ length: 17 }, () => add(sim, 'p'));
  const lead = attackers.at(-1);
  const decoy = add(sim, 'e');
  const fort = forts.e;
  place(lead, { x: fort.gate.x - 36, y: fort.gate.y });
  place(decoy, { x: lead.x + 8, y: lead.y });
  sim.fortGates.e = true;
  sim.towers.find(node => node.owner === 'e').destroyed = true;
  sim.allocate();
  assert.equal(lead.frostOrder.siegeFort, fort);

  sim.act(lead, 1 / 30);
  assert.equal(lead.tgt, null);
  let sawCourtyard = false;
  for (let i = 0; i < 540 && !lead.tgt?.npc; i++) {
    sim.t += 1 / 30;
    sim.act(lead, 1 / 30);
    sawCourtyard ||= contains(fort.bounds, lead) && !contains(fort.hall, lead);
  }
  assert.ok(sawCourtyard && contains(fort.hall, lead, 2));
  assert.ok(lead.tgt?.npc && contains(fort.hall, lead.tgt));
});

test('波次复活选最近的友军安全营地，双方耗尽或限时按援军结算', () => {
  const sim = start();
  const man = add(sim, 'p');
  const camp = sim.graveyards.find(node => node.owner === 'p');
  place(man, camp);
  sim.kill(man, null);
  assert.equal(sim.score.p, 399);
  assert.equal(man.respawnAt, 12);
  assert.equal(sim.spawnPoint(man).id, camp.id);
  camp.contested = true;
  assert.equal(sim.spawnPoint(man), forts.p.spawn);
  camp.contested = false;

  sim.step(11);
  assert.equal(man.dead, true);
  sim.step(1);
  assert.equal(man.dead, false);
  assert.deepEqual([...sim.revivalPulses], [[camp.serviceId, sim.t]]);

  sim.score = { p: 0, e: 0 };
  sim.checkEnd();
  assert.deepEqual([sim.reason, sim.winner], ['reinforcements', 'draw']);

  const second = start();
  second.t = second.timeLimit;
  second.score.e--;
  second.checkEnd();
  assert.deepEqual([second.reason, second.winner], ['time', 'p']);
});

test('矿车需要护卫才前进，单矿不重复出车，连续 3 秒无人护卫会被截毁', () => {
  const sim = start();
  for (const site of objectives.filter(node => node.kind === 'mine')) {
    for (const fort of Object.values(forts)) {
      const path = routeBetween(site, fort.spawn, sim.fortGates, true);
      assert.equal(path.at(-1), fort.spawn);
      assert.ok(path.every((point, i) => !point.floor && canWalk(path[i - 1] ?? site, point, sim.fortGates)));
    }
  }
  const mine = sim.mines[0];
  sim.mines[1].dispatchAt = Infinity;
  const enemy = add(sim, 'e');
  const guard = add(sim, 'p');
  mine.owner = 'p';
  mine.dispatchAt = 45;
  tickObjectives(sim, 44);
  assert.equal(sim.wagons.length, 0);
  tickObjectives(sim, 46);
  assert.equal(sim.wagons.length, 1);
  const [wagon] = sim.wagons;
  assert.deepEqual([wagon.x, wagon.y], [mine.x, mine.y]);
  place(enemy, wagon);
  tickObjectives(sim, 2);
  assert.equal(wagon.interceptProgress, 2 / 3);
  place(guard, wagon);
  sim.afterProjectiles(0);
  assert.equal(wagon.interceptProgress, 0);
  place(guard, forts.p.spawn);
  tickObjectives(sim, 3);
  assert.equal(sim.wagons.length, 0);
  assert.match(sim.frostEvents.at(-1).text, /截毁矿车/);

  place(enemy, forts.e.spawn);
  sim.afterProjectiles(0);
  assert.equal(sim.wagons.length, 1);
  const [delivery] = sim.wagons;
  sim.score.p = 391;
  const from = { x: delivery.x, y: delivery.y };
  const travelTime = Math.ceil(pathLength([from, ...delivery.path]) / 53);
  for (let i = 0; i < travelTime; i++) {
    place(guard, delivery);
    tickObjectives(sim, 1);
    if (i === 0) assert.ok(Math.abs(pathLength([from, delivery]) - 53) < 1e-9);
    assert.equal(sim.wagons.includes(delivery), i < travelTime - 1);
  }
  assert.equal(sim.wagons.length, 0);
  assert.equal(sim.score.p, 400);
  assert.equal(sim.readiness.p, 1);
});

test('常规矿场按周期补员，易手从新周期开始且援军有上限', () => {
  const sim = start();
  const [north, south] = sim.mines;
  assert.deepEqual([north.owner, south.owner], ['p', 'e']);
  north.dispatchAt = south.dispatchAt = south.reinforceAt = Infinity;
  const interval = Frostpass.mineReinforcementInterval;
  const supply = Frostpass.mineReinforcements;
  const maximum = sim.scoreTarget;
  sim.score = { p: maximum - 12, e: maximum - 2 };
  tickObjectives(sim, interval - 1);
  assert.equal(sim.score.p, maximum - 12);
  tickObjectives(sim, 1);
  const previousScore = maximum - 12 + supply;
  assert.equal(sim.score.p, previousScore);
  claimPoint(sim, add(sim, 'e'), north);
  assert.equal(north.reinforceAt, sim.t + interval);
  tickObjectives(sim, interval - 1);
  assert.deepEqual(sim.score, { p: previousScore, e: maximum - 2 });
  tickObjectives(sim, 1);
  assert.deepEqual(sim.score, { p: previousScore, e: maximum });
  sim.score.e = 0;
  tickObjectives(sim, interval);
  assert.equal(sim.score.e, 0);
});

test('军械站开放期和只领一次奖励受限，支援小队同一时间只保留一组', () => {
  const sim = start();
  const soldier = add(sim, 'p');
  const hidden = add(sim, 'e');
  const armory = sim.armory;
  place(soldier, armory);
  place(hidden, forts.p.rally);
  hidden.stealth = true;
  sim.t = 89;
  sim.afterProjectiles(0);
  assert.equal(armory.open, false);
  tickObjectives(sim, 1);
  assert.equal(armory.closesAt, 135);
  tickObjectives(sim, 5);
  assert.equal(sim.readiness.p, 2);
  assert.equal(armory.owner, 'p');
  assert.equal(armory.opensAt, 185);
  const [flight] = sim.reconFlights;
  assert.equal(flight.side, 'p');
  assert.equal(flight.endAt - flight.startAt, 24);
  assert.equal(hidden.seenBy[soldier.id], sim.t + 4);
  assert.equal(sim.seenBySide(hidden, 'p'), true);
  assert.equal(sim.seenBySide(hidden, 'e'), false);
  assert.equal(hidden.stealth, true);
  place(hidden, forts.e.spawn);
  tickObjectives(sim, 4);
  assert.equal(sim.seenBySide(hidden, 'p'), false);
  const previousRoute = [layout.forts.p.rally, layout.objectives.find(node => node.id === armory.id), layout.forts.e.rally];
  const previousSpeed = pathLength(previousRoute) * previousScale / 12;
  assert.ok(Math.abs(pathLength([flight.path[0], flight]) - previousSpeed * 4) < 1e-9);
  tickObjectives(sim, 19);
  assert.equal(sim.reconFlights[0], flight);
  tickObjectives(sim, 1);
  assert.equal(sim.reconFlights.length, 0);

  sim.readiness.p = 6;
  sim.afterProjectiles(0);
  const supports = () => sim.units.filter(unit => unit.npc === 'support' && !unit.dead);
  const first = supports();
  assert.equal(first.length, 3);
  assert.ok(first.every(unit => unit.departAt === sim.t + 116));
  sim.afterProjectiles(0);
  assert.equal(sim.readiness.p, 3);
  assert.deepEqual(supports(), first);
  place(soldier, forts.p.spawn);
  sim.t = 185;
  sim.afterProjectiles(0);
  assert.equal(armory.open, true);
  assert.equal(armory.owner, null);
  sim.t = 230;
  sim.afterProjectiles(0);
  assert.equal(armory.open, false);
  assert.equal(armory.opensAt, 320);

  sim.t = first[0].departAt;
  sim.afterProjectiles(0);
  assert.ok(first.every(unit => unit.dead && unit.respawnAt === Infinity));
  assert.equal(supports().length, 3);
  assert.equal(sim.readiness.p, 0);
});

test('敌方正式队员掉落军资，后勤捡取、死亡后交接、运回营地积攒战备', () => {
  const sim = start();
  const roster = Array.from({ length: 40 }, () => add(sim, 'p'));
  const enemy = add(sim, 'e');
  const drop = sim.graveyards.find(node => node.owner === 'p');
  sim.t = Frostpass.wagonInterval;
  sim.afterProjectiles(0);
  assert.equal(sim.wagons.length, 2);
  for (let i = 0; i < Frostpass.salvageCost; i++) {
    const victim = add(sim, 'e');
    place(victim, drop);
    sim.kill(victim, roster[0]);
  }
  const [cargo] = sim.salvage;
  assert.equal(sim.salvage.length, 1);
  assert.equal(cargo.amount, 4);
  assert.equal(cargo.side, 'p');
  const [collector, backup] = roster.slice(24, 26);
  place(collector, drop);
  place(backup, drop);

  sim.armory.open = true;
  sim.allocate();
  assert.equal(collector.frostOrder.salvage, undefined);
  sim.armory.open = false;
  sim.allocate();
  assert.equal(collector.frostOrder.salvage, cargo);
  collector.mounted = true;
  sim.afterProjectiles(0);
  assert.equal(cargo.carrier, collector);
  assert.equal(cargo.expiresAt, sim.t + 84);
  assert.equal(collector.mounted, false);
  assert.equal(sim.carriesObjective(collector), true);
  assert.equal(sim.prepareMount(collector, 1200), false);

  const secondDrop = forts.p.rally;
  place(collector, secondDrop);
  sim.kill(collector, enemy);
  assert.deepEqual([cargo.carrier, cargo.x, cargo.y], [null, secondDrop.x, secondDrop.y]);
  assert.equal(sim.carriesObjective(collector), false);
  place(backup, secondDrop);
  sim.allocate();
  sim.afterProjectiles(0);
  assert.equal(cargo.carrier, backup);
  place(backup, forts.p.supply);
  sim.afterProjectiles(0);
  assert.equal(sim.salvage.includes(cargo), false);
  assert.equal(sim.salvageDelivered.p, 4);
  assert.equal(sim.salvageReserve.p, 0);
  assert.equal(sim.readiness.p, 1);

  sim.t += Frostpass.salvageLifetime;
  sim.afterProjectiles(0);
  assert.deepEqual(sim.salvage, []);
});

test('常规 40 对 40 的 AI 分配战线、争夺目标并正常结算', () => {
  const rng = seededRandom(173);
  const random = Math.random;
  Math.random = rng;
  try {
    const sim = start();
    addRatedArmies(sim, rng);
    sim.step(1 / 20);
    for (const side of Frostpass.sides) {
      const roster = sim.units.filter(unit => unit.side === side && !unit.npc);
      assert.equal(roster.length, 40);
      const targets = new Set(roster.map(unit => unit.frostOrder.point));
      assert.equal(targets.size, 6);
      const mine = sim.mines.find(node => node.homeSide === side);
      assert.equal(roster.filter(unit => unit.frostOrder.point === mineInteriors[mine.id].chamber).length, 1);
      assert.ok(targets.has(sim.graveyards.find(node => node.frontline && node.owner === side)));
      assert.ok([...targets].some(point => point.id === (side === 'p' ? 'e' : 'p') + '-captain'));
      assert.ok(targets.has(sim.graveyards.find(node => node.id === 'bridge-camp')));
    }
    const camps = sim.graveyards.filter(node => node.frontline || node.id === 'bridge-camp');
    const reached = new Set();
    const flanks = new Set();
    const centerY = crossings[1].y;
    let foughtUpstairs = false, foughtInHall = false;
    const events = [...playThrough(sim, sim.timeLimit + 1, () => {
      for (const unit of sim.units) {
        if (unit.dead || unit.npc) continue;
        const target = unit.tgt;
        if (target?.lastHitId === unit.id && sim.t - target.lastHitT <= 1) {
          foughtUpstairs ||= Boolean(towerBuildings[unit.floor] && target.floor === unit.floor);
          foughtInHall ||= target.npc === 'commander' && contains(forts[target.side].hall, unit);
        }
        if (sim.t > 120) continue;
        for (const camp of camps) {
          if (Math.hypot(unit.x - camp.x, unit.y - camp.y) <= camp.radius) reached.add(camp.id);
        }
        const across = unit.x - riverCenterAt(unit.y);
        if (Math.abs(unit.y - centerY) <= 2 * 190 && Math.abs(across) >= 2 * 98) flanks.add(Math.sign(across));
      }
    })];
    for (const camp of camps) assert.ok(reached.has(camp.id), '首轮没有抵达' + camp.name);
    assert.equal(flanks.size, 2);
    assert.ok(foughtUpstairs && foughtInHall);
    assert.ok(events.some(event => /点燃.+哨塔/.test(event)));
    assert.ok(events.some(event => /军械站开放/.test(event)));
    assert.ok(events.some(event => event.includes('矿车到站')));
    assert.ok(events.some(event => event.includes('运抵军资')));
    assert.ok(sim.mines.some(mine => mine.owner));
    assert.equal(sim.over, true);
    assert.ok(['commander', 'reinforcements', 'time'].includes(sim.reason));
    assert.ok(sim.units.every(unit => Number.isFinite(unit.x) && Number.isFinite(unit.hp)));
  } finally {
    Math.random = random;
  }
});

test('经典围攻焚塔打开堡门并撤离对应近卫', () => {
  const sim = start('classic');
  const [first, second] = sim.towers.filter(node => node.owner === 'p');
  const attacker = add(sim, 'e');
  const [firstGuard, secondGuard] = sim.guards.p;
  const reserves = { ...sim.score };
  const kills = attacker.kills;

  claimPoint(sim, attacker, first);
  assert.equal(first.burningUntil - sim.t, Frostpass.burnTime);
  assert.equal(sim.fortGates.p, false);
  assert.equal(firstGuard.dead, false);
  tickObjectives(sim, Frostpass.burnTime);
  assert.equal(first.destroyed, true);
  assert.equal(sim.fortGates.p, true);
  assert.equal(firstGuard.dead, true);
  assert.equal(firstGuard.respawnAt, Infinity);
  assert.equal(secondGuard.dead, false);
  assert.equal(attacker.kills, kills);

  claimPoint(sim, attacker, second);
  tickObjectives(sim, Frostpass.burnTime);
  assert.equal(second.destroyed, true);
  assert.equal(secondGuard.dead, true);
  assert.ok(sim.guards.e.every(guard => !guard.dead));
  assert.deepEqual(sim.score, reserves);
});

test('经典围攻按复活波和墓地当前归属选择出生点', () => {
  const sim = start('classic');
  const man = add(sim, 'p');
  const enemy = add(sim, 'e');
  const camp = sim.graveyards.find(node => node.owner === 'p');
  const reserves = { ...sim.score };
  place(man, camp);
  sim.kill(man, enemy);
  assert.deepEqual(sim.score, reserves);
  assert.equal(man.respawnAt, Frostpass.respawn);
  assert.equal(sim.spawnPoint(man).id, camp.id);

  claimPoint(sim, enemy, camp);
  assert.equal(camp.owner, 'e');
  assert.equal(sim.spawnPoint(man), forts.p.spawn);
  while (sim.t + 1 / 20 < man.respawnAt) sim.step(1 / 20);
  assert.equal(man.dead, true);
  sim.step(1 / 20);
  assert.equal(man.dead, false);
  const spawn = forts.p.spawn;
  assert.ok(pathLength([man, spawn]) <= 12 + spawn.spread + man.speed / 20);
});

test('经典矿场单包生产，易手清库存，已取走矿料可接续回运', () => {
  const sim = start('classic');
  const [mine] = sim.mines;
  const firstOwner = add(sim, 'p');
  const carrier = add(sim, 'e');
  const backup = add(sim, 'e');
  const reserves = { ...sim.score };
  assert.equal(sim.armory, null);
  assert.equal(mine.stock, 0);

  claimPoint(sim, firstOwner, mine);
  place(firstOwner, forts.p.spawn);
  tickObjectives(sim, Frostpass.wagonInterval - 1);
  assert.equal(mine.stock, 0);
  tickObjectives(sim, 1);
  assert.equal(mine.stock, 4);
  tickObjectives(sim, 2 * Frostpass.wagonInterval);
  assert.equal(mine.stock, 4);
  assert.deepEqual(sim.wagons, []);

  claimPoint(sim, carrier, mine);
  assert.equal(mine.owner, 'e');
  assert.equal(mine.stock, 0);
  tickObjectives(sim, Frostpass.wagonInterval - 1);
  assert.equal(mine.stock, 0);
  tickObjectives(sim, 1);
  assert.equal(mine.stock, 4);

  carrier.frostOrder = { label: '拾取 · 矿料', point: mine, mine };
  sim.afterProjectiles(0);
  const cargo = carrier.salvageCargo;
  assert.equal(mine.stock, 0);
  assert.equal(cargo.kind, 'ore');
  assert.equal(cargo.amount, 4);
  assert.equal(cargo.carrier, carrier);

  const drop = { x: mine.x, y: mine.y + mine.radius + 10 };
  place(carrier, drop);
  claimPoint(sim, firstOwner, mine);
  assert.equal(mine.owner, 'p');
  assert.equal(cargo.carrier, carrier);

  sim.kill(carrier, firstOwner);
  assert.equal(cargo.carrier, null);
  place(backup, drop);
  backup.frostOrder = { label: '拾取 · 军资', point: cargo, salvage: cargo };
  sim.afterProjectiles(0);
  assert.equal(cargo.carrier, backup);
  place(backup, forts.e.supply);
  sim.afterProjectiles(0);
  assert.equal(backup.salvageCargo, null);
  assert.equal(sim.salvageDelivered.e, 4);
  assert.equal(sim.readiness.e, 1);
  assert.equal(sim.salvage.includes(cargo), false);
  assert.deepEqual(mine.lastDelivery, { time: sim.t, side: 'e' });
  assert.deepEqual(sim.score, reserves);
});

test('经典围攻按地面与空中顺序派遣支援并保留排队战备', () => {
  for (const side of Frostpass.sides) {
    const sim = start('classic');
    const support = () => sim.units.filter(unit => unit.npc === 'support' && !unit.dead);
    sim.readiness[side] = 4 * Frostpass.supportCost;
    sim.afterProjectiles(0);
    const firstTeam = support();
    assert.equal(firstTeam.length, 3);
    assert.ok(firstTeam.every(unit => unit.side === side));
    assert.deepEqual(sim.supportLaunches[side], { ground: 1, air: 0 });
    assert.equal(sim.nextSupport[side], 'air');

    sim.afterProjectiles(0);
    assert.equal(sim.reconFlights.filter(flight => flight.side === side).length, 1);
    assert.deepEqual(sim.supportLaunches[side], { ground: 1, air: 1 });
    assert.equal(sim.nextSupport[side], 'ground');
    sim.afterProjectiles(0);
    assert.deepEqual(support(), firstTeam);
    assert.equal(sim.readiness[side], 2 * Frostpass.supportCost);

    sim.t = firstTeam[0].departAt;
    sim.afterProjectiles(0);
    assert.ok(firstTeam.every(unit => unit.dead));
    assert.equal(support().length, 3);
    assert.deepEqual(sim.supportLaunches[side], { ground: 2, air: 1 });
    assert.deepEqual(sim.supportLaunches[side === 'p' ? 'e' : 'p'], { ground: 0, air: 0 });
    assert.equal(sim.readiness[side], Frostpass.supportCost);
  }
});

test('经典围攻通过指挥官决胜，零援军与常规限时不结束对局', () => {
  const sim = start('classic');
  assert.equal(sim.timeLimit, Infinity);
  sim.score = { p: 0, e: 0 };
  sim.t = Frostpass.time + 1;
  sim.step(1 / 60);
  assert.equal(sim.over, false);

  sim.kill(sim.commanders.e, null);
  sim.step(1 / 60);
  assert.deepEqual([sim.over, sim.reason, sim.winner], [true, 'commander', 'p']);

  const simultaneous = start('classic');
  simultaneous.kill(simultaneous.commanders.p, null);
  simultaneous.kill(simultaneous.commanders.e, null);
  simultaneous.step(1 / 60);
  assert.deepEqual([simultaneous.over, simultaneous.reason, simultaneous.winner], [true, 'commander', 'draw']);
});

test('经典围攻的 40 对 40 AI 回交两类资源并以指挥官决胜', () => {
  const random = Math.random;
  try {
    // 支援发射由独立测试覆盖，先检查长局能回运两类资源并通过指挥官决胜。
    let commanderWin = null;
    for (let attempt = 0; attempt < 8; attempt++) {
      const rng = seededRandom(attempt === 0 ? 11 : 38 + (attempt - 1) * 104729);
      Math.random = rng;
      const sim = start('classic');
      addRatedArmies(sim, rng);
      for (const side of Frostpass.sides) {
        assert.equal(sim.units.filter(unit => unit.side === side && !unit.npc).length, 40);
      }
      const events = [...playThrough(sim, sim.timeLimit)];
      if (sim.over && sim.reason === 'commander'
          && Frostpass.sides.includes(sim.winner)
          && Frostpass.sides.some(side => sim.commanders[side].dead)
          && ['矿料', '军资'].every(material => events.some(event => event.includes('运抵' + material)))) {
        commanderWin = sim;
        break;
      }
    }
    assert.ok(commanderWin, '8 个种子都没有打出「指挥官决胜 + 资源运抵」的完整结局');
  } finally {
    Math.random = random;
  }
});

test('隐身单位不能引导占领，现形后才有资格占点', () => {
  const sim = start();
  const hidden = add(sim, 'p');
  const [camp] = sim.graveyards.filter(node => !node.owner);

  place(hidden, camp);
  hidden.stealth = true;
  sim.afterProjectiles(0);
  assert.notEqual(camp.channeler, hidden);
  tickObjectives(sim, Frostpass.captureTime + 2);
  assert.notEqual(camp.owner, 'p');
  assert.equal(camp.channeler, null);

  hidden.stealth = false;   // 现形（出手/挨打等任意破潜途径）
  claimPoint(sim, hidden, camp);
  assert.equal(camp.owner, 'p');
});
