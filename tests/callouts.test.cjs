/* 真实指挥口语话术：一句可下多条命令，承接句/职业筛选/守家都走同一条命令总线 */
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
  const cls = ['warrior', 'rogue', 'hunter', 'mage', 'priest'];
  for (let i = 0; i < 15; i++)
    s.add('p', i % 3 === 0 ? 'ranged' : 'melee', ['brave', 'steady', 'roam'][i % 3], null, cls[i % 5]);
  s.setDelegate(false);
  return s;
}
const nameOf = (s, id) => (s.nodes[id] || {}).name;

test('开局分配串：1铁2木3矿，4队猎人守家 → 四条命令', () => {
  const s = start();
  const parts = s.splitCallout('1铁2木3矿，4队猎人守家');
  assert.deepEqual(parts, ['1队 铁', '2队 木', '3队 矿', '4队猎人守家']);
  const r = s.playerCallout('1铁2木3矿，4队猎人守家');
  assert.equal(r.ok, true);
  assert.equal(r.calls.length, 4);
  assert.deepEqual(r.calls.map(c => s.verbText(c.order.verb) + nameOf(s, c.order.node)),
    ['突击铁匠铺', '突击伐木场', '突击矿洞', '防守马厩']);
  assert.ok(r.calls.every(c => c.order.source === 'player' && c.order.priority === 100));
});

test('口语承接与语气词：铁匠铺别丢，2队回防 / 都来铁，快', () => {
  const s = start();
  assert.deepEqual(s.splitCallout('铁匠铺别丢，2队回防'), ['铁匠铺别丢', '2队回防 铁匠铺']);
  const r = s.playerCallout('铁匠铺别丢，2队回防');
  assert.equal(r.calls.length, 2);
  assert.equal(r.calls[0].order.verb, 'defend');
  assert.equal(r.calls[1].order.verb, 'defend');
  assert.equal(r.calls[1].order.units.length, 5);
  assert.deepEqual(s.splitCallout('都来铁，快'), ['都来铁']);
});

test('盗贼去偷农场 / 矿洞、守家 = 己方基地最近据点', () => {
  const s = start();
  for (const t of ['盗贼去偷农场', '盗贼去偷矿洞']) {
    const r = s.playerCallout(t);
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0].order.verb, 'steal');
  }
  const p = s.parsePlayerCommand('猎人守家', 'p');
  assert.equal(p.ok, true);
  assert.equal(s.nodes[p.node].id, 'st'); // p 家 = 马厩
  const e = s.parsePlayerCommand('猎人守家', 'e');
  assert.equal(e.ok, true);
  assert.equal(s.nodes[e.node].id, 'farm'); // e 家 = 农场
});

test('五个常用话术按钮：整句都能下达，状态播报前缀不误触发', () => {
  /* UI 里写死的五条按钮话术，逐条验证全链路能真的下单 */
  const five = [
    ['1铁2木3矿，4队猎人守家', 4],
    ['盗贼去偷农场', 1],
    ['盗贼去偷矿洞', 1],
    ['铁被开了，全员回防铁匠铺', 1],
    ['全队来矿', 1],
  ];
  for (const [text, n] of five) {
    const s = start();
    const r = s.playerCallout(text);
    assert.equal(r.ok, true, text);
    assert.equal(r.calls.length, n, text);
    assert.ok(r.calls.every(c => c.ok && c.order), text);
  }
  /* 「铁被开了」是喊话不是命令，不能多出一条空突击 */
  const s = start();
  assert.deepEqual(s.splitCallout('铁被开了，全员回防铁匠铺'), ['全员回防铁匠铺']);
  const r = s.playerCallout('铁被开了，全员回防铁匠铺');
  assert.equal(r.calls[0].order.verb, 'defend');
  assert.equal(r.calls[0].order.units.length, 15);
});

test('托管中话术仍可下达（玩家命令优先于托管）', () => {
  const s = start();
  s.setDelegate(true);
  const r = s.playerCallout('1铁2木3矿');
  assert.equal(r.ok, true);
  assert.equal(r.calls.length, 3);
});
