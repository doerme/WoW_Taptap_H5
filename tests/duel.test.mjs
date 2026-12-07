/* 插旗决斗 · 测试。
   覆盖：场地几何 / 出圈读秒判负 / 回圈清零 / 击杀与超时终局 /
   AI 对局终局性 / 以身入局（接管+出圈判负）/ spawn 对称 / 模式声明。 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Group, PerspectiveCamera, Vector3 } from '../lib/three/three.module.min.js';
import { BattleMinimap } from '../js/battle-minimap.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const imp = rel => import(pathToFileURL(join(ROOT, rel)).href);

/* 打包脚本（data.js/sim.js/...）是经典 var 全局——先挂到 globalThis，
   duel-mode.js 的 CLASSES 探测才能命中 */
const dataSrc = readFileSync(join(ROOT, 'data.js'), 'utf8');
const simSrc = ['arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(f => readFileSync(join(ROOT, f), 'utf8')).join('\n');
const bundle = new Function(dataSrc + '\n' + simSrc +
  '\nglobalThis.CLASSES = CLASSES; globalThis.SQUAD_SIZE = SQUAD_SIZE;' +
  '\nglobalThis.createSimulation = createSimulation;' +
  '\nreturn { createSimulation, CLASSES };')();
const { createSimulation, CLASSES } = bundle;

const { createDuelRules } = await imp('js/duel.js');
const {
  duelField, spawns, canWalk, ringOvershoot, duelRing, arenaCenter,
  arenaRadius, ringCountdown, groundAt, elevationAt, sight, clampToArena,
} = await imp('js/duel-map.js');

function duel() {
  const sim = createSimulation(createDuelRules(CLASSES));
  sim.reset({ commanderMode: 0 });
  const p = sim.add('p', 'melee', 'steady', null, 'warrior');
  const e = sim.add('e', 'melee', 'steady', null, 'warrior');
  sim.step(0.05);
  return { sim, p, e };
}

function runUntil(sim, frames = 7000) {
  for (let i = 0; i < frames && !sim.over; i++) sim.step(0.05);
}

test('场地几何：盘内可走、盘外不可走，地面平坦、视野全通', () => {
  assert.equal(canWalk(null, { x: arenaCenter.x, y: arenaCenter.y }), true);
  assert.equal(canWalk(null, { x: arenaCenter.x + arenaRadius - 1, y: arenaCenter.y }), true);
  assert.equal(canWalk(null, { x: arenaCenter.x + arenaRadius + 20, y: arenaCenter.y }), false);
  assert.equal(groundAt(0, 0), groundAt(arenaCenter.x, arenaCenter.y));
  assert.equal(elevationAt(10, 10, null), elevationAt(400, 400, null));
  assert.equal(sight(0, 0, 0, 500, 500, 0), true);
  assert.ok(duelRing < arenaRadius, '判负圈必须在场地盘内');
  assert.equal(duelRing, 150);
  assert.equal(ringCountdown, 5);
});

test('出生点对称：双方分居中心两侧、均在圈内', () => {
  assert.ok(Math.abs(spawns.p.x - spawns.e.x) > 0 && Math.abs(spawns.p.y - spawns.e.y) < 0.01);
  assert.ok(Math.abs((spawns.p.x + spawns.e.x) / 2 - arenaCenter.x) < 0.01);
  assert.ok(ringOvershoot(spawns.p) < 0, '出生点在圈内');
  assert.ok(ringOvershoot(spawns.e) < 0);
});

test('clampToArena：圈外点夹回盘沿，圈内点原样返回', () => {
  const out = clampToArena({ x: arenaCenter.x + arenaRadius * 3, y: arenaCenter.y });
  assert.ok(Math.hypot(out.x - arenaCenter.x, out.y - arenaCenter.y) <= arenaRadius + 0.01);
  const inside = { x: arenaCenter.x + 10, y: arenaCenter.y - 5 };
  assert.deepEqual(clampToArena(inside), inside);
});

test('出圈读秒：累计到 5 秒判负，reason=ring', () => {
  const { sim, p, e } = duel();
  e.rootT = 999;
  let snap = 0;
  for (let i = 0; i < 200 && !sim.over; i++) {
    e.x = arenaCenter.x + duelRing + 20; e.y = arenaCenter.y;   // 每帧钉在圈外
    sim.step(0.05);
    snap = sim.ringT.e;
  }
  assert.equal(sim.over, true);
  assert.equal(sim.reason, 'ring');
  assert.equal(sim.winner, 'p');
  assert.ok(snap >= ringCountdown - 0.05, '读秒应累计满 ' + ringCountdown + 's，实际 ' + snap.toFixed(2));
  assert.ok(p.hp > 0);
});

test('回圈清零：三进三出后读秒归零，未判负', () => {
  const { sim, e } = duel();
  for (let round = 0; round < 3 && !sim.over; round++) {
    for (let i = 0; i < 30 && !sim.over; i++) {
      e.x = arenaCenter.x + duelRing + 20; e.y = arenaCenter.y;
      sim.step(0.05);   // 1.5s 圈外（AI 会跑回去，这里不钉）
    }
    for (let i = 0; i < 20; i++) sim.step(0.05);
  }
  assert.equal(sim.over, false);
  assert.ok(sim.ringT.e < ringCountdown, '读秒不应累计到判负');
});

test('击杀终局：一方倒下即 over，reason=kill', () => {
  const { sim, p, e } = duel();
  e.rootT = 999; e.ccImmuneT = 999;
  e.hp = 1; e.maxHp = 1;   // 一刀即倒
  runUntil(sim, 600);
  assert.equal(sim.over, true);
  assert.equal(sim.reason, 'kill');
  assert.equal(sim.winner, 'p');
  assert.equal(e.dead, true);
});

test('超时裁决：300s 后按剩余血量比例定胜负', () => {
  const sim = createSimulation(createDuelRules(CLASSES));
  sim.reset({ commanderMode: 0 });
  /* 双远程对峙 280px（≈93 码，超出 35 码射程）：定身 + 无位移，谁也够不着谁 */
  const p = sim.add('p', 'ranged', 'steady', null, 'firemage');
  const e = sim.add('e', 'ranged', 'steady', null, 'firemage');
  sim.step(0.05);
  p.rootT = 999; e.rootT = 999;
  p.x = arenaCenter.x - 140; p.y = arenaCenter.y;
  e.x = arenaCenter.x + 140; e.y = arenaCenter.y;
  p.hp = p.maxHp * 0.8; e.hp = e.maxHp * 0.3;
  runUntil(sim, 7000);
  assert.equal(sim.over, true, '超时必须终局');
  assert.equal(sim.reason, 'time');
  assert.equal(sim.winner, 'p');
});

test('AI 对局终局性：12 个组合全部在时限内分出胜负', () => {
  const specs = ['warrior', 'frostmage', 'udk', 'markhunter'];
  let n = 0;
  for (const A of specs) for (const B of specs) {
    const sim = createSimulation(createDuelRules(CLASSES));
    sim.reset({ commanderMode: 0 });
    sim.add('p', CLASSES[A].role, 'steady', null, A);
    sim.add('e', CLASSES[B].role, 'steady', null, B);
    runUntil(sim, 6600);   // 330s 上限
    assert.ok(sim.over, A + ' vs ' + B + ' 必须终局');
    assert.ok(['kill', 'ring', 'time'].includes(sim.reason), 'reason=' + sim.reason);
    assert.ok(sim.winner === 'p' || sim.winner === 'e' || sim.winner === 'draw');
    n++;
  }
  assert.equal(n, 16);
});

test('以身入局：接管成功、玩家出圈判负、施法命中', () => {
  const sim = createSimulation(createDuelRules(CLASSES));
  sim.reset({ commanderMode: 0 });
  const p = sim.add('p', 'ranged', 'steady', null, 'frostmage');
  const e = sim.add('e', 'melee', 'steady', null, 'warrior');
  sim.step(0.05);
  assert.equal(sim.takeControl(p.id, 0), true);
  assert.equal(sim.control?.unit, p);
  /* 出圈判负：摇杆向右持续走 */
  sim.setControlInput(0, 1);
  for (let i = 0; i < 200 && !sim.over; i++) sim.step(0.05);
  assert.equal(sim.over, true);
  assert.equal(sim.reason, 'ring');
  assert.equal(sim.winner, 'e');
  /* 施法命中：安全读条环境 */
  const sim2 = createSimulation(createDuelRules(CLASSES));
  sim2.reset({ commanderMode: 0 });
  const p2 = sim2.add('p', 'ranged', 'steady', null, 'frostmage');
  const e2 = sim2.add('e', 'melee', 'steady', null, 'warrior');
  sim2.step(0.05);
  sim2.takeControl(p2.id, Math.PI / 2);
  e2.rootT = sim2.t + 8;
  p2.ccImmuneT = sim2.t + 8;   // 免控给读条者本人：风暴之锤晕不住读条
  // Keep the target in spell range without depending on a random AI charge.
  p2.x = arenaCenter.x - 30; p2.y = arenaCenter.y;
  e2.x = arenaCenter.x + 30; e2.y = arenaCenter.y;
  for (let i = 0; i < 30; i++) sim2.step(0.05);
  const hp0 = e2.hp;
  sim2.queueControlSkill('attacks:寒冰箭', e2.id);
  for (let i = 0; i < 100; i++) sim2.step(0.05);
  assert.ok(e2.hp < hp0, '寒冰箭必须命中掉血，实际 ' + hp0.toFixed(0) + '→' + e2.hp.toFixed(0));
});

test('无复活：决斗亡者不会在复活波里站起来', () => {
  const { sim, e } = duel();
  assert.equal(sim.defaultRespawn, 9999);
  assert.equal(sim.firstRespawn, 9999);
  assert.equal(sim.noResurrect, true);
});

test('模式声明：size=1、无服务、读秒提示与结算文案齐全', async () => {
  const { duelMode } = await imp('js/duel-mode.js');
  assert.equal(duelMode.id, 'duel');
  assert.equal(duelMode.size, 1);
  assert.equal(duelMode.commanderMode, 0);
  assert.deepEqual(duelMode.ratedCounts, [1]);
  assert.ok(duelMode.saveKey, '必须有存档键');
  assert.deepEqual(duelMode.services, []);
  assert.equal(typeof duelMode.createSimulation, 'function');
  assert.equal(typeof duelMode.mountScene, 'function');
  assert.equal(typeof duelMode.buildObjectives, 'function');
  assert.equal(typeof duelMode.refreshObjectives, 'function');
  const entrySimulation = duelMode.createSimulation();
  assert.equal(typeof entrySimulation.reset, 'function');
  entrySimulation.reset({ commanderMode: 0 });
  assert.equal(entrySimulation.battlefield, 'duel');
  assert.deepEqual(entrySimulation.nodes, []);
  /* 结算文案：三种 reason 各给一条 */
  const sim = createSimulation(createDuelRules(CLASSES));
  sim.reset({ commanderMode: 0 });
  sim.t = 12; sim.reason = 'kill'; sim.winner = 'p';
  const r1 = duelMode.result(sim, true, false);
  assert.ok(r1.title && r1.rows.length >= 3);
  sim.reason = 'ring'; sim.winner = 'e';
  const r2 = duelMode.result(sim, false, false);
  assert.ok(r2.note.includes('出圈'));
  sim.reason = 'time'; sim.winner = 'draw';
  const r3 = duelMode.result(sim, false, true);
  assert.equal(r3.title, '平 局');
});

test('目标面板：读秒状态渲染（圈内/出圈倒计时）', async () => {
  const { duelMode } = await imp('js/duel-mode.js');
  const { sim } = duel();
  const elements = {};
  const $ = id => elements[id] ||= { innerHTML: '', textContent: '', style: {}, className: '' };
  duelMode.buildObjectives(sim, $);
  assert.ok(elements['node-list'].innerHTML.includes('蓝方'));
  assert.ok(elements['node-list'].innerHTML.includes('红方'));
  sim.ringT = { p: 0, e: 0 }; sim.ringOut = { p: true, e: false };
  duelMode.refreshObjectives(sim, $);
  assert.ok(elements['duel-ring-p'].textContent.includes('出圈'));
  assert.ok(elements['duel-ring-e'].textContent.includes('圈内'));
});

test('决斗场景可独立挂载并更新出圈警示，不依赖全局 THREE', async () => {
  const { mountDuelScene } = await imp('js/duel-scene.js');
  const previousDocument = globalThis.document;
  globalThis.document = {
    createElement: () => ({ getContext: () => ({
      fillRect() {}, strokeRect() {}, fillText() {},
    }) }),
  };
  try {
    const root = new Group();
    const scene = mountDuelScene({}, root);
    assert.equal(root.children[0].name, 'duel-landscape');
    const { sim } = duel();
    sim.ringT.p = 2;
    scene.update(sim);
    scene.reset(sim);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('决斗小地图跳过空旗帜，并继续绘制有效目标', () => {
  const { sim } = duel();
  sim.flags = { p: null, e: null, marker: { x: 280, y: 280, side: 'p' } };
  const minimap = Object.create(BattleMinimap.prototype);
  Object.assign(minimap, {
    sim, pointer: null, lastDraw: -Infinity,
    canvas: { width: 320, height: 320 },
    context: new Proxy({}, { get: () => () => {} }),
    terrain: new Map([['duel:560:560', {}]]),
  });
  const targets = [];
  minimap.drawObjective = (...args) => targets.push(args);
  const camera = new PerspectiveCamera();
  minimap.render(100, {
    visible: true, sim, mode: { id: 'duel' }, camera,
    target: new Vector3(), units: [], canSee: () => true,
  });
  assert.equal(targets.length, 1);
  assert.equal(targets[0][2], 'p');
});
