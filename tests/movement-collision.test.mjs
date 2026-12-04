import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createCanyonRules } from '../canyon.js';
import { createFrostpassRules } from '../frostpass.js';
import { canWalk as canyonCanWalk, canyonRim, headquarters, midfield } from '../js/canyon-map.js';
import { canWalk as frostCanWalk, forts, frostpassScale } from '../js/frostpass-map.js';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const { ArathiMap, ArathiRules, createSimulation, ARATHI_BUILDINGS, ARATHI_SCALE } = new Function(
  scripts.join('\n') + '\nreturn { ArathiMap, ArathiRules, createSimulation, ARATHI_BUILDINGS, ARATHI_SCALE };'
)();

const world = (x, y) => ({ x: x * ARATHI_SCALE, y: y * ARATHI_SCALE });
const farm = ArathiMap.nodes.find(node => node.id === 'farm');
const barn = ARATHI_BUILDINGS.farm;
const [, barnWidth, , barnDepth, barnOffsetX, , barnOffsetY] = barn.parts[0];
const barnX = farm.x + (barn.x + barnOffsetX) * ARATHI_SCALE;
const barnY = farm.y + (barn.z + barnOffsetY) * ARATHI_SCALE;
const arathiWall = { x: barnX,
  left: { x: barnX - 55 * ARATHI_SCALE, y: barnY },
  right: { x: barnX + 55 * ARATHI_SCALE, y: barnY } };
const hall = headquarters.p.decks[0];
const canyonWall = { x: hall.left, left: { x: hall.left - 25, y: hall.top + 50 },
  right: { x: hall.left + 23, y: hall.top + 50 } };
const fort = forts.e;
const frostWall = { x: fort.bounds.maxX,
  left: { x: fort.bounds.maxX - 35, y: fort.y }, right: { x: fort.bounds.maxX + 35, y: fort.y } };

function setup(rules, point) {
  const sim = createSimulation(rules);
  sim.reset();
  sim.t = 30;
  const unit = sim.add('p', 'melee', 'steady', null, 'warrior');
  Object.assign(unit, point, { riseUntil: 0 });
  return { sim, unit };
}

test('三张战场的外墙阻挡双向骑乘、冲锋、拉拽和贴地击退', () => {
  for (const [rules, { x, left, right }] of [
    [ArathiRules, arathiWall], [createCanyonRules(), canyonWall], [createFrostpassRules(), frostWall],
  ]) {
    for (const [from, to, sign] of [[left, right, -1], [right, left, 1]]) {
      const { sim, unit } = setup(rules, from);
      const direction = Math.sign(to.x - from.x);
      const assertSameSide = () => assert.ok((unit.x - x) * sign > 0, rules.battlefield);
      unit.mounted = unit.mountTravel = true;
      sim.moveControlled(unit, direction, 0, 3);
      assert.ok((unit.x - from.x) * direction > 0, rules.battlefield);
      assertSameSide();

      Object.assign(unit, from);
      sim.chargeTo(unit, { x: to.x + direction * 35, y: to.y }, 300);
      assertSameSide();
      const beforePull = unit.x;
      assert.equal(sim.pullTo({ x: to.x + direction * 100, y: to.y, range: 25 }, unit, 300),
        Math.abs(unit.x - beforePull));
      assertSameSide();
      sim.displace(unit, to.x, to.y);
      assertSameSide();
    }
  }
});

test('空格起跳仍然沿实际方向撞墙，松开后可以转向离开', () => {
  for (const [rules, { x, left }] of [
    [ArathiRules, arathiWall], [createCanyonRules(), canyonWall], [createFrostpassRules(), frostWall],
  ]) {
    const { sim, unit } = setup(rules, left);
    assert.equal(sim.takeControl(unit.id, Math.PI / 2), true);
    sim.setControlInput(1, 0);
    for (let tick = 0; tick < 65; tick++) {
      sim.t += 1 / 60;
      sim.updateUnit(unit, 1 / 60);
    }
    const contact = unit.x;
    assert.ok(contact > left.x && contact < x, rules.battlefield);
    sim.queueControlJump();
    for (let tick = 0; tick < 32; tick++) {
      sim.t += 1 / 60;
      sim.updateUnit(unit, 1 / 60);
      assert.ok(unit.x < x, rules.battlefield);
      if (tick === 10) assert.ok(sim.controlJumpHeight(unit) > 0);
    }
    sim.setControlInput(-1, 0);
    for (let tick = 0; tick < 12; tick++) {
      sim.t += 1 / 60;
      sim.updateUnit(unit, 1 / 60);
    }
    assert.ok(unit.x < contact - 3, rules.battlefield);
  }
});

test('实际山坡阻挡同层移动，双向的路径检查拒绝直穿陡坡', () => {
  const start = world(690, 18), steep = world(690, 14);
  const { sim, unit } = setup(ArathiRules, start);
  assert.equal(sim.layerAt(start.x, start.y), sim.layerAt(steep.x, steep.y));
  sim.moveControlled(unit, 0, -1, 1);
  assert.ok(unit.y > steep.y);
  const frostPoint = (x, y) => ({ x: x * frostpassScale, y: y * frostpassScale });
  const { y } = midfield[0], { west } = canyonRim(y);
  for (const [a, b, walk] of [
    [{ x: west + 6, y }, { x: west - 6, y }, canyonCanWalk],
    [frostPoint(1008, 2224), frostPoint(1008, 2236), frostCanWalk],
  ]) {
    assert.equal(walk(a, b), false);
    assert.equal(walk(b, a), false);
  }
});

test('阿拉希允许从岛边落水和被击退下崖，按实际落点结算', () => {
  const { sim, unit } = setup(ArathiRules, world(593, 640));
  assert.equal(sim.layerAt(unit.x, unit.y), 1);
  for (let tick = 0; tick < 130; tick++) {
    sim.t += 1 / 60;
    sim.moveControlled(unit, -0.5, Math.sqrt(0.75), 1 / 60);
  }
  assert.equal(sim.inWater(unit.x, unit.y), true);
  assert.equal(unit.hp, unit.maxHp);
  assert.equal(sim.stat.splash, 1);

  const ledge = world(470, 820);
  Object.assign(unit, ledge);
  const attacker = { x: ledge.x - 35, y: ledge.y };
  const impact = sim.prepareKnockback(attacker, unit, 60);
  assert.ok(impact);
  sim.displace(unit, ledge.x + 60, ledge.y, impact);
  sim.finishKnockback(attacker, unit, impact);
  assert.equal(sim.layerAt(unit.x, unit.y), 0);
  assert.equal(sim.stat.knockoff, 1);
  assert.ok(unit.hp < unit.maxHp);
});

test('阿拉希的深水阻挡手动移动和长距离位移，浅滩可上岸', () => {
  const shallow = world(1050, 570), island = world(938, 570);
  const { sim, unit } = setup(ArathiRules, shallow);
  assert.ok(sim.inWater(unit.x, unit.y));
  assert.equal(ArathiMap.traceGround(shallow.x, shallow.y, island.x, island.y).block, 'deep-water');
  sim.moveControlled(unit, -1, 0, 3);
  assert.ok(unit.x < shallow.x && unit.x > island.x);
  assert.ok(!ArathiMap.deepWaterAt(unit.x, unit.y));
  sim.displace(unit, island.x, island.y);
  assert.ok(unit.x > island.x && !ArathiMap.deepWaterAt(unit.x, unit.y));
  const shore = sim.shoreGoal(unit);
  assert.ok(shore && !sim.inWater(shore.x, shore.y) && ArathiMap.clearSegment(unit, shore));
});

test('峡谷墙面有厚度，阿拉希角色和宠物走到对侧需要绕过外墙', () => {
  assert.equal(canyonCanWalk({ x: hall.left + 2, y: hall.top + 32 },
    { x: hall.left + 2, y: hall.top + 60 }), false);
  const { left, right } = arathiWall;
  const { sim, unit } = setup(ArathiRules, left);
  const pet = { ...left, side: 'p' };
  for (let tick = 0; tick < 360; tick++) {
    sim.t += 1 / 30;
    sim.moveTo(unit, right.x, right.y, 1 / 30);
    sim.movePet(pet, right, pet.x + (right.x - pet.x) * 0.08, pet.y + (right.y - pet.y) * 0.08, 1 / 30);
    for (const entity of [unit, pet]) {
      const dx = Math.abs(entity.x - barnX) / ARATHI_SCALE;
      const dy = Math.abs(entity.y - barnY) / ARATHI_SCALE;
      assert.ok(dx > barnWidth / 2 || dy > barnDepth / 2);
    }
  }
  for (const entity of [unit, pet]) assert.ok(Math.hypot(entity.x - right.x, entity.y - right.y) < 2);
});
