import { createFrostpassRules, Frostpass } from '../frostpass.js';
import {
  approachDistances, captainPosts, elevationAt, forts, frostCave, landmarks, mineInteriors,
  northBridge, objectives, passes, referenceElevation, ridgeRedoubt, snowlineBridge, southBuildingViews, westSummit,
} from './frostpass-map.js';
import { mountFrostpassScene } from './frostpass-scene.js';
import { revivalService, secondsUntil as secondsLeft } from './battlefield-services.js';
import { BATTLEFIELD_SAVE_KEYS } from './battlefield-saves.js';

const { size, teamNames, sides } = Frostpass;
const ratedCounts = [6, 5, 4, 6, 4];
const ratedRoles = ['治疗', '前排', '潜行', '远程', '机动'];
const ratedHint = ratedCounts.map((count, index) => count + ' ' + ratedRoles[index]).join(' · ');
const defaultLineup = [
  'discpriest', 'hpal', 'rstsham', 'rdruid', 'mwmonk', 'preservation',
  'warrior', 'pwar', 'retpal', 'gdruid', 'fdk',
  'assassin', 'subtlety', 'fdruid', 'havoc',
  'markhunter', 'bmhunter', 'firemage', 'frostmage', 'affwarlock', 'deswarlock',
  'havoc', 'warrior', 'assassin', 'survhunter',
];

const pct = value => Math.round(Math.max(0, Math.min(1, value)) * 100);
const unitHp = unit => unit.dead ? 0 : Math.max(1, pct(unit.hp / unit.maxHp));

function mineSupplies(sim, id) {
  const mine = sim.mines.find(site => site.id === id);
  const side = mine?.owner;
  if (!side) return { detail: '停工 · 等待占领' };
  if (mine.lastDelivery && sim.t - mine.lastDelivery.time < 5) {
    return { side, detail: teamNames[mine.lastDelivery.side] + ' · 军资已交接' };
  }
  if (sim.isClassic) {
    const detail = mine.stock ? mine.stock + ' 包矿料待交接' : '备料 · ' + secondsLeft(sim, mine.dispatchAt) + ' 秒';
    return { side, detail };
  }
  const wagon = sim.wagons.find(item => item.mineId === id);
  const production = '补员 ' + secondsLeft(sim, mine.reinforceAt) + ' 秒';
  if (!wagon) return { side, detail: production + ' · 发车 ' + secondsLeft(sim, mine.dispatchAt) + ' 秒' };
  const convoy = wagon.interceptProgress > 0 ? '补给车遇袭' : wagon.escorted ? '护送交付' : '补给车待护送';
  return { side, detail: production + ' · ' + convoy + ' · ' + forts[wagon.side].supply.name };
}

const services = [
  ...sides.map(side => ({
    ...forts[side].spawn, id: forts[side].spawn.serviceId, role: 'revival',
    name: forts[side].name + ' · 复活引导员',
    status: sim => revivalService(sim, forts[side].spawn.serviceId, side),
  })),
  ...objectives.filter(site => site.kind === 'graveyard').map(site => ({
    ...site, id: site.serviceId, role: 'revival', name: site.name + ' · 复活引导员',
    status(sim) {
      const node = sim.graveyards.find(grave => grave.id === site.id);
      const side = node && !node.contested && !node.capturing ? node.owner : null;
      return revivalService(sim, site.serviceId, side);
    },
  })),
  ...objectives.filter(site => site.kind === 'mine').map(site => ({
    ...mineInteriors[site.id].attendant, id: 'frostpass-supply-' + site.id,
    role: 'mine', name: site.name + ' · 后勤员',
    status: sim => mineSupplies(sim, site.id),
  })),
];

function distanceHint(id) {
  const [north, south] = sides.map(side => approachDistances[side].get(id));
  if (!Number.isFinite(north) || !Number.isFinite(south)) return '';
  return ' · 出生点沿路距离（世界单位）北 ' + Math.round(north) + ' / 南 ' + Math.round(south);
}

function heightHint(point) {
  return ' · ' + (point.floor ? '塔顶' : '') + '参考高程 ' + Math.round(referenceElevation(point)) + ' 码';
}

function row(id, name, point) {
  const hint = '定位' + name + (point.kind === 'mine' ? '矿室' : point.floor ? '二楼' : point.building ? '大厅' : '') +
    (point.supplyTower ? ' · 焚毁扣除援军' : '') + heightHint(point) + distanceHint(id) +
    (point.building && !point.floor ? '（堡门开启时）' : '');
  const buildingId = point.kind === 'mine' ? id : point.building;
  const building = buildingId ? ' data-camera-building="' + buildingId + '"' : '';
  return '<button type="button" class="nrow frost-objective" data-camera-x="' + point.x +
    '" data-camera-y="' + point.y + '" title="' + hint + '"' + building + '>' +
    '<i class="ndot" id="frost-dot-' + id + '"></i><span class="nn">' + name + '</span>' +
    '<span class="nbar" aria-hidden="true"><i id="frost-bar-' + id + '"></i></span>' +
    '<span class="frost-objective-state" id="frost-state-' + id + '"></span></button>';
}

const routes = [northBridge, ...passes, snowlineBridge].sort((a, b) => a.y - b.y);
const ironMine = objectives.find(site => site.id === 'iron-mine');
const shaleHamlet = landmarks.find(site => site.id === 'shale-hamlet');
const [snowfield] = landmarks;
const keySites = [
  { ...snowfield, cameraArea: snowfield.id },
  { ...forts.p.commander, id: 'commander-p', name: forts.p.name + '高地', cameraArea: 'north-stronghold' },
  { ...forts.e.commander, id: 'commander-e', name: forts.e.name + '外观', cameraBuilding: forts.e.id },
  { ...shaleHamlet, name: '南堡与东南冰沟', cameraArea: shaleHamlet.id },
  frostCave.entrance,
  ridgeRedoubt,
  ...landmarks.filter(site => ['blue-lake', 'cirque-hamlet', 'lower-basin'].includes(site.id))
    .map(site => ({ ...site, cameraArea: site.id })),
  ...southBuildingViews,
  ...landmarks.filter(site => site.id === 'plain-terrace' || site.id === 'plain-south-slope'),
  { ...ironMine, name: '铁脊矿洞', cameraBuilding: ironMine.id },
];
const keySiteIds = new Set(keySites.map(site => site.id));

function routeRow(route) {
  const range = route.focusRange ? ' data-camera-range="' + route.focusRange + '"' : '';
  const building = route.cameraBuilding ? ' data-camera-building="' + route.cameraBuilding + '" data-camera-view="exterior"' : '';
  const area = route.cameraArea ? ' data-camera-area="' + route.cameraArea + '"' : '';
  const size = route.span ? ' · 桥长 ' + Math.round(route.span) + ' · 宽 ' + Math.round(route.width) + ' 世界单位' : '';
  return '<button type="button" class="nrow frost-objective" data-camera-x="' + route.x +
    '" data-camera-y="' + route.y + '" data-camera-height="' + (route.height ?? elevationAt(route.x, route.y)) +
    '"' + range + building + area + ' title="定位' + route.name + size + heightHint(route) + distanceHint(route.id) + '">' +
    '<span class="nn">' + route.name + '</span></button>';
}

function group(title, html) {
  return '<section class="frost-objective-group"><h3 class="frost-objective-title">' + title + '</h3>' +
    html + '</section>';
}

function setObjective($, id, side, label, state, value, color) {
  $('frost-dot-' + id).className = 'ndot' + (side ? ' ' + side : '');
  const bar = $('frost-bar-' + id);
  bar.style.width = pct(value) + '%';
  bar.style.background = color || (side === 'p' ? '#78b6ed' : side === 'e' ? '#d88867' : '#d2b871');
  const status = $('frost-state-' + id);
  status.dataset.state = state;
  if (status.textContent !== label) status.textContent = label;
}

function nodeStatus(sim, node) {
  if (node.destroyed) return [null, '已焚毁', 'lost', 0];
  if (node.kind === 'armory' && !node.open) {
    return [node.owner, secondsLeft(sim, node.opensAt) + ' 秒后开放', 'idle', 0];
  }
  if (node.burningUntil > sim.t) {
    const remaining = secondsLeft(sim, node.burningUntil);
    return [node.burningBy, '燃烧中 · ' + remaining + ' 秒', 'burning', 1 - remaining / sim.reinforcementRules.burnTime, '#dd865c'];
  }
  if (node.capturing && node.progress > 0) {
    return [node.capturing, '开旗 ' + pct(node.progress) + '%', 'active', node.progress];
  }
  if (node.contested) return [node.owner, '争夺中', 'active', 0];
  if (node.kind === 'armory') {
    return [null, '开放 ' + secondsLeft(sim, node.closesAt) + ' 秒', 'active', 0];
  }
  if (node.kind === 'mine' && node.owner) {
    const wagon = sim.wagons.find(wagon => wagon.mineId === node.id);
    if (wagon) {
      return wagon.interceptProgress > 0
        ? [wagon.side, '遇袭', 'burning', wagon.interceptProgress, '#dd865c']
        : [wagon.side, wagon.escorted ? '补给车在途' : '待护送', 'active', 0];
    }
    return [node.owner, '援军 · ' + secondsLeft(sim, node.reinforceAt) + ' 秒', 'idle', 0];
  }
  return [node.owner, node.owner ? teamNames[node.owner] : '中立', 'idle', 0];
}

export const frostpassMode = {
  id: 'frostpass',
  name: '霜狼山谷',
  subtitle: `${size} 对 ${size} · 雪谷攻防`,
  size,
  saveKey: BATTLEFIELD_SAVE_KEYS.frostpass,
  teamNames,
  defaultLineup,
  ratedCounts,
  scoreLabel: '援军',
  objectiveLabel: '战场目标',
  objectiveHint: '点击定位',
  compactFeed: true,
  startingExit: northBridge.a,
  castLabelDistance: 850,
  overviewOffset: [0, 1770, 108],
  overviewZoomLimit: 1.2,
  focusOffset: [55, 475, 320],
  createSimulation: () => createSimulation(createFrostpassRules()),
  mountScene: mountFrostpassScene,
  services,
  clock: remaining => Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0'),
  lineupHint: kind => kind === 'random' ? `${size} 个位置独立随机` : ratedHint,
  feed: sim => sim.frostEvents,

  result(sim, win, draw) {
    const note = {
      commander: draw ? '双方指挥官同时阵亡' : sim.commanders[win ? 'e' : 'p'].npcName + '被击败',
      reinforcements: draw ? '双方援军同时耗尽' : '一方援军耗尽',
      time: draw ? '时间到，双方援军值相同' : '时间到，援军值领先',
    };
    const towersLeft = side => sim.nodes.filter(node =>
      node.kind === 'tower' && node.owner === side && !node.destroyed).length;
    return {
      title: draw ? '平 局' : teamNames[win ? 'p' : 'e'] + '获胜',
      rows: [
        ['剩余援军', sim.score.p + ' : ' + sim.score.e],
        ['完好哨塔', towersLeft('p') + ' : ' + towersLeft('e')],
      ],
      note: note[sim.reason],
    };
  },

  buildObjectives(sim, $) {
    const commanders = sides.map(side =>
      row('commander-' + side, sim.commanders[side].npcName, forts[side].commander)).join('');
    const captains = sides.map(side => row(captainPosts[side].id, sim.captains[side].npcName, captainPosts[side])).join('');
    const groups = [['tower', '哨塔与堡垒'], ['graveyard', '复活点'], ['mine', '矿场'], ['armory', '军械']];
    const supplies = sides.map(side => row('supply-' + side, forts[side].supply.name, forts[side].supply)).join('');
    const objectives = groups.map(([kind, title]) => {
      const nodes = sim.nodes.filter(node => node.kind === kind).sort((a, b) => a.y - b.y);
      return nodes.length ? group(title, nodes.map(node => row(node.id, node.name, node)).join('')) : '';
    }).join('');
    $('node-list').innerHTML = group('重点地形与建筑', keySites.map(routeRow).join('')) +
      group('指挥官', commanders) + group('前线队长', captains) + objectives + group('军资交付', supplies) +
      group('地标', [...landmarks.filter(site => !keySiteIds.has(site.id)), westSummit].map(routeRow).join('')) +
      group('通道', routes.map(routeRow).join('')) +
      '<div class="frost-readiness"><span id="frost-readiness-p"></span><span id="frost-readiness-e"></span></div>' +
      '<div class="frost-recon" id="frost-recon" hidden></div>';
  },

  refreshObjectives(sim, $) {
    for (const side of sides) {
      const leader = sim.commanders[side];
      const health = leader.hp / leader.maxHp;
      const guards = sim.guards[side].filter(unit => !unit.dead).length;
      setObjective($, 'commander-' + side, side,
        leader.dead ? '已阵亡' : unitHp(leader) + '% · 近卫 ' + guards, leader.dead ? 'lost' : 'idle', health);
      const captain = sim.captains[side];
      setObjective($, captainPosts[side].id, side, captain.dead ? '已阵亡' : unitHp(captain) + '%',
        captain.dead ? 'lost' : 'idle', captain.hp / captain.maxHp);
      setObjective($, 'supply-' + side, side, '入库 ' + sim.salvageDelivered[side], 'idle',
        sim.salvageReserve[side] / Frostpass.salvageCost);
      const supports = sim.units.filter(unit => unit.side === side && unit.npc === 'support' && !unit.dead).length;
      const text = '战备 ' + sim.readiness[side] + '/' + Frostpass.supportCost +
        (supports ? ' · 攻城 ' + supports : '');
      const readiness = $('frost-readiness-' + side);
      if (readiness.textContent !== text) readiness.textContent = text;
    }
    for (const node of sim.nodes) setObjective($, node.id, ...nodeStatus(sim, node));
    const recon = $('frost-recon');
    const status = sim.reconFlights.map(flight =>
      teamNames[flight.side] + '侦察 ' + secondsLeft(sim, flight.endAt) + ' 秒').join(' · ');
    recon.hidden = !status;
    if (recon.textContent !== status) recon.textContent = status;
  },
};
