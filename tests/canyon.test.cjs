const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');

const { Canyon, createCanyonRules } = require('../canyon.js');
const { canMountAt, canWalk, canyonBounds, canyonHollows, canyonRim, canyonScale, canyonYard,
  elevationAt, findLink, groundAt, headquarters, midfield, roadStrengthAt, routeBetween, routes,
  sight } = require('../js/canyon-map.js');
const scripts = ['data.js', 'arathi-terrain.js', 'sim.js', 'arathi.js']
  .map(file => readFileSync(join(__dirname, '..', file), 'utf8'));
const { createSimulation, ArathiRules, SQUAD_SIZE, lineupForMode, makeSquad } = new Function(scripts.join('\n') + `
  return { createSimulation, ArathiRules, SQUAD_SIZE, lineupForMode, makeSquad };
`)();
const Sim = createSimulation(createCanyonRules());
const ratedCounts = [3, 1, 2, 2, 2];

function add(side, cls = 'warrior') {
  return Sim.add(side, cls === 'subtlety' ? 'scout' : 'melee', 'steady', null, cls);
}

function place(unit, point) {
  unit.x = point.x;
  unit.y = point.y;
  unit.floor = point.floor || null;
  unit.ramp = unit.transit = unit.route = null;
  unit.canyonJourney = null;
}

function steal(unit, owner) {
  place(unit, Canyon.bases[owner]);
  Canyon.updateFlags(Sim);
  assert.equal(Sim.flags[owner].carrier, unit);
}

test('3.3.5a 夺旗后两面旗等待重刷，掉旗按独立间隔归位', () => {
  const sim = createSimulation(createCanyonRules('wotlk'));
  sim.reset();
  assert.equal(sim.timeLimit, 1500);
  const unit = sim.add('p', 'melee', 'steady', null, 'warrior');
  place(unit, Canyon.bases.e);
  Canyon.updateFlags(sim);
  place(unit, Canyon.bases.p);
  Canyon.updateFlags(sim);
  assert.equal(sim.score.p, 1);
  assert.equal(sim.flags.p.status, 'resetting');
  assert.equal(sim.flags.e.status, 'resetting');

  place(unit, Canyon.bases.e);
  sim.t = 22.99;
  Canyon.updateFlags(sim);
  assert.equal(sim.flags.e.carrier, null);
  sim.t = 23;
  Canyon.updateFlags(sim);
  assert.equal(sim.flags.p.status, 'home');
  assert.equal(sim.flags.e.carrier, unit);

  place(unit, headquarters.e.start);
  Canyon.drop(sim, unit);
  assert.equal(sim.flags.e.returnAt, 33);
  place(unit, headquarters.p.start);
  sim.t = 32.99;
  Canyon.updateFlags(sim);
  assert.equal(sim.flags.e.status, 'dropped');
  sim.t = 33;
  Canyon.updateFlags(sim);
  assert.equal(sim.flags.e.status, 'home');
});

test('拾旗解除潜行，持旗时无法潜行，死亡掉旗后可由队友接力或敌方归还', () => {
  Sim.reset();
  const runner = add('p', 'subtlety'), ally = add('p'), defender = add('e');
  place(defender, { x: 1200, y: 500 });
  runner.stealth = true;
  steal(runner, 'e');
  assert.equal(runner.stealth, false);
  Sim.t = 20;
  Sim.updateStealth();
  assert.equal(runner.stealth, false);

  const landing = { x: 1100, y: 565 };
  place(runner, landing);
  Sim.kill(runner, null);
  assert.deepEqual([Sim.flags.e.status, Sim.flags.e.x, Sim.flags.e.y, Sim.flags.e.returnAt],
    ['dropped', landing.x, landing.y, 35]);

  place(ally, landing);
  Canyon.updateFlags(Sim);
  assert.equal(Sim.flags.e.carrier, ally);
  assert.match(Sim.flagEvents.at(-1).text, /接力拾起/);

  place(ally, { x: 915, y: 508 });
  Sim.kill(ally, null);
  place(defender, { x: 915, y: 508 });
  Canyon.updateFlags(Sim);
  assert.equal(Sim.flags.e.status, 'home');
  assert.match(Sim.flagEvents.at(-1).text, /已归还/);
});

test('完全免伤或假死会掉旗，减伤和位移仍可持旗，掉旗满 15 秒自动回座', () => {
  for (const effect of ['immuneT', 'feignT']) {
    Sim.reset();
    const runner = add('p');
    steal(runner, 'e');
    const landing = { x: 930, y: 561 };
    place(runner, landing);
    runner.drT = 60;
    runner.dr = 0.5;
    Canyon.updateFlags(Sim);
    assert.equal(Sim.flags.e.carrier, runner);
    runner[effect] = 5;
    Canyon.updateFlags(Sim);
    assert.equal(Sim.flags.e.status, 'dropped');
    place(runner, Canyon.bases.p);
    Sim.t = 14.999;
    Canyon.updateFlags(Sim);
    assert.equal(Sim.flags.e.status, 'dropped');
    Sim.t = 15;
    Canyon.updateFlags(Sim);
    assert.equal(Sim.flags.e.status, 'home');
    assert.match(Sim.flagEvents.at(-1).text, /自动归位/);
  }
});

test('双方可同时持旗，己旗归还后才能交旗，第三次交旗结束比赛', () => {
  Sim.reset();
  const blue = add('p'), red = add('e'), defender = add('p');
  place(blue, Canyon.bases.e);
  place(red, Canyon.bases.p);
  Canyon.updateFlags(Sim);
  assert.equal(Sim.flags.e.carrier, blue);
  assert.equal(Sim.flags.p.carrier, red);
  place(blue, Canyon.bases.p);
  place(red, Canyon.bases.e);
  Canyon.updateFlags(Sim);
  assert.deepEqual(Sim.score, { p: 0, e: 0 });

  const drop = { x: 1060, y: 280 };
  place(red, drop);
  Sim.kill(red, null);
  place(defender, drop);
  Canyon.updateFlags(Sim);
  assert.deepEqual(Sim.score, { p: 1, e: 0 });

  for (let score = 2; score <= 3; score++) {
    steal(blue, 'e');
    place(blue, Canyon.bases.p);
    Canyon.updateFlags(Sim);
    Sim.checkEnd();
    assert.equal(Sim.score.p, score);
    assert.equal(Sim.flags.e.status, 'home');
    assert.equal(Sim.over, score === 3);
  }
  assert.equal(Sim.winner, 'p');
  assert.equal(Sim.reason, 'score');
});

test('最后一帧先处理伤害再交旗，超时以夺旗比分判胜负', t => {
  Sim.reset();
  const runner = add('p');
  steal(runner, 'e');
  place(runner, Canyon.bases.p);
  Sim.score = { p: 1, e: 2 };
  Sim.t = 299.98;
  const original = Sim.updateShots;
  t.after(() => { Sim.updateShots = original; });
  Sim.updateShots = () => Sim.kill(runner, null);
  Sim.step(1 / 30);
  assert.equal(Sim.flags.e.status, 'dropped');
  assert.deepEqual(Sim.score, { p: 1, e: 2 });
  assert.equal(Sim.winner, 'e');
  assert.equal(Sim.reason, 'time');

  Sim.reset();
  Sim.score = { p: 1, e: 1 };
  Sim.t = 300;
  Sim.checkEnd();
  assert.equal(Sim.winner, 'draw');

  const arathi = createSimulation(ArathiRules);
  arathi.reset();
  assert.equal(arathi.battlefield, 'arathi');
  assert.equal(arathi.flags, null);
  assert.equal(arathi.nodes.length, 5);
  assert.equal(arathi.scoreTarget, 2000);
  assert.equal(arathi.timeLimit, 200);
  assert.equal(arathi.respawnEvery, 10);
});

test('双方可沿三条路线往返旗座，空路优先走中路，敌人堵中路时走侧路', () => {
  const dt = 1 / 30;
  Sim.reset();
  for (const side of Canyon.sides) {
    const mine = Canyon.bases[side], theirs = Canyon.bases[Canyon.other(side)];
    const unit = add(side);
    const exits = new Set();
    for (const lane of Canyon.lanes.keys()) {
      const path = Canyon.path(side, false, lane);
      const exit = headquarters[side].links.find(link => path.includes(link.a) && path.includes(link.b));
      assert.ok(exit);
      exits.add(exit);
      place(unit, mine);
      for (const [towardHome, destination] of [[false, theirs], [true, mine]]) {
        let reachedMid = false, reachedBase = false;
        for (let ticks = 0; ticks < 2000 * canyonScale; ticks++) {
          const point = Canyon.routePoint(unit, towardHome, lane);
          Sim.goTo(unit, point, dt);
          const mid = Canyon.lanes[lane];
          if (Math.hypot(unit.x - mid.x, unit.y - mid.y) < 30) reachedMid = true;
          if (unit.floor === destination.floor && Math.hypot(unit.x - destination.x, unit.y - destination.y) < 14) {
            reachedBase = true;
            break;
          }
        }
        assert.ok(reachedMid && reachedBase, `${side}, lane ${lane}, returning ${towardHome}`);
      }
    }
    assert.equal(exits.size, 3);
  }

  Sim.reset();
  const runner = add('p');
  place(runner, Canyon.bases.e);
  assert.equal(Canyon.safeLane(Sim, runner), 0);
  for (const y of [600, 730, 840, 990, 1100]) place(add('e'), { x: midfield[0].x, y: y * canyonScale });
  assert.notEqual(Canyon.safeLane(Sim, runner), 0);
});

test('峡谷扩张后，AI 和手动操控的平地步行速度仍是原速', () => {
  Sim.reset();
  const unit = add('p'), start = midfield[0], dt = 0.25;
  const expected = 42 * dt;
  place(unit, start);
  Sim.advance(unit, { x: start.x + 40, y: start.y }, dt, 1);
  assert.equal(unit.x - start.x, expected);
  place(unit, start);
  Sim.moveControlled(unit, 1, 0, dt);
  assert.equal(unit.x - start.x, expected);
});

test('主路、补给支路和基地环路沿同一条中心线绘制，并可双向通行', () => {
  const paths = [...routes, ...Object.values(headquarters).flatMap(camp => [...camp.sideRoads, ...camp.yardRoads])];
  for (const path of paths) {
    for (let index = 1; index < path.length; index++) {
      const a = path[index - 1], b = path[index];
      if (a.floor || b.floor) continue;
      assert.ok(roadStrengthAt((a.x + b.x) / 2, (a.y + b.y) / 2) > 0.99);
      assert.ok(canWalk(a, b) && canWalk(b, a), `路段 ${a.x},${a.y} → ${b.x},${b.y}`);
    }
  }
});

test('基地的周边建筑可从门道进入，外墙遮挡移动和视线', () => {
  for (const camp of Object.values(headquarters)) {
    for (const site of camp.outbuildings) {
      const outside = { x: site.footprint.right + 24, y: site.y };
      assert.equal(groundAt(site.x, site.y), site.height);
      assert.ok(canWalk(site.entry, site) && canWalk(site, site.entry), site.id);
      assert.equal(canWalk(outside, site), false);
      assert.equal(sight(outside.x, outside.y, groundAt(outside.x, outside.y) + 12,
        site.x, site.y, site.height + 12), false);
      assert.equal(canMountAt(site), false);
      assert.equal(routeBetween(camp.tunnel.points[2], site).at(-1), site);
    }
  }
  const { path, elevations } = headquarters.e.gradedRoad;
  const high = Math.max(...elevations), crest = path[elevations.indexOf(high)];
  assert.equal(groundAt(crest.x, crest.y), high * canyonYard * canyonScale);
  assert.ok(groundAt(crest.x, crest.y) > groundAt(path[0].x, path[0].y));
});

test('中场地面平缓且可直接通行，山壁阻挡步行和击退', () => {
  const { x, y } = midfield[0];
  assert.ok(canWalk({ x: x - 180, y }, { x: x + 180, y }));
  assert.ok(canWalk({ x, y: y - 245 }, { x, y: y + 245 }));
  assert.equal(groundAt(x, y), 0);

  Sim.reset();
  const unit = add('p');
  const { west, east } = canyonRim(y);
  for (const [foot, cliff] of [[west + 48, west - 30], [east - 48, east + 30]]) {
    place(unit, { x: foot, y });
    const destination = { x: cliff, y };
    assert.ok(groundAt(cliff, y) >= 10 * canyonYard);
    assert.ok(groundAt(cliff, y) > groundAt(foot, y));
    assert.equal(canWalk(unit, destination), false);
    assert.equal(canWalk(destination, unit), false);
    Sim.displace(unit, destination.x, destination.y);
    assert.notEqual(unit.x, cliff);
    assert.ok(canWalk({ x: foot, y }, unit));
  }
});

test('完整 AI 对局能攻守分工、护送、拦截及交旗', () => {
  // 用首次交旗结束的对局验证整条 AI 流程。三次交旗决胜由独立用例覆盖。
  const original = Math.random;
  const requiredOrders = ['guard', 'intercept', 'attack', 'escort', 'pursue', 'return'];
  try {
    let scored = false;
    for (let attempt = 0; attempt < 12 && !scored; attempt++) {
      let seed = 1 + attempt * 7919;
      const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      Math.random = rng;
      Sim.reset({ target: 1 });
      for (const side of Canyon.sides) {
        const lineup = lineupForMode('rated', rng, Canyon.size, ratedCounts);
        for (const u of makeSquad(null, rng, lineup, Canyon.size)) Sim.add(side, u.role, u.trait, null, u.cls);
      }
      Sim.interleave();
      Sim.step(1 / 25);
      for (const side of Canyon.sides) {
        const counts = Object.groupBy(Sim.units.filter(u => u.side === side), u => u.canyonRole);
        assert.equal(counts.attack.length, 5);
        assert.equal(counts.intercept.length, 3);
        assert.equal(counts.guard.length, 2);
        const lead = counts.attack.find(unit => unit.canyonPriority === 0);
        assert.ok(Canyon.path(side, false, lead.canyonLane).includes(headquarters[side].ridge[0]));
      }

      const orders = new Set();
      while (!Sim.over) {
        Sim.step(1 / 25);
        for (const unit of Sim.units) if (!unit.dead) orders.add(unit.canyonOrder);
      }
      if (Sim.reason === 'score' && requiredOrders.every(order => orders.has(order))) {
        assert.equal(Math.max(Sim.score.p, Sim.score.e), Sim.scoreTarget);
        assert.ok(Sim.t < Canyon.time);
        scored = true;
      }
    }
    assert.ok(scored, '12 个种子都没有打出夺旗得分结局');
    assert.equal(lineupForMode('random', undefined, Canyon.size).length, 10);
    assert.equal(lineupForMode('rated', undefined).length, SQUAD_SIZE);
  } finally {
    Math.random = original;
  }
});

test('双方各自的楼梯和外坡可双向通行，抵达各自楼层的高度', () => {
  Sim.reset();
  const walkTo = (unit, destination) => {
    for (let i = 0; i < 1000; i++) {
      Sim.goTo(unit, destination, 1 / 30);
      if (unit.floor === destination.floor && !unit.ramp &&
          Math.hypot(unit.x - destination.x, unit.y - destination.y) < 1) return;
    }
    assert.fail('未到达 ' + JSON.stringify(destination));
  };

  for (const side of Canyon.sides) {
    const camp = headquarters[side], unit = add(side);
    for (const link of camp.links) {
      place(unit, link.a);
      walkTo(unit, link.b);
      const height = elevationAt(link.b.x, link.b.y, link.b);
      assert.equal(Sim.elevationAt(unit.x, unit.y, unit), height);
      walkTo(unit, link.a);
    }
  }
});

test('双方旗台都能沿后墙绕过室内斜坡，后墙和楼板开口仍阻挡移动', () => {
  for (const { decks, direction, tunnel: { branch } } of Object.values(headquarters)) {
    const deck = decks[1];
    const rear = direction === 1 ? deck.top : deck.bottom;
    const span = branch.width / 2 + 4 * canyonScale;
    const endpoints = y => [-span, span].map(offset => ({ x: branch.b.x + offset, y, floor: deck.floor }));
    const [left, right] = endpoints(rear + 26 * canyonScale * direction);
    assert.ok(canWalk(left, right));
    assert.ok(canWalk(right, left));
    assert.equal(canWalk(...endpoints(rear + canyonScale * direction)), false);
    assert.equal(canWalk(...endpoints(branch.b.y + 6 * canyonScale * direction)), false);
  }
});

test('中场高程南北对称，外侧岩壁起伏各异，隧道经独立分支上旗台', () => {
  const { p, e } = headquarters;
  assert.deepEqual(Sim.field, canyonBounds);
  assert.deepEqual(canyonBounds, { w: 2560, h: 3360 });
  assert.deepEqual(p.decks.map(deck => deck.height), [12, 84, 204]);
  assert.deepEqual(e.decks.map(deck => deck.height), [12, 84, 204]);
  assert.equal(p.decks[1].right - p.decks[1].left, 488);
  assert.equal(p.decks[1].bottom - p.decks[1].top, 304);
  assert.equal(p.walls[0].thickness, 16);
  for (let y = 650 * canyonScale; y <= canyonBounds.h / 2; y += 20) {
    const { west, east } = canyonRim(y);
    for (let x = west; x <= east; x += 40) {
      assert.ok(Math.abs(groundAt(x, y) - groundAt(x, canyonBounds.h - y)) < 1e-6);
    }
  }
  const flankY = 380 * canyonScale, flank = canyonRim(flankY).west - 85 * canyonScale;
  assert.notEqual(groundAt(flank, flankY), groundAt(flank, canyonBounds.h - flankY));
  assert.equal(p.flag.x, e.flag.x);
  assert.equal(p.flag.y + e.flag.y, canyonBounds.h);
  for (const camp of [p, e]) {
    const { flag, grave, lookouts, buffs, direction } = camp;
    for (const [point, yards] of [[flag, 28], [grave, 16], [lookouts[0], 68], ...buffs.map(buff =>
      [buff, buff.hut ? 8 : 4])]) {
      assert.equal(elevationAt(point.x, point.y, point), yards * canyonYard);
    }
    const { points: [entry, end, mouth], branch } = camp.tunnel;
    assert.ok(canWalk(entry, mouth));
    assert.equal(canMountAt(buffs[0]), false);
    for (let y = entry.y; y !== end.y; y += direction) assert.equal(groundAt(entry.x, y), 4 * canyonYard);
    assert.equal(groundAt(mouth.x, mouth.y), 0);
    assert.equal(canWalk(flag, mouth), false);
    assert.ok(routeBetween(entry, flag).includes(branch.a));
    assert.ok(routeBetween(grave, flag).length > 0);
    assert.equal(canWalk(grave, flag), false);
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8, radius = 12 + grave.spread;
      const landing = { x: grave.x + radius * Math.cos(angle), y: grave.y + radius * Math.sin(angle), floor: grave.floor };
      assert.ok(canWalk(grave, landing) && canWalk(landing, grave));
      assert.equal(elevationAt(landing.x, landing.y, landing), camp.graveDeck.height);
    }
    const beyondWall = buffs[0].x + 42 * canyonScale;
    assert.equal(canWalk(buffs[0], { x: beyondWall, y: buffs[0].y }), false);
    assert.equal(sight(buffs[0].x, buffs[0].y, buffs[0].height + 12, beyondWall, buffs[0].y, buffs[0].height + 12), false);
  }
  for (const hollow of canyonHollows) {
    const a = { x: hollow.x, y: hollow.y - hollow.ry - 2 };
    const b = { x: hollow.x, y: hollow.y + hollow.ry + 2 };
    assert.equal(groundAt(hollow.x, hollow.y), hollow.height * canyonYard);
    assert.ok(canWalk(a, b) && canWalk(b, a));
  }
  const [a, b] = canyonHollows;
  assert.equal(sight(a.x, a.y, groundAt(a.x, a.y) + 12, b.x, b.y, groundAt(b.x, b.y) + 12), false);
  assert.equal(sight(a.x, a.y, 14, b.x, b.y, 14), true);
});

test('两处安全跳点只向下开放，手动起跳后松键也会完成落地，旗台外缘拦住跳跃和击退', () => {
  for (const side of Canyon.sides) {
    Sim.reset();
    Sim.t = 30;
    const camp = headquarters[side];
    const unit = add('p');
    for (const jump of camp.jumps) {
      const { a, b } = jump;
      assert.equal(findLink(a, b), jump);
      assert.equal(findLink(b, a), undefined);
      assert.ok(!canWalk(a, b));
      assert.ok(routeBetween(a, b).includes(b));
      const uphill = routeBetween(b, a);
      assert.ok(uphill.length > 2);
      place(unit, { ...a, x: a.x + 6 });
      Sim.releaseControl();
      assert.ok(Sim.takeControl(unit.id, Math.atan2(b.x - a.x, b.y - a.y)));
      Sim.setControlInput(1, 0);
      Sim.queueControlJump();
      Sim.updateUnit(unit, 1 / 60);
      assert.ok(unit.transit?.committed);
      Sim.setControlInput(0, 0);
      for (let i = 0; i < 90 && unit.transit; i++) {
        Sim.t += 1 / 60;
        Sim.updateUnit(unit, 1 / 60);
      }
      assert.equal(unit.floor, b.floor);
      assert.equal(unit.hp, unit.maxHp);
      assert.equal(unit.transit, null);
      Sim.t += 1;
    }

    const start = { x: camp.start.x, y: camp.flag.y + 53 * canyonScale * camp.direction, floor: camp.flag.floor };
    const beyond = { x: start.x, y: start.y + 120 * canyonScale * camp.direction };
    place(unit, start);
    Sim.displace(unit, beyond.x, beyond.y);
    assert.equal(unit.floor, start.floor);
    assert.ok((camp.decks[1][camp.direction > 0 ? 'bottom' : 'top'] - unit.y) * camp.direction > 0);
    Sim.releaseControl();
    assert.ok(Sim.takeControl(unit.id, Math.atan2(0, camp.direction)));
    Sim.queueControlJump();
    Sim.setControlInput(1, 0);
    for (let i = 0; i < 60; i++) {
      Sim.t += 1 / 60;
      Sim.updateUnit(unit, 1 / 60);
    }
    assert.equal(unit.floor, start.floor);
    assert.ok((camp.decks[1][camp.direction > 0 ? 'bottom' : 'top'] - unit.y) * camp.direction > 0);
  }
});

test('隧道和小屋的增益在固定位置拾取，按各自的计时重新刷新', () => {
  Sim.reset();
  const unit = add('p');
  Sim.t = 10;
  for (const buff of Sim.canyonBuffs.filter(buff => buff.side === 'p')) {
    const key = { spd: 'spdT', heal: 'healT', dmg: 'dmgT' }[buff.kind];
    place(unit, { ...buff, floor: 'p2' });
    Sim.updateBattlefieldSupplies();
    assert.equal(buff.readyAt, 0);
    place(unit, buff);
    Sim.updateBattlefieldSupplies();
    assert.ok(unit[key] > Sim.t);
    assert.ok(buff.readyAt > unit[key]);
    unit[key] = 0;
    Sim.updateBattlefieldSupplies();
    assert.equal(unit[key], 0);
    Sim.t = buff.readyAt;
    Sim.updateBattlefieldSupplies();
    assert.ok(unit[key] > Sim.t);
  }
});

test('隔楼板无法拾取或攻击，三楼掉旗后可在原楼层接力', () => {
  Sim.reset();
  const runner = add('p'), relay = add('p'), defender = add('e');
  steal(runner, 'e');
  const lookout = headquarters.e.lookouts[0];
  place(runner, lookout);
  place(relay, { x: lookout.x, y: lookout.y });
  place(defender, { x: lookout.x, y: lookout.y });
  assert.equal(Sim.canHit(defender, runner), false);
  assert.equal(Sim.canAffect(defender, runner), false);
  const hp = runner.hp;
  Sim.applySkillHit(defender, runner, { dmg: 10 }, 100);
  assert.equal(runner.hp, hp);
  Sim.kill(runner, null);
  Canyon.updateFlags(Sim);
  assert.equal(Sim.flags.e.status, 'dropped');
  assert.equal(Sim.flags.e.floor, 'e3');
  place(relay, lookout);
  Canyon.updateFlags(Sim);
  assert.equal(Sim.flags.e.carrier, relay);
  place(relay, { ...Canyon.bases.p, floor: null });
  Canyon.updateFlags(Sim);
  assert.equal(Sim.score.p, 0);
  place(relay, Canyon.bases.p);
  Canyon.updateFlags(Sim);
  assert.equal(Sim.score.p, 1);
});

test('峡谷复活波按实际复活的阵营触发，两个战场实例交替运行互不改变状态', () => {
  const arathi = createSimulation(ArathiRules);
  arathi.reset();
  Sim.reset();
  const smith = arathi.nodes.find(n => n.id === 'bs');
  const arathiGround = arathi.groundAt(smith.x, smith.y);
  const ally = add('p'), enemy = add('e');
  const { start, grave } = headquarters.p;
  assert.ok(Math.hypot(ally.x - start.x, ally.y - start.y) <= 12 + start.spread);
  Sim.t = Sim.nextRespawn;
  Sim.step(0);
  assert.deepEqual(Sim.respawnPulse, { p: -Infinity, e: -Infinity });
  assert.equal(Sim.revivalPulses.size, 0);
  Sim.kill(ally, null);
  const revival = Sim.nextRespawn;
  const flags = Sim.flags;
  const next = Sim.nextRespawn;
  arathi.step(0.04);
  assert.equal(arathi.nodes.length, 5);
  assert.equal(arathi.groundAt(smith.x, smith.y), arathiGround);
  assert.equal(arathi.flags, null);
  assert.equal(Sim.flags, flags);
  assert.equal(Sim.nextRespawn, next);
  Sim.t = revival;
  Sim.step(0);
  assert.equal(Sim.respawnPulse.p, revival);
  assert.equal(Sim.respawnPulse.e, -Infinity);
  assert.deepEqual([...Sim.revivalPulses], [[headquarters.p.grave.serviceId, revival]]);
  assert.equal(arathi.revivalPulses.size, 0);
  assert.equal(ally.dead, false);
  assert.equal(enemy.dead, false);
  assert.equal(ally.floor, grave.floor);
  assert.ok(Math.hypot(ally.x - grave.x, ally.y - grave.y) <= 12 + grave.spread);
  assert.equal(arathi.t, 0.04);
});
