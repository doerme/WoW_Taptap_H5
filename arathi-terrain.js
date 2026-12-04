/* ==========================================================
   《阿拉希 · 十五人对十五人》
   数据层：地图 / 水域 / 据点 / 兵种 / 性格 / 战术卡（暂未启用）

   盆地路网（俯视，北在上）：
     联盟基地 · 托尔贝恩大厅 —— 西北
     部落基地 · 污染者之穴   —— 东南
     马厩（兽栏） —— 西北，联盟基地脚下
     农场         —— 东南，部落基地脚下
     矿洞         —— 东北
     伐木场       —— 西南
     铁匠铺       —— 正中，一圈水围着，南北两座木桥进出
   ========================================================== */


const ARATHI_SCALE = 2;
const ARATHI_HEIGHT_UNIT = YARD;
const ARATHI_FLAG_RADIUS = 14 * YARD;
// 五个据点的高程按 3.3.5a 旗点的 Z 坐标取整，以铁匠铺为零点。
const ARATHI_REFERENCE_HEIGHTS = { bs: 0, mill: 56, mine: -66, st: -12, farm: -11, p: 2, e: 2 };
const ARATHI_WATER_COST = 1.5;
const layoutHeight = height => height * ARATHI_HEIGHT_UNIT / ARATHI_SCALE;
const BASIN_FLOOR = layoutHeight(-2);
const LAKE_BANK_HEIGHT = layoutHeight(-14);

// 将两套坐标的相对点距适配到现有场地，保留双方对应的开局动线。
var NODES = [
  { id: 'mill', name: '伐木场', x: 410,  y: 840, r: 64, w: 1.0 },
  { id: 'mine', name: '矿洞',   x: 1110, y: 300, r: 64, w: 1.0 },
  { id: 'bs',   name: '铁匠铺', x: 760,  y: 570, r: 66, w: 1.8 },
  { id: 'farm', name: '农场',   x: 1080, y: 825, r: 64, w: 1.0 },
  { id: 'st',   name: '马厩',   x: 440,  y: 315, r: 64, w: 1.0 },
];
var NODE_BS = 2;
var BASES = {
  p: { x: 210,  y: 125, r: 48 },    // 联盟 · 托尔贝恩大厅
  e: { x: 1310, y: 1015, r: 48 },   // 部落 · 污染者之穴
};

/* 湖岸沿斜向拉出两片河湾，两座主桥仍沿南北轴接入铁匠铺。 */
var WATER = {
  cx: 760, cy: 570,
  ia: 190, ib: 180,
  oa: 278, ob: 258,
};
var WATER_OUTER_LIMIT = 1.34;

/* 只用偶次谐波（cos 4θ / 6θ / 8θ）：
   偶次谐波在 θ → θ+π 下不变，所以每块地形都严格关于自己的中心点对称，
   整张地图在 180° 旋转下才真正对等 —— 联盟和部落走的是同一张图，
   不会出现「水面往东鼓一点、部落多绕三步」这种隐性偏差。 */
function wobble(ang, seed, amp) {
  const k = amp === undefined ? 1 : amp;
  return 1
    + k * 0.082 * Math.cos(ang * 4 + seed)
    + k * 0.048 * Math.cos(ang * 6 - seed * 1.7)
    + k * 0.026 * Math.cos(ang * 8 + seed * 0.6);
}

/* ---------- 铁匠铺岛的两个缺口（9 点 / 3 点） ----------
   岛不整圈都是崖。东、西两个方向上，崖线往里收进去一块，收出来的那片就是沙滩：
   人从水面直接走上来，再顺着一条短坡爬上铁匠铺。
   收多少只看「到 ±x 轴的角距」，所以东西两口严格对称，
   180° 旋转下也仍然对等（联盟走东口和部落走西口，路况一模一样）。 */
var BAY_SPAN = 0.62;   // 缺口半角（弧度），约 ±35°
var BAY_DEEP = 0.30;   // 崖线往里收掉半径的多少

function bayDip(ang) {
  const a = Math.atan2(Math.sin(ang), Math.cos(ang));            // 折回 [-π, π]
  const d = Math.min(Math.abs(a), Math.abs(Math.abs(a) - Math.PI));  // 到东口 / 西口的角距
  if (d >= BAY_SPAN) return 0;
  const c = Math.cos((d / BAY_SPAN) * Math.PI * 0.5);
  return c * c;          // 中心 1，边缘平滑收到 0
}

/* 桥：线段 + 半宽，线段两侧 BRIDGE_HALF 以内都算桥面
   跨水主桥仍在正北（12 点）/ 正南（6 点），保持南北中轴。
   岸上的「上桥点」另接一段短栈道，北桥朝马厩、南桥朝农场各偏 15°。
   把偏斜放在干岸那一截而不是跨水段：实测整座桥斜着搭会明显改变
   双方抢铁匠铺的先后手（联盟胜率 50% → 41%），纯粹是寻路层面的偏差，
   栈道方案视觉效果一样，但桥上的攻防路线不变。 */
/* 岛扩到 190×180 后，崖线外推到 y≈397 / 743、岸线到 y≈322 / 818：
   主桥往南北各探出去一截，跨水段仍是完整的一段木桥。 */
var BRIDGES = [
  { x1: 760, y1: 250, x2: 760, y2: 430 },   // 正北 · 12 点，跨水主桥
  { x1: 760, y1: 710, x2: 760, y2: 890 },   // 正南 · 6 点，与北桥严格点对称
];
var BRIDGE_HALF = 32;
/* 岸上的上桥栈道：绕岛心从正北/正南各偏 15°，两端严格点对称。
   (677,261) 朝马厩，(843,879) 朝农场，waterK≈1.10，都在干岸上。 */
var BRIDGE_APPROACH = [
  { x1: 677, y1: 261, x2: 760, y2: 300 },
  { x1: 843, y1: 879, x2: 760, y2: 840 },
];

/* ---------- 高低地形 ----------
   pit  矿坑（h = -1）—— 东北的矿洞是在地底挖出来的坑，四周是陡壁，下去就摔
   hill 台地（h = 1）—— 西南的伐木场位于外围山坡伸入盆地的台肩上
   bs   铁匠铺的高台（h = 1）—— 湖心岛整块隆起，和伐木场台地一样大；
        南北两座桥的后半段都是引桥，顺着桥面就能爬上旗边；
        东西两侧收出沙滩缺口，可以从水里直接上岸走短坡
   h 是寻路和占领使用的层编号。连续高度单独保存在高度场中。 */
const [lumberSite, mineSite, smithSite, farmSite, stableSite] = NODES;
var TERRAIN = [
  // 湖心岛整块都是高台：台地边界和岛岸基本重合（同 ia/ib、同 seed），
  // 岛边直接是崖壁。只有东（3 点）、西（9 点）两个方向例外 ——
  // 崖线在那儿往里收了一口，留出能下水、能上岸的沙滩（见 bayDip）。
  { id: 'bs', kind: 'hill', cx: WATER.cx, cy: WATER.cy, ra: WATER.ia, rb: WATER.ib,
    seed: 2.9, amp: 0.42, h: 1, elevation: layoutHeight(ARATHI_REFERENCE_HEIGHTS.bs), bays: true },
  // 矿坑与台地共用朝盆地一侧的轮廓；伐木场向西南接入外围林坡。
  { id: 'pit', kind: 'pit', cx: mineSite.x + 85, cy: mineSite.y - 10, ra: 172, rb: 158,
    seed: 3.1, h: -1, elevation: layoutHeight(ARATHI_REFERENCE_HEIGHTS.mine) },
  { id: 'hill', kind: 'hill', cx: lumberSite.x - 85, cy: lumberSite.y + 10, ra: 172, rb: 158,
    seed: 3.1, h: 1, elevation: layoutHeight(ARATHI_REFERENCE_HEIGHTS.mill),
    shoulder: { angle: 2.08, reach: 1.38, rise: layoutHeight(24) } },
];

/* z1 / z2 是两端的地形层，half 是半宽。坡道端点按地形及高差贴合。 */
var RAMPS = [
  { x1: 760,  y1: 470, z1: 1,  x2: 760,  y2: 395, z2: 0, half: BRIDGE_HALF, bridge: true },   // 铁匠铺 · 北桥引桥
  { x1: 760,  y1: 670, z1: 1,  x2: 760,  y2: 745, z2: 0, half: BRIDGE_HALF, bridge: true },   // 铁匠铺 · 南桥引桥
  // 9 点 / 3 点的沙滩口：从水面走上来，再爬这段短坡上台地（两端会被 snapRamps 贴到崖线）
  { x1: 832,  y1: 570, z1: 1,  x2: 890,  y2: 570, z2: 0, half: 16, bay: true },   // 铁匠铺 · 东口（3 点）
  { x1: 688,  y1: 570, z1: 1,  x2: 630,  y2: 570, z2: 0, half: 16, bay: true },   // 铁匠铺 · 西口（9 点）
  { x1: 1195, y1: 420, z1: -1, x2: 1195, y2: 595, z2: 0, half: 29 },   // 矿坑 · 南口（通农场、部落）
  { x1: 1060, y1: 260, z1: -1, x2: 910,  y2: 250, z2: 0, half: 29 },   // 矿坑 · 西口（通马厩、北线）
  { x1: 325,  y1: 720, z1: 1,  x2: 325,  y2: 545, z2: 0, half: 34 },   // 台地 · 北口（通马厩、联盟）
  { x1: 460,  y1: 880, z1: 1,  x2: 610,  y2: 890, z2: 0, half: 34 },   // 台地 · 东口，正对农场
];

/* ---------- 坡道自动贴合 ----------
   地形边缘是 wobble 抖动出来的，手写坐标很容易正好落在一段「凹」进去的崖线上：
   坡道顶悬在崖外，人爬到顶发现脚下是平地，然后又想爬上去，于是在坡道口来回磨。
   以前「马厩绕上伐木场」卡死就是这个原因。
   两端沿轴线贴到地形里侧及崖外。台地和矿坑的平地端再按高差延伸。 */
var RAMP_IN_K = 0.72, RAMP_OUT_K = 1.22;
const MAX_LAND_RAMP_GRADE = 0.70;

function rampBlobOf(x, y, h) {
  let best = null, bd = 1e9;
  for (const t of TERRAIN) {
    if (t.h !== h) continue;
    const d = Math.hypot(x - t.cx, y - t.cy);
    if (d < bd) { bd = d; best = t; }
  }
  return best;
}

/* 从 (x0,y0) 沿 (ux,uy) 一直走，直到 terrainK 进到 wantBelow 那一侧 */
function walkUntilK(blob, x0, y0, ux, uy, k, wantBelow) {
  for (let s = 0; s <= 340; s += 1) {
    const x = x0 + ux * s, y = y0 + uy * s;
    const kv = terrainK(x, y, blob);
    if (wantBelow ? kv <= k : kv >= k) return { x: x, y: y };
  }
  return null;
}

function snapRamps() {
  for (const r of RAMPS) {
    // 哪一头是台地/坑那头（z≠0）
    const aTop = r.z1 !== 0;
    const ax = aTop ? r.x1 : r.x2, ay = aTop ? r.y1 : r.y2, az = aTop ? r.z1 : r.z2;
    const bx = aTop ? r.x2 : r.x1, by = aTop ? r.y2 : r.y1;

    const blob = rampBlobOf(ax, ay, az);
    if (!blob) continue;
    r.region = blob.id;

    let ux = ax - bx, uy = ay - by;
    const L = Math.hypot(ux, uy);
    if (L < 1) continue;
    ux /= L; uy /= L;

    const inner = walkUntilK(blob, ax, ay, ux, uy, RAMP_IN_K, true);
    let outer = walkUntilK(blob, ax, ay, -ux, -uy, r.bridge ? 1.32 : RAMP_OUT_K, false);
    if (r.bridge) {
      /* 引桥外端必须正好接到桥面外端，中间不能留缝。
         8px 高度栅格把整段桥面判成坡道，可精确判定一脱离坡道，
         waterNav 的桥轴投影就会把人往回送 —— 在引桥口来回折返出不来。 */
      let nearB = null, nearD = 1e9;
      for (const b of BRIDGES) {
        const d1 = Math.hypot(b.x1 - ax, b.y1 - ay), d2 = Math.hypot(b.x2 - ax, b.y2 - ay);
        if (Math.min(d1, d2) < nearD) { nearD = Math.min(d1, d2); nearB = { b: b, end1: d1 < d2 }; }
      }
      if (nearB) outer = nearB.end1
        ? { x: nearB.b.x2, y: nearB.b.y2 }
        : { x: nearB.b.x1, y: nearB.b.y1 };
    } else if (!r.bay && inner && outer) {
      const rise = Math.abs(blob.elevation - BASIN_FLOOR);
      const minLength = Math.ceil(rise / MAX_LAND_RAMP_GRADE);
      if (Math.hypot(outer.x - inner.x, outer.y - inner.y) < minLength) {
        outer = { x: inner.x - ux * minLength, y: inner.y - uy * minLength };
      }
    }

    if (inner) { if (aTop) { r.x1 = inner.x; r.y1 = inner.y; } else { r.x2 = inner.x; r.y2 = inner.y; } }
    if (outer) { if (aTop) { r.x2 = outer.x; r.y2 = outer.y; } else { r.x1 = outer.x; r.y1 = outer.y; } }
  }
}
snapRamps();


// Wall and support dimensions are shared by the scene and ground movement.
var ARATHI_BUILDINGS = {
  mill: { x: -105, z: 26, parts: [
    ['timber', 66, 26, 4, 0, 15, -17],
    ...[-32, 0, 32].map(x => ['darkWood', 5, 32, 6, x, 17, 17]),
    ...[-32, 32].map(x => ['timber', 5, 30, 29, x, 16, -5]),
  ] },
  bs: { x: -99, z: -73, parts: [
    ['stone', 62, 25, 34, 0, 12.5, -4],
    ...[-22, 6].map(x => ['darkWood', 4, 18, 4, x, 9, 28]),
    ['stone', 19, 12, 10, -8, 6, 17],
  ] },
  farm: { x: 110, z: 24, parts: [['clay', 69, 28, 41, 0, 14, 0]] },
  st: { x: -110, z: -24, parts: [
    ['timber', 70, 26, 4, 0, 13, -18],
    ...[-33, -11, 11, 33].flatMap(x => [
      ['darkWood', 4, 27, 5, x, 13.5, 18], ['timber', 3, 10, 34, x, 5, 0],
    ]),
  ] },
  mine: { x: 100, z: -26, yaw: -0.62, parts: [
    ['facade', 48, 35, 2, 0, 0, 7],
    ...[-1, 1].map(side => ['wood', 6, 34, 7, side * 23, 17, 11, side * 0.12]),
  ] },
  p: { x: -68, z: -16, yaw: 0.9, parts: [
    ...[-28, 28].map(x => ['stone', 21, 37, 25, x, 10, 0]),
  ] },
  e: { x: 68, z: 16, yaw: Math.PI + 0.9, parts: [
    ...[-29, 29].flatMap(x => [-14, 14].map(z => ['post', 10, 44, 10, x, 13, z])),
  ] },
};

const ARATHI_START_GATES = Object.fromEntries(Object.entries(BASES).map(([side, base]) => {
  const direction = side === 'p' ? 1 : -1;
  return [side, {
    x: base.x + direction * 45, y: base.y + direction * 38,
    yaw: Math.PI / 4 + (side === 'e' ? Math.PI : 0),
    halfWidth: 32, postWidth: 5, height: 24, leafDepth: 3, leafHeight: 18,
  }];
}));

function buildingWalls(site, building) {
  const cos = Math.cos(building.yaw || 0), sin = Math.sin(building.yaw || 0);
  return building.parts.map(([, w, h, d, x, , z, tilt]) => {
    const halfX = w / 2 + (tilt ? Math.abs(Math.sin(tilt)) * h / 2 : 0) + 1;
    const halfY = d / 2 + 1;
    const centerX = site.x + building.x + cos * x + sin * z;
    const centerY = site.y + building.z - sin * x + cos * z;
    const extentX = Math.abs(cos) * halfX + Math.abs(sin) * halfY;
    const extentY = Math.abs(sin) * halfX + Math.abs(cos) * halfY;
    return { centerX, centerY, cos, sin, halfX, halfY, extentX, extentY };
  });
}

const fixedArathiWalls = Object.entries(ARATHI_BUILDINGS).flatMap(([id, building]) =>
  buildingWalls(BASES[id] || NODES.find(node => node.id === id), building));
const gateWalls = closed => Object.values(ARATHI_START_GATES).flatMap(gate => {
  const { halfWidth, postWidth, height, leafDepth, leafHeight, yaw } = gate;
  return buildingWalls(gate, {
    x: 0, z: 0, yaw,
    parts: [-halfWidth, halfWidth].flatMap(offset => [
      ['post', postWidth, height, postWidth, offset, height / 2, 0],
      closed ? ['leaf', halfWidth, leafHeight, leafDepth, offset / 2, leafHeight / 2, 0]
        : ['leaf', leafDepth, leafHeight, halfWidth, offset, leafHeight / 2, halfWidth / 2],
    ]),
  });
});
var ARATHI_WALLS = [
  ...fixedArathiWalls,
  ...gateWalls(false),
];
const ARATHI_PREP_WALLS = [...fixedArathiWalls, ...gateWalls(true)];

function arathiWallHit(x, y, tx, ty, wall) {
  const { centerX, centerY, cos, sin, halfX, halfY, extentX, extentY } = wall;
  if (Math.max(x, tx) < centerX - extentX || Math.min(x, tx) > centerX + extentX
      || Math.max(y, ty) < centerY - extentY || Math.min(y, ty) > centerY + extentY) return null;
  const ax = (x - centerX) * cos - (y - centerY) * sin;
  const ay = (x - centerX) * sin + (y - centerY) * cos;
  const dx = (tx - x) * cos - (ty - y) * sin;
  const dy = (tx - x) * sin + (ty - y) * cos;
  if ((!dx && Math.abs(ax) > halfX) || (!dy && Math.abs(ay) > halfY)) return null;
  const entryX = dx ? ((dx > 0 ? -halfX : halfX) - ax) / dx : 0;
  const entryY = dy ? ((dy > 0 ? -halfY : halfY) - ay) / dy : 0;
  const exitX = dx ? ((dx > 0 ? halfX : -halfX) - ax) / dx : 1;
  const exitY = dy ? ((dy > 0 ? halfY : -halfY) - ay) / dy : 1;
  const entry = Math.max(0, entryX, entryY);
  return entry <= Math.min(1, exitX, exitY) ? entry : null;
}

function arathiWallOnSegment(x, y, tx, ty) {
  return ARATHI_WALLS.some(wall => arathiWallHit(x, y, tx, ty, wall) !== null);
}

/* 墓地落点沿用 spawn 的 12 单位起始半径，额外散开最多 8 单位。 */
var ARATHI_GRAVEYARDS = {
  mill: { x: lumberSite.x - 30, y: lumberSite.y + 90, spread: 8, sourceId: 897 },
  mine: { x: mineSite.x + 30, y: mineSite.y - 74, spread: 8, sourceId: 896 },
  bs:   { x: smithSite.x + 85, y: smithSite.y - 65, spread: 8, sourceId: 894 },
  farm: { x: farmSite.x + 30, y: farmSite.y + 88, spread: 8, sourceId: 893 },
  st:   { x: stableSite.x - 30, y: stableSite.y - 88, spread: 8, sourceId: 895 },
  p:    { x: BASES.p.x + 15, y: BASES.p.y + 80, spread: 8, sourceId: 898 },
  e:    { x: BASES.e.x - 15, y: BASES.e.y - 80, spread: 8, sourceId: 899 },
};

const ARATHI_SUPPLY_POINTS = {
  mill: { x: 410, y: 788 },
  mine: { x: 1073, y: 337 },
  bs:   { x: 799, y: 532 },
  farm: { x: 1043, y: 788 },
  st:   { x: 477, y: 352 },
};

// 东岸绕行路的两端接南北岸，西岸使用对应的镜像路。
const eastBankTrail = [[760, 207], [917, 218], [976, 361], [1087, 485],
  [1152, 622], [1097, 755], [981, 867], [760, 933]];

/* 道路供渲染使用。坡段采用校准后的端点，保持地面小径与可走的坡口连接。 */
var ROADS = (function () {
  const northBridge = BRIDGES[0], northSlope = RAMPS[6], eastSlope = RAMPS[7];
  const millEntrance = [northSlope.x2, northSlope.y2];
  const millExit = [eastSlope.x2, eastSlope.y2];
  const bridgeEntrance = [northBridge.x1, northBridge.y1];
  const stableYard = [stableSite.x, stableSite.y];
  const paths = [
    [[BASES.p.x, BASES.p.y], [268, 162], [323, 206], [386, 260], stableYard],
    [stableYard, [520, 287], [594, 268], [663, 256], [720, 251], bridgeEntrance],
    [stableYard, [398, 406], [356, 493], [332, 555], millEntrance],
    [[BASES.p.x, BASES.p.y], [212, 246], [246, 370], [283, 481], [332, 555]],
    [millEntrance, [northSlope.x1, northSlope.y1], [351, 799], [lumberSite.x, lumberSite.y],
      [eastSlope.x1, eastSlope.y1], millExit],
    [millExit, [600, 893], [680, 901], [BRIDGES[1].x2, BRIDGES[1].y2]],
    [[WATER.cx, RAMPS[0].y1], [WATER.cx - 12, 511], [WATER.cx, WATER.cy]],
    eastBankTrail,
  ];
  return paths.flatMap(path => path.slice(1).flatMap(([x2, y2], i) => {
    const [x1, y1] = path[i];
    return [[x1, y1, x2, y2], [FIELD.w - x1, FIELD.h - y1, FIELD.w - x2, FIELD.h - y2]];
  }));
})();

/* 把首尾相接的路段串成整条路再画：
   一段段单独描边，接头处会各留一个圆头，看着像地上散着一堆木板。 */
var ROAD_PATHS = (function () {
  const key = (x, y) => Math.round(x) + ',' + Math.round(y);
  const segs = ROADS.map(r => ({ a: [r[0], r[1]], b: [r[2], r[3]], used: false }));
  const paths = [];
  for (let i = 0; i < segs.length; i++) {
    if (segs[i].used) continue;
    segs[i].used = true;
    const pts = [segs[i].a, segs[i].b];
    let grew = true;
    while (grew) {
      grew = false;
      for (const s2 of segs) {
        if (s2.used) continue;
        const tail = pts[pts.length - 1], head = pts[0];
        if (key(s2.a[0], s2.a[1]) === key(tail[0], tail[1])) { pts.push(s2.b); s2.used = true; grew = true; }
        else if (key(s2.b[0], s2.b[1]) === key(tail[0], tail[1])) { pts.push(s2.a); s2.used = true; grew = true; }
        else if (key(s2.a[0], s2.a[1]) === key(head[0], head[1])) { pts.unshift(s2.b); s2.used = true; grew = true; }
        else if (key(s2.b[0], s2.b[1]) === key(head[0], head[1])) { pts.unshift(s2.a); s2.used = true; grew = true; }
      }
    }
    paths.push(pts);
  }
  return paths;
})();

/* ==========================================================
   水域几何
   ========================================================== */



function waterOutline(angle) {
  const inlet = Math.cos(angle - 0.67);
  return wobble(angle, 0.7, 0.52) + 0.075 * Math.cos(2 * angle - 0.60) + 0.18 * inlet ** 10;
}

/* 归一化半径：1 对应外岸，岛由 islandK 单独判定。 */
function waterK(x, y) {
  const dx = (x - WATER.cx) / WATER.oa;
  const dy = (y - WATER.cy) / WATER.ob;
  return Math.hypot(dx, dy) / waterOutline(Math.atan2(dy, dx));
}

function waterShorePoint(x, y) {
  const k = waterK(x, y);
  const scale = k > 0 ? 1.08 / k : 1;
  return { x: WATER.cx + (x - WATER.cx) * scale, y: WATER.cy + (y - WATER.cy) * scale };
}
function islandK(x, y) {
  const dx = (x - WATER.cx) / WATER.ia;
  const dy = (y - WATER.cy) / WATER.ib;
  return Math.hypot(dx, dy) / wobble(Math.atan2(dy, dx), 2.9, 0.42);
}
function inIsland(x, y) { return islandK(x, y) <= 1; }

/* 这里是沙滩吗：在岛上、但不在铁匠铺那块台地上。
   只有这一圈能从水面直接走上来，岛的其余几面都是直接立在水里的崖。 */
function beachAt(x, y) {
  if (!inIsland(x, y)) return false;
  return terrainK(x, y, TERRAIN_BS) > 1;
}

/* 岛的东西两个缺口。沿 ±x 轴从岛心往外扫：
   先扫到崖线（台地边界），再扫到岛岸，中间那段就是沙滩。
   算出来的点给寻路用 —— 水里上岛就往这儿游，别一头撞在崖壁上。 */
var TERRAIN_BS = TERRAIN.filter(t => t.id === 'bs')[0];

var BAYS = (function () {
  const bs = TERRAIN_BS;
  const out = [];
  for (const dir of [1, -1]) {
    let cliffS = 0, shoreS = 0;
    for (let s = 40; s < WATER.ia + 60; s += 1) {
      const x = WATER.cx + dir * s, y = WATER.cy;
      if (!cliffS && terrainK(x, y, bs) > 1) cliffS = s;
      if (cliffS && islandK(x, y) > 1) { shoreS = s; break; }
    }
    out.push({
      ang: dir > 0 ? 0 : Math.PI,
      dir: dir,
      cliffS: cliffS, shoreS: shoreS,
      // 沙滩正中的落脚点：从水面走上来的第一块干地
      x: WATER.cx + dir * (cliffS + (shoreS - cliffS) * 0.55),
      y: WATER.cy,
    });
  }
  return out;
})();

function onBridgeAt(x, y) {
  for (const b of BRIDGES) {
    if (segDistTo(x, y, b.x1, b.y1, b.x2, b.y2) <= BRIDGE_HALF) return b;
  }
  return null;
}

/* 桥头铺一小块干地（当成木栈台画）。
   水位是 wobble 抖出来的，桥头常常正好压在一个浅湾边上：从侧面过来差一步就下水，
   绕桥的整条路线会被判成「还得蹚水」然后作废，人只好硬游过去。
   有了这块栈台，四座桥头都是干的，绕桥的判定才站得住。 */
var BRIDGE_PAD = 44;
function onBridgePad(x, y) {
  for (const b of BRIDGES) {
    if (Math.hypot(x - b.x1, y - b.y1) <= BRIDGE_PAD) return true;
    if (Math.hypot(x - b.x2, y - b.y2) <= BRIDGE_PAD) return true;
  }
  return false;
}

/* 这里是不是水面（桥面和岛不算） */
function inRiver(x, y) {
  if (Math.abs(x - WATER.cx) >= WATER.oa * WATER_OUTER_LIMIT
      || Math.abs(y - WATER.cy) >= WATER.ob * WATER_OUTER_LIMIT) return false;
  if (waterK(x, y) >= 1) return false;
  if (inIsland(x, y)) return false;
  if (onBridgePad(x, y)) return false;
  return !onBridgeAt(x, y);
}

const DEEP_WATER_DEPTH = 9;
function riverDepth(x, y) {
  const outerBank = smoothElevation((1 - waterK(x, y)) / 0.20);
  const islandBank = smoothElevation((islandK(x, y) - 1) / 0.20);
  return 1.5 + 15 * Math.min(outerBank, islandBank);
}

function deepWaterAt(x, y) {
  return inRiver(x, y) && riverDepth(x, y) >= DEEP_WATER_DEPTH;
}

/* 这条直线会不会蹚水 */
function segCrossRiver(x1, y1, x2, y2) {  if (inIsland(x1, y1) && inIsland(x2, y2)) return false;
  const d = Math.hypot(x2 - x1, y2 - y1);
  if (d < 1) return inRiver(x1, y1);
  const n = Math.max(3, Math.ceil(d / 22));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (inRiver(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return true;
  }
  return false;
}

/* 这条直线会不会横穿湖心岛。
   湖水可以蹚，岛不能硬穿：岛上大半是铁匠铺那块高台，从水里游上来的人
   会卡在台地脚下那圈窄岸上，上不去也出不来，然后整局都站在那儿。
   所以只要航线横穿岛，就老老实实绕桥。 */
function segCrossIsland(x1, y1, x2, y2) {
  if (inIsland(x1, y1) || inIsland(x2, y2)) return false;
  const d = Math.hypot(x2 - x1, y2 - y1);
  if (d < 1) return false;
  const n = Math.max(4, Math.ceil(d / 16));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (inIsland(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)) return true;
  }
  return false;
}

// 敌占湖心时沿外岸走，绕行线连桥头的可通行区域也要避开。
function segCrossLakeOrBridge(x1, y1, x2, y2) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / HG_CELL));
  for (let i = 0; i <= steps; i++) {
    const x = x1 + (x2 - x1) * i / steps, y = y1 + (y2 - y1) * i / steps;
    if (waterK(x, y) < 1 || onBridgeAt(x, y)) return true;
  }
  return false;
}

/* 从 (ux,uy) 去 (tx,ty)，走哪座桥：返回进桥点、出桥点、总绕行距离
   两座桥都搭在湖心岛上，跨到对岸要连着走两座，所以单桥走不通时要试「两桥串联」 */
function bridgeRoute(ux, uy, tx, ty) {
  let best = null;
  const legs = [];
  for (const b of BRIDGES) {
    const ramp = RAMPS.find(r => r.bridge && (r.y1 < WATER.cy) === (b.y1 < WATER.cy));
    const cost = Math.hypot(b.x2 - b.x1, b.y2 - b.y1) * ramp.cost1To2;
    legs.push({ ax: b.x1, ay: b.y1, bx: b.x2, by: b.y2, cost });
    legs.push({ ax: b.x2, ay: b.y2, bx: b.x1, by: b.y1, cost });
  }

  // 单桥
  for (const e of legs) {
    if (segCrossRiver(ux, uy, e.ax, e.ay)) continue;   // 走到桥头还得下水，这条不通
    if (segCrossRiver(e.bx, e.by, tx, ty)) continue;   // 出桥后还得下水，这条不通
    const cost = Math.hypot(ux - e.ax, uy - e.ay) + e.cost + Math.hypot(e.bx - tx, e.by - ty);
    if (!best || cost < best.cost) best = { cost: cost, ax: e.ax, ay: e.ay, bx: e.bx, by: e.by };
  }
  if (best) return best;

  // 两桥：中间踩着湖心岛过去，岛不是水面，不算蹚水
  for (const e1 of legs) {
    if (segCrossRiver(ux, uy, e1.ax, e1.ay)) continue;
    if (!inIsland(e1.bx, e1.by)) continue;
    for (const e2 of legs) {
      if (e1 === e2) continue;
      if (e1.bx === e2.bx && e1.by === e2.by) continue;          // 原路退回没意义
      if (!inIsland(e2.ax, e2.ay)) continue;
      if (segCrossRiver(e1.bx, e1.by, e2.ax, e2.ay)) continue;    // 岛上走不过去
      if (segCrossRiver(e2.bx, e2.by, tx, ty)) continue;
      const cost = Math.hypot(ux - e1.ax, uy - e1.ay)
        + Math.hypot(e1.bx - e2.ax, e1.by - e2.ay)
        + Math.hypot(e2.bx - tx, e2.by - ty) + e1.cost + e2.cost;
      if (!best || cost < best.cost) best = { cost: cost, ax: e1.ax, ay: e1.ay, bx: e2.bx, by: e2.by };
    }
  }
  return best;
}

/* ==========================================================
   高度：0 平地，-1 矿坑，1 台地，'r' 坡道
   ========================================================== */

function terrainRimScale(angle, region) {
  if (region.bays) return 1 - BAY_DEEP * bayDip(angle);
  if (!region.shoulder) return 1;

  // 朝外山坡拉长，保持两个坡口及盆地侧的崖沿。
  const facing = Math.cos(angle - region.shoulder.angle);
  return 1 + region.shoulder.reach * smoothElevation((facing - 0.60) / 0.40);
}

function terrainK(x, y, t) {
  const dx = (x - t.cx) / t.ra;
  const dy = (y - t.cy) / t.rb;
  const ang = Math.atan2(dy, dx);
  return Math.hypot(dx, dy) / (wobble(ang, t.seed, t.amp) * terrainRimScale(ang, t));
}

/* 站在哪块特殊地形上；不在任何一块上就是平地 0 */
function terrainAt(x, y) {
  for (let i = 0; i < TERRAIN.length; i++) {
    if (terrainK(x, y, TERRAIN[i]) <= 1) return TERRAIN[i].h;
  }
  return 0;
}

/* 站在哪一块特殊地形上（返回 id，平地返回 null）。
   两块高地高度都是 1，但隔着湖，不能当成同一层来走。 */
function blobIdAt(x, y) {
  for (let i = 0; i < TERRAIN.length; i++) {
    if (terrainK(x, y, TERRAIN[i]) <= 1) return TERRAIN[i].id;
  }
  return null;
}

/* 坡道判定用「长方形」而不是「圆头线段」：
   圆头会在两端各多顶出一个半径 30 的圆，把旁边的台地、桥面也吞进去，
   结果旗子底下被判成坡道、开旗开不了。 */
function onRampAt(x, y, endClearance = 0) {
  for (const r of RAMPS) {
    const dx = r.x2 - r.x1, dy = r.y2 - r.y1;
    const L2 = dx * dx + dy * dy;
    if (L2 < 1) continue;
    const t = ((x - r.x1) * dx + (y - r.y1) * dy) / L2;
    const extension = 0.015 + endClearance / (r.length || Math.sqrt(L2));
    if (t < -extension || t > 1 + extension) continue;
    const px = r.x1 + dx * t, py = r.y1 + dy * t;
    if (Math.hypot(x - px, y - py) <= r.half) return r;
  }
  return null;
}

/* 每帧要算上百次，实时求椭圆太贵，先铺一张 8px 的高度栅格，运行时直接查表 */
var HG_CELL = 8;
var HG_GRID = null;

function heightAtRaw(x, y) {
  if (onRampAt(x, y)) return 'r';
  return terrainAt(x, y);
}

function buildHeightGrid() {
  const w = Math.ceil(FIELD.w / HG_CELL);
  const h = Math.ceil(FIELD.h / HG_CELL);
  const arr = new Int8Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) * HG_CELL, y = (j + 0.5) * HG_CELL;
      arr[j * w + i] = onRampAt(x, y) ? 9 : terrainAt(x, y);
    }
  }
  HG_GRID = { w: w, h: h, arr: arr };
}

function heightAt(x, y) {
  const g = HG_GRID;
  if (!g) return heightAtRaw(x, y);
  let i = (x / HG_CELL) | 0, j = (y / HG_CELL) | 0;
  if (i < 0) i = 0; else if (i >= g.w) i = g.w - 1;
  if (j < 0) j = 0; else if (j >= g.h) j = g.h - 1;
  const v = g.arr[j * g.w + i];
  return v === 9 ? 'r' : v;
}

function rampAtHeightCell(x, y) {
  return onRampAt(x, y) || onRampAt((Math.floor(x / HG_CELL) + 0.5) * HG_CELL,
    (Math.floor(y / HG_CELL) + 0.5) * HG_CELL);
}

buildHeightGrid();

/* 连续高度和逻辑层共享地形轮廓。网格的对角线与 Three.js PlaneGeometry 一致。 */
var WATER_LEVEL = LAKE_BANK_HEIGHT - layoutHeight(3);
var BRIDGE_DECK = 4;
const BRIDGE_DECK_TRANSITION = 64;

/* 盆地边缘的山脊向内过渡成可通行的低坡，与湖岸、据点和桥头留出距离。 */
function basinRimHeight(x, y) {
  const nearNorth = y <= FIELD.h / 2;
  const u = nearNorth ? x : FIELD.w - x, v = nearNorth ? y : FIELD.h - y;
  const edge = Math.min(x, FIELD.w - x);
  const slopeWidth = 123 + 30 * Math.sin(u * 0.005 + 0.25) + 19 * Math.cos(u * 0.019);
  const crest = 83 + 30 * Math.sin(u * 0.010 + 0.7) + 17 * Math.cos(u * 0.033 - v * 0.028);
  const gap = 0.56 + 0.44 * smoothElevation(Math.abs(u - BASES.p.x) / 140);
  const ridge = smoothElevation(1 - v / slopeWidth) * crest * gap;
  const side = smoothElevation(1 - edge / 77) * (27 + 18 * Math.cos(v * 0.018 + u * 0.004));
  return Math.max(ridge, side);
}

function landElevation(x, y) {
  // 湖岸和南北桥头随湖面下沉，往伐木场和矿洞方向平滑接回盆地地面。
  const shoreBlend = 1 - smoothElevation((waterK(x, y) - 1.06) / 0.17);
  const bridgeBlend = (1 - smoothElevation((Math.abs(x - WATER.cx) - 48) / 96))
    * (1 - smoothElevation((Math.abs(y - WATER.cy) - 320) / 72));
  const rim = BASIN_FLOOR + basinRimHeight(x, y)
    + (LAKE_BANK_HEIGHT - BASIN_FLOOR) * Math.max(shoreBlend, bridgeBlend);
  for (const region of TERRAIN) {
    const k = terrainK(x, y, region);
    if (k >= 1) continue;

    const lip = smoothElevation((1 - k) / 0.10);
    // 由伐木场旗圈后方开始抬升，台肩接入外围山脊。
    const rise = region.shoulder ? smoothElevation((y - region.cy - 52) / 246)
      * smoothElevation((region.cx + 92 - x) / 170) * region.shoulder.rise : 0;
    return rim + (region.elevation + rise - rim) * lip;
  }
  let relief = rim;
  for (const [id, site] of lowlandSites) {
    const distance = Math.hypot(x - site.x, y - site.y);
    if (distance >= 150) continue;
    const blend = smoothElevation((150 - distance) / 80);
    const target = layoutHeight(ARATHI_REFERENCE_HEIGHTS[id]);
    if (target < BASIN_FLOOR) relief += (target - relief) * blend;
    else relief = Math.max(relief, BASIN_FLOOR + (target - BASIN_FLOOR) * blend);
  }
  return relief;
}

function rampElevation(r, t) {
  return r.elevation1 + (r.elevation2 - r.elevation1) * t;
}

const lowlandSites = [['farm', farmSite], ['st', stableSite], ['p', BASES.p], ['e', BASES.e]];

function buildElevationGrid() {
  for (const r of RAMPS) {
    r.elevation1 = landElevation(r.x1, r.y1);
    r.elevation2 = landElevation(r.x2, r.y2);
    r.length = Math.hypot(r.x2 - r.x1, r.y2 - r.y1);
    if (r.bridge || r.bay) {
      r.cost1To2 = r.cost2To1 = 1 / rampSpeedForGrade((r.elevation2 - r.elevation1) / r.length);
    } else if (r.z1 === -1) {
      r.cost1To2 = r.cost2To1 = 1.2;
    } else {
      r.cost1To2 = 0.8;
      r.cost2To1 = 1.4;
    }
  }

  const cols = Math.ceil(FIELD.w / HG_CELL), rows = Math.ceil(FIELD.h / HG_CELL);
  const dx = FIELD.w / cols, dy = FIELD.h / rows;
  const values = new Float32Array((cols + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const x = i * dx, y = j * dy;
      let elevation = landElevation(x, y);
      const r = onRampAt(x, y);
      if (r) {
        const rx = r.x2 - r.x1, ry = r.y2 - r.y1;
        const t = Math.max(0, Math.min(1, ((x - r.x1) * rx + (y - r.y1) * ry) / (r.length * r.length)));
        const offset = Math.abs((x - r.x1) * ry - (y - r.y1) * rx) / r.length;
        const blend = smoothElevation((r.half - offset) / 9);
        elevation += (rampElevation(r, t) - elevation) * blend;
      }
      if (inRiver(x, y)) {
        elevation = WATER_LEVEL - riverDepth(x, y);
      } else if (!inIsland(x, y) && !onBridgePad(x, y) && !onBridgeAt(x, y)) {
        const shore = waterK(x, y);
        if (shore >= 1 && shore < 1.1) {
          elevation = WATER_LEVEL + (elevation - WATER_LEVEL) * smoothElevation((shore - 1) / 0.1);
        }
      }
      values[j * (cols + 1) + i] = elevation;
    }
  }
  return { cols, rows, dx, dy, values };
}

var ELEVATION_GRID = buildElevationGrid();

function terrainElevationAt(x, y) {
  const { cols, rows, dx, dy, values } = ELEVATION_GRID;
  const gx = Math.max(0, Math.min(cols, x / dx)), gy = Math.max(0, Math.min(rows, y / dy));
  const i = Math.min(cols - 1, gx | 0), j = Math.min(rows - 1, gy | 0);
  const fx = gx - i, fy = gy - j;
  const index = j * (cols + 1) + i;
  const a = values[index], b = values[index + 1];
  const c = values[index + cols + 1], d = values[index + cols + 2];
  if (fx + fy <= 1) return a + (b - a) * fx + (c - a) * fy;
  return d + (c - d) * (1 - fx) + (b - d) * (1 - fy);
}

function bridgeDeckAt(b, t) {
  const dx = b.x2 - b.x1, dy = b.y2 - b.y1;
  const endDistance = Math.min(t, 1 - t) * Math.hypot(dx, dy);
  // 木板两端逐步嵌入引桥，让桥板顶面和两端地面齐平。
  const rise = BRIDGE_DECK * smoothElevation(endDistance / BRIDGE_DECK_TRANSITION);
  return terrainElevationAt(b.x1 + dx * t, b.y1 + dy * t) + rise;
}

function surfaceElevationAt(x, y) {
  // 两座主桥都沿南北轴，桥板只占桥段内的矩形；桥头的干岸仍取地面高度。
  if (Math.abs(x - WATER.cx) <= BRIDGE_HALF) {
    for (const b of BRIDGES) {
      const t = (y - b.y1) / (b.y2 - b.y1);
      if (t >= 0 && t <= 1) return Math.max(terrainElevationAt(x, y), bridgeDeckAt(b, t));
    }
  }
  const elevation = terrainElevationAt(x, y);
  return elevation < WATER_LEVEL && inRiver(x, y) ? WATER_LEVEL : elevation;
}

var ARATHI_STEEP_TRIANGLES = (() => {
  const { cols, rows, dx, dy, values } = ELEVATION_GRID;
  const steep = new Uint8Array(cols * rows);
  const exceedsGrade = (sx, sy) => (sx / dx) ** 2 + (sy / dy) ** 2 > 0.75 ** 2;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const index = row * (cols + 1) + col;
      const a = values[index], b = values[index + 1];
      const c = values[index + cols + 1], d = values[index + cols + 2];
      steep[row * cols + col] = Number(exceedsGrade(b - a, c - a))
        | (Number(exceedsGrade(d - c, d - b)) << 1);
    }
  }
  return steep;
})();

function arathiSteepGround(x, y) {
  const { cols, rows, dx, dy } = ELEVATION_GRID;
  const gx = Math.max(0, Math.min(cols, x / dx)), gy = Math.max(0, Math.min(rows, y / dy));
  const col = Math.min(cols - 1, gx | 0), row = Math.min(rows - 1, gy | 0);
  const triangle = gx - col + gy - row <= 1 ? 1 : 2;
  if (!(ARATHI_STEEP_TRIANGLES[row * cols + col] & triangle)) return false;
  // 路线和碰撞都认同一格坡道，格缘上的短步才不会反复被判成陡坡。
  if (heightAt(x, y) === 'r' || onRampAt(x, y, HG_CELL) || onBridgeAt(x, y) || onBridgePad(x, y) || inRiver(x, y)) return false;
  // The shoreline is a connection to the swim surface. Its submerged bank is
  // steeper in the height grid than the height the character actually walks.
  return !(terrainElevationAt(x, y) < WATER_LEVEL + 3 && heightAt(x, y) === 0
    && waterK(x, y) < 1.06);
}

function arathiGroundBlock(x, y, tx, ty, layer, nextLayer) {
  if (deepWaterAt(tx, ty)) return 'deep-water';
  if (layer !== 'r' && nextLayer !== 'r' && layer !== nextLayer) {
    return nextLayer < layer ? 'drop' : 'cliff';
  }
  /* 岛的沙滩只在东西两个缺口附近能进（beachAt 的注释就是设计意图）。
     其余岸段是死口袋 —— 三面崖、一面向水，上来就出不去：
     恶魔猎手滑翔落水走上岛缘死角、全方向崖壁、整局卡死（真实战报）。
     不管从水里还是从外侧干地进来，缺口外一律算崖壁。 */
  if (layer !== 'r' && nextLayer !== 'r'
      && !beachAt(x, y) && beachAt(tx, ty)) {
    let nearBay = false;
    for (const b of BAYS)
      if (Math.hypot(tx - b.x, ty - b.y) < 70) { nearBay = true; break; }
    if (!nearBay) return 'cliff';
  }
  if (layer !== 'r' && nextLayer !== 'r' && nextLayer === 1 && inIsland(tx, ty)
      && terrainK(x, y, TERRAIN_BS) > 1 && terrainK(tx, ty, TERRAIN_BS) <= 1) return 'cliff';
  return arathiSteepGround(tx, ty) ? 'slope' : null;
}

function traceArathiGround(x, y, tx, ty, gatesClosed = false) {
  const dx = tx - x, dy = ty - y, length = Math.hypot(dx, dy);
  if (length === 0) return { x, y, block: null };
  let wallT = Infinity;
  for (const wall of gatesClosed ? ARATHI_PREP_WALLS : ARATHI_WALLS) {
    const entry = arathiWallHit(x, y, tx, ty, wall);
    if (entry !== null) wallT = Math.min(wallT, entry);
  }
  const steps = Math.ceil(length / (HG_CELL / 2));
  const wallStop = Math.max(0, wallT - 0.02 / length);
  let px = x, py = y, layer = heightAt(x, y);
  for (let i = 1; i <= steps; i++) {
    const limit = Math.min(i / steps, wallStop);
    const nx = x + dx * limit, ny = y + dy * limit;
    const nextLayer = heightAt(nx, ny);
    const block = arathiGroundBlock(px, py, nx, ny, layer, nextLayer);
    if (block) return { x: px, y: py, block, downhill: block === 'drop'
      || block === 'slope' && surfaceElevationAt(nx, ny) < surfaceElevationAt(px, py) };
    if (limit === wallStop) return { x: nx, y: ny, block: 'wall' };
    px = nx; py = ny; layer = nextLayer;
  }
  return { x: tx, y: ty, block: null };
}

function arathiCanStand(x, y) {
  return !deepWaterAt(x, y) && !arathiSteepGround(x, y) && !arathiWallOnSegment(x, y, x, y);
}

function arathiDropLanding(x, y, tx, ty) {
  const layer = heightAt(x, y);
  if (layer === 'r' || layer <= -1) return null;
  const dx = tx - x, dy = ty - y;
  const steps = Math.ceil(Math.hypot(dx, dy) / (HG_CELL / 2));
  let lower = null;
  for (let i = 1; i <= steps; i++) {
    const nx = x + dx * i / steps, ny = y + dy * i / steps;
    if (deepWaterAt(nx, ny)) return null;
    const next = heightAt(nx, ny);
    if (next === 'r' || next > layer || (lower !== null && next !== lower)) return null;
    if (next === layer) continue;
    lower = next;
    if (!arathiCanStand(nx, ny)) continue;
    if (arathiWallOnSegment(x, y, nx, ny)) return null;
    const landing = traceArathiGround(nx, ny, tx, ty);
    /* 不许跳进岛的沙滩死口袋：最终落点在岛上干沙滩、又不在缺口附近时，
       这条跳水路线直接作废（上了岸就再也出不来）。
       注意只看最终落点 —— 跳崖落水本来就要先掠过岸边沙滩像素。 */
    if (inIsland(landing.x, landing.y) && !inRiver(landing.x, landing.y)
        && beachAt(landing.x, landing.y)) {
      let nearBay = false;
      for (const b of BAYS)
        if (Math.hypot(landing.x - b.x, landing.y - b.y) < 70) { nearBay = true; break; }
      if (!nearBay) return null;
    }
    return { x: landing.x, y: landing.y };
  }
  return null;
}

function hasTerrainSight(x, y, elevation, tx, ty, targetElevation) {
  const dx = tx - x, dy = ty - y;
  const steps = Math.ceil(Math.hypot(dx, dy) / HG_CELL);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const ray = elevation + (targetElevation - elevation) * t;
    if (surfaceElevationAt(x + dx * t, y + dy * t) > ray) return false;
  }
  return true;
}

/* 连通 z=a 与 z=b 两层的坡道 */
function rampBetween(a, b) {
  for (const r of RAMPS) {
    if ((r.z1 === a && r.z2 === b) || (r.z1 === b && r.z2 === a)) return r;
  }
  return null;
}

/* 坡道位于高度 z 的那一头 */
function rampEnd(r, z) {
  return r.z1 === z ? { x: r.x1, y: r.y1 } : { x: r.x2, y: r.y2 };
}

// 场景和地形网格共用原始布局。玩法通过这个接口读写世界坐标。
const ArathiMap = (() => {
  const toWorld = value => value * ARATHI_SCALE;
  const toLayout = value => value / ARATHI_SCALE;
  const worldPoint = point => ({ ...point, x: toWorld(point.x), y: toWorld(point.y) });
  const worldSite = site => ({ ...worldPoint(site), r: toWorld(site.r) });
  const worldSegment = ({ x1, y1, x2, y2 }) => ({
    x1: toWorld(x1), y1: toWorld(y1), x2: toWorld(x2), y2: toWorld(y2),
  });
  const samplePoint = read => (x, y) => read(toLayout(x), toLayout(y));
  const sampleSegment = read => (x, y, tx, ty) => read(toLayout(x), toLayout(y), toLayout(tx), toLayout(ty));

  const bridges = new Map(BRIDGES.map(bridge => [bridge, worldSegment(bridge)]));
  // 保持坡道对象身份，寻路需要比较当前坡道与上一段坡道。
  const ramps = new Map(RAMPS.map(ramp => [ramp, {
    ...ramp, ...worldSegment(ramp), half: toWorld(ramp.half), length: toWorld(ramp.length),
    elevation1: toWorld(ramp.elevation1), elevation2: toWorld(ramp.elevation2),
  }]));
  const detourPoints = [
    ...ARATHI_WALLS.flatMap(({ centerX, centerY, cos, sin, halfX, halfY }) =>
      [-1, 1].flatMap(sx => [-1, 1].map(sy => {
        const x = sx * (halfX + 5), y = sy * (halfY + 5);
        return { x: centerX + x * cos + y * sin, y: centerY - x * sin + y * cos };
      }))),
    ...ROAD_PATHS.flatMap(path => path.map(([x, y]) => ({ x, y }))),
    ...RAMPS.flatMap(ramp => [rampEnd(ramp, ramp.z1), rampEnd(ramp, ramp.z2)]),
  ].filter(point => arathiCanStand(point.x, point.y)).map(worldPoint);
  const shoreTrail = [
    ...eastBankTrail,
    ...eastBankTrail.slice(1, -1).map(([x, y]) => [FIELD.w - x, FIELD.h - y]),
  ].map(([x, y]) => worldPoint({ x, y }));
  const islandShallows = Array.from({ length: 24 }, (_, i) => {
    const angle = i * Math.PI / 12;
    const radius = wobble(angle, 2.9, 0.42) * 1.045;
    return { x: WATER.cx + Math.cos(angle) * WATER.ia * radius,
      y: WATER.cy + Math.sin(angle) * WATER.ib * radius };
  }).filter(point => inRiver(point.x, point.y) && arathiCanStand(point.x, point.y)).map(worldPoint);

  const trace = (x, y, tx, ty, gatesClosed) =>
    traceArathiGround(toLayout(x), toLayout(y), toLayout(tx), toLayout(ty), gatesClosed);
  const findDrop = sampleSegment(arathiDropLanding);
  const readBridgeRoute = sampleSegment(bridgeRoute);
  return {
    field: { w: toWorld(FIELD.w), h: toWorld(FIELD.h) },
    heightCell: toWorld(HG_CELL),
    nodes: NODES.map(site => {
      const x = site.x + site.r * 0.45;
      // 铁匠铺的旗杆与南北桥等距，避免开局竞速偏向一侧。
      const y = site.id === 'bs' ? site.y : site.y - site.r * 0.45;
      return {
        ...worldSite(site),
        flag: { ...worldPoint({ x, y }), r: ARATHI_FLAG_RADIUS, layer: heightAt(x, y) },
      };
    }),
    bases: { p: worldSite(BASES.p), e: worldSite(BASES.e) },
    graveyards: Object.fromEntries(Object.entries(ARATHI_GRAVEYARDS).map(([id, site]) => [
      id, worldPoint({ ...site, serviceId: 'arathi-grave-' + id }),
    ])),
    supplies: Object.fromEntries(Object.entries(ARATHI_SUPPLY_POINTS).map(([id, site]) => [id, worldPoint(site)])),
    ramps: [...ramps.values()],
    bridges: [...bridges.values()],
    bridgeApproaches: BRIDGE_APPROACH.map(worldSegment),
    roads: ROADS.map(road => road.map(toWorld)),
    bays: BAYS.map(({ x, y }) => worldPoint({ x, y })),
    shoreTrail, islandShallows,
    water: Object.fromEntries(Object.entries(WATER).map(([key, value]) => [key, toWorld(value)])),
    detourPoints,
    layerAt: samplePoint(heightAt),
    groundAt: samplePoint((x, y) => toWorld(terrainElevationAt(x, y))),
    rimRiseAt: samplePoint((x, y) => toWorld(basinRimHeight(x, y))),
    elevationAt: samplePoint((x, y) => toWorld(surfaceElevationAt(x, y))),
    blobIdAt: samplePoint(blobIdAt),
    inWater: samplePoint(inRiver),
    deepWaterAt: samplePoint(deepWaterAt),
    inIsland: samplePoint(inIsland),
    beachAt: samplePoint(beachAt),
    shorePoint: samplePoint((x, y) => worldPoint(waterShorePoint(x, y))),
    onBridgeAt: samplePoint((x, y) => bridges.get(onBridgeAt(x, y)) ?? null),
    onRampAt: samplePoint((x, y) => ramps.get(onRampAt(x, y)) ?? null),
    rampAtHeightCell: samplePoint((x, y) => ramps.get(rampAtHeightCell(x, y)) ?? null),
    crossesWater: sampleSegment(segCrossRiver),
    crossesIsland: sampleSegment(segCrossIsland),
    crossesLakeOrBridge: sampleSegment(segCrossLakeOrBridge),
    bridgeRoute(x, y, tx, ty) {
      const route = readBridgeRoute(x, y, tx, ty);
      return route && {
        ax: toWorld(route.ax), ay: toWorld(route.ay), bx: toWorld(route.bx), by: toWorld(route.by),
        cost: toWorld(route.cost),
      };
    },
    sight(x, y, elevation, tx, ty, targetElevation) {
      return hasTerrainSight(toLayout(x), toLayout(y), toLayout(elevation),
        toLayout(tx), toLayout(ty), toLayout(targetElevation));
    },
    canStand: samplePoint(arathiCanStand),
    clearSegment: (a, b) => !trace(a.x, a.y, b.x, b.y).block,
    traceGround: (x, y, tx, ty, gatesClosed) => worldPoint(trace(x, y, tx, ty, gatesClosed)),
    dropLanding(x, y, tx, ty) {
      const landing = findDrop(x, y, tx, ty);
      return landing && worldPoint(landing);
    },
  };
})();
