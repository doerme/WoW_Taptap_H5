const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js'].map(file => readFileSync(join(__dirname, '..', file), 'utf8'));
const {
  ArathiMap, ARATHI_SCALE, ARATHI_HEIGHT_UNIT, Sim, waterOutline, firstDropHeight, fallDamageAtHeight, lineupForMode, makeSquad,
  layoutNodes, layoutWaterLevel, bridgeDeck, createSimulation, ArathiRules, startGates,
} = new Function(scripts.join('\n') + `
  const Sim = createSimulation(ArathiRules);
  return {
    ArathiMap, ARATHI_SCALE, ARATHI_HEIGHT_UNIT, Sim, waterOutline,
    layoutNodes: NODES, layoutWaterLevel: WATER_LEVEL, bridgeDeck: BRIDGE_DECK, startGates: ARATHI_START_GATES,
    firstDropHeight, fallDamageAtHeight, lineupForMode, makeSquad, createSimulation, ArathiRules,
  };
`)();

const {
  bases: BASES, nodes: NODES, graveyards: ARATHI_GRAVEYARDS, ramps: RAMPS, field: FIELD, water: WATER,
  layerAt: heightAt, inWater: inRiver, groundAt: terrainElevationAt, elevationAt: surfaceElevationAt,
  shorePoint: waterShorePoint,
} = ArathiMap;
const WATER_LEVEL = layoutWaterLevel * ARATHI_SCALE;
const world = (x, y) => ({ x: x * ARATHI_SCALE, y: y * ARATHI_SCALE });
const dt = 1 / 60;
const node = id => NODES.find(n => n.id === id);
const objective = id => Sim.nodes.find(n => n.id === id);

test('模拟器规则按每秒每据点 5 分结算，争夺中的据点暂停产分', () => {
  const sim = createSimulation(ArathiRules);
  sim.reset();
  assert.equal(sim.scoreTarget, 2000);
  assert.equal(sim.timeLimit, 200);
  assert.equal(sim.nextRespawn, 3);
  assert.equal(sim.respawnEvery, 10);
  assert.equal(sim.assaultWindow, 12);
  const [first, second, third, fourth, last] = sim.nodes;
  first.owner = second.owner = third.owner = 'p';
  fourth.owner = last.owner = 'e';
  sim.updateResourceScore(0.49);
  assert.deepEqual(sim.score, { p: 0, e: 0 });
  sim.updateResourceScore(0.02);
  assert.deepEqual(sim.score, { p: 15, e: 10 });
  sim.finishCap(second, { side: 'e' });
  assert.equal(second.assaultUntil, 12);
  sim.updateResourceScore(1);
  assert.deepEqual(sim.score, { p: 25, e: 20 });
  for (const node of sim.nodes) Object.assign(node, { owner: 'p', assaultBy: null });
  sim.score.p = 1980;
  sim.updateResourceScore(1);
  sim.checkEnd();
  assert.equal(sim.winner, 'p');
});

test('阿拉希双方营门在开战前阻挡通行，开战后开放', () => {
  const passages = Object.values(startGates).map(({ x, y, yaw }) => {
    const dx = 16 * Math.sin(yaw), dy = 16 * Math.cos(yaw);
    return [world(x - dx, y - dy), world(x + dx, y + dy)];
  });
  const sim = createSimulation(ArathiRules);
  sim.reset();
  assert.equal(sim.startGatesClosed, true);
  for (const [a, b] of passages) assert.equal(sim.traceGround(a.x, a.y, b.x, b.y).block, 'wall');
  sim.openStartGates();
  assert.equal(sim.startGatesClosed, false);
  for (const [a, b] of passages) assert.equal(sim.traceGround(a.x, a.y, b.x, b.y).block, null);
});

test('模拟器补给在据点附近可通行位置刷新，统一间隔 24 秒', () => {
  const sim = createSimulation(ArathiRules);
  for (const [kind, interval] of [['heal', 24], ['dmg', 24], ['spd', 24]]) {
    sim.reset();
    const crate = sim.crates[0];
    for (const spawn of sim.crates) {
      const point = spawn;
      assert.ok(ArathiMap.canStand(point.x, point.y));
      assert.ok(!ArathiMap.inWater(point.x, point.y));
    }
    crate.kind = kind;
    const unit = sim.add('p', 'melee', 'steady', null, 'warrior');
    Object.assign(unit, { x: crate.x, y: crate.y, hp: unit.maxHp / 2 });
    sim.updateCrates(0);
    assert.equal(crate.respawnAt, interval);
    sim.t = interval - 0.1;
    sim.updateCrates(0);
    assert.equal(sim.crates[0].taken, true);
    sim.t = interval;
    sim.updateCrates(0);
    assert.equal(sim.crates[0].taken, false);
    assert.ok(ArathiMap.canStand(sim.crates[0].x, sim.crates[0].y));
  }
  assert.equal(ARATHI_GRAVEYARDS.st.sourceId, 895);
  const stable = sim.nodes.find(node => node.id === 'st');
  stable.owner = 'p';
  const { x, y } = ARATHI_GRAVEYARDS.st;
  assert.equal(sim.graveyardAt('p', x, y), 'st');
  stable.assaultBy = 'e';
  assert.equal(sim.graveyardAt('p', x, y), 'p');
});

function advanceObjectives(seconds) {
  Sim.t += seconds;
  Sim.updateNodes(seconds);
}

function unitAt(side, point, task) {
  const unit = Sim.add(side, 'melee', 'steady', null, 'warrior');
  Object.assign(unit, { x: point.x, y: point.y });
  if (task !== undefined) unit.task = task;
  return unit;
}

function walkTo(side, from, target, radius, hostileIsland = false, visit) {
  Sim.reset();
  if (hostileIsland) Sim.nodes.find(n => n.id === 'bs').owner = side === 'p' ? 'e' : 'p';
  const unit = Sim.add(side, 'melee', 'steady', null, 'warrior');
  Object.assign(unit, { x: from.x, y: from.y });
  // 外岸全程徒步还包含跨越两侧坡道，给对角绕行留出完整通行时间。
  const timeLimit = hostileIsland ? 90 : 80;
  for (let tick = 1; tick <= timeLimit / dt; tick++) {
    Sim.t = tick * dt;
    Sim.moveTo(unit, target.x, target.y, dt);
    if (hostileIsland) {
      assert.ok(!ArathiMap.inIsland(unit.x, unit.y) && !inRiver(unit.x, unit.y), 'AI 偏离外岸绕行路线');
    }
    visit?.(unit);
    if (Math.hypot(unit.x - target.x, unit.y - target.y) <= radius &&
        heightAt(unit.x, unit.y) === heightAt(target.x, target.y)) return Sim.t;
  }
  assert.fail(`${side} 卡在 (${unit.x}, ${unit.y})，目标是 ${target.id}`);
}

test('阿拉希保留双倍场地，以铁匠铺为零校准据点高程和桥面', () => {
  Sim.reset();
  assert.deepEqual(Sim.field, { w: 3040, h: 2280 });
  assert.deepEqual(Sim.nodes.map(({ x, y, r }) => [x, y, r]),
    layoutNodes.map(({ x, y, r }) => [x * 2, y * 2, r * 2]));
  assert.deepEqual(NODES.map(n => terrainElevationAt(n.x, n.y) / ARATHI_HEIGHT_UNIT), [56, -66, 0, -11, -12]);
  assert.ok(terrainElevationAt(BASES.p.x, BASES.p.y) > 0);
  assert.equal(terrainElevationAt(BASES.p.x, BASES.p.y), terrainElevationAt(BASES.e.x, BASES.e.y));
  const lake = world(985, 570), bridge = world(760, 340);
  assert.ok(terrainElevationAt(lake.x, lake.y) < WATER_LEVEL);
  assert.equal(surfaceElevationAt(lake.x, lake.y), WATER_LEVEL);
  assert.equal(surfaceElevationAt(bridge.x, bridge.y) - terrainElevationAt(bridge.x, bridge.y), bridgeDeck * 2);
  const mine = node('mine');
  assert.ok(terrainElevationAt(mine.x, mine.y) < WATER_LEVEL);
  assert.equal(surfaceElevationAt(mine.x, mine.y), terrainElevationAt(mine.x, mine.y));
  assert.equal(inRiver(mine.x, mine.y), false);
  for (const [left, right] of [[0, 1], [2, 3]]) {
    assert.equal(RAMPS[left].cost1To2, RAMPS[right].cost1To2);
  }
});

test('南北木桥从外岸到铁匠铺连续上升，桥面两端与地面齐平', () => {
  for (const bridge of ArathiMap.bridges.filter(bridge => !bridge.channel)) {
    const north = bridge.y1 < WATER.cy;
    const outer = north ? bridge.y1 : bridge.y2;
    const inner = north ? bridge.y2 : bridge.y1;
    const direction = north ? 1 : -1;
    const x = bridge.x1;
    for (const end of [outer, inner]) {
      assert.equal(surfaceElevationAt(x, end), terrainElevationAt(x, end));
    }
    let last = surfaceElevationAt(x, outer - direction);
    for (let y = outer; y !== WATER.cy + direction; y += direction) {
      const elevation = surfaceElevationAt(x, y);
      assert.ok(elevation >= last - 1e-6 && elevation - last < 0.25, `桥面高程跳变：${x}, ${y}`);
      last = elevation;
    }
    assert.equal(last, terrainElevationAt(WATER.cx, WATER.cy));
  }
});

test('农场与矿洞之间的桥跨过实际河床，支流深水可游到对岸', () => {
  const bridge = ArathiMap.bridges.find(bridge => bridge.channel);
  const { x1, y1, x2, y2 } = bridge;
  const north = { x: x1, y: y1 }, south = { x: x2, y: y2 };
  for (const { x, y } of [north, south]) {
    assert.equal(surfaceElevationAt(x, y), terrainElevationAt(x, y));
    assert.ok(!inRiver(x, y));
  }
  const x = (x1 + x2) / 2, y = (y1 + y2) / 2;
  assert.equal(ArathiMap.onBridgeAt(x, y), bridge);
  assert.ok(terrainElevationAt(x, y) < WATER_LEVEL && surfaceElevationAt(x, y) > WATER_LEVEL);
  assert.ok(!inRiver(x, y));
  assert.equal(ArathiMap.waterDepthAt(x, y), 0);
  assert.ok(ArathiMap.clearSegment(north, south) && ArathiMap.clearSegment(south, north));

  const shallows = world(1300, 763), deep = world(1300, 734);
  assert.ok(inRiver(shallows.x, shallows.y) && !ArathiMap.deepWaterAt(shallows.x, shallows.y));
  assert.ok(ArathiMap.deepWaterAt(deep.x, deep.y));
  assert.ok(ArathiMap.waterDepthAt(deep.x, deep.y) > ArathiMap.waterDepthAt(shallows.x, shallows.y));
  assert.ok(ArathiMap.clearSegment(shallows, deep));
  const bank = waterShorePoint(deep.x, deep.y);
  assert.ok(!inRiver(bank.x, bank.y) && ArathiMap.clearSegment(deep, bank));
});

test('阿拉希 AI 在桥较近时走桥，水路更短时可游过支流或登岛', () => {
  for (const [from, to, swim] of [
    [world(1300, 650), world(1300, 806), false],
    [world(1360, 660), world(1360, 851), true],
    [world(1095, 570), world(936, 570), true],
  ]) {
    let crossedDeepWater = false, crossedBridge = false;
    walkTo('p', from, to, 1, false, unit => {
      crossedDeepWater ||= ArathiMap.deepWaterAt(unit.x, unit.y);
      crossedBridge ||= ArathiMap.onBridgeAt(unit.x, unit.y)?.channel === true;
    });
    assert.equal(crossedDeepWater, swim);
    assert.equal(crossedBridge, !swim);
  }
});

test('湖心敌占时 AI 仍能沿支流桥双向增援农场和矿洞', () => {
  for (const [from, to] of [['farm', 'mine'], ['mine', 'farm']]) {
    const target = node(to).flag;
    let crossed = false;
    walkTo('e', node(from), target, target.r, true, unit => {
      crossed ||= ArathiMap.onBridgeAt(unit.x, unit.y)?.channel === true;
    });
    assert.ok(crossed, from + ' 到 ' + to);
  }
});

test('伐木场与矿场的四条坡道以可走坡度连接两层，可双向通行', () => {
  const ramps = RAMPS.filter(ramp => ramp.region === 'hill' || ramp.region === 'pit');
  assert.equal(ramps.length, 4);
  for (const ramp of ramps) {
    assert.ok(Math.abs(ramp.elevation2 - ramp.elevation1) / ramp.length <= 0.70, ramp.region);
    const dx = (ramp.x2 - ramp.x1) * 24 / ramp.length;
    const dy = (ramp.y2 - ramp.y1) * 24 / ramp.length;
    const inside = { x: ramp.x1 - dx, y: ramp.y1 - dy, id: ramp.region + ' 内侧' };
    const outside = { x: ramp.x2 + dx, y: ramp.y2 + dy, id: ramp.region + ' 平地' };
    assert.equal(heightAt(inside.x, inside.y), ramp.z1);
    assert.equal(heightAt(outside.x, outside.y), 0);
    assert.ok(!inRiver(inside.x, inside.y) && !inRiver(outside.x, outside.y), ramp.region);
    assert.ok(ArathiMap.clearSegment(inside, outside) && ArathiMap.clearSegment(outside, inside), ramp.region);
    walkTo('p', inside, outside, 8);
    walkTo('p', outside, inside, 8);
  }
});

test('弯道、桥头和坡口的道路中心线连续可通行', () => {
  for (const [x, y, tx, ty] of ArathiMap.roads) {
    const segment = '(' + x.toFixed(1) + ', ' + y.toFixed(1) + ')';
    assert.equal(ArathiMap.traceGround(x, y, tx, ty).block, null, segment);
    assert.equal(ArathiMap.traceGround(tx, ty, x, y).block, null, segment);
    const steps = Math.ceil(Math.hypot(tx - x, ty - y) / (ArathiMap.heightCell / 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      assert.ok(!inRiver(x + (tx - x) * t, y + (ty - y) * t), segment);
    }
  }
});

test('河湾按新岸线判定水深和退水点，盆地外缘山坡参与实际地面高度', () => {
  for (const angle of [0.67, Math.PI + 0.67]) {
    const radius = 0.96 * waterOutline(angle);
    const x = WATER.cx + Math.cos(angle) * WATER.oa * radius;
    const y = WATER.cy + Math.sin(angle) * WATER.ob * radius;
    assert.ok(inRiver(x, y));
    assert.equal(surfaceElevationAt(x, y), WATER_LEVEL);
    const shore = waterShorePoint(x, y);
    assert.ok(!inRiver(shore.x, shore.y));
    assert.ok(terrainElevationAt(shore.x, shore.y) >= WATER_LEVEL);
    assert.ok(ArathiMap.clearSegment({ x, y }, shore));
  }
  const rim = world(900, 6), slope = world(900, 162);
  const crest = terrainElevationAt(rim.x, rim.y);
  assert.ok(crest - terrainElevationAt(slope.x, slope.y) > 90);
  assert.ok(Math.abs(crest - terrainElevationAt(FIELD.w - rim.x, FIELD.h - rim.y)) < 0.01);
});

test('镜像出生点到各自近点和铁匠铺的用时差不超过 1.5 秒', () => {
  for (const [alliance, horde] of [['st', 'farm'], ['mill', 'mine'], ['bs', 'bs']]) {
    const first = node(alliance).flag, second = node(horde).flag;
    const p = walkTo('p', BASES.p, first, first.r);
    const e = walkTo('e', BASES.e, second, second.r);
    assert.ok(Math.abs(p - e) <= 1.5, `${alliance}/${horde} 耗时为 ${p}/${e} 秒`);
  }
  for (const [from, to] of [['mill', 'st'], ['mine', 'farm'], ['bs', 'st'], ['bs', 'farm']]) {
    walkTo('p', node(from), node(to), node(to).r * 0.85);
  }
});

test('铁匠铺近接马厩和农场，敌占湖心时两条对角路线可从外岸绕行', () => {
  const approach = id => walkTo('p', node(id), node('bs'), node('bs').r * 0.85);
  const near = Math.max(approach('st'), approach('farm'));
  assert.ok(approach('mill') > near);
  assert.ok(approach('mine') > near);
  for (const [from, to, side] of [['st', 'farm', 'p'], ['farm', 'st', 'e'], ['mine', 'mill', 'e'], ['mill', 'mine', 'p']]) {
    assert.ok(walkTo(side, node(from), node(to), node(to).r * 0.85, true) > near);
  }
});

test('伐木场上下坡、矿洞坡口和深浅水域采用对应的移动代价', () => {
  function move(start, dx, dy) {
    Sim.reset();
    const unit = Sim.add('p', 'melee', 'steady', null, 'warrior');
    Object.assign(unit, start);
    Sim.moveTo(unit, unit.x + dx, unit.y + dy, 0.2, 1, true, undefined, true);
    return Math.hypot(unit.x - start.x, unit.y - start.y);
  }
  const flat = move(node('st'), 25, 0);
  assert.ok(flat > 0);
  const mill = RAMPS.find(r => r.region === 'hill');
  const mine = RAMPS.find(r => r.region === 'pit');
  const middle = ramp => ({ x: (ramp.x1 + ramp.x2) / 2, y: (ramp.y1 + ramp.y2) / 2 });
  const nearShore = { x: WATER.cx + WATER.oa * waterOutline(0) * 0.96, y: WATER.cy };
  const deep = world(985, 570);
  assert.ok(inRiver(nearShore.x, nearShore.y) && !ArathiMap.deepWaterAt(nearShore.x, nearShore.y));
  assert.ok(ArathiMap.deepWaterAt(deep.x, deep.y));
  for (const [distance, cost] of [
    [move(middle(mill), 0, 25), 1.4], [move(middle(mill), 0, -25), 0.8],
    [move(middle(mine), 0, 25), 1.2], [move(nearShore, -25, 0), 1.5],
    [move(deep, -25, 0), 1.5],
  ]) {
    assert.ok(Math.abs(distance - flat / cost) < 1e-8, '代价 ' + cost);
  }
});

test('开局从基地出生，阵亡按行军代价选择可用墓地，基地参与比较', () => {
  Sim.reset();
  objective('bs').owner = objective('mine').owner = 'p';
  const unit = Sim.add('p', 'melee', 'steady', null, 'warrior');
  assert.ok(Math.hypot(unit.x - BASES.p.x, unit.y - BASES.p.y) <= 50);
  Object.assign(unit, world(1087, 485));
  const { bs, mine, p, e } = ARATHI_GRAVEYARDS;
  assert.ok(Math.hypot(unit.x - bs.x, unit.y - bs.y) < Math.hypot(unit.x - mine.x, unit.y - mine.y));
  Sim.kill(unit, null);
  assert.equal(unit.respawnGraveyard, 'bs');
  objective('bs').assaultBy = 'e';
  assert.equal(Sim.graveyardAt('p', unit.x, unit.y), 'mine');

  objective('bs').owner = objective('mine').owner = null;
  objective('farm').owner = 'p';
  objective('st').owner = 'e';
  assert.equal(Sim.graveyardAt('p', p.x, p.y), 'p');
  assert.equal(Sim.graveyardAt('e', e.x, e.y), 'e');
  const deep = world(1300, 734);
  assert.ok(ArathiMap.deepWaterAt(deep.x, deep.y));
  assert.equal(Sim.graveyardAt('p', deep.x, deep.y), 'farm');
});

test('七处墓地均在可通行地面，复活波落在墓地中心周围', () => {
  const layers = { mill: 1, mine: -1, bs: 1, farm: 0, st: 0, p: 0, e: 0 };
  for (const [id, layer] of Object.entries(layers)) {
    Sim.reset();
    const graveyard = ARATHI_GRAVEYARDS[id];
    const side = id === 'e' ? 'e' : 'p';
    const objective = Sim.nodes.find(n => n.id === id);
    if (objective) objective.owner = side;
    else Sim.nodes[0].owner = side === 'p' ? 'e' : 'p';
    const unit = Sim.add(side, 'melee', 'steady', null, 'warrior');
    const origin = objective || BASES[side];
    assert.ok(Math.hypot(graveyard.x - origin.x, graveyard.y - origin.y) > 20, id);
    Object.assign(unit, { x: origin.x, y: origin.y });
    Sim.kill(unit, null);
    assert.equal(unit.respawnGraveyard, id);
    assert.equal(unit.respawnAt, 3);

    for (let dx = -20; dx <= 20; dx++) {
      for (let dy = -20; dy <= 20; dy++) {
        if (dx * dx + dy * dy > 400) continue;
        const x = graveyard.x + dx, y = graveyard.y + dy;
        assert.ok(!inRiver(x, y), id);
        assert.ok(ArathiMap.canStand(x, y), id);
        assert.equal(heightAt(x, y), layer, id);
      }
    }

    Sim.t = Sim.nextRespawn - dt;
    Sim.step(dt);
    assert.equal(unit.dead, false);
    assert.equal(unit.respawnGraveyard, null);
    assert.equal(Sim.nextRespawn, 13);
    assert.deepEqual([...Sim.revivalPulses], [[graveyard.serviceId, Sim.t]]);
    const rise = Sim.fx.find(effect => effect.kind === 'rise');
    assert.ok(rise, id);
    const distance = Math.hypot(rise.x - graveyard.x, rise.y - graveyard.y);
    assert.ok(distance >= 12 - 1e-9 && distance <= 20 + 1e-9, id);
    assert.ok(!inRiver(rise.x, rise.y), id);
    assert.equal(heightAt(rise.x, rise.y), layer, id);
  }
});

test('开旗完成时转移失守墓地的队列，确认占领后墓地才对新守方开放', () => {
  Sim.reset();
  const blacksmith = Sim.nodes.find(n => n.id === 'bs');
  const stables = Sim.nodes.find(n => n.id === 'st');
  const farm = Sim.nodes.find(n => n.id === 'farm');
  blacksmith.owner = stables.owner = farm.owner = 'p';

  function killAt(side, x, y) {
    const unit = Sim.add(side, 'melee', 'steady', null, 'warrior');
    Object.assign(unit, { x, y });
    Sim.kill(unit, null);
    return unit;
  }

  const westOfSmith = world(690, 580);
  const displaced = killAt('p', westOfSmith.x, westOfSmith.y);
  const teammate = killAt('p', blacksmith.x, blacksmith.y);
  const elsewhere = killAt('p', stables.x, stables.y);
  const attacker = unitAt('e', blacksmith.flag, blacksmith.i);
  assert.equal(Sim.beginCap(blacksmith, attacker), true);
  attacker.capT = attacker.capNeed - dt;
  assert.equal(displaced.respawnGraveyard, 'bs');
  assert.equal(teammate.respawnGraveyard, 'bs');
  assert.equal(elsewhere.respawnGraveyard, 'st');
  advanceObjectives(dt);

  assert.equal(blacksmith.assaultBy, 'e');
  assert.equal(blacksmith.owner, 'p');
  assert.equal(Sim.graveyardAt('p', displaced.deathX, displaced.deathY), 'st');
  assert.equal(displaced.respawnGraveyard, 'farm');
  assert.equal(teammate.respawnGraveyard, 'farm');
  assert.equal(elsewhere.respawnGraveyard, 'st');
  assert.equal(displaced.respawnAt, 3);
  assert.equal(teammate.respawnAt, 3);

  Sim.t = Sim.nextRespawn - dt;
  Sim.step(dt);
  assert.ok([displaced, teammate, elsewhere].every(unit => !unit.dead));
  const rises = Sim.fx.filter(effect => effect.kind === 'rise');
  assert.equal(rises.length, 3);
  assert.deepEqual(Sim.revivalPulses, new Map([
    [ARATHI_GRAVEYARDS.farm.serviceId, Sim.t],
    [ARATHI_GRAVEYARDS.st.serviceId, Sim.t],
  ]));
  for (const [id, count] of [['farm', 2], ['st', 1]]) {
    const { x, y } = ARATHI_GRAVEYARDS[id];
    assert.equal(rises.filter(rise => Math.hypot(rise.x - x, rise.y - y) <= 20 + 1e-9).length, count);
  }
  assert.equal(Sim.nextRespawn, 13);

  const waitingAtBase = killAt('e', blacksmith.x, blacksmith.y);
  assert.equal(waitingAtBase.respawnGraveyard, 'e');
  Sim.t = blacksmith.assaultUntil;
  Sim.updateNodes(0);
  assert.equal(blacksmith.assaultBy, null);
  assert.equal(blacksmith.owner, 'e');
  assert.equal(killAt('e', blacksmith.x, blacksmith.y).respawnGraveyard, 'bs');
  assert.equal(waitingAtBase.respawnGraveyard, 'e');
  assert.equal(waitingAtBase.respawnAt, 13);
});

test('原守方反夺前暂停资源与墓地，反夺后恢复并沿用已经改派的队列', () => {
  Sim.reset();
  Sim.t = 20;
  Sim.nextRespawn = 30;
  const smith = objective('bs');
  smith.owner = 'p';
  const queued = unitAt('p', smith.flag, smith.i);
  Sim.kill(queued, null);
  assert.equal(queued.respawnGraveyard, 'bs');

  const raider = unitAt('e', smith.flag, smith.i);
  const defender = unitAt('p', smith.flag, smith.i);
  assert.equal(Sim.beginCap(smith, raider), true);
  advanceObjectives(raider.capNeed);
  assert.equal(smith.assaultBy, 'e');
  assert.equal(smith.assaultUntil, Sim.t + 12);
  assert.equal(Sim.score.p, 0);
  assert.equal(queued.respawnGraveyard, 'p');
  assert.equal(queued.respawnAt, 30);
  assert.equal(Sim.beginCap(smith, raider), false);
  assert.equal(Sim.beginCap(smith, defender), true);
  advanceObjectives(1);
  assert.equal(smith.assaultBy, 'e');
  assert.equal(smith.capSide, 'p');
  assert.equal(Sim.score.p, 0);
  Sim.hurt(defender, 1, raider, 'physical');
  assert.equal(defender.capNode, null);
  assert.equal(defender.capT, 0);
  assert.equal(Sim.beginCap(smith, defender), false);

  defender.state = 'idle';
  advanceObjectives(0.5);
  assert.equal(Sim.beginCap(smith, defender), true);
  Sim.resTick = dt;
  advanceObjectives(defender.capNeed);
  assert.equal(smith.assaultBy, null);
  assert.equal(smith.owner, 'p');
  assert.equal(Sim.score.p, 5);
  assert.equal(Sim.graveyardAt('p', defender.x, defender.y), 'bs');
  assert.equal(queued.respawnGraveyard, 'p');
  assert.equal(queued.respawnAt, 30);
});

test('反夺读条必须在确认截止时完成，中立旗仍由先读完的阵营进入确认', () => {
  for (const [secondsLeft, owner] of [[3.6, 'p'], [3.59, 'e']]) {
    Sim.reset();
    const smith = objective('bs');
    Object.assign(smith, { owner: 'p', assaultBy: 'e', assaultUntil: secondsLeft });
    const defender = unitAt('p', smith.flag, smith.i);
    assert.equal(Sim.beginCap(smith, defender), true);
    advanceObjectives(4);
    assert.equal(smith.owner, owner);
    assert.equal(smith.assaultBy, null);
    assert.equal(defender.capNode, null);
  }
  Sim.reset();
  const stables = objective('st');
  const alliance = unitAt('p', stables.flag, stables.i);
  const horde = unitAt('e', stables.flag, stables.i);
  assert.equal(Sim.beginCap(stables, alliance), true);
  advanceObjectives(0.1);
  assert.equal(Sim.beginCap(stables, horde), true);
  advanceObjectives(alliance.capNeed - 0.1);
  assert.equal(stables.owner, null);
  assert.equal(stables.assaultBy, 'p');
  assert.equal(Sim.beginCap(stables, horde), false);
});

test('AI 分岗和指挥只派能赶上确认期的人反夺，旗手在小圈内站定', () => {
  Sim.reset({ commanderMode: 2 });
  Sim.t = 32;
  const smith = objective('bs');
  Object.assign(smith, { owner: 'p', assaultBy: 'e', assaultUntil: 40 });
  const task = objective('st').i;
  const near = unitAt('p', { x: smith.flag.x + 55, y: smith.flag.y }, task);
  const far = unitAt('p', BASES.p, task);
  assert.equal(Sim.canRetakeInTime(near, smith), true);
  assert.equal(Sim.canRetakeInTime(far, smith), false);
  Sim.commanderThink('p');
  const response = Sim.orders.find(o => o.verb === 'defend' && o.node === smith.i);
  assert.deepEqual(response.units, [near.id]);
  assert.equal(response.until, smith.assaultUntil);
  Sim.allocateSide('p');
  assert.equal(near.task, smith.i);
  assert.notEqual(far.task, smith.i);
  assert.equal(Sim.lineTarget(near).x, smith.flag.x);
  for (let i = 0; i < 60 && !near.capNode; i++) {
    Sim.act(near, dt);
    advanceObjectives(dt);
  }
  assert.equal(near.capNode, smith);
  const position = { x: near.x, y: near.y };
  Sim.act(near, dt);
  assert.deepEqual({ x: near.x, y: near.y }, position);
  assert.equal(Sim.canRetakeInTime(far, smith), false);
});

test('伐木场背侧连续抬升接到外围山脊，单位可以在同一地形层往返', () => {
  const mill = node('mill');
  const ridge = { ...world(120, 1100), id: '伐木场后山' };
  const startHeight = terrainElevationAt(mill.x, mill.y);
  let previous = startHeight;
  for (let i = 1; i <= 32; i++) {
    const x = mill.x + (ridge.x - mill.x) * i / 32;
    const y = mill.y + (ridge.y - mill.y) * i / 32;
    const height = terrainElevationAt(x, y);
    assert.equal(heightAt(x, y), 1);
    assert.ok(Math.abs(height - previous) < 12);
    previous = height;
  }
  assert.ok(previous > startHeight + 45);
  assert.equal(firstDropHeight(ridge.x, ridge.y, mill.x, mill.y, 1), null);
  walkTo('p', mill, ridge, 14);
  walkTo('p', ridge, mill, 14);
});

test('同一地点的陡崖不能直爬，坡口可通行，开旗仍要求处在同层', () => {
  Sim.reset();
  const unit = Sim.add('p', 'melee', 'steady', null, 'warrior');
  const cliffFoot = world(501, 820), cliffTop = world(410, 820);
  Object.assign(unit, cliffFoot);
  for (let i = 0; i < 40; i++) Sim.moveTo(unit, cliffTop.x, cliffTop.y, dt, 1, true);
  assert.equal(heightAt(unit.x, unit.y), 0);
  const mill = Sim.nodes.find(n => n.id === 'mill');
  assert.equal(Sim.canCapture(unit, mill), false);
  Object.assign(unit, { x: mill.flag.x, y: mill.flag.y });
  assert.equal(Sim.canCapture(unit, mill), true);
});

test('开旗判定以旗杆为圆心，小圈可通行，坡道单位不计入战况或续读', () => {
  Sim.reset();
  const unit = unitAt('p', BASES.p);
  for (const n of Sim.nodes) {
    assert.equal(n.flag.r, 42);
    assert.ok(Math.hypot(n.flag.x - n.x, n.flag.y - n.y) + n.flag.r <= n.r);
    for (let i = 0; i < 36; i++) {
      const angle = i * Math.PI / 18;
      Object.assign(unit, { x: n.flag.x + n.flag.r * Math.cos(angle), y: n.flag.y + n.flag.r * Math.sin(angle) });
      assert.ok(Sim.canCapture(unit, n), n.id);
    }
    Object.assign(unit, { x: n.flag.x + n.flag.r + 0.1, y: n.flag.y });
    assert.equal(Sim.canCapture(unit, n), false, n.id);
  }
  const mill = objective('mill');
  const slope = world(432, 848);
  assert.equal(heightAt(slope.x, slope.y), 'r');
  mill.flag = { ...mill.flag, r: Math.hypot(slope.x - mill.flag.x, slope.y - mill.flag.y) + 1 };
  Object.assign(unit, { x: mill.flag.x, y: mill.flag.y, task: mill.i });
  assert.equal(Sim.beginCap(mill, unit), true);
  advanceObjectives(dt);
  assert.ok(unit.capT > 0);
  Object.assign(unit, slope);
  advanceObjectives(dt);
  assert.equal(mill.pIn, 0);
  assert.equal(unit.capNode, null);
  assert.equal(unit.capT, 0);
});

test('引桥上追击同一条引桥上的目标时直接靠近', () => {
  Sim.reset();
  const unit = Sim.add('e', 'melee', 'steady', null, 'havoc');
  Object.assign(unit, world(760, 280));
  const target = world(750, 376);
  assert.equal(heightAt(unit.x, unit.y), 'r');
  assert.equal(heightAt(target.x, target.y), 'r');
  const before = Math.hypot(unit.x - target.x, unit.y - target.y);
  Sim.moveTo(unit, target.x, target.y, dt);
  assert.ok(Math.hypot(unit.x - target.x, unit.y - target.y) < before);
});

test('引桥和沙滩坡道的地形格边缘允许单位沿路离开', () => {
  for (const start of [world(788.58, 330.08), world(623.85, 553.56)]) {
    Sim.reset();
    const unit = Sim.add('p', 'melee', 'steady', null, 'warrior');
    Object.assign(unit, start);
    const bs = Sim.nodes.find(n => n.id === 'bs');
    assert.equal(heightAt(unit.x, unit.y), 'r');
    for (let i = 0; i < 1200 && Math.hypot(unit.x - bs.x, unit.y - bs.y) > bs.r; i++) {
      Sim.t += dt;
      Sim.moveTo(unit, bs.x, bs.y, dt, 1);
    }
    assert.ok(Math.hypot(unit.x - bs.x, unit.y - bs.y) <= bs.r);
  }
  for (const ramp of RAMPS.filter(ramp => ramp.bay)) {
    const start = { x: ramp.x2 + (ramp.x1 - ramp.x2) * 0.06, y: ramp.y2 };
    const destination = node(ramp.x2 > WATER.cx ? 'farm' : 'st').flag;
    assert.equal(heightAt(start.x, start.y), 'r');
    const next = Sim.navTo({ ...start, side: 'p' }, destination.x, destination.y);
    assert.equal(Math.sign(next.x - start.x), Math.sign(ramp.x1 - start.x));
    walkTo('p', start, destination, destination.r);
  }

  Sim.reset();
  const bridge = RAMPS.find(ramp => ramp.bridge && ramp.y1 > WATER.cy);
  const edge = { x: bridge.x1 + bridge.half - 0.33, y: bridge.y2 - 112.11 };
  const unit = unitAt('p', edge);
  assert.equal(heightAt(unit.x, unit.y), 'r');
  Sim.unstick(unit);
  assert.equal(unit.escP?.x, bridge.x1);
  Sim.moveTo(unit, unit.escP.x, unit.escP.y, dt, 1, true);
  assert.ok(unit.x < edge.x);
});

test('摔伤按落差加重，滑翔和落水免伤，AI 拒绝会重伤的跳跃', () => {
  const up = world(410, 820), down = world(560, 820);
  const height = firstDropHeight(up.x, up.y, down.x, down.y, 1);
  assert.ok(height > 168 && height <= 174);
  assert.equal(fallDamageAtHeight('warrior', 12), 0);
  assert.equal(fallDamageAtHeight('warrior', 54), 0.25);
  assert.equal(fallDamageAtHeight('warrior', 96), 0.5);
  assert.equal(fallDamageAtHeight('warrior', 140), 0.5);
  assert.equal(fallDamageAtHeight('rogue', 96), 0.25);
  assert.equal(fallDamageAtHeight('dh', 96), 0);

  Sim.reset();
  const unit = Sim.add('p', 'melee', 'steady', null, 'warrior');
  Sim.nodes[0].owner = 'p';
  Sim.nodes[0].capBy = 99;
  Sim.nodes[0].capSide = 'e';
  unit.hp = unit.maxHp * 0.6;
  assert.equal(Sim.canRiskDrop(unit, 54), true);
  assert.equal(Sim.canRiskDrop(unit, 96), false);
  unit.hp = unit.maxHp;
  Sim.dropDown(unit, true, 96);
  assert.equal(unit.hp, unit.maxHp);
  Sim.dropDown(unit, false, 54);
  assert.ok(unit.hp < unit.maxHp && unit.hp >= unit.maxHp * 0.75);

  function tryCachedJump(hpRatio) {
    Sim.t += 2;
    Object.assign(unit, world(478, 820), { hp: unit.maxHp * hpRatio, arathiDetour: null });
    unit.nav = { tx: down.x, ty: down.y, gx: down.x, gy: down.y, t: Sim.t, drop: true };
    for (let i = 0; i < 20; i++) Sim.moveTo(unit, down.x, down.y, dt);
  }
  tryCachedJump(0.54);
  assert.equal(heightAt(unit.x, unit.y), 1);
  assert.equal(unit.hp, unit.maxHp * 0.54);
  tryCachedJump(1);
  assert.equal(heightAt(unit.x, unit.y), 0);
  assert.ok(unit.hp < unit.maxHp);
});

test('远程可沿无遮拦路线跨高度射击，近战不可，离手后目标进入掩体则落空', () => {
  Sim.reset();
  const archer = Sim.add('p', 'ranged', 'steady', null, 'hunter');
  const target = Sim.add('e', 'melee', 'steady', null, 'warrior');
  Object.assign(archer, world(430, 745));
  Object.assign(target, world(480, 745));
  assert.equal(Sim.canHit(archer, target), true);
  assert.equal(Sim.canHit({ ...archer, role: 'melee' }, target), false);
  Sim.shoot(archer, target);
  assert.equal(Sim.shots.length, 1);
  const shot = Sim.shots[0];
  assert.equal(shot.originHeight, terrainElevationAt(archer.x, archer.y) + 12);
  Sim.updateShots(dt);
  assert.ok(!shot.done);
  target.y += 20;
  assert.equal(Sim.canHit(archer, target), false);
  Sim.updateShots(dt);
  assert.ok(shot.done);
  assert.equal(target.hp, target.maxHp);
});

function seedRandom(seed) {
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

test('50 个种子的换边对局', { skip: !process.env.ARATHI_BALANCE }, t => {
  // 可拆成独立进程执行，例如 ARATHI_BALANCE=1 ARATHI_SEEDS=1:5 node --test tests/terrain.test.cjs。
  const [first, last] = (process.env.ARATHI_SEEDS || '1:50').split(':').map(Number);
  // 参考规则没有对局时限，每场最多观察一小时的模拟时间。
  const frameLimit = Math.ceil(60 * 60 / dt);
  const restore = Math.random;
  const wins = { p: 0, e: 0, draws: 0 };
  let maxStuck = 0, contestedMatches = 0, bothScored = 0;
  try {
    for (let seed = first; seed <= last; seed++) {
      seedRandom(seed);
      const lineups = [lineupForMode('rating'), lineupForMode('rating')];
      for (const flip of [0, 1]) {
        seedRandom(seed + 10000);
        Sim.reset();
        for (const [side, lineup] of [['p', lineups[flip]], ['e', lineups[1 - flip]]]) {
          for (const u of makeSquad(null, null, lineup)) Sim.add(side, u.role, u.trait, null, u.cls);
        }
        Sim.interleave();
        const previous = new Map();
        let contested = false;
        for (let frame = 1; !Sim.over && frame <= frameLimit; frame++) {
          Sim.step(dt);
          contested ||= Sim.nodes.some(n => n.pIn > 0 && n.eIn > 0);
          for (const u of Sim.units) {
            assert.ok(Number.isFinite(u.x + u.y + u.hp), `种子 ${seed} 的单位状态异常`);
            if (frame % 60) continue;
            if (u.dead || u.state !== 'move' || !u.tryMove || heightAt(u.x, u.y) !== 'r') {
              previous.delete(u.id);
              continue;
            }
            const lastPoint = previous.get(u.id);
            const stalled = lastPoint && Math.hypot(u.x - lastPoint.x, u.y - lastPoint.y) < 2 ? lastPoint.stalled + 1 : 0;
            maxStuck = Math.max(maxStuck, stalled);
            previous.set(u.id, { x: u.x, y: u.y, stalled });
          }
        }
        assert.ok(Sim.over, `种子 ${seed} 未能到达对局结束条件`);
        if (contested) contestedMatches++;
        if (Sim.score.p > 0 && Sim.score.e > 0) bothScored++;
        wins[Sim.winner === 'p' || Sim.winner === 'e' ? Sim.winner : 'draws']++;
      }
    }
  } finally {
    Math.random = restore;
  }
  t.diagnostic(JSON.stringify({ ...wins, contestedMatches, bothScored, maxStuck }));
  assert.ok(maxStuck < 3, `有单位试图走坡却停滞了 ${maxStuck} 秒`);
  if (first === 1 && last === 50) {
    const rate = wins.p / (wins.p + wins.e);
    assert.ok(rate >= 0.4 && rate <= 0.6, `非平局联盟胜率为 ${rate}`);
  }
});
