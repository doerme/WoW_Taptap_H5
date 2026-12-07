/* 插旗决斗 · 战场模式声明。
   WoW 决斗规则：圆形场地中央插旗，1v1 单挑；出「决斗大圈」读秒 5 秒判负，
   回圈清零；击杀或读秒归零即终局，超时按剩余血量比例裁决。
   对手专精按三档热度权重现抽（PVP 热门常遇、冷门偶见）；
   玩家席位=唯一单位，备战选专精后以身入局（takeControl 链路原样生效）。 */

import { createDuelRules } from './duel.js';
import { mountDuelScene } from './duel-scene.js';
import { arenaCenter, duelRing, ringCountdown } from './duel-map.js';
import { BATTLEFIELD_SAVE_KEYS } from './battlefield-saves.js';

/* CLASSES 是打包脚本（data.js）的 var：浏览器全局；Node 测试里由调用方传 */
const CLASSES = typeof globalThis.CLASSES === 'object' && globalThis.CLASSES
  ? globalThis.CLASSES : globalThis.window?.CLASSES;

const TEAM = { p: '蓝方', e: '红方' };
const nameOf = cls => (CLASSES && CLASSES[cls] || {}).name || cls;

export const duelMode = {
  id: 'duel',
  name: '插旗决斗',
  subtitle: '1 对 1 · 出圈判负',
  size: 1,
  saveKey: BATTLEFIELD_SAVE_KEYS.duel,
  ratedCounts: [1],          // 单席位：抽 1 人，且吃热度权重
  fixedRulesProfile: 'wotlk',
  objectiveLabel: '决斗圈',
  objectiveHint: '出圈读秒 ' + ringCountdown + ' 秒判负 · 圈内 50 码',
  compactFeed: true,
  commanderMode: 0,          // 1v1 无指挥总线：默认 commanderThink 依赖 nodes，决斗不开
  overviewOffset: [0, 560, 520],
  createSimulation: () => createSimulation(createDuelRules(CLASSES)),
  mountScene: mountDuelScene,
  services: [],
  clock: remaining => remaining,
  lineupHint: kind => (kind === 'random'
    ? '对手按 PVP 热度加权现抽：热门常遇、冷门偶见'
    : '单席位 · 开战后以身入局接管'),
  feed: sim => sim.events,

  result(sim, win, draw) {
    const champ = side => sim.units.find(u => u.side === side);
    const p = champ('p'), e = champ('e');
    const hpPct = u => u ? Math.max(0, Math.round(100 * u.hp / u.maxHp)) : 0;
    const cause = {
      kill: win ? '对手被击倒' : '你被击倒了',
      ring: sim.winner === 'p' ? '红方出圈超时判负' : '蓝方出圈超时判负',
      time: '时间到，按剩余血量裁决',
    }[sim.reason] || '战斗结束';
    return {
      title: draw ? '平 局' : win ? '决 斗 胜 利' : '决 斗 落 败',
      rows: [
        ['用时', Math.floor(sim.t) + ' 秒'],
        ['剩余血量', nameOf(p?.cls) + ' ' + hpPct(p) + '% : ' + nameOf(e?.cls) + ' ' + hpPct(e) + '%'],
        ['胜因', cause],
      ],
      note: win
        ? (sim.reason === 'ring' ? '对手出圈送了，稳住别追出去就是赢。'
          : sim.reason === 'time' ? '点数险胜，下一战换套打法试试速胜。'
          : '干净利落，插旗再战。')
        : draw ? '血量咬得太紧，谁都没能放倒谁。'
          : (sim.reason === 'ring' ? '出圈是硬伤：追击留三分，读秒不回头。'
            : '被放倒了，换专精或换套路再来。'),
    };
  },

  /* 目标面板：双方在读秒/圈内状态，一行一人 */
  buildObjectives(sim, $) {
    const row = side => {
      const u = sim.units.find(x => x.side === side);
      const cls = u ? nameOf(u.cls) : '—';
      return '<button type="button" class="nrow" data-camera-x="' + arenaCenter.x +
        '" data-camera-y="' + arenaCenter.y + '" title="定位决斗圈中心">' +
        '<i class="ndot ' + side + '" id="duel-dot-' + side + '"></i>' +
        '<span class="nn">' + TEAM[side] + ' · ' + cls + '</span>' +
        '<span class="flag-status" id="duel-ring-' + side + '">圈内</span></button>';
    };
    $('node-list').innerHTML = row('p') + row('e');
  },

  refreshObjectives(sim, $) {
    for (const side of ['p', 'e']) {
      const cell = $('duel-ring-' + side), dot = $('duel-dot-' + side);
      if (!cell) continue;
      const t = sim.ringT?.[side] || 0;
      const out = sim.ringOut?.[side];
      cell.textContent = out
        ? '出圈 ' + Math.max(0, ringCountdown - t).toFixed(1) + 's'
        : '圈内';
      cell.style.color = out ? '#e06a5a' : '';
      if (dot) dot.className = 'ndot ' + side + (out ? ' out' : '');
    }
  },
};
