const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const source = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(join(__dirname, '..', file), 'utf8')).join('\n');
const { createSimulation, ArathiRules } = new Function(source + `
  return { createSimulation, ArathiRules };
`)();

function start() {
  const sim = createSimulation(ArathiRules);
  sim.reset({ commanderMode: 0 });
  for (let i = 0; i < 15; i++) sim.add('p', 'melee', 'steady', null, 'warrior');
  return sim;
}

test('团队框架：默认 15 人全编入 1–3 队，拖放换队生效，无预备队', () => {
  const sim = start();
  const st = sim.raidFor('p');
  assert.deepEqual(st.squads.slice(0, 3).map(a => a.length), [5, 5, 5]);
  assert.equal(st.squads.slice(3).every(a => a.length === 0), true);
  assert.equal(st.reserve, undefined);
  const total = st.squads.reduce((n, a) => n + a.length, 0);
  assert.equal(total, 15);

  const id = st.squads[0][0];
  assert.equal(sim.assignSquad('p', id, 3).ok, true);
  assert.equal(sim.raidFor('p').squads[3][0], id);
  assert.equal(sim.raidFor('p').squads[0].includes(id), false);
  assert.equal(sim.unitById(id).squad, 3);
  assert.equal(sim.assignSquad('p', id, -1).ok, false, '预备队已取消');

  /* 满队拒收 */
  const st2 = sim.raidFor('p');
  const others = st2.squads[1].concat(st2.squads[2]);
  others.forEach((uid, i) => assert.equal(sim.assignSquad('p', uid, 3).ok, i < 4));
  const extra = sim.add('p', 'melee', 'steady', null, 'warrior');
  assert.match(sim.assignSquad('p', extra.id, 3).message, /已满/);
});

test('编队命令：整队收到玩家优先级命令，新拖入的人继承；文字指令读真实编队', () => {
  const sim = start();
  const st = sim.raidFor('p');
  const moved = st.squads[0].slice(0, 4);
  for (const id of moved) sim.assignSquad('p', id, 3);
  assert.equal(sim.raidFor('p').squads[3].length, 4);

  const res = sim.raidSquadOrder('p', 3, 'assault', 0);
  assert.equal(res.ok, true);
  assert.equal(res.order.units.length, 4);
  assert.equal(res.order.source, 'player');
  assert.equal(res.order.priority, 100);
  assert.equal(sim.raidOrderOf('p', 3).verb, 'assault');

  /* 新增的人自动落入有空位的队；拖进已有命令的队 → 继承同一条玩家命令 */
  const outsider = sim.add('p', 'ranged', 'steady', null, 'mage');
  assert.equal(sim.raidFor('p').where[outsider.id] >= 0, true);
  const inherited = sim.assignSquad('p', outsider.id, 3);
  assert.equal(inherited.inherited.ok, true);
  const order = inherited.inherited.order;
  assert.equal(order.source, 'player');
  assert.equal(order.node, 0);
  assert.equal(order.verb, 'assault');
  assert.equal(order.units.includes(outsider.id), true);

  /* 文字指令里的「二队」必须指向框架里现在的二队，不是名单固定切片 */
  const parsed = sim.parsePlayerCommand('二队 防守 矿洞', 'p');
  assert.equal(parsed.ok, true);
  assert.equal(parsed.count, 5);
  assert.equal(parsed.units.some(uid => moved.includes(uid)), false);
  assert.equal(parsed.units.every(uid => sim.raidFor('p').where[uid] === 1), true);
});

test('托管开启时团队框架与单人命令仍可用（玩家命令优先）', () => {
  const sim = start();
  sim.setDelegate(true);
  const st = sim.raidFor('p');
  assert.equal(sim.raidSquadOrder('p', 0, 'assault', 0).ok, true);
  assert.equal(sim.raidUnitOrder('p', st.squads[1][0], 'assault', 1).ok, true);
  sim.setDelegate(false);
});
