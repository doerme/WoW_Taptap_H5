import { mountArathiScene } from './arathi-scene.js';
import { revivalService, secondsUntil } from './battlefield-services.js';
import { BATTLEFIELD_SAVE_KEYS } from './battlefield-saves.js';

const baseNames = { p: '联盟营地', e: '部落营地' };
const services = [
  ...Object.entries(ArathiMap.graveyards).map(([key, point]) => ({
    ...point, id: point.serviceId, role: 'revival',
    name: (baseNames[key] || ArathiMap.nodes.find(node => node.id === key).name) + ' · 复活引导员',
    status(sim) {
      const node = sim.nodes.find(site => site.id === key);
      const side = baseNames[key] ? key : node && !node.assaultBy ? node.owner : null;
      return revivalService(sim, point.serviceId, side);
    },
  })),
  ...ArathiMap.nodes.map((node, index) => ({
    ...ArathiMap.supplies[node.id], id: 'arathi-supply-' + node.id,
    role: 'supply', name: node.name + ' · 补给',
    status(sim) {
      const point = sim.crates.find(item => item.node === index);
      if (!point) return { detail: '准备物资' };
      if (point.taken) return { point, detail: '补给刷新 · ' + secondsUntil(sim, point.respawnAt) + ' 秒' };
      return { point, detail: crateNameOf(point.kind) + '物资箱' };
    },
  })),
];

export const arathiMode = {
  id: 'arathi',
  name: '阿拉希盆地',
  subtitle: '15 对 15 · 开旗战',
  size: SQUAD_SIZE,
  saveKey: BATTLEFIELD_SAVE_KEYS.arathi,
  defaultLineup: DEFAULT_CLASS_LINEUP,
  fixedRulesProfile: 'standard',
  objectiveLabel: '据 点',
  objectiveHint: '小圈开旗 · 大圈看战况',
  compactFeed: false,
  startingExit: ArathiMap.startGates.p,
  overviewOffset: [0, 1340 * ARATHI_SCALE, 820 * ARATHI_SCALE],
  createSimulation: () => createSimulation(ArathiRules),
  mountScene: mountArathiScene,
  services,
  clock: remaining => remaining,
  lineupHint: kind => compModeOf(kind).hint,
  feed: sim => sim.events,

  result(sim, win, draw) {
    const taken = sim.nodes.filter(node => node.owner === 'p').length;
    return {
      title: draw ? '平 局' : win ? '据 点 控 制 成 功' : '据 点 失 守',
      rows: [
        ['资源', Math.floor(sim.score.p) + ' : ' + Math.floor(sim.score.e)],
        ['控制据点', taken + ' / ' + sim.nodes.length],
      ],
      note: win
        ? (taken >= 4 ? '四点半场全握在手里，这一战打得干净。' : taken >= 3
          ? '三点开局，部落被压回自家门口。' : '险胜，最后靠资源堆过去的。')
        : draw ? '资源咬得太紧，谁也没拿下。' : '五个点被部落轮着抢，下一战换套阵容试试。',
    };
  },

  buildObjectives(sim, $) {
    const smith = sim.nodes[NODE_BS];
    const datum = sim.groundAt(smith.x, smith.y);
    $('node-list').innerHTML = sim.nodes.map((n, i) => {
      const z = Math.round((sim.groundAt(n.x, n.y) - datum) / ARATHI_HEIGHT_UNIT);
      const mark = z >= 8 ? ' ▲' : z <= -4 ? ' ▼' : '';
      const height = z > 0 ? '+' + z : z;
      const graveyard = ' · 墓地 ID ' + ArathiMap.graveyards[n.id].sourceId;
      return '<button type="button" class="nrow" data-camera-x="' + n.flag.x +
        '" data-camera-y="' + n.flag.y + '" data-camera-building="' + n.id + '" title="定位' + n.name + ' · 相对铁匠铺 Z ' + height +
        graveyard + ' · 旗杆 ' + n.flag.r / YARD + ' 码内站定开旗">' +
        '<i class="ndot" id="ndot' + i + '"></i>' +
        '<span class="nn">' + n.name + mark + '</span>' +
        '<span class="nbar"><i id="nbar' + i + '"></i></span>' +
        '<span class="arathi-node-clock" id="arathi-node-clock' + i + '" hidden></span>' +
        '<span class="nc" id="nc' + i + '">0·0</span>' +
        '</button>';
    }).join('');
  },

  refreshObjectives(sim, $) {
    for (let i = 0; i < sim.nodes.length; i++) {
      const n = sim.nodes[i];
      const dot = $('ndot' + i);
      if (!dot) continue;
      const shown = n.assaultBy || n.owner;
      dot.className = 'ndot' + (shown === 'p' ? ' p' : shown === 'e' ? ' e' : '');
      const bar = $('nbar' + i);
      const conf = n.assaultBy && n.assaultUntil > sim.t;
      const f = n.capBy ? Math.abs(n.v) * 100 : conf
        ? Math.max(0, Math.min(100, 100 * (1 - (n.assaultUntil - sim.t) / sim.assaultWindow)))
        : 0;
      const progressSide = n.capSide || n.assaultBy;
      bar.style.width = f + '%';
      bar.style.background = progressSide === 'p' ? '#5b9bd8' : progressSide === 'e' ? '#c4553c' : 'transparent';
      const clock = $('arathi-node-clock' + i);
      clock.hidden = !conf;
      clock.textContent = conf ? (n.capBy ? '反夺 ' : '确认 ') + Math.ceil(n.assaultUntil - sim.t) + 's' : '';
      const c = $('nc' + i);
      c.textContent = n.pIn + '·' + n.eIn;
      c.className = 'nc' + (n.pIn > n.eIn ? ' p' : n.eIn > n.pIn ? ' e' : '');
    }
  },
};
