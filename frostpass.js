import {
  approachDistances, canWalk, captainPosts, combatSight, contains, elevationAt, forts, frostpassBounds,
  frostpassExpansion, groundAt, isCaveFloor, mineInteriors, objectives, routeBetween, sameLevel, sight,
  towerBuildings, transitionBetween, transitionFraction, transitions,
} from './js/frostpass-map.js';
import { startRecon, updateRecon } from './js/frostpass-recon.js';

export const Frostpass = {
  size: 25,
  time: 900,
  reinforcements: 400,
  respawn: 12,
  captureTime: 5,
  burnTime: 30,
  towerLoss: 50,
  towerProtection: 0.30,
  captainLoss: 60,
  mineReinforcementInterval: 40,
  mineReinforcements: 4,
  wagonInterval: 45,
  mineStockSize: 4,
  wagonSupply: 12,
  interceptTime: 3,
  armoryInterval: 90,
  armoryWindow: 45,
  supportCost: 3,
  supportDuration: 58 * frostpassExpansion,
  salvageCost: 4,
  salvageLifetime: 26,
  salvageCarryTime: 42 * frostpassExpansion,
  sides: ['p', 'e'],
  teamNames: { p: '霜石守军', e: '黑松战团' },
};

const commanderNames = { p: '砾盾指挥官', e: '松影指挥官' };
// 采用 AzerothCore 奥山的援军与焚塔参数，供本地图的原有目标使用。
const wotlkReinforcements = {
  reinforcements: 600,
  burnTime: 240,
  towerLoss: 75,
  captainLoss: 100,
  mineReinforcementInterval: 45,
  mineReinforcements: 1,
};
const other = side => side === 'p' ? 'e' : 'p';
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const controlLinks = Object.values(transitions);
const nameOf = side => Frostpass.teamNames[side];
const supportRoster = [
  ['melee', 'pwar', '先锋盾卫'],
  ['melee', 'warrior', '突击步兵'],
  ['ranged', 'markhunter', '山地弩手'],
];
const guardRoster = [['melee', 'pwar'], ['ranged', 'markhunter']];
const reconWaypoint = objectives.find(node => node.kind === 'armory');

function record(sim, text) {
  sim.pushEvent(text);
  sim.frostEvents.push({ t: sim.t, text });
  if (sim.frostEvents.length > 36) sim.frostEvents.shift();
}

function canContest(sim, unit, objective) {
  return (!unit.npc || objective?.sentry === unit) && !unit.dead && sim.t >= (unit.cycloneT || 0)
    && sim.t >= (unit.feignT || 0) && (!unit.stealth || sim.seenBySide(unit, other(unit.side)));
}

function canChannel(sim, unit) {
  return !unit.npc && !unit.dead && sim.t >= (unit.ccT || 0) && sim.t >= (unit.blindT || 0)
    && sim.t >= (unit.cycloneT || 0) && sim.t >= (unit.feignT || 0)
    && sim.t >= (unit.dissolveT || 0) && sim.t >= (unit.immuneT || 0)
    && sim.t >= (unit.capLockT || 0) && !unit.castKind && (unit.manualYaw === undefined || !unit.tryMove);
}

function inObjective(sim, unit, node) {
  return distance(unit, node) <= node.radius && canWalk(unit, node, sim.fortGates);
}

function canTake(node, side) {
  if (node.destroyed) return false;
  if (node.kind === 'armory') return node.open;
  if (node.kind === 'tower' && node.burningBy) return side === node.owner;
  return side !== node.owner;
}

function clearCapture(node, lockUntil = 0) {
  const unit = node.channeler;
  if (unit) {
    unit.capNode = null;
    unit.capT = 0;
    unit.capNeed = 0;
    unit.capLockT = Math.max(unit.capLockT || 0, lockUntil);
    if (unit.state === 'capture') unit.state = 'hold';
  }
  node.channeler = null;
  node.capturing = null;
  node.progress = 0;
}

function finishCapture(sim, node, side) {
  clearCapture(node);
  sim.allocTimer = 0;
  if (node.kind === 'tower') {
    if (node.burningBy) {
      node.burningBy = null;
      node.burningUntil = 0;
      record(sim, nameOf(side) + '扑灭' + node.name + '的引火物');
    } else {
      node.burningBy = side;
      const seconds = sim.reinforcementRules.burnTime;
      node.burningUntil = sim.t + seconds;
      record(sim, nameOf(side) + '点燃' + node.name + '，' + seconds + ' 秒后焚毁');
    }
  } else {
    node.owner = side;
    if (node.kind === 'mine') {
      node.dispatchAt = sim.t + Frostpass.wagonInterval;
      if (sim.isClassic) node.stock = 0;
      else node.reinforceAt = sim.t + sim.reinforcementRules.mineReinforcementInterval;
    }
    if (node.kind === 'armory') {
      node.open = false;
      node.closesAt = 0;
      node.opensAt = sim.t + Frostpass.armoryInterval;
      sim.readiness[side] += 2;
      startRecon(sim, side, node);
      record(sim, nameOf(side) + '放飞侦察机');
    }
    record(sim, nameOf(side) + '夺取' + node.name);
  }
  sim.fx.push({ kind: 'cap', x: node.x, y: node.y, ...sim.mapPosition(node), t: 0, side, r: node.radius });
}

function updateCapture(sim, node, dt) {
  if (node.destroyed || (node.kind === 'armory' && !node.open)) {
    node.contested = false;
    clearCapture(node);
    return;
  }

  const pressure = { p: 0, e: 0 };
  const candidates = { p: [], e: [] };
  for (const unit of sim.units) {
    const sentry = unit === node.sentry;
    if (sentry ? !sameLevel(unit, node) : !inObjective(sim, unit, node)) continue;
    if (canContest(sim, unit, node)) pressure[unit.side]++;
    if (!unit.capNode && canTake(node, unit.side) && canChannel(sim, unit) && !unit.stealth) {
      candidates[unit.side].push(unit);
    }
  }
  node.pressure = pressure;
  node.contested = pressure.p > 0 && pressure.e > 0;

  const channeler = node.channeler;
  /* 隐身不能占点：现形（出手/挨打等）之后才有资格引导占领 */
  if (channeler && (channeler.stealth || !canChannel(sim, channeler) || !inObjective(sim, channeler, node)
      || pressure[other(channeler.side)] || !canTake(node, channeler.side))) {
    clearCapture(node, sim.t + 0.4);
  }
  if (node.channeler) {
    node.channeler.capT += dt;
    node.progress = Math.min(1, node.channeler.capT / Frostpass.captureTime);
    if (node.progress >= 1) finishCapture(sim, node, node.channeler.side);
    return;
  }
  if (node.contested || (!pressure.p && !pressure.e && candidates.p.length && candidates.e.length)) return;
  const side = pressure.p > 0 ? 'p' : pressure.e > 0 ? 'e' : candidates.p.length > 0 ? 'p' : 'e';
  const nearest = candidates[side].sort((a, b) => distance(a, node) - distance(b, node) || a.id - b.id)[0];
  if (!nearest) return;
  sim.dismount(nearest);
  nearest.capNode = node;
  nearest.capT = 0;
  nearest.capNeed = Frostpass.captureTime;
  nearest.state = 'capture';
  node.channeler = nearest;
  node.capturing = side;
}

function updateTower(sim, node) {
  if (!node.burningBy || sim.t < node.burningUntil) return;
  const side = node.owner;
  const opensGate = !node.supplyTower && !sim.fortGates[side];
  node.destroyed = true;
  node.burningBy = null;
  node.burningUntil = 0;
  clearCapture(node);
  if (node.sentry && !node.sentry.dead) retireNpc(node.sentry);
  if (!node.supplyTower) sim.commanders[side].pDr -= Frostpass.towerProtection;
  if (opensGate) {
    sim.fortGates[side] = true;
    sim.fortVersion++;
  }
  sim.allocTimer = 0;
  if (sim.isClassic) {
    record(sim, node.name + '焚毁');
    if (node.guard && !node.guard.dead) {
      retireNpc(node.guard);
      record(sim, node.guard.npcName + '因' + node.name + '失守撤离');
    }
  } else {
    const loss = Math.min(sim.score[side], sim.reinforcementRules.towerLoss);
    sim.score[side] -= loss;
    record(sim, node.name + '焚毁，' + nameOf(side) + '损失 ' + loss + ' 兵力');
  }
  if (opensGate) record(sim, forts[side].name + '大门失守');
}

function updateArmory(sim) {
  const node = sim.armory;
  if (!node.open && sim.t >= node.opensAt) {
    node.owner = null;
    node.open = true;
    node.closesAt = sim.t + Frostpass.armoryWindow;
    sim.allocTimer = 0;
    record(sim, node.name + '开放争夺');
  } else if (node.open && sim.t >= node.closesAt) {
    node.open = false;
    node.closesAt = 0;
    node.opensAt = sim.t + Frostpass.armoryInterval;
    clearCapture(node);
    sim.allocTimer = 0;
    record(sim, node.name + '关闭');
  }
}

function dispatchWagon(sim, mine) {
  const side = mine.owner;
  const home = forts[side].spawn;
  const path = routeBetween(objectives.find(node => node.id === mine.id), home, sim.fortGates, true);
  sim.wagons.push({
    id: sim.wagonId++, mineId: mine.id, side, x: mine.x, y: mine.y, path,
    next: 0, interceptProgress: 0, contested: false, escorted: false,
  });
  mine.dispatchAt = sim.t + Frostpass.wagonInterval;
  sim.allocTimer = 0;
  record(sim, nameOf(side) + '发出' + mine.name + '的矿车');
}

function updateWagons(sim, dt) {
  for (const mine of sim.mines) {
    if (mine.owner && sim.t >= mine.dispatchAt && !sim.wagons.some(wagon => wagon.mineId === mine.id)) {
      dispatchWagon(sim, mine);
    }
  }
  sim.wagons = sim.wagons.filter(wagon => {
    let allies = 0, enemies = 0;
    for (const unit of sim.units) {
      if (!canContest(sim, unit) || distance(unit, wagon) > 62 || !canWalk(unit, wagon, sim.fortGates)) continue;
      if (unit.side === wagon.side) allies++;
      else enemies++;
    }
    wagon.contested = enemies > 0;
    wagon.escorted = allies > 0;
    if (enemies && !allies) {
      wagon.interceptProgress = Math.min(1, wagon.interceptProgress + dt / Frostpass.interceptTime);
      if (wagon.interceptProgress < 1) return true;
      sim.allocTimer = 0;
      record(sim, nameOf(other(wagon.side)) + '截毁矿车');
      return false;
    }

    wagon.interceptProgress = 0;
    if (!allies) return true;
    let move = 53 * dt;
    while (move > 0 && wagon.next < wagon.path.length) {
      const target = wagon.path[wagon.next];
      const remaining = distance(wagon, target);
      if (move >= remaining) {
        wagon.x = target.x;
        wagon.y = target.y;
        wagon.next++;
        move -= remaining;
      } else {
        wagon.x += (target.x - wagon.x) * move / remaining;
        wagon.y += (target.y - wagon.y) * move / remaining;
        break;
      }
    }
    if (wagon.next < wagon.path.length) return true;
    sim.score[wagon.side] = Math.min(sim.scoreTarget, sim.score[wagon.side] + Frostpass.wagonSupply);
    sim.readiness[wagon.side]++;
    const mine = sim.mines.find(site => site.id === wagon.mineId);
    mine.lastDelivery = { time: sim.t, side: wagon.side };
    sim.allocTimer = 0;
    record(sim, nameOf(wagon.side) + '矿车到站，补充 12 兵力、1 战备');
    return false;
  });
}

function updateMineStock(sim) {
  for (const mine of sim.mines) {
    if (!mine.owner || mine.stock || sim.t < mine.dispatchAt) continue;
    mine.stock = Frostpass.mineStockSize;
    mine.dispatchAt = sim.t + Frostpass.wagonInterval;
    sim.allocTimer = 0;
    record(sim, mine.name + '产出 ' + mine.stock + ' 份矿料');
  }
}

function updateMineReinforcements(sim) {
  const { mineReinforcementInterval: interval, mineReinforcements } = sim.reinforcementRules;
  for (const mine of sim.mines) {
    const side = mine.owner;
    if (!side || sim.t < mine.reinforceAt) continue;
    const batches = 1 + Math.floor((sim.t - mine.reinforceAt) / interval);
    mine.reinforceAt += batches * interval;
    if (sim.score[side] <= 0) continue;
    const gained = Math.min(sim.scoreTarget - sim.score[side], batches * mineReinforcements);
    if (gained <= 0) continue;
    sim.score[side] += gained;
    record(sim, mine.name + '为' + nameOf(side) + '补充 ' + gained + ' 援军');
  }
}

function nearestPlatform(unit) {
  const transition = transitions[unit.ramp];
  if (!transition) return unit;
  return transitionFraction(transition, unit) < 0.5 ? transition.a : transition.b;
}

function dropSalvage(sim, unit, killer) {
  const landing = nearestPlatform(unit);
  const position = { x: landing.x, y: landing.y, ...sim.mapPosition(landing) };
  if (unit.salvageCargo) {
    const cargo = unit.salvageCargo;
    cargo.carrier = null;
    Object.assign(cargo, position);
    cargo.expiresAt = Math.min(cargo.expiresAt, sim.t + 16);
    unit.salvageCargo = null;
  }
  if (!killer || unit.npc || killer.side === unit.side) return;

  const side = killer.side;
  const nearby = sim.salvage.find(cargo => cargo.kind !== 'ore' && cargo.side === side && !cargo.carrier
    && cargo.expiresAt > sim.t && distance(position, cargo) <= 28 && canWalk(position, cargo, sim.fortGates));
  if (nearby) {
    nearby.amount++;
    nearby.expiresAt = sim.t + Frostpass.salvageLifetime;
  } else {
    sim.salvage.push({ id: sim.salvageId++, side, ...position, amount: 1,
      expiresAt: sim.t + Frostpass.salvageLifetime, carrier: null });
  }
}

function updateSalvage(sim) {
  sim.salvage = sim.salvage.filter(cargo => {
    const unit = cargo.carrier;
    if (sim.t >= cargo.expiresAt) {
      if (unit) unit.salvageCargo = null;
      return false;
    }
    if (!unit) return true;
    cargo.x = unit.x;
    cargo.y = unit.y;
    Object.assign(cargo, sim.mapPosition(unit));
    const depot = forts[cargo.side].supply;
    if (distance(unit, depot) > depot.radius || !canWalk(unit, depot, sim.fortGates)) return true;

    unit.salvageCargo = null;
    sim.salvageDelivered[cargo.side] += cargo.amount;
    const reserve = sim.salvageReserve[cargo.side] + cargo.amount;
    const rewards = Math.floor(reserve / Frostpass.salvageCost);
    sim.salvageReserve[cargo.side] = reserve % Frostpass.salvageCost;
    sim.readiness[cargo.side] += rewards;
    sim.allocTimer = 0;
    const material = cargo.kind === 'ore' ? '矿料' : '军资';
    if (cargo.mineId) {
      const mine = sim.mines.find(site => site.id === cargo.mineId);
      mine.lastDelivery = { time: sim.t, side: cargo.side };
    }
    record(sim, nameOf(cargo.side) + '运抵' + material + ' ' + cargo.amount + ' 份' + (rewards ? '，+' + rewards + ' 战备' : ''));
    return false;
  });

  if (sim.armory?.open) return;
  for (const unit of sim.units) {
    let cargo = unit.frostOrder?.salvage;
    const mine = sim.isClassic ? unit.frostOrder?.mine : null;
    const source = cargo || mine;
    if (!source || unit.salvageCargo || unit.capNode || !canChannel(sim, unit)
        || distance(unit, source) > 28 || !canWalk(unit, source, sim.fortGates)) continue;
    if (cargo) {
      if (cargo.carrier || cargo.side !== unit.side || !sim.salvage.includes(cargo)) continue;
    } else {
      if (mine.owner !== unit.side || mine.contested || !mine.stock) continue;
      cargo = {
        id: sim.salvageId++, kind: 'ore', mineId: mine.id, side: unit.side,
        x: unit.x, y: unit.y, amount: mine.stock,
      };
      mine.stock = 0;
      mine.dispatchAt = sim.t + Frostpass.wagonInterval;
      sim.salvage.push(cargo);
      sim.allocTimer = 0;
    }
    sim.dismount(unit);
    sim.breakStealth(unit, 'cargo');
    cargo.carrier = unit;
    cargo.expiresAt = sim.t + Frostpass.salvageCarryTime;
    unit.salvageCargo = cargo;
  }
}

function salvageFor(sim, unit, reserved) {
  let best = null, gap = 360;
  for (const cargo of sim.salvage) {
    if (cargo.side !== unit.side || cargo.carrier || reserved.has(cargo) || cargo.expiresAt <= sim.t) continue;
    const nearby = distance(unit, cargo);
    if (nearby >= gap) continue;
    best = cargo;
    gap = nearby;
  }
  if (best) reserved.add(best);
  return best;
}

function mineStockFor(sim, unit, reserved) {
  let best = null, gap = Infinity;
  for (const mine of sim.mines) {
    if (!mine.stock || mine.owner !== unit.side || mine.contested || reserved.has(mine)) continue;
    const nearby = distance(unit, mine);
    if (nearby >= gap) continue;
    best = mine;
    gap = nearby;
  }
  if (best) reserved.add(best);
  return best;
}

function addNpc(sim, side, role, cls, label, kind, position, buffs) {
  const unit = sim.add(side, role, 'steady', buffs, cls);
  unit.npc = kind;
  unit.npcName = label;
  unit.x = unit.wx = position.x;
  unit.y = unit.wy = position.y;
  Object.assign(unit, sim.mapPosition(position));
  return unit;
}

function retireNpc(unit) {
  unit.dead = true;
  unit.deadT = 1;
  unit.hp = 0;
  unit.respawnAt = Infinity;
  unit.tgt = null;
}

function launchGroundSupport(sim, side) {
  const fort = forts[side];
  for (const [i, [role, cls, label]] of supportRoster.entries()) {
    const position = { x: fort.spawn.x + (i - 1) * 14, y: fort.spawn.y };
    const unit = addNpc(sim, side, role, cls, label, 'support', position, { hp: 1.28, atk: 1.12 });
    unit.departAt = sim.t + Frostpass.supportDuration;
    unit.frostSlot = i;
  }
  record(sim, nameOf(side) + '派出前线支援队');
}

function updateSupport(sim) {
  if (sim.units.some(unit => unit.npc === 'support' && unit.dead && unit.deadT > 0.9)) {
    sim.units = sim.units.filter(unit => unit.npc !== 'support' || !unit.dead || unit.deadT <= 0.9);
  }
  for (const unit of sim.units) {
    if (unit.npc === 'support' && !unit.dead && sim.t >= unit.departAt) {
      retireNpc(unit);
    }
  }
  for (const side of Frostpass.sides) {
    if (sim.readiness[side] < Frostpass.supportCost) continue;
    const next = sim.isClassic ? sim.nextSupport[side] : 'ground';
    const active = next === 'air'
      ? sim.reconFlights.some(flight => flight.side === side && flight.endAt > sim.t)
      : sim.units.some(unit => unit.npc === 'support' && unit.side === side && !unit.dead);
    if (active) continue;
    sim.readiness[side] -= Frostpass.supportCost;
    if (next === 'air') {
      startRecon(sim, side, reconWaypoint);
      record(sim, nameOf(side) + '派出空中侦察');
    } else {
      launchGroundSupport(sim, side);
    }
    if (sim.isClassic) {
      sim.supportLaunches[side][next]++;
      sim.nextSupport[side] = next === 'air' ? 'ground' : 'air';
    }
    sim.allocTimer = 0;
  }
}

function order(label, point) {
  return { label, point };
}

function minePatrolOrder(sim, unit, mine) {
  let patrol = unit.frostMinePatrol;
  if (patrol?.mineId !== mine.id) {
    patrol = unit.frostMinePatrol = { mineId: mine.id, outside: false, waitUntil: null };
  }
  const { chamber, portal } = mineInteriors[mine.id];
  const destination = patrol.outside ? portal.a : chamber;
  if (sameLevel(unit, destination) && distance(unit, destination) < 9) {
    patrol.waitUntil ??= sim.t + (patrol.outside ? 6 : 10);
    if (sim.t >= patrol.waitUntil) {
      patrol.outside = !patrol.outside;
      patrol.waitUntil = null;
    }
  } else {
    patrol.waitUntil = null;
  }
  return order('巡查 · ' + mine.name, patrol.outside ? portal.a : chamber);
}

function enemyPressure(node, side) {
  return node.pressure[other(side)] - (node.pressure[side] || 0)
    + (node.burningBy === other(side) ? 12 : 0);
}

function teamOrders(sim, side) {
  const opponent = other(side);
  const fort = forts[side], targetFort = forts[opponent];
  const ownGraves = sim.graveyards.filter(node => node.owner === side);
  const ownTowers = sim.towers.filter(node => node.owner === side && !node.destroyed);
  const breach = sim.fortGates[opponent];
  const nearerHome = (a, b) => approachDistances[side].get(a.id) - approachDistances[side].get(b.id);
  const targets = sim.towers.filter(node => node.owner === opponent && !node.destroyed
    && (!node.supplyTower || (breach && !sim.isClassic)))
    .sort(nearerHome);
  const defend = [...ownTowers, ...ownGraves]
    .filter(node => node.burningBy || node.capturing === opponent || enemyPressure(node, side) >= 2)
    .sort((a, b) => enemyPressure(b, side) - enemyPressure(a, side))[0];
  const front = ownGraves.filter(node => node.frontline && !node.contested && !node.capturing)
    .sort((a, b) => distance(targetFort.rally, a) - distance(targetFort.rally, b))[0];
  const enemyGraves = sim.graveyards.filter(node => node.owner !== side)
    .sort(nearerHome);
  const centralCamp = enemyGraves.find(node => node.id === 'bridge-camp');
  const localMine = sim.mines.find(node => node.homeSide === side);
  const mine = sim.mines.filter(node => node.owner !== side).sort(nearerHome)[0];
  const logistics = sim.wagons.slice().sort((a, b) => Number(b.side === side) - Number(a.side === side))
    .map(wagon => order(wagon.side === side ? '护送 · 矿车' : '截击 · 矿车', wagon));
  const entry = breach
    ? { ...order('突入 · ' + targetFort.name, targetFort.commander), siegeFort: targetFort }
    : order('进攻 · ' + targetFort.name, targetFort.rally);
  const attack = target => target ? order('进攻 · ' + target.name, target) : entry;
  const siege = target => target?.burningBy === side ? order('驻守 · ' + target.name, target) : attack(target);
  const advance = sim.captains[opponent].dead ? siege(targets[1]) : attack(captainPosts[opponent]);
  const aid = breach ? entry : attack(targets[0] || enemyGraves[0]);
  const armory = sim.armory?.open ? attack(sim.armory) : null;
  const mineOrder = !sim.isClassic && localMine.owner === side ? order('驻守 · ' + localMine.name, localMine)
    : mine ? attack(mine) : armory || aid;
  const reserve = breach && targets.length && !armory ? attack(enemyGraves[0] || targets[0]) : null;
  return {
    groups: [
      defend ? order('驻守 · ' + defend.name, defend)
        : sim.fortGates[side] ? order('死守 · ' + fort.name, { ...fort.commander, radius: 24 })
          : front ? order('驻守 · ' + front.name, front) : order('死守 · ' + fort.name, fort.rally),
      siege(targets[0]), breach ? entry : advance,
      logistics[0] || mineOrder,
      armory || (enemyGraves.length && !breach ? attack(centralCamp || enemyGraves[0]) : aid),
    ],
    split: logistics[1], reserve, support: breach ? entry : siege(targets[1] || targets[0]),
  };
}

const groupRoles = ['defend', 'siege', 'assault', 'logistics', 'advance'];
const groupSize = Frostpass.size / groupRoles.length;

function assignGroups(sim, roster) {
  const available = roster.slice();
  const assigned = Array(roster.length).fill(null);
  const take = (group, healerOnly = false) => {
    let best = -1, score = -Infinity;
    for (const [index, unit] of available.entries()) {
      if (healerOnly && !sim.isHealer(unit)) continue;
      const fit = sim.specRoleFit(unit, groupRoles[group]);
      if (fit > score) { best = index; score = fit; }
    }
    return best < 0 ? null : available.splice(best, 1)[0];
  };
  // 先为有人驻扎的作战组各留一个治疗位，后勤和剩余作战位再按岗位适配排序。
  for (const group of [1, 2, 4, 0]) {
    const slot = group * groupSize;
    if (slot < assigned.length) assigned[slot] = take(group, true);
  }
  for (let slot = 0; slot < assigned.length; slot++) {
    assigned[slot] ??= take(Math.min(Math.floor(slot / groupSize), groupRoles.length - 1));
  }
  return assigned;
}

function formation(point, slot) {
  if (!point.radius) return point;
  const angle = slot * 2.39996;
  const radius = 10 + slot % 4 * 5;
  return { x: point.x + Math.cos(angle) * radius, y: point.y + Math.sin(angle) * radius, floor: point.floor };
}

function actGuard(sim, unit, dt) {
  const post = unit.guardPost;
  const target = pickEnemy(sim, unit, post.range, post);
  unit.tgt = target;
  if (target && distance(unit, target) <= unit.range) {
    unit.state = 'fight';
    if (unit.cd > 0) return;
    unit.face = target.x >= unit.x ? 1 : -1;
    if (unit.role === 'ranged') sim.shoot(unit, target);
    else sim.melee(unit, target);
    return;
  }
  const destination = target && contains(unit.guardRoom, target, 2) ? target : post;
  unit.state = distance(unit, destination) <= 1 ? 'hold' : 'move';
  sim.goTo(unit, destination, dt);
}

function pickEnemy(sim, unit, sightRange, defensePoint, assaultHall) {
  const taunter = sim.canControl(unit) && unit.tauntT > sim.t ? sim.unitById(unit.tauntBy) : null;
  if (taunter && !taunter.dead && (!assaultHall || contains(assaultHall, taunter, 2))
      && distance(taunter, unit) <= sightRange && sim.canHit(unit, taunter)) return taunter;
  let best = null, bestScore = Infinity;
  for (const target of sim.units) {
    if (target.side === unit.side || target.dead || target.feignT > sim.t
        || (assaultHall && !contains(assaultHall, target, 2))) continue;
    const gap = distance(target, unit);
    if (gap > sightRange || (defensePoint && distance(defensePoint, target) > sightRange)
        || sim.isHidden(target, unit)) continue;
    const score = gap - (target.capNode ? 35 : 0) - (target.npc === 'commander' ? (assaultHall ? 48 : 24) : 0)
      - (target.hp < target.maxHp * 0.3 ? 17 : 0) - sim.specTargetBonus(unit, target);
    if (score < bestScore && sim.canHit(unit, target)) {
      best = target;
      bestScore = score;
    }
  }
  return best;
}

export function createFrostpassRules(profile = 'standard') {
  const isClassic = profile === 'classic';
  const reinforcementRules = profile === 'wotlk' ? wotlkReinforcements : Frostpass;
  return {
    battlefield: 'frostpass',
    /* 霜狼支持玩家指挥（据点+敌堡动态词表）；远端 sim 默认 false，必须显式开 */
    supportsPlayerCommand: true,
    field: frostpassBounds,
    isClassic,
    reinforcementRules,
    defaultTarget: reinforcementRules.reinforcements,
    defaultTime: isClassic ? Infinity : Frostpass.time,
    defaultRespawn: Frostpass.respawn,
    firstRespawn: Frostpass.respawn,
    startingTask: null,
    groundAt,
    elevationAt,
    mapPosition(point) { return { floor: point.floor || null, ramp: point.ramp || null }; },

    startingScore() { return isClassic ? 0 : reinforcementRules.reinforcements; },
    home(side) { return forts[side].spawn; },
    spawnPoint(unit) {
      const home = this.home(unit.side);
      if (!unit.dead) return home;
      const location = { x: unit.deathX, y: unit.deathY };
      let nearest = home, best = distance(home, location);
      for (const node of this.graveyards) {
        if (node.owner !== unit.side || node.contested || node.capturing) continue;
        const gap = distance(location, node);
        if (gap < best) { nearest = node; best = gap; }
      }
      return nearest === home ? home : { ...nearest, spread: 15 };
    },

    resetObjectives() {
      this.score.e = this.score.p;
      this.nodes = objectives.filter(node => !isClassic || node.kind !== 'armory').map(node => ({
        ...node, capturing: null, channeler: null, progress: 0, contested: false, destroyed: false,
        pressure: { p: 0, e: 0 }, burningBy: null, burningUntil: 0,
      }));
      this.towers = this.nodes.filter(node => node.kind === 'tower');
      this.graveyards = this.nodes.filter(node => node.kind === 'graveyard');
      this.mines = this.nodes.filter(node => node.kind === 'mine');
      this.armory = this.nodes.find(node => node.kind === 'armory') ?? null;
      if (this.armory) Object.assign(this.armory, { open: false, opensAt: Frostpass.armoryInterval, closesAt: 0 });
      if (isClassic) {
        for (const mine of this.mines) Object.assign(mine, { stock: 0, dispatchAt: Infinity });
        this.nextSupport = { p: 'ground', e: 'ground' };
        this.supportLaunches = { p: { ground: 0, air: 0 }, e: { ground: 0, air: 0 } };
      } else {
        for (const mine of this.mines) Object.assign(mine, {
          owner: mine.homeSide, dispatchAt: Frostpass.wagonInterval,
          reinforceAt: reinforcementRules.mineReinforcementInterval,
        });
      }
      this.fortGates = { p: false, e: false };
      this.fortVersion = 0;
      this.commanders = {};
      this.captains = {};
      this.guards = {};
      this.wagons = [];
      this.wagonId = 1;
      this.salvage = [];
      this.salvageId = 1;
      this.salvageDelivered = { p: 0, e: 0 };
      this.salvageReserve = { p: 0, e: 0 };
      this.reconFlights = [];
      this.frostEvents = [];
      this.readiness = { p: 0, e: 0 };
    },

    populateObjectives() {
      for (const side of Frostpass.sides) {
        const commander = addNpc(this, side, 'melee', 'pwar', commanderNames[side], 'commander',
          forts[side].commander, { hp: 12, atk: 1.95 });
        commander.pDr = Frostpass.towerProtection * 2;
        commander.healTaken = -0.85;
        this.commanders[side] = commander;
        const post = captainPosts[side];
        const captain = addNpc(this, side, 'ranged', 'markhunter', post.name, 'captain',
          post, { hp: 4.2, atk: 1.28 });
        Object.assign(captain, { guardPost: post, guardRoom: post.bounds });
        this.captains[side] = captain;
        this.guards[side] = forts[side].guardPosts.map((post, i) => {
          const [role, cls] = guardRoster[i];
          const guard = addNpc(this, side, role, cls, post.name, 'guard', post, { hp: 1.85, atk: 1.15 });
          guard.guardPost = post;
          guard.guardRoom = post.hall ? forts[side].hall : forts[side].bounds;
          guard.garrison = forts[side].name;
          return guard;
        });
        if (isClassic) {
          const towers = this.towers.filter(tower => tower.owner === side && !tower.supplyTower);
          for (const [i, tower] of towers.entries()) tower.guard = this.guards[side][i];
        }
      }
      for (const tower of this.towers) {
        const { bounds, sentry } = towerBuildings[tower.id];
        tower.sentry = addNpc(this, tower.owner, 'melee', 'pwar', '巡塔卫士', 'guard',
          sentry, { hp: 1.45, atk: 1.08 });
        Object.assign(tower.sentry, { guardPost: sentry, guardRoom: bounds, garrison: tower.name });
      }
    },

    onSpawn(unit, point) {
      unit.floor = point.floor || null;
      unit.ramp = unit.transit = null;
      if (!canWalk(point, unit, this.fortGates)) {
        unit.x = point.x;
        unit.y = point.y;
      }
      unit.face = unit.side === 'p' ? 1 : -1;
      unit.frostRoute = null;
      unit.frostOrder = null;
      unit.frostMinePatrol = null;
      unit.salvageCargo = null;
    },

    onDeath(unit, killer) {
      if (unit.dead) return;
      dropSalvage(this, unit, killer);
      if (unit.npc === 'commander') {
        record(this, unit.npcName + '阵亡');
      } else if (unit.npc === 'captain') {
        if (!isClassic) {
          const loss = Math.min(this.score[unit.side], reinforcementRules.captainLoss);
          this.score[unit.side] -= loss;
          record(this, unit.npcName + '阵亡，' + nameOf(unit.side) + '损失 ' + loss + ' 援军');
        } else {
          record(this, unit.npcName + '阵亡');
        }
        this.allocTimer = 0;
      } else if (unit.npc === 'guard') {
        record(this, killer?.side === other(unit.side)
          ? nameOf(killer.side) + '击败' + unit.garrison + '的' + unit.npcName : unit.garrison + '的' + unit.npcName + '阵亡');
      } else if (!unit.npc && !isClassic) {
        this.score[unit.side] = Math.max(0, this.score[unit.side] - 1);
      }
    },

    respawnAtFor(unit) { return unit.npc ? Infinity : this.nextRespawn; },
    canControl(unit) { return unit.npc !== 'commander'; },
    carriesObjective(unit) { return !!unit.salvageCargo; },
    battlefieldAllowsAlternateTarget(unit, primary, target) {
      if (primary.npc === 'commander' || primary.npc === 'captain') return false;
      const job = unit.frostOrder;
      if (job?.salvage || job?.mine) return false;
      if (job?.siegeFort) return contains(job.siegeFort.hall, target, 2);
      const goal = job?.point;
      const guarding = goal && (job.label?.startsWith('驻守') || job.label?.startsWith('死守')) && distance(unit, goal) < 195;
      return !guarding || distance(goal, target) <= unit.range + 54;
    },

    interruptObjective(unit, byHit) {
      if (!unit.capNode) return;
      const node = unit.capNode;
      clearCapture(node, this.t + (byHit ? 1.2 : 0.4));
      if (byHit) this.fx.push({ kind: 'break', x: node.x, y: node.y, ...this.mapPosition(node), t: 0 });
    },

    afterProjectiles(dt) {
      if (!isClassic) updateArmory(this);
      for (const node of this.nodes) updateCapture(this, node, dt);
      for (const tower of this.towers) updateTower(this, tower);
      if (isClassic) updateMineStock(this);
      else {
        updateMineReinforcements(this);
        updateWagons(this, dt);
      }
      updateSalvage(this);
      updateSupport(this);
      updateRecon(this);
    },

    checkEnd() {
      if (this.over) return;
      const p = this.commanders.p.dead, e = this.commanders.e.dead;
      if (isClassic && !p && !e) return;
      const pEmpty = this.score.p <= 0, eEmpty = this.score.e <= 0;
      if (p || e) {
        this.reason = 'commander';
        this.winner = p && e ? 'draw' : p ? 'e' : 'p';
      } else if (pEmpty || eEmpty) {
        this.reason = 'reinforcements';
        this.winner = pEmpty && eEmpty ? 'draw' : pEmpty ? 'e' : 'p';
      } else if (this.t >= this.timeLimit) {
        this.reason = 'time';
        this.winner = this.score.p === this.score.e ? 'draw' : this.score.p > this.score.e ? 'p' : 'e';
      }
      this.over = !!this.winner;
    },

    canMountAt(unit) { return !unit.floor && !unit.ramp; },
    sight(x, y, height, tx, ty, targetHeight) { return sight(x, y, height, tx, ty, targetHeight, this.fortGates); },
    canAffect(a, b) {
      return sameLevel(a, b) && combatSight(a, b, elevationAt(a.x, a.y, a) + 12,
        elevationAt(b.x, b.y, b) + 12, this.fortGates);
    },
    canHit(a, b) {
      if (!sameLevel(a, b)) return false;
      const from = elevationAt(a.x, a.y, a), to = elevationAt(b.x, b.y, b);
      if (a.role && a.role !== 'ranged' && Math.abs(from - to) > 14) return false;
      return combatSight(a, b, from + 12, to + 12, this.fortGates);
    },
    projectileSight(shot, target) {
      return combatSight({ ...shot.origin, x: shot.originX, y: shot.originY }, target, shot.originHeight,
        elevationAt(target.x, target.y, target) + 12, this.fortGates);
    },
    distanceBetween(a, b) {
      if (!sameLevel(a, b)) return Infinity;
      const gap = distance(a, b);
      return gap <= 260 && !this.canAffect(a, b) ? Infinity : gap;
    },

    allocate() {
      const findSalvage = !this.armory?.open;
      for (const side of Frostpass.sides) {
        const { groups, split, reserve, support } = teamOrders(this, side);
        const homeMine = this.mines.find(mine => mine.homeSide === side);
        const reserved = new Set();
        const roster = [];
        for (const unit of this.units) {
          if (unit.side !== side) continue;
          if (unit.npc === 'support') unit.frostOrder = support;
          if (!unit.npc) roster.push(unit);
        }
        for (const [i, unit] of assignGroups(this, roster).entries()) {
          const slot = i % groupSize;
          const group = Math.min(Math.floor(i / groupSize), groups.length - 1);
          unit.frostSlot = slot;
          unit.frostOrder = group === 3 && slot >= 2 && split ? split : groups[group];
          if (group === 4 && slot < 3 && reserve) unit.frostOrder = reserve;
          if (group === 3 && slot === groupSize - 1) {
            const disputed = this.mines.find(mine => mine.contested &&
              (unit.floor === mineInteriors[mine.id].floor || distance(unit, mine) <= mine.radius + 240));
            unit.frostOrder = minePatrolOrder(this, unit, disputed || homeMine);
          }
          const courier = (group === 3 && slot < (isClassic ? groupSize - 1 : 2))
            || (!isClassic && group === 4 && slot >= 3);
          if (findSalvage && courier && !unit.dead && !unit.salvageCargo) {
            const mine = isClassic && slot < 2 ? mineStockFor(this, unit, reserved) : null;
            if (mine) {
              unit.frostOrder = { ...order('拾取 · 矿料', mine), mine };
            } else {
              const salvage = salvageFor(this, unit, reserved);
              if (salvage) {
                const material = salvage.kind === 'ore' ? '矿料' : '军资';
                unit.frostOrder = { ...order('拾取 · ' + material, salvage), salvage };
              }
            }
          }
          /* 指挥官命令覆盖：active 命令压过 teamOrders 分工（allocate 每 2s 走一遍，
             与命令总线节奏对齐；玩家命令延迟 ≤2.8s 生效，同阿拉希体感） */
          const cmd = this.commandTask ? this.commandTask(unit) : null;
          if (cmd) unit.frostOrder = cmd;
        }
      }
    },

    objectiveTaskText(unit) {
      if (unit.capNode) return '开旗 · ' + unit.capNode.name + ' ' + Math.floor(unit.capT / unit.capNeed * 100) + '%';
      if (unit.salvageCargo) return '回运 · ' + (unit.salvageCargo.kind === 'ore' ? '矿料' : '军资');
      if (unit.tgt && !unit.tgt.dead) return '交战';
      return unit.frostOrder?.label || '就位';
    },

    /* ---------------- 指挥官玩法接入（霜狼 · 与峡谷同一套命令总线）----------------
       命令任务翻译：把总线的动词+目标翻成本战场的 frostOrder 任务单。
       回运中的单位不打断（军资在身上，先交货）；开旗中的单位由
       pickOrderUnits 侧排除，不会被征调，无需此处处理。 */
    commandTask(unit) {
      if (!this.orderActive || !this.orderActive(unit)) { unit.frostCmd = null; return null; }
      if (unit.salvageCargo) return null;
      const o = unit.order;
      unit.frostCmd = o.id;
      const foe = other(unit.side);
      if (o.node === 'fort') {
        const tf = forts[foe];
        if (this.fortGates[foe]) return { ...order('突入 · ' + tf.name, tf.commander), siegeFort: tf };
        return o.verb === 'defend'
          ? order('压上 · ' + tf.name, tf.rally)
          : order('进攻 · ' + tf.name, tf.rally);
      }
      const n = this.nodes.find(nd => nd.id === o.node);
      if (!n) return null;
      const tag = { assault: '开旗', steal: '开旗', defend: '驻守', support: '驻守',
        regroup: '集结', retreat: '撤守' }[o.verb] || '开旗';
      return order(tag + ' · ' + n.name, n);
    },

    /* 目标词表：全部据点（塔/墓地/矿场/军械站）+ 敌堡。destroyed 塔实时剔除。 */
    commandTargets() {
      const list = this.nodes.filter(n => !n.destroyed)
        .map(n => ({ id: n.id, name: n.name, x: n.x, y: n.y, r: n.kind === 'tower' ? 30 : 44 }));
      const foe = forts[other('p')];
      list.push({ id: 'fort', name: '敌堡', x: foe.rally.x, y: foe.rally.y, r: 42 });
      return list;
    },

    commandNodeAliases() {
      return [
        ...this.nodes.filter(n => !n.destroyed)
          .map(n => ({ id: n.id, aliases: [n.name] })),
        { id: 'iron-mine', aliases: ['铁脊', '铁矿'] },
        { id: 'silver-mine', aliases: ['银凿', '银矿'] },
        { id: 'bridge-armory', aliases: ['军械', '石桥', '石桥军械站', 'buff'] },
        { id: 'cairn-guard', aliases: ['石垒', '石垒哨塔'] },
        { id: 'drift-guard', aliases: ['雪门', '雪门哨塔'] },
        { id: 'north-frontline', aliases: ['白杉', '前线北', '北线'] },
        { id: 'south-frontline', aliases: ['玄石', '前线南', '南线'] },
        { id: 'spruce-staging', aliases: ['雁松', '集结点'] },
        { id: 'meltwater-staging', aliases: ['冻泉', '渡口'] },
        { id: 'bridge-camp', aliases: ['谷心', '救护'] },
        { id: 'pine-camp', aliases: ['松根'] },
        { id: 'shale-camp', aliases: ['砾尾'] },
        { id: 'fort', aliases: ['敌堡', '敌要塞', '敌基地', 'fort'] },
      ];
    },

    defaultCommandVerb(node, side) {
      const n = this.nodes.find(nd => nd.id === node);
      return n && n.owner === (side || 'p') ? 'defend' : 'assault';
    },

    /* 遵从率采样：frostCmd 记录生效中的命令 id，allocate 每轮刷新 */
    orderObeyHit(u, o) {
      return u.frostCmd === o.id;
    },

    /* 达成判定：突击目标易主（占领/烧塔完成）即达成；敌堡=破门瞬间 */
    orderAchieved(o) {
      if (o.verb === 'defend') return null;
      if (o.node === 'fort') {
        return this.fortGates[other(o.side)] ? '敌堡破门' : null;
      }
      const n = this.nodes.find(nd => nd.id === o.node);
      return n && n.owner === o.side ? '占领 ' + n.name : null;
    },

    playerHelp() {
      return '格式：谁 + 干什么 + 去哪 ｜ 例「6人 突击 敌堡」「3人 驻守 铁脊矿场」'
        + '「治疗 支援 谷心军械站」「全员 集结 谷心救护站」「3人 撤回 松根营地」'
        + ' ｜ 目标：各据点（塔/墓地/矿场/军械站）+ 敌堡'
        + ' ｜ 动词：突击/驻守/偷点/支援/集结/撤退'
        + ' ｜ 选人：N人/全员/性格名/近战·远程·治疗/一队·二队·三队/#序号';
    },

    /* ---------------- AI 指挥官（霜狼 · 老兵）----------------
       慢思考 5.5~8s，只在关键时机介入：塔被烧（50 援军最贵）、
       破门窗口（突入杀指挥官）、自家被破门（回防死守）。其余交还 teamOrders。 */
    commanderThink(side) {
      const foe = other(side);
      const mine = this.units.filter(u => !u.dead && u.side === side && !u.npc);
      if (!mine.length) return;
      const ours = mine.length;
      const theirs = this.units.filter(u => !u.dead && u.side === foe && !u.npc).length;
      if (this.t < 9) {
        this.finishThink(side, '开局分兵：主力推前线，后勤保矿车', 'iron-mine', 'assault',
          '开局按 teamOrders 分工推进', null);
        return;
      }
      /* 1) 自家塔被烧：塔=50 援军，立即回防救火 */
      const burning = this.towers.find(t => !t.destroyed && t.owner === side
        && t.burningBy === foe);
      if (burning) {
        const pick = this.pickOrderUnits(side, burning.id, 4, 'defend');
        if (pick.length) {
          const o = this.maintainOrder({ side, verb: 'defend', node: burning.id,
            units: pick.map(u => u.id), life: 14, delay: 0.6,
            reason: burning.name + '被烧，损毁扣 50 援军' }, pick.length);
          this.finishThink(side, '回防 ' + burning.name, burning.id, 'defend',
            '塔正被焚烧，援军告急', o);
          return;
        }
      }
      /* 2) 敌堡破门窗口：分团突入直取指挥官 */
      if (this.fortGates[foe]) {
        const want = Math.min(6, Math.max(3, Math.round(ours * 0.3)));
        const pick = this.pickOrderUnits(side, 'fort', want, 'assault');
        if (pick.length) {
          const o = this.maintainOrder({ side, verb: 'assault', node: 'fort',
            units: pick.map(u => u.id), life: 20, delay: 0.8,
            reason: '敌堡已破门，突入击杀指挥官' }, want);
          this.finishThink(side, '突入敌堡', 'fort', 'assault',
            '敌堡大门洞开，直取' + commanderNames[foe], o);
          return;
        }
      }
      /* 3) 自家被破门：抽兵回防死守（回松根/砾尾方向的前出点集结回援） */
      if (this.fortGates[side]) {
        const want = Math.min(5, Math.max(3, Math.round(ours * 0.3)));
        const homeCamp = side === 'p' ? 'pine-camp' : 'shale-camp';
        const pick = this.pickOrderUnits(side, homeCamp, want, 'defend');
        if (pick.length) {
          const o = this.enqueueOrder({ side, verb: 'defend', node: homeCamp,
            units: pick.map(u => u.id), life: 16, delay: 0.6,
            reason: '要塞被破门，回防死守指挥官' });
          this.finishThink(side, '回防要塞', homeCamp, 'defend',
            '敌军突入我方要塞，指挥官危险', o);
          return;
        }
      }
      /* 4) 无时机：交还 teamOrders 分工 + 态势简报 */
      this.finishThink(side, '稳住战线，由战场分工自行推进', 'iron-mine', 'hold',
        '无告急资产，不占用机动兵力', null);
      if (!this._briefT) this._briefT = {};
      if (this.t - (this._briefT[side] || -99) >= 15) {
        this._briefT[side] = this.t;
        const burningCount = this.towers.filter(t => !t.destroyed && t.owner === side
          && t.burningBy === foe).length;
        const graves = this.graveyards.filter(g => g.owner === side).length;
        this.pushReport('brief', '态势：援军 ' + Math.round(this.score[side]) + ':'
          + Math.round(this.score[foe]) + ' · 墓地 ' + graves + '/' + this.graveyards.length
          + ' · 燃烧塔 ' + burningCount
          + ' · 敌门' + (this.fortGates[foe] ? '破' : '固')
          + ' · 我门' + (this.fortGates[side] ? '破' : '固'),
          { source: 'ai_commander', phase: 'brief' });
      }
    },

    act(unit, dt) {
      if (unit.transit) return this.goTo(unit, unit.transit, dt);
      if (unit.npc === 'guard' || unit.npc === 'captain') return actGuard(this, unit, dt);
      if (unit.npc === 'commander') {
        const target = pickEnemy(this, unit, unit.range, forts[unit.side].commander);
        unit.tgt = target;
        unit.state = target ? 'fight' : 'hold';
        if (target && unit.cd <= 0) this.melee(unit, target);
        return;
      }
      if (unit.capNode) {
        unit.tgt = null;
        unit.state = 'capture';
        return;
      }

      const job = unit.salvageCargo ? order('回运 · 军资', forts[unit.side].supply) : unit.frostOrder;
      const goal = job?.point || this.home(unit.side);
      const gap = distance(unit, goal);
      const assaultHall = job?.siegeFort?.hall;
      const entering = (assaultHall && !contains(assaultHall, unit, 2))
        || ((goal.kind === 'tower' || isCaveFloor(goal.floor) || isCaveFloor(unit.floor)) && !sameLevel(unit, goal));
      if (entering || (isClassic && unit.salvageCargo)) {
        unit.tgt = null;
        if (unit.cd <= 0 && unit.hp < unit.maxHp * 0.38) {
          const threat = this.foeNearby(unit, unit.range + 20);
          if (threat && this.trySurvival(unit, threat, distance(unit, threat))) return;
        }
        unit.state = 'move';
        if (gap > 0.65 && this.prepareMount(unit, gap)) return;
        this.goTo(unit, goal, dt);
        return;
      }
      const onDefense = job?.label.startsWith('驻守') || job?.label.startsWith('死守');
      const reach = gap > 225 ? unit.range + 18 : unit.range + 54;
      const target = pickEnemy(this, unit, reach, onDefense && gap < 195 ? goal : null, assaultHall);
      unit.tgt = target;
      if (target) this.dismount(unit);
      if (unit.cd <= 0) {
        if (target && this.trySurvival(unit, target, distance(unit, target))) return;
        if (!this.healerKiteOrHeal(unit, dt) && this.castHeal(unit)) return;
      }
      if (target) return this.fightUnit(unit, target, dt);
      const spot = formation(goal, unit.frostSlot || 0);
      const destination = goal.floor && !canWalk(goal, spot, this.fortGates) ? goal : spot;
      const remaining = distance(unit, destination);
      unit.state = sameLevel(unit, destination) && remaining <= 1 ? 'hold' : 'move';
      if (unit.state === 'move' && this.prepareMount(unit, remaining)) return;
      this.goTo(unit, destination, dt);
    },

    chase(unit, target, gap, dt) { this.goTo(unit, target, dt); },
    moveTo(unit, x, y, dt, multiplier, noNav, goal) {
      this.goTo(unit, goal || { x, y, floor: unit.floor }, dt, multiplier);
    },

    moveControlled(unit, dx, dy, dt) {
      this.walkControlledLayer(unit, dx, dy, dt, controlLinks,
        (from, to) => canWalk(from, to, this.fortGates), to => to);
    },

    controlObjective(unit) {
      if (!unit.capNode) return false;
      unit.state = 'capture';
      return true;
    },

    moveAway(unit, dx, dy, dt, kite) {
      const length = Math.hypot(dx, dy) || 1;
      const hall = unit.frostOrder?.siegeFort?.hall;
      for (const turn of [0, 0.8, -0.8, 1.5, -1.5]) {
        const x = unit.x + (-dx * Math.cos(turn) + dy * Math.sin(turn)) * 34 / length;
        const y = unit.y + (-dy * Math.cos(turn) - dx * Math.sin(turn)) * 34 / length;
        const point = { x: clamp(x, 26, frostpassBounds.w - 26), y: clamp(y, 84, frostpassBounds.h - 84), floor: unit.floor };
        if (hall && contains(hall, unit, 2) && !contains(hall, point, 2)) continue;
        if (!canWalk(unit, point, this.fortGates)) continue;
        this.advance(unit, point, dt, 0.8 + 0.18 * kite);
        unit.face = dx >= 0 ? 1 : -1;
        return;
      }
    },

    goTo(unit, goal, dt, multiplier = 1) {
      if (this.t < (unit.rootT || 0)) return;
      if (unit.transit) return this.advance(unit, unit.transit, dt, multiplier);
      if (goal.ramp) {
        const transition = transitions[goal.ramp];
        goal = unit.floor === transition.b.floor ? transition.b : transition.a;
      }
      if (sameLevel(unit, goal) && distance(unit, goal) <= 0.65) return;
      let route = unit.frostRoute;
      if (!route || route.version !== this.fortVersion
          || (goal.floor || null) !== route.floor
          || (this.t >= route.retryAt && (distance(route.goal, goal) > 25 || !route.points[route.next]))) {
        route = {
          version: this.fortVersion, goal: { x: goal.x, y: goal.y }, floor: goal.floor || null, next: 0,
          retryAt: this.t + 0.46 + (unit.id % 13) * 0.024,
          points: routeBetween(unit, goal, this.fortGates),
        };
        unit.frostRoute = route;
      }
      while (route.points[route.next] && sameLevel(unit, route.points[route.next])
          && distance(unit, route.points[route.next]) <= 0.65) route.next++;
      const next = route.points[route.next];
      if (!next) return;
      if (!sameLevel(unit, next)) {
        const transition = transitionBetween(unit, next);
        if (!transition) {
          unit.frostRoute = null;
          return;
        }
        const from = unit.floor ? transition.b : transition.a;
        unit.x = from.x;
        unit.y = from.y;
        this.dismount(unit);
        unit.ramp = transition.id;
        unit.transit = next;
      }
      this.advance(unit, next, dt, multiplier);
    },

    advance(unit, goal, dt, multiplier) {
      if (unit.npc === 'commander') return;
      const dx = goal.x - unit.x, dy = goal.y - unit.y;
      const length = Math.hypot(dx, dy);
      const onStairs = unit.transit === goal;
      if (onStairs && length < 0.01) {
        unit.floor = goal.floor || null;
        unit.ramp = unit.transit = null;
      }
      if (length < 0.01 || dt <= 0) return;
      const speed = this.movementSpeed(unit, unit.speed || 84) * multiplier;
      const fraction = Math.min(1, speed * dt / length);
      const next = { x: unit.x + dx * fraction, y: unit.y + dy * fraction, floor: unit.floor };
      if (!onStairs && !canWalk(unit, next, this.fortGates)) {
        if (unit.frostRoute) unit.frostRoute.points.length = 0;
        const x = unit.x, y = unit.y;
        this.displace(unit, next.x, next.y);
        if (unit.x === x && unit.y === y) return;
      } else {
        unit.x = next.x;
        unit.y = next.y;
      }
      if (onStairs && fraction === 1) {
        unit.floor = goal.floor || null;
        unit.ramp = unit.transit = null;
      }
      unit.face = dx >= 0 ? 1 : -1;
      unit.tryMove = unit.moving = true;
      unit.walk = (unit.walk || 0) + dt * speed / 24;
    },

    displace(unit, x, y) {
      if (unit.npc === 'commander') return;
      if (unit.ramp) {
        const transition = transitions[unit.ramp];
        const { a, b } = transition;
        const t = transitionFraction(transition, { x, y });
        unit.x = a.x + (b.x - a.x) * t;
        unit.y = a.y + (b.y - a.y) * t;
        return;
      }
      const dx = x - unit.x, dy = y - unit.y;
      const steps = Math.ceil(Math.hypot(dx, dy) / 5);
      const origin = { x: unit.x, y: unit.y };
      for (let i = 1; i <= steps; i++) {
        const next = { x: origin.x + dx * i / steps, y: origin.y + dy * i / steps, floor: unit.floor };
        if (unit.guardRoom && !contains(unit.guardRoom, next, 2)) break;
        if (!canWalk(unit, next, this.fortGates)) break;
        unit.x = next.x;
        unit.y = next.y;
      }
      unit.frostRoute = null;
    },

    petSpawnPoint(unit) {
      const landing = nearestPlatform(unit);
      const state = this.mapPosition(landing);
      const spot = { x: landing.x + (unit.side === 'p' ? -18 : 18), y: landing.y + 10, ...state };
      return canWalk(landing, spot, this.fortGates) ? spot : { x: landing.x, y: landing.y, ...state };
    },

    movePet(pet, anchor, x, y, dt) {
      const step = { x, y, floor: pet.floor };
      if (sameLevel(pet, anchor) && canWalk(pet, step, this.fortGates)) {
        pet.x = x;
        pet.y = y;
      } else {
        this.goTo(pet, anchor, dt, pet.speed ? 1 : 260 / 84);
      }
    },
  };
}
