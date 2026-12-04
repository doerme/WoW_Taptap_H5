/* 团队框架：单人令覆盖队伍令、取消后归队、取消队伍令全员自由 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..');
const src = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const { createSimulation, ArathiRules } = new Function(src + ';return {createSimulation,ArathiRules}')();

function start() {
  const s = createSimulation(ArathiRules);
  s.reset();
  for (let i = 0; i < 15; i++) s.add('p', 'melee', 'steady', null, 'warrior');
  s.setDelegate(false);
  s.raidFor('p');
  return s;
}

test('单人令覆盖队伍令：人从队伍命令对象转移到个人命令', () => {
  const s = start();
  const sq = s.raidSquadOrder('p', 0, 'assault', 2);
  assert.equal(sq.ok, true);
  const squadOrder = sq.order;
  const id = s.raidFor('p').squads[0][1];
  assert.ok(squadOrder.units.includes(id));

  const solo = s.raidUnitOrder('p', id, 'defend', 4);
  assert.equal(solo.ok, true);
  assert.equal(solo.order.priority, 100);
  assert.ok(!squadOrder.units.includes(id), '单人令把人从队伍令里抢走');
  assert.equal(s.raidUnitOrderOf('p', id).orderId, solo.order.id);

  /* 命令激活后，单位身上挂的是单人令 */
  s.step(1.5);
  assert.equal(s.unitById(id).order.id, solo.order.id);
  assert.equal(s.unitById(id).task, 4);
});

test('取消单人令 → 挂回原队伍令，无延迟、岗位立刻回队伍目标', () => {
  const s = start();
  const sq = s.raidSquadOrder('p', 0, 'assault', 2);
  const id = s.raidFor('p').squads[0][1];
  s.raidUnitOrder('p', id, 'defend', 4);
  s.step(1.5);
  assert.equal(s.unitById(id).order.verb, 'defend');

  const res = s.raidCancelUnitOrder('p', id);
  assert.equal(res.ok, true);
  assert.equal(res.follow, true);
  assert.equal(s.raidUnitOrderOf('p', id), null);
  const u = s.unitById(id);
  assert.equal(u.order.id, sq.order.id, '挂回同一条队伍命令对象');
  assert.equal(u.order.verb, 'assault');
  assert.equal(u.task, 2, '岗位立刻回到队伍目标');
  assert.match(res.message, /跟随 1队/);

  /* 再次取消应拒绝 */
  assert.equal(s.raidCancelUnitOrder('p', id).ok, false);
});

test('队伍无有效指令时取消单人令 → 恢复自由调度', () => {
  const s = start();
  const solo = s.raidUnitOrder('p', s.raidFor('p').squads[0][0], 'defend', 4);
  s.step(1.5);
  const id = solo.order.units[0];
  assert.equal(s.unitById(id).order.id, solo.order.id);
  const res = s.raidCancelUnitOrder('p', id);
  assert.equal(res.ok, true);
  assert.equal(res.follow, false);
  assert.equal(s.unitById(id).order, null);
});

test('取消队伍令：整队和个人覆盖一并撤销', () => {
  const s = start();
  const sq = s.raidSquadOrder('p', 0, 'assault', 2);
  const ids = s.raidFor('p').squads[0];
  const solo = s.raidUnitOrder('p', ids[1], 'defend', 4);
  s.step(1.5);

  const res = s.raidCancelSquadOrder('p', 0);
  assert.equal(res.ok, true);
  assert.equal(s.raidOrderOf('p', 0), null);
  assert.equal(s.raidUnitOrderOf('p', ids[1]), null);
  for (const id of ids) {
    assert.equal(s.unitById(id).order, null, '队员不再持有任何被取消的命令');
  }
  assert.equal(sq.order.status, 'done');
  assert.equal(solo.order.status, 'done');
  assert.equal(s.raidCancelSquadOrder('p', 0).ok, false, '重复取消被拒绝');
});

test('换队会放弃原个人令；新队暂无队伍令则不产生覆盖', () => {
  const s = start();
  const id = s.raidFor('p').squads[0][0];
  s.raidUnitOrder('p', id, 'defend', 4);
  assert.ok(s.raidUnitOrderOf('p', id));
  s.assignSquad('p', id, 7);   // 拖到没有命令的 8 队
  assert.equal(s.raidUnitOrderOf('p', id), null);
  assert.equal(s.raidFor('p').where[id], 7);
});
