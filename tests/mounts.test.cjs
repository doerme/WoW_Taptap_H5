const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { Canyon, createCanyonRules } = require('../canyon.js');
const { canyonScale, headquarters, midfield } = require('../js/canyon-map.js');
const { createFrostpassRules } = require('../frostpass.js');
const { forts } = require('../js/frostpass-map.js');

const source = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(join(__dirname, '..', file), 'utf8')).join('\n');
const { createSimulation, ArathiRules, ArathiMap, ARATHI_SCALE } = new Function(source + `
  return { createSimulation, ArathiRules, ArathiMap, ARATHI_SCALE };
`)();
const { bases: BASES, inWater: inRiver } = ArathiMap;
const step = 1 / 60;

function start(rules) {
  const sim = createSimulation(rules);
  sim.reset();
  return sim;
}

function soldier(sim, { x, y }, cls = 'warrior') {
  return Object.assign(sim.add('p', cls === 'subtlety' ? 'scout' : 'melee', 'steady', null, cls), { x, y });
}

function mount(sim, unit) {
  assert.equal(sim.prepareMount(unit, 1200), true);
  sim.t = unit.mountCastUntil;
  assert.equal(sim.prepareMount(unit, 1200), false);
  assert.equal(unit.mounted, true);
}

test('三个战场的接管角色可以原地召唤坐骑、骑乘移动并主动下马', () => {
  for (const [rules, point] of [
    [ArathiRules, BASES.p],
    [createCanyonRules(), midfield[0]],
    [createFrostpassRules(), forts.p.spawn],
  ]) {
    const sim = start(rules);
    const unit = soldier(sim, point);
    sim.t = 5;
    assert.equal(sim.takeControl(unit.id, Math.PI / 2), true);
    sim.queueControlMount();
    sim.updateUnit(unit, step);
    assert.equal(unit.mountCastUntil, 8, sim.battlefield);
    assert.equal(unit.mounted, false);
    assert.equal(unit.moving, false);
    sim.t = unit.mountCastUntil;
    sim.updateUnit(unit, step);
    assert.equal(unit.mounted, true);
    assert.equal(sim.movementSpeed(unit), 84);
    sim.setControlInput(1, 0);
    sim.updateUnit(unit, step);
    assert.ok(unit.x > point.x);
    sim.queueControlMount();
    sim.updateUnit(unit, step);
    assert.equal(unit.mounted, false);
    assert.equal(sim.control.message, '已下马');
  }
});

test('手动召唤可取消，移动和受击会打断，交战与地形仍限制骑乘', () => {
  const sim = start(ArathiRules);
  const unit = soldier(sim, BASES.p, 'subtlety');
  sim.t = 5;
  unit.stealth = true;
  sim.takeControl(unit.id, Math.PI / 2);
  const summon = () => {
    sim.queueControlMount();
    sim.updateUnit(unit, step);
  };
  summon();
  assert.equal(unit.stealth, false);
  assert.equal(unit.mountCastUntil, 8);
  summon();
  assert.equal(unit.mountCastUntil, 0);
  summon();
  sim.setControlInput(1, 0);
  sim.updateUnit(unit, step);
  assert.equal(unit.mountCastUntil, 0);
  assert.equal(sim.control.message, '移动取消召唤坐骑');
  summon();
  assert.match(sim.control.message, /请停下/);
  sim.setControlInput(0, 0);
  summon();
  sim.hurt(unit, 1, null);
  assert.equal(unit.mountCastUntil, 0);
  summon();
  assert.equal(unit.mountCastUntil, 0);
  sim.t = unit.mountCombatUntil;
  sim.canMountAt = () => false;
  summon();
  assert.equal(sim.control.message, '此处无法召唤坐骑');
});

test('三张图的平地步行减半，史诗骑乘恢复原速，加速不叠加骑乘、减速照常生效', () => {
  const maps = [
    [ArathiRules, BASES.p, (sim, u, goal) => sim.moveTo(u, goal.x, goal.y, step, 1, true)],
    [createCanyonRules(), midfield[0], (sim, u, goal) => sim.advance(u, goal, step, 1)],
    [createFrostpassRules(), forts.p.spawn, (sim, u, goal) => sim.advance(u, goal, step, 1)],
  ];
  for (const [rules, point, walk] of maps) {
    const sim = start(rules);
    const u = soldier(sim, { x: point.x, y: point.y });
    const goal = { x: point.x + 45, y: point.y };
    assert.equal(sim.movementSpeed(u), u.speed / 2, sim.battlefield);
    walk(sim, u, goal);
    const footDistance = Math.hypot(u.x - point.x, u.y - point.y);
    assert.ok(footDistance > 0);
    Object.assign(u, { x: point.x, y: point.y });
    mount(sim, u);
    /* 坐骑速度全职业一致：统一 MOUNT_SPEED=84，不随职业脚程缩放 */
    const MOUNT = 84;
    assert.equal(sim.movementSpeed(u), MOUNT, sim.battlefield);
    /* 坐骑速度恒定：技能急速/物资箱疾行不叠加到骑乘 */
    Object.assign(u, { hasteT: sim.t + 1, hasteMul: 0.25, spdT: sim.t + 1 });
    assert.equal(sim.movementSpeed(u), MOUNT, sim.battlefield);
    walk(sim, u, goal);
    assert.ok(Math.abs(Math.hypot(u.x - point.x, u.y - point.y) - footDistance * MOUNT / (u.speed * 0.5)) < 1e-8, sim.battlefield);
    /* 骑乘时减速照常生效 */
    Object.assign(u, { x: point.x, y: point.y, slowT: sim.t + 1, slowMul: 0.6 });
    assert.equal(sim.movementSpeed(u), MOUNT * 0.6, sim.battlefield);
    /* 徒步时加速照常生效 */
    u.mounted = false; u.mountTravel = false;
    assert.equal(sim.movementSpeed(u), u.speed * 1.25 * 0.6, sim.battlefield);
  }
});

test('短途不停步，长途召唤时原地等三秒，改派近处任务取消读条', () => {
  const sim = start(ArathiRules);
  const stable = sim.nodes.find(n => n.id === 'st');
  const smith = sim.nodes.find(n => n.id === 'bs');
  const unit = soldier(sim, { x: stable.x + 170, y: stable.y });
  sim.t = 1;
  unit.task = stable.i;
  sim.updateUnit(unit, step);
  assert.equal(unit.mountCastUntil, 0);
  assert.equal(unit.moving, true);

  unit.task = smith.i;
  const before = [unit.x, unit.y];
  sim.updateUnit(unit, step);
  assert.equal(unit.mountCastUntil, 4);
  assert.match(sim.taskText(unit), /召唤坐骑 3\.0s/);
  sim.t = 3.99;
  sim.updateUnit(unit, step);
  assert.deepEqual([unit.x, unit.y], before);
  assert.equal(unit.moving, false);
  unit.task = stable.i;
  sim.updateUnit(unit, step);
  assert.equal(unit.mountCastUntil, 0);
  assert.equal(unit.moving, true);

  unit.task = smith.i;
  sim.updateUnit(unit, step);
  sim.t = unit.mountCastUntil;
  sim.updateUnit(unit, step);
  assert.equal(unit.mounted, true);
  assert.equal(sim.taskText(unit), '骑乘');
  assert.equal(unit.moving, true);
});

test('敌人在警戒距离边缘进出时，阿拉希 AI 下马后继续徒步，安全后再召唤', () => {
  const sim = start(ArathiRules);
  const stable = sim.nodes.find(n => n.id === 'st');
  const smith = sim.nodes.find(n => n.id === 'bs');
  const unit = soldier(sim, stable);
  const foe = sim.add('e', 'melee', 'steady', null, 'warrior');
  Object.assign(unit, { task: smith.i, dropId: foe.id, dropT: 20 });
  const update = (time, distance) => {
    sim.t = time;
    Object.assign(foe, { x: unit.x + distance, y: unit.y });
    sim.updateUnit(unit, step);
  };

  update(1, 61);
  assert.ok(unit.mountCastUntil > sim.t);
  update(1.5, 59);
  assert.equal(unit.mountCastUntil, 0);
  for (const [time, distance] of [[1.6, 61], [2, 59], [4.9, 61]]) {
    update(time, distance);
    assert.equal(unit.mountCastUntil, 0);
    assert.equal(unit.moving, true);
  }

  update(5, 61);
  assert.ok(unit.mountCastUntil > sim.t);
  update(unit.mountCastUntil, 61);
  assert.equal(unit.mounted, true);
  update(8.5, 59);
  assert.equal(unit.mounted, false);
  assert.equal(unit.moving, true);
});

test('阿拉希两侧湖岸去铁匠铺时沿外岸上桥，只需召唤一次坐骑', () => {
  for (const [side, x, y] of [['p', 450, 487], ['e', 1070, 653]]) {
    const sim = start(ArathiRules);
    const smith = sim.nodes.find(n => n.id === 'bs');
    const unit = Object.assign(sim.add(side, 'ranged', 'steady', null, 'devastation'), {
      x: x * ARATHI_SCALE, y: y * ARATHI_SCALE, task: smith.i,
    });
    let summons = 0;
    for (let frame = 0; frame < 30 * 60 && !sim.inFlagRange(unit, smith); frame++) {
      sim.t = 1 + frame * step;
      const casting = unit.mountCastUntil;
      sim.updateUnit(unit, step);
      if (!casting && unit.mountCastUntil) summons++;
      assert.equal(inRiver(unit.x, unit.y), false, side);
    }
    assert.equal(sim.inFlagRange(unit, smith), true, side);
    assert.equal(summons, 1, side);
  }
});

test('盾吸收的命中也打断召唤，交战三秒后才能重读，硬控与复活清除坐骑', () => {
  const sim = start(ArathiRules);
  const unit = soldier(sim, BASES.p);
  sim.t = 1;
  assert.equal(sim.prepareMount(unit, 1200), true);
  unit.shieldHp = 20;
  unit.shieldT = 10;
  sim.hurt(unit, 1, null);
  assert.equal(unit.hp, unit.maxHp);
  assert.equal(unit.mountCastUntil, 0);
  sim.t = 3.99;
  assert.equal(sim.prepareMount(unit, 1200), false);
  sim.t = 4;
  mount(sim, unit);

  assert.ok(sim.stun(unit, 1, null) > 0);
  assert.equal(unit.mounted, false);
  sim.t += 3;
  mount(sim, unit);
  sim.kill(unit, null);
  assert.equal(unit.mounted, false);
  sim.spawn(unit);
  assert.equal(unit.mountCastUntil, 0);
  assert.equal(unit.mountCombatUntil, 0);
});

test('潜行、游泳、NPC 与旅行形态采用各自的移动规则', () => {
  const sim = start(ArathiRules);
  const rogue = soldier(sim, BASES.p, 'subtlety');
  rogue.stealth = true;
  assert.equal(sim.prepareMount(rogue, 1200), false);
  assert.equal(sim.movementSpeed(rogue), rogue.speed * 0.5 * sim.stealthOf(rogue).speed);
  const guardian = soldier(sim, BASES.p, 'gdruid');
  sim.t = 1;
  assert.equal(sim.prepareMount(guardian, guardian.speed * 4), false);
  sim.t = 4;
  assert.equal(sim.movementSpeed(guardian), guardian.speed * 0.5 * 1.4);
  mount(sim, guardian);
  assert.equal(sim.movementSpeed(guardian), 84);   // 坐骑全职业一致
  Object.assign(guardian, { x: 932 * ARATHI_SCALE, y: 490 * ARATHI_SCALE });
  assert.equal(inRiver(guardian.x, guardian.y), false);
  sim.moveTo(guardian, 947 * ARATHI_SCALE, guardian.y, 0.13, 1, true);
  assert.ok(inRiver(guardian.x, guardian.y));
  assert.equal(guardian.mounted, false);
  assert.equal(sim.prepareMount(guardian, 1200), false);
  assert.equal(sim.movementSpeed(guardian), guardian.speed * 1.4);

  const snow = start(createFrostpassRules());
  const npc = snow.guards.p[0];
  assert.equal(snow.prepareMount(npc, 1200), false);
  assert.equal(snow.movementSpeed(npc), npc.speed);
});

test('战斗中追击与风筝都使用步行速度', () => {
  const sim = start(createCanyonRules());
  const center = midfield[0];
  const melee = soldier(sim, center);
  const ranged = Object.assign(sim.add('p', 'ranged', 'steady', null, 'markhunter'), center);
  mount(sim, melee);
  mount(sim, ranged);
  const foe = Object.assign(sim.add('e', 'melee', 'steady', null, 'warrior'), { x: center.x + 40, y: center.y });
  for (const unit of [melee, ranged]) {
    unit.cd = 1;
    sim.fightUnit(unit, foe, step);
    assert.equal(unit.mounted, false);
    assert.equal(sim.movementSpeed(unit), unit.speed / 2);
  }
  assert.ok(melee.x > center.x);
  assert.equal(ranged.kiting, true);
  assert.ok(ranged.x < center.x);
});

test('峡谷按剩余路点判断长途，骑手进隧道立即下马', () => {
  const sim = start(createCanyonRules());
  const exit = headquarters.p.tunnel.points[1];
  const u = soldier(sim, { x: exit.x, y: exit.y + 8 });
  assert.equal(sim.canMountAt(u), true);
  assert.equal(sim.canMountAt(headquarters.p.flag), false);
  const next = Canyon.routePoint(u, false, 0);
  assert.ok(Canyon.remainingDistance(u, next) > 800);
  mount(sim, u);
  sim.advance(u, { x: exit.x, y: exit.y - 12 }, 0.25, 1);
  assert.equal(sim.canMountAt(u), false);
  assert.equal(u.mounted, false);
  assert.equal(sim.prepareMount(u, 1200), false);
});

test('右斜坡宽度内可以骑乘上下，路肩到谷底连续降高', () => {
  const sim = start(createCanyonRules());
  for (const camp of Object.values(headquarters)) {
    const ramp = camp.links.find(link => link.outer);
    const { a, b } = ramp;
    const rider = soldier(sim, { ...b, x: b.x + 18 });
    rider.mounted = rider.mountTravel = true;
    sim.moveControlled(rider, 0, -camp.direction, 0.25);
    assert.equal(rider.ramp, ramp);
    let last = sim.elevationAt(rider.x, rider.y, rider);
    for (let i = 0; i < 200 && rider.ramp; i++) {
      sim.moveControlled(rider, 0, -camp.direction, 1 / 30);
      const height = sim.elevationAt(rider.x, rider.y, rider);
      assert.ok(height >= last && height - last < 2);
      assert.equal(rider.mounted, true);
      last = height;
    }
    assert.equal(rider.floor, a.floor);
    assert.equal(rider.x, a.x + 18);
    for (let i = 0; i < 200 && rider.floor; i++) sim.moveControlled(rider, 0, camp.direction, 1 / 30);
    assert.equal(rider.floor, null);
    assert.equal(rider.mounted, true);
    assert.equal(sim.elevationAt(rider.x, rider.y, rider), sim.groundAt(b.x, b.y));
    assert.equal(sim.groundAt(b.x, b.y + 72 * canyonScale * camp.direction), 0);
  }
});

test('开旗、拾旗和归还己旗的结算会先取消坐骑', () => {
  const arathi = start(ArathiRules);
  const node = arathi.nodes.find(n => n.id === 'st');
  const capper = soldier(arathi, node.flag);
  capper.mounted = true;
  arathi.beginCap(node, capper);
  assert.equal(capper.capNode, node);
  assert.equal(capper.mounted, false);

  const canyon = start(createCanyonRules());
  const carrier = soldier(canyon, Canyon.bases.e);
  carrier.floor = Canyon.bases.e.floor;
  carrier.mounted = true;
  Canyon.updateFlags(canyon);
  assert.equal(canyon.flags.e.carrier, carrier);
  assert.equal(carrier.mounted, false);
  assert.equal(canyon.prepareMount(carrier, 1200), false);
  Object.assign(carrier, midfield[0], { floor: null });
  Canyon.drop(canyon, carrier);
  const defender = Object.assign(canyon.add('e', 'melee', 'steady', null, 'warrior'), midfield[0]);
  defender.mountCastUntil = 3;
  Canyon.updateFlags(canyon);
  assert.equal(canyon.flags.e.status, 'home');
  assert.equal(defender.mountCastUntil, 0);
});
