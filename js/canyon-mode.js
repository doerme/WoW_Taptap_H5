import { Canyon, createCanyonRules } from '../canyon.js';
import { canyonBounds, canyonHollows, canyonScale, canyonYard, elevationAt, headquarters, midfield } from './canyon-map.js';
import { mountCanyonScene } from './canyon-scene.js';
import { revivalService, secondsUntil } from './battlefield-services.js';
import { BATTLEFIELD_SAVE_KEYS } from './battlefield-saves.js';

const services = Object.values(headquarters).flatMap(camp => {
  const side = camp.side;
  const team = Canyon.teamNames[side];
  return [
    {
      ...camp.altar, id: camp.grave.serviceId, role: 'revival', modelLift: 10.5 * canyonScale,
      name: team + ' · 灵魂医者',
      status: sim => revivalService(sim, camp.grave.serviceId, side),
    },
    ...camp.buffs.filter(buff => buff.hut).map(buff => ({
      ...buff, id: 'canyon-supply-' + buff.id, role: 'supply',
      name: team + ' ' + buff.name, cameraBuilding: buff.id,
      status(sim) {
        const actual = sim.canyonBuffs.find(item => item.id === buff.id);
        if (!actual) return { detail: '准备物资' };
        const delay = secondsUntil(sim, actual.readyAt);
        return { detail: delay ? '补给刷新 · ' + delay + ' 秒' : buff.pickupName };
      },
    })),
  ];
});

function terrainRow(name, point, building = '') {
  const height = elevationAt(point.x, point.y, point);
  const yards = height / canyonYard;
  const label = (yards > 0 ? '+' : '') + yards + ' 码';
  return '<button type="button" class="nrow" data-camera-x="' + point.x +
    '" data-camera-y="' + point.y + '" data-camera-height="' + height +
    '" data-camera-building="' + building + '"><span class="nn">' + name +
    '</span><span class="flag-status">' + label + '</span></button>';
}

function terrainCallouts() {
  return '<details class="canyon-terrain"><summary>地形报点 · 相对高差</summary>' +
    terrainRow('中路平地', midfield[0]) +
    Canyon.sides.map(side => {
      const camp = headquarters[side];
      const hollow = canyonHollows[1];
      const road = camp.gradedRoad;
      const crest = road && road.path[road.elevations.indexOf(Math.max(...road.elevations))];
      return '<div class="canyon-terrain-side">' + (side === 'p' ? '北 · 银翼要塞' : '南 · 战歌伐木场') + '</div>' +
        terrainRow('楼上', camp.lookouts[0], side + '-loft') +
        terrainRow('旗房 / 旗台', camp.flag, side + '-flag') +
        terrainRow('墓地台', camp.grave) +
        camp.outbuildings.map(site => terrainRow(site.name, site, site.id)).join('') +
        (crest ? terrainRow('运材坡道', crest) : '') +
        camp.buffs.map(buff => terrainRow(buff.name, buff, buff.hut ? '' : side + '-tunnel')).join('') +
        terrainRow('沟里', { x: hollow.x, y: side === 'p' ? hollow.y : canyonBounds.h - hollow.y });
    }).join('') + '</details>';
}

export const canyonMode = {
  id: 'canyon',
  name: '战歌峡谷',
  subtitle: '10 对 10 · 双旗攻防',
  size: Canyon.size,
  saveKey: BATTLEFIELD_SAVE_KEYS.canyon,
  defaultLineup: ['hpal', 'rdruid', 'discpriest', 'pwar', 'subtlety', 'fdruid',
    'firemage', 'elsham', 'warrior', 'survhunter'],
  ratedCounts: [3, 1, 2, 2, 2],
  objectiveLabel: '旗帜',
  objectiveHint: '己旗归位才可交旗',
  compactFeed: true,
  startingExit: headquarters.p.tunnel.points[0],
  startingPitch: 65,
  overviewOffset: [0, 900 * canyonScale, canyonBounds.h / 2 + 380 * canyonScale],
  createSimulation: () => createSimulation(createCanyonRules()),
  mountScene: viewMount,
  services,
  clock: remaining => Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0'),
  lineupHint: kind => kind === 'random' ? '10 个位置独立随机' : '3 治疗 · 1 前排 · 2 潜行 · 2 远程 · 2 机动',
  feed: sim => sim.flagEvents,

  result(sim, win, draw) {
    return {
      title: draw ? '平 局' : win ? '联 盟 获 胜' : '部 落 获 胜',
      rows: [['夺旗比分', sim.score.p + ' : ' + sim.score.e]],
      note: sim.reason === 'score' ? '率先夺下三面旗帜'
        : draw ? '时间到，双方夺旗数相同' : '时间到，夺旗数领先',
    };
  },

  buildObjectives(sim, $) {
    $('node-list').innerHTML = Canyon.sides.map(side => {
      const name = Canyon.teamNames[side] + '旗帜';
      return '<button type="button" class="nrow" id="flag-row-' + side + '" title="定位' + name + '">' +
        '<i class="ndot ' + side + '"></i><span class="nn">' + name +
        '</span><span class="flag-status" id="flag-' + side + '"></span></button>';
    }).join('') + terrainCallouts();
  },

  refreshObjectives(sim, $) {
    for (const side of Canyon.sides) {
      const flag = sim.flags[side];
      const point = flag.carrier || flag;
      const button = $('flag-row-' + side);
      button.dataset.cameraX = point.x;
      button.dataset.cameraY = point.y;
      button.dataset.cameraHeight = sim.elevationAt(point.x, point.y, point);
      button.dataset.cameraBuilding = flag.status === 'home' || flag.status === 'resetting' ? side + '-flag' : '';
      const value = $('flag-' + side);
      value.textContent = flag.status === 'home' ? '在座' : flag.status === 'carried'
        ? Canyon.teamNames[flag.carrier.side] + ' ' + CLASSES[flag.carrier.cls].name + ' 持旗'
        : (flag.status === 'resetting' ? '重刷' : '掉落') + ' · '
          + Math.max(0, Math.ceil(flag.returnAt - sim.t)) + ' 秒归位';
      value.dataset.status = flag.status;
    }
  },
};

function viewMount(view, root) {
  if (!document.getElementById('canyon-style')) {
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.id = 'canyon-style';
    stylesheet.href = new URL('./canyon.css', import.meta.url).href;
    document.head.appendChild(stylesheet);
  }
  return mountCanyonScene(view, root);
}
