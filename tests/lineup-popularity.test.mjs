import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const api = new Function(scripts.join('\n') + `
  return { CLASS_ORDER, SPEC_POPULARITY, POP_WEIGHT, SPEC_POP_TIER, specWeightOf,
           RATED_SLOTS, lineupForMode, pickWeighted, MAP_SPEC_RULES };
`);

const { CLASS_ORDER, SPEC_POPULARITY, SPEC_POP_TIER, specWeightOf,
        RATED_SLOTS, lineupForMode, pickWeighted, MAP_SPEC_RULES } = api();

/* 可复现的伪随机 */
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

test('三档表完整覆盖 CLASS_ORDER 且互不重叠', () => {
  const seen = new Set();
  for (const tier of Object.keys(SPEC_POPULARITY)) {
    for (const k of SPEC_POPULARITY[tier]) {
      assert.ok(CLASS_ORDER.indexOf(k) >= 0, tier + ' 档里的 ' + k + ' 不在 CLASS_ORDER');
      assert.ok(!seen.has(k), k + ' 重复出现在多档');
      seen.add(k);
    }
  }
  for (const k of CLASS_ORDER) {
    assert.ok(seen.has(k), 'CLASS_ORDER 里的 ' + k + ' 没进任何档');
  }
});

test('specWeightOf：三档倍率 5/2/1，未知键回落中等', () => {
  assert.equal(specWeightOf('warrior'), 5);   // hot
  assert.equal(specWeightOf('gdruid'), 2);    // mid
  assert.equal(specWeightOf('augvoker'), 1);  // cold
  assert.equal(specWeightOf('不存在'), 2);
});

test('评级阵容：热门占比显著高于冷门（200 局分布）', () => {
  const rnd = mulberry32(20261206);
  const counts = { hot: 0, mid: 0, cold: 0 };
  const N = 200;
  for (let i = 0; i < N; i++) {
    for (const k of lineupForMode('rated', rnd, 15)) {
      assert.ok(SPEC_POP_TIER[k], '阵容出现未知专精 ' + k);
      counts[SPEC_POP_TIER[k]]++;
    }
  }
  const total = N * 15;
  const hotPct = counts.hot / total;
  const coldPct = counts.cold / total;
  // 理论权重：hot 13*5=65 / mid 17*2=34 / cold 9*1=9，槽位池有偏移，放宽断言
  assert.ok(hotPct > 0.42, '热门占比 ' + hotPct.toFixed(2) + ' 偏低');
  assert.ok(coldPct < 0.20, '冷门占比 ' + coldPct.toFixed(2) + ' 偏高');
});

test('完全随机：也吃三档权重（200 局分布）', () => {
  const rnd = mulberry32(20261207);
  const counts = { hot: 0, mid: 0, cold: 0 };
  const N = 200;
  for (let i = 0; i < N; i++) {
    for (const k of lineupForMode('random', rnd, 15)) {
      counts[SPEC_POP_TIER[k]]++;
    }
  }
  const total = N * 15;
  // random 全表抽，理论占比：hot 65/108、mid 34/108、cold 9/108
  assert.ok(counts.hot / total > 0.48, 'random 热门占比 ' + (counts.hot / total).toFixed(2) + ' 偏低');
  assert.ok(counts.cold / total < 0.15, 'random 冷门占比 ' + (counts.cold / total).toFixed(2) + ' 偏高');
});

test('战歌峡谷（夺旗图）：评级阵容必含复仇或熊德（50 局）', () => {
  const rnd = mulberry32(20261208);
  const carriers = MAP_SPEC_RULES.canyon.flagCarrier;
  for (let i = 0; i < 50; i++) {
    const lineup = lineupForMode('rated', rnd, 10, [3, 1, 2, 2, 2], 'canyon');
    assert.equal(lineup.length, 10);
    assert.ok(lineup.some(k => carriers.indexOf(k) >= 0),
      '第 ' + i + ' 局峡谷阵容没有扛旗坦: ' + lineup.join(','));
  }
});

test('战歌峡谷：完全随机阵容也保底扛旗坦（50 局）', () => {
  const rnd = mulberry32(20261209);
  const carriers = MAP_SPEC_RULES.canyon.flagCarrier;
  for (let i = 0; i < 50; i++) {
    const lineup = lineupForMode('random', rnd, 10, null, 'canyon');
    assert.ok(lineup.some(k => carriers.indexOf(k) >= 0),
      '第 ' + i + ' 局峡谷随机阵容没有扛旗坦: ' + lineup.join(','));
  }
});

test('阿拉希/霜狼：无保底规则，不强制坦克', () => {
  assert.equal(MAP_SPEC_RULES.arathi, undefined);
  assert.equal(MAP_SPEC_RULES.frostpass, undefined);
});

test('向后兼容：不传 mapId 行为与旧签名一致', () => {
  const rnd = mulberry32(20261210);
  const a = lineupForMode('rated', rnd, 15);
  assert.equal(a.length, 15);
  const b = lineupForMode('random', rnd, 10);
  assert.equal(b.length, 10);
  // 旧调用（不带 mapId）不该出现强制保底（若无撞运气，50 局不应全是保底对）
  const carriers = MAP_SPEC_RULES.canyon.flagCarrier;
  let withCarrier = 0;
  for (let i = 0; i < 50; i++) {
    const lineup = lineupForMode('rated', rnd, 10, [3, 1, 2, 2, 2]);
    if (lineup.some(k => carriers.indexOf(k) >= 0)) withCarrier++;
  }
  assert.ok(withCarrier < 50, '不传 mapId 不应有保底');
});
