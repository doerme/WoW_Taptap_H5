/* ==========================================================
   渲染：草地战场 + 中央水域 + 四座木桥 + 五面旗 + 圆点部队
   ========================================================== */

var Cv = {
  cv: null, ctx: null, bg: null, W: FIELD.w, H: FIELD.h,
  orderLineMode: 1,          // 去向虚线：0 关 / 1 仅赶路 / 2 全部（H 键切换）

  init(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    // 画布被判得很小的时候，字和圆点要按反比放大才看得清
    const w = Math.max(320, window.innerWidth);
    this.uiK = w < 620 ? 1.9 : w < 900 ? 1.5 : 1.12;
    this.bg = this.makeBG();
  },

  color(side) {
    return side === 'p' ? { main: '#5b9bd8', lt: '#a6d0f2', dk: '#2f5f8e', rgb: '91,155,216' }
                        : { main: '#c4553c', lt: '#efa894', dk: '#7d2c1d', rgb: '196,85,60' };
  },

  /* ---------- 静态背景（只画一次） ---------- */
  makeBG() {
    const c = document.createElement('canvas');
    c.width = this.W; c.height = this.H;
    const g = c.getContext('2d');

    // 底色：野外草地
    const lg = g.createLinearGradient(0, 0, 0, this.H);
    lg.addColorStop(0, '#3e5130');
    lg.addColorStop(0.4, '#4b5f39');
    lg.addColorStop(0.72, '#445736');
    lg.addColorStop(1, '#37482a');
    g.fillStyle = lg;
    g.fillRect(0, 0, this.W, this.H);

    // 大块地形明暗
    for (let i = 0; i < 30; i++) {
      const x = Math.random() * this.W, y = Math.random() * this.H;
      const r = 80 + Math.random() * 210;
      const rg = g.createRadialGradient(x, y, 0, x, y, r);
      const light = Math.random() > 0.5;
      rg.addColorStop(0, light ? 'rgba(132,164,102,.13)' : 'rgba(14,24,12,.19)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }

    // 草纹
    g.globalAlpha = 0.5;
    for (let i = 0; i < 2200; i++) {
      const x = Math.random() * this.W, y = Math.random() * this.H;
      g.fillStyle = Math.random() > 0.5 ? 'rgba(122,148,88,.10)' : 'rgba(10,16,8,.16)';
      g.fillRect(x, y, 1.6, 1.6);
    }
    g.globalAlpha = 1;

    // 斜射的日头，左上亮右下暗
    const sun = g.createRadialGradient(this.W * 0.3, this.H * 0.16, 0, this.W * 0.3, this.H * 0.16, this.H * 1.05);
    sun.addColorStop(0, 'rgba(212,196,132,.13)');
    sun.addColorStop(0.55, 'rgba(180,170,110,.05)');
    sun.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sun;
    g.fillRect(0, 0, this.W, this.H);

    // 中央水域 + 岛（先铺水，台地才能压在岛岸上面）
    this.paintWater(g);
    this.paintFarmChannel(g);

    // 高地台地
    this.paintHighs(g);

    // 岸上偏 15° 的上桥栈道（先画，接缝让主桥压住）
    for (const a of BRIDGE_APPROACH) this.paintApproach(g, a);

    // 两座桥：桥面要先压到岛岸上，看着才是「爬上去」
    for (const b of BRIDGES) if (!b.channel) this.paintBridge(g, b);

    // 道路：按整条路画，接头处才有连续的转角
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const strokePaths = (w, style) => {
      g.strokeStyle = style;
      g.lineWidth = w;
      for (const pts of ROAD_PATHS) {
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
        g.stroke();
      }
    };
    strokePaths(16, 'rgba(46,38,22,.26)');
    strokePaths(10, 'rgba(126,105,68,.40)');
    strokePaths(3.4, 'rgba(176,152,102,.16)');
    g.lineJoin = 'miter';
    this.paintBridge(g, FARM_MINE_BRIDGE);

    // 坡道压在路上面：土坡才是这段路的实体，路只是它旁边的一条土痕
    for (const r of RAMPS) this.paintRamp(g, r);

    // 树丛（避开水面、道路、据点）：成片长，不要撒胡椒面
    const freeSpot = (x, y, pad) => {
      if (waterK(x, y) < 1.1) return false;
      for (const t of TERRAIN) {
        const k = terrainK(x, y, t);
        if (k <= 1 && k > 0.9) return false;               // 崖壁 / 坑壁上不长树
        if (t.kind === 'pit' && k <= 0.9) return false;    // 矿坑里光秃秃的
      }
      for (const r of ROADS) {
        if (segDistTo(x, y, r[0], r[1], r[2], r[3]) < (pad || 44)) return false;
      }
      for (const n of NODES) if (Math.hypot(x - n.x, y - n.y) < n.r + 36) return false;
      for (const k in BASES) if (Math.hypot(x - BASES[k].x, y - BASES[k].y) < 96) return false;
      return true;
    };

    const tree = (x, y, s) => {
      g.fillStyle = 'rgba(6,12,6,.42)';
      g.beginPath(); g.ellipse(x + 2, y + 3, s * 1.05, s * 0.72, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(28,45,25,.82)';
      g.beginPath(); g.arc(x, y, s, 0, 7); g.fill();
      g.fillStyle = 'rgba(43,66,36,.72)';
      g.beginPath(); g.arc(x - s * 0.22, y - s * 0.24, s * 0.7, 0, 7); g.fill();
      g.fillStyle = 'rgba(66,94,50,.38)';
      g.beginPath(); g.arc(x - s * 0.36, y - s * 0.4, s * 0.4, 0, 7); g.fill();
    };

    // 二十来片林子
    for (let i = 0; i < 20; i++) {
      const cx = 40 + Math.random() * (this.W - 80);
      const cy = 40 + Math.random() * (this.H - 80);
      if (!freeSpot(cx, cy, 52)) continue;
      const n = 4 + Math.floor(Math.random() * 6);
      for (let j = 0; j < n; j++) {
        const x = cx + (Math.random() - 0.5) * 130;
        const y = cy + (Math.random() - 0.5) * 104;
        if (x < 18 || x > this.W - 18 || y < 18 || y > this.H - 18) continue;
        if (!freeSpot(x, y, 40)) continue;
        tree(x, y, 6 + Math.random() * 6.5);
      }
    }

    // 零散灌木
    for (let i = 0; i < 180; i++) {
      const x = 14 + Math.random() * (this.W - 28);
      const y = 14 + Math.random() * (this.H - 28);
      if (!freeSpot(x, y, 30)) continue;
      const s = 2 + Math.random() * 3;
      g.fillStyle = 'rgba(8,14,8,.3)';
      g.beginPath(); g.arc(x + 1, y + 1.5, s, 0, 7); g.fill();
      g.fillStyle = 'rgba(58,84,46,' + (0.5 + Math.random() * 0.35) + ')';
      g.beginPath(); g.arc(x, y, s, 0, 7); g.fill();
    }

    // 石头：野地里总得有几块
    for (let i = 0; i < 46; i++) {
      const x = 30 + Math.random() * (this.W - 60);
      const y = 30 + Math.random() * (this.H - 60);
      if (!freeSpot(x, y, 46)) continue;
      const s = 3.5 + Math.random() * 8;
      g.fillStyle = 'rgba(8,12,8,.34)';
      g.beginPath(); g.ellipse(x + 1.5, y + 2.5, s, s * 0.62, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(74,80,68,.6)';
      g.beginPath();
      g.moveTo(x - s, y + s * 0.42);
      g.lineTo(x - s * 0.48, y - s * 0.72);
      g.lineTo(x + s * 0.46, y - s * 0.56);
      g.lineTo(x + s, y + s * 0.42);
      g.closePath(); g.fill();
      g.fillStyle = 'rgba(112,120,104,.34)';
      g.beginPath();
      g.moveTo(x - s * 0.48, y - s * 0.72);
      g.lineTo(x + s * 0.46, y - s * 0.56);
      g.lineTo(x + s * 0.08, y - s * 0.02);
      g.closePath(); g.fill();
    }

    // 盆地四周堆石头，压住画布边
    for (let i = 0; i < 150; i++) {
      const edge = Math.floor(Math.random() * 4);
      const t = Math.random();
      let x, y, d;
      if (edge === 0) { x = t * this.W; y = Math.random() * 56; d = 56 - y; }
      else if (edge === 1) { x = t * this.W; y = this.H - Math.random() * 56; d = y - (this.H - 56); }
      else if (edge === 2) { x = Math.random() * 56; y = t * this.H; d = 56 - x; }
      else { x = this.W - Math.random() * 56; y = t * this.H; d = x - (this.W - 56); }
      const s2 = (5 + Math.random() * 9) * (0.55 + d / 56 * 0.75);
      g.fillStyle = 'rgba(8,11,8,.4)';
      g.beginPath(); g.ellipse(x + 1.5, y + 2.5, s2, s2 * 0.62, 0, 0, 7); g.fill();
      g.fillStyle = 'rgba(66,70,58,.62)';
      g.beginPath();
      g.moveTo(x - s2, y + s2 * 0.4);
      g.lineTo(x - s2 * 0.5, y - s2 * 0.72);
      g.lineTo(x + s2 * 0.45, y - s2 * 0.56);
      g.lineTo(x + s2, y + s2 * 0.4);
      g.closePath(); g.fill();
      g.fillStyle = 'rgba(104,110,94,.3)';
      g.beginPath();
      g.moveTo(x - s2 * 0.5, y - s2 * 0.72);
      g.lineTo(x + s2 * 0.45, y - s2 * 0.56);
      g.lineTo(x + s2 * 0.06, y - s2 * 0.04);
      g.closePath(); g.fill();
    }

    // 边缘：山岩压边
    const vg = g.createRadialGradient(this.W / 2, this.H / 2, this.H * 0.36, this.W / 2, this.H / 2, this.H * 0.82);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(6,9,6,.38)');
    g.fillStyle = vg;
    g.fillRect(0, 0, this.W, this.H);

    g.strokeStyle = 'rgba(0,0,0,.45)';
    g.lineWidth = 8;
    g.strokeRect(5, 5, this.W - 10, this.H - 10);

    return c;
  },

  /* 中央水域：一圈不太规整的水，中间是铁匠铺的高地 */
  ringPath(g, a, b, seed) {
    const W = WATER, N = 132;
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * Math.PI * 2;
      const w = seed === 0.7 ? waterOutline(t) : islandOutline(t);
      const x = W.cx + Math.cos(t) * a * w;
      const y = W.cy + Math.sin(t) * b * w;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
  },

  /* ---------- 高地台地：崖壁 + 顶面 + 坡道 ---------- */
  highPath(g, h, sc) {
    const N = 108;
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * Math.PI * 2;
      let k = sc;
      // 内缩比例也在起伏，崖壁宽窄不匀，才不会像一圈堤坝
      if (sc < 0.999) {
        // 崖壁宽窄不匀才不像一圈堤坝，但只能小幅、平滑地不匀：
        // 以前混了个 7.3 倍频，内轮廓会拉出尖角和缺口，看着像被啃掉一块
        k = sc * (1 + 0.055 * Math.cos(t * 4 + h.seed * 1.7) + 0.03 * Math.cos(t * 6 + h.seed));
      }
      const radius = k * terrainOutline(t, h);
      const x = h.cx + Math.cos(t) * h.ra * radius;
      const y = h.cy + Math.sin(t) * h.rb * radius;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
  },

  paintHighs(g) {
    for (const t of TERRAIN) {
      if (t.kind === 'pit') this.paintPit(g, t);
      else this.paintHill(g, t);
    }
  },

  /* 台地：整块隆起，边上是一圈崖壁
     层次从外到内：落影 → 崖壁（受光的岩面）→ 崖顶亮线 → 顶面草甸 → 顶面檐影。
     崖壁必须比周围草地暗、顶面必须比周围草地亮，一眼才看得出「高出来一截」。 */
  paintHill(g, h) {
    // 落影：整块往右下投
    g.save();
    g.translate(13, 16);
    g.beginPath(); this.highPath(g, h, 1.0);
    g.fillStyle = 'rgba(4,8,4,.34)';
    g.shadowColor = 'rgba(0,0,0,.42)';
    g.shadowBlur = 22;
    g.fill();
    g.restore();

    // 崖壁：外圈裁剪后铺一层石色渐变，左上偏亮、右下压暗
    g.save();
    g.beginPath(); this.highPath(g, h, 1.0); g.clip();
    const wg = g.createLinearGradient(h.cx - h.ra * 0.85, h.cy - h.rb * 0.85, h.cx + h.ra * 0.85, h.cy + h.rb * 0.85);
    wg.addColorStop(0, '#8a8467');
    wg.addColorStop(0.34, '#6a6550');
    wg.addColorStop(0.72, '#494636');
    wg.addColorStop(1, '#2c2b21');
    g.fillStyle = wg;
    g.fillRect(h.cx - h.ra * 1.5, h.cy - h.rb * 1.5, h.ra * 3, h.rb * 3);

    // 崖壁上嵌着的石块，比一整条纯色带子可信
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = 0.9 + Math.random() * 0.09;
      const x = h.cx + Math.cos(a) * h.ra * rr;
      const y = h.cy + Math.sin(a) * h.rb * rr;
      const sz = 2 + Math.random() * 4.5;
      const lit = Math.cos(a) < 0.2;   // 朝左上那半边受光
      g.fillStyle = 'rgba(' + (lit ? '150,142,112' : '52,50,38') + ',' + (0.18 + Math.random() * 0.26) + ')';
      g.beginPath();
      g.moveTo(x - sz, y + sz * 0.42);
      g.lineTo(x - sz * 0.38, y - sz * 0.7);
      g.lineTo(x + sz * 0.5, y - sz * 0.46);
      g.lineTo(x + sz, y + sz * 0.42);
      g.closePath(); g.fill();
    }

    // 崖壁上的竖裂
    g.strokeStyle = 'rgba(14,14,10,.34)';
    g.lineWidth = 2;
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2;
      const r0 = 0.9 + Math.random() * 0.04;
      const jit = (Math.random() - 0.5) * 0.045;
      g.beginPath();
      g.moveTo(h.cx + Math.cos(a) * h.ra * r0, h.cy + Math.sin(a) * h.rb * r0);
      g.lineTo(h.cx + Math.cos(a + jit) * h.ra, h.cy + Math.sin(a + jit) * h.rb);
      g.stroke();
    }

    // 顶面落到崖壁上的投影：贴着顶面外缘压一圈暗，台地才有厚度
    g.beginPath(); this.highPath(g, h, 0.846);
    g.strokeStyle = 'rgba(8,12,7,.42)';
    g.lineWidth = 15;
    g.stroke();
    g.restore();

    // 顶面
    g.save();
    g.beginPath(); this.highPath(g, h, 0.85);
    const cg = g.createRadialGradient(h.cx - h.ra * 0.28, h.cy - h.rb * 0.34, 8, h.cx, h.cy, h.ra * 1.05);
    cg.addColorStop(0, '#7d9a60');
    cg.addColorStop(0.5, '#6a8450');
    cg.addColorStop(1, '#556a3f');
    g.fillStyle = cg;
    g.fill();

    g.clip();
    // 顶面靠边一圈再压一点，像草皮翻过崖沿
    g.strokeStyle = 'rgba(10,16,9,.3)';
    g.lineWidth = 14;
    g.beginPath(); this.highPath(g, h, 0.85); g.stroke();

    // 顶面草纹
    for (let i = 0; i < 340; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * 0.88;
      const x = h.cx + Math.cos(a) * h.ra * rr;
      const y = h.cy + Math.sin(a) * h.rb * rr;
      g.fillStyle = Math.random() > 0.5 ? 'rgba(150,178,110,.15)' : 'rgba(20,30,16,.16)';
      g.fillRect(x, y, 1.7, 1.7);
    }
    g.restore();

    // 崖顶受光的一条亮线
    g.strokeStyle = 'rgba(206,192,146,.34)';
    g.lineWidth = 2;
    g.beginPath(); this.highPath(g, h, 0.878); g.stroke();
  },

  /* 矿坑：整块往下沉，坑底是矿洞口
     坑和台地是反着画的：坑沿外亮、坑壁越往下越暗、坑底最暗，
     再让上沿往坑里投一圈阴影 —— 这几层一齐压上去才看得出是个洞。 */
  paintPit(g, h) {
    // 坑沿外一圈被踩塌的土
    g.save();
    g.beginPath(); this.highPath(g, h, 1.07);
    g.strokeStyle = 'rgba(104,94,68,.20)';
    g.lineWidth = 15;
    g.stroke();
    g.restore();

    g.save();
    g.beginPath(); this.highPath(g, h, 1.0); g.clip();

    // 坑壁：整体压暗，右下更暗（光从左上来，坑壁上沿受光、下沿全在影子里）
    const wg = g.createLinearGradient(h.cx - h.ra * 0.8, h.cy - h.rb * 0.8, h.cx + h.ra * 0.8, h.cy + h.rb * 0.8);
    wg.addColorStop(0, '#6a6046');
    wg.addColorStop(0.3, '#4b452f');
    wg.addColorStop(0.7, '#33301f');
    wg.addColorStop(1, '#242217');
    g.fillStyle = wg;
    g.fillRect(h.cx - h.ra * 1.5, h.cy - h.rb * 1.5, h.ra * 3, h.rb * 3);

    // 坑沿往坑里投的影
    g.beginPath(); this.highPath(g, h, 1.0);
    g.strokeStyle = 'rgba(10,12,7,.42)';
    g.lineWidth = 26;
    g.stroke();

    // 坑壁上的短沟壑，长短不齐，别画成放射状太阳
    for (let i = 0; i < 56; i++) {
      const a = Math.random() * Math.PI * 2;
      const r0 = 0.8 + Math.random() * 0.1;
      const r1 = r0 + 0.09 + Math.random() * 0.12;
      g.strokeStyle = 'rgba(14,15,9,' + (0.12 + Math.random() * 0.18) + ')';
      g.lineWidth = 1 + Math.random() * 1.7;
      g.beginPath();
      g.moveTo(h.cx + Math.cos(a) * h.ra * r0, h.cy + Math.sin(a) * h.rb * r0);
      g.lineTo(h.cx + Math.cos(a + 0.035) * h.ra * r1, h.cy + Math.sin(a + 0.035) * h.rb * r1);
      g.stroke();
    }
    g.restore();

    // 坑底：比坑壁再暗一档，碎石矿渣铺一层
    g.save();
    g.beginPath(); this.highPath(g, h, 0.8);
    const pg = g.createRadialGradient(h.cx, h.cy, 6, h.cx, h.cy, h.ra * 0.86);
    pg.addColorStop(0, '#3a3626');
    pg.addColorStop(0.55, '#332f20');
    pg.addColorStop(1, '#2a271a');
    g.fillStyle = pg;
    g.fill();
    g.clip();
    for (let i = 0; i < 140; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * 0.98;
      const x = h.cx + Math.cos(a) * h.ra * 0.8 * rr;
      const y = h.cy + Math.sin(a) * h.rb * 0.8 * rr;
      const s = 1.1 + Math.random() * 2.6;
      g.fillStyle = 'rgba(126,118,92,' + (0.1 + Math.random() * 0.2) + ')';
      g.beginPath(); g.ellipse(x, y, s, s * 0.6, 0, 0, 7); g.fill();
    }
    g.strokeStyle = 'rgba(58,44,26,.6)';
    g.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = 0.25 + Math.random() * 0.5;
      const x = h.cx + Math.cos(a) * h.ra * rr;
      const y = h.cy + Math.sin(a) * h.rb * rr;
      const l = 10 + Math.random() * 18;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + l * 0.9, y + l * 0.3); g.stroke();
    }
    g.restore();

    // 坑沿：外侧一条亮土线，内侧一条黑影，边才像「往下断」
    g.strokeStyle = 'rgba(186,170,126,.28)';
    g.lineWidth = 2;
    g.beginPath(); this.highPath(g, h, 1.012); g.stroke();
    g.strokeStyle = 'rgba(8,10,6,.34)';
    g.lineWidth = 2.4;
    g.beginPath(); this.highPath(g, h, 0.996); g.stroke();
  },

  /* 坡道：一条在崖壁上踩出来的土坡
     关键是别画成木板：边缘要不齐、颜色要偏土、台阶只留两三道若有若无的痕，
     坡脚还要有土撒出去，才像「走出来的路」，不像工地上搭的跳板。 */
  paintRamp(g, r) {
    const dx = r.x2 - r.x1, dy = r.y2 - r.y1;
    const len = Math.hypot(dx, dy);
    if (len < 8) return;
    const ang = Math.atan2(dy, dx);
    const w1 = r.half * 0.66, w2 = r.half * 1.0;

    g.save();
    g.translate(r.x1, r.y1);
    g.rotate(ang);

    // 边缘带随机起伏的梯形，两侧不平行
    const shape = (k, jitter) => {
      const N = 9;
      g.beginPath();
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const hw = (w1 + (w2 - w1) * t) * k;
        const j = jitter ? 1 + (Math.sin(t * 9.1 + jitter) * 0.07) : 1;
        const x = t * len;
        if (i === 0) g.moveTo(x, -hw * j); else g.lineTo(x, -hw * j);
      }
      for (let i = N; i >= 0; i--) {
        const t = i / N;
        const hw = (w1 + (w2 - w1) * t) * k;
        const j = jitter ? 1 + (Math.sin(t * 7.3 + jitter * 2.1) * 0.07) : 1;
        g.lineTo(t * len, hw * j);
      }
      g.closePath();
    };

    // 切口暗边
    shape(1.16, 1.7);
    g.fillStyle = 'rgba(32,27,16,.20)';
    g.fill();

    // 坡面：土色，坡顶被阳、坡脚略暗
    shape(1, 0);
    const pg = g.createLinearGradient(0, 0, len, 0);
    pg.addColorStop(0, 'rgba(146,124,88,.86)');
    pg.addColorStop(0.5, 'rgba(128,108,74,.84)');
    pg.addColorStop(0.9, 'rgba(108,92,62,.76)');
    pg.addColorStop(1, 'rgba(100,86,58,.30)');
    g.fillStyle = pg;
    g.fill();

    // 土面颗粒
    for (let i = 0; i < 70; i++) {
      const t = Math.random();
      const hw = w1 + (w2 - w1) * t;
      const x = t * len, y = (Math.random() - 0.5) * 2 * hw * 0.9;
      g.fillStyle = Math.random() > 0.5 ? 'rgba(168,146,104,.18)' : 'rgba(58,46,28,.16)';
      g.fillRect(x, y, 1.6, 1.6);
    }

    // 只留两三道被踩平的台痕，别画成楼梯
    for (let i = 1; i <= 3; i++) {
      const t = i / 4 + (Math.random() - 0.5) * 0.06;
      const hw = w1 + (w2 - w1) * t;
      g.strokeStyle = 'rgba(46,36,20,.13)';
      g.lineWidth = 3.2;
      g.beginPath(); g.moveTo(t * len, -hw * 0.92); g.lineTo(t * len, hw * 0.92); g.stroke();
    }

    g.restore();

    // 坡脚撒出去的碎土，让坡和草地咬在一起
    for (let i = 0; i < 7; i++) {
      const t = 0.9 + Math.random() * 0.16;
      const hw = w1 + (w2 - w1) * t;
      const px = r.x1 + Math.cos(ang) * (len * t) - Math.sin(ang) * ((Math.random() - 0.5) * 2.2 * hw);
      const py = r.y1 + Math.sin(ang) * (len * t) + Math.cos(ang) * ((Math.random() - 0.5) * 2.2 * hw);
      g.fillStyle = 'rgba(120,102,70,' + (0.14 + Math.random() * 0.16) + ')';
      g.beginPath(); g.ellipse(px, py, 5 + Math.random() * 9, 3 + Math.random() * 5, ang, 0, 7); g.fill();
    }
  },

  paintFarmChannel(g) {
    const banks = Array.from({ length: 73 }, (_, i) => {
      const x = FARM_CHANNEL_START + (FARM_CHANNEL_END - FARM_CHANNEL_START) * i / 72;
      const { y, half, cap } = farmChannelAt(x);
      return { x, y, width: half * Math.sqrt(1 - cap * cap) };
    });
    g.save();
    g.beginPath();
    g.moveTo(banks[0].x, banks[0].y - banks[0].width);
    for (const { x, y, width } of banks.slice(1)) g.lineTo(x, y - width);
    for (const { x, y, width } of banks.slice().reverse()) g.lineTo(x, y + width);
    g.closePath();
    const tint = g.createLinearGradient(FARM_CHANNEL_START, 0, FARM_CHANNEL_START + 78, 0);
    tint.addColorStop(0, 'rgba(43,100,105,0)');
    tint.addColorStop(0.7, '#2b626a');
    tint.addColorStop(1, '#326a70');
    g.fillStyle = tint;
    g.fill();
    g.restore();
  },

  paintWater(g) {
    const W = WATER;

    // 先铺一圈潮湿地（比水面宽），让水岸看起来是慢慢湿进去的
    g.save();
    g.beginPath();
    this.ringPath(g, W.oa + 16, W.ob + 14, 0.7);
    this.ringPath(g, W.ia - 10, W.ib - 9, 2.9);
    g.clip('evenodd');
    g.fillStyle = 'rgba(44,46,30,.5)';
    g.fillRect(0, 0, this.W, this.H);
    g.restore();

    // 水面
    g.save();
    g.beginPath();
    this.ringPath(g, W.oa, W.ob, 0.7);
    this.ringPath(g, W.ia, W.ib, 2.9);
    g.clip('evenodd');

    const rg = g.createRadialGradient(W.cx, W.cy, W.ib * 0.7, W.cx, W.cy, W.oa);
    rg.addColorStop(0, '#357a80');
    rg.addColorStop(0.42, '#2a6169');
    rg.addColorStop(0.78, '#21505c');
    rg.addColorStop(1, '#2c6469');
    g.fillStyle = rg;
    g.fillRect(0, 0, this.W, this.H);

    // 水纹
    g.strokeStyle = 'rgba(186,232,236,.13)';
    g.lineWidth = 1.3;
    for (let i = 0; i < 380; i++) {
      const a = Math.random() * Math.PI * 2;
      const k = W.ia + Math.random() * (W.oa - W.ia);
      const x = W.cx + Math.cos(a) * k;
      const y = W.cy + Math.sin(a) * k * (W.ob / W.oa);
      if (waterK(x, y) >= 1 || inIsland(x, y)) continue;
      const len = 6 + Math.random() * 14;
      g.beginPath();
      g.moveTo(x - len / 2, y - 1);
      g.quadraticCurveTo(x, y - 3.4, x + len / 2, y - 1);
      g.stroke();
    }
    // 几道长的天光反光
    g.strokeStyle = 'rgba(196,238,240,.10)';
    g.lineWidth = 5;
    for (let i = 0; i < 9; i++) {
      const yy = W.cy - W.ob * 0.7 + (i / 8) * W.ob * 1.5;
      const half = W.oa * (0.42 + Math.random() * 0.4);
      g.beginPath();
      g.moveTo(W.cx - half + Math.random() * 60, yy);
      g.lineTo(W.cx + half - Math.random() * 60, yy + (Math.random() - 0.5) * 8);
      g.stroke();
    }
    // 靠岸一圈浅色，像浪花
    g.strokeStyle = 'rgba(206,236,234,.2)';
    g.lineWidth = 2.4;
    g.beginPath(); this.ringPath(g, W.oa - 4, W.ob - 4, 0.7); g.stroke();
    g.restore();

    /* 岛：整块铺成沙滩。
       岛的中心是铁匠铺那块高台，会把中间全盖住；露在外面的只剩东西两个缺口，
       所以这一层铺得越像沙滩，那两个口子就越像「能走上去的滩」。 */
    g.save();
    g.beginPath();
    this.ringPath(g, W.ia, W.ib, 2.9);
    g.clip();
    const ig = g.createRadialGradient(W.cx, W.cy - 8, 10, W.cx, W.cy, W.ia * 1.02);
    ig.addColorStop(0, '#a89b70');
    ig.addColorStop(0.55, '#b3a678');
    ig.addColorStop(0.86, '#bcae80');
    ig.addColorStop(1, '#9c8f68');
    g.fillStyle = ig;
    g.fillRect(W.cx - W.ia - 8, W.cy - W.ib - 8, W.ia * 2 + 16, W.ib * 2 + 16);

    // 沙粒 + 一点贝壳碎屑
    for (let i = 0; i < 220; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random());
      const x = W.cx + Math.cos(a) * W.ia * rr;
      const y = W.cy + Math.sin(a) * W.ib * rr;
      const light = Math.random() > 0.45;
      g.fillStyle = light ? 'rgba(202,190,148,.16)' : 'rgba(74,70,48,.15)';
      g.fillRect(x, y, 1.5, 1.5);
    }
    // 贴着水线的一圈深色湿沙
    g.strokeStyle = 'rgba(64,62,44,.34)';
    g.lineWidth = 9;
    g.beginPath(); this.ringPath(g, W.ia - 2, W.ib - 2, 2.9); g.stroke();
    g.restore();

    // 岸线
    g.save();
    g.strokeStyle = 'rgba(26,34,24,.6)';
    g.lineWidth = 6;
    g.beginPath(); this.ringPath(g, W.oa + 2, W.ob + 2, 0.7); g.stroke();
    g.strokeStyle = 'rgba(168,158,118,.30)';
    g.lineWidth = 4;
    g.beginPath(); this.ringPath(g, W.ia, W.ib, 2.9); g.stroke();
    g.restore();
  },

  /* 桥是哪条引桥接上去的：引桥的轴线一定压在这座桥的端点上 */
  bridgeRampOf(b) {
    for (const r of RAMPS) {
      if (!r.bridge) continue;
      if (segDistTo(b.x1, b.y1, r.x1, r.y1, r.x2, r.y2) < 5) return r;
      if (segDistTo(b.x2, b.y2, r.x1, r.y1, r.x2, r.y2) < 5) return r;
    }
    return null;
  },

  /* 岸上的上桥栈道：只画木板，不参与寻路 —— 跨水的还是正南/正北那座桥。
     这样「上桥点」看着偏了 15°，但桥上的攻防路线没变。 */
  paintApproach(g, a) {
    const dx = a.x2 - a.x1, dy = a.y2 - a.y1;
    const len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
    const hw = BRIDGE_HALF * 0.82;
    g.save();
    g.translate(a.x1, a.y1);
    g.rotate(ang);

    g.fillStyle = 'rgba(4,10,9,.34)';
    g.fillRect(-4, -hw + 4, len + 8, hw * 2);

    const bg = g.createLinearGradient(0, -hw, 0, hw);
    bg.addColorStop(0, '#4a3b25');
    bg.addColorStop(0.5, '#6f5a39');
    bg.addColorStop(1, '#41341e');
    g.fillStyle = bg;
    g.fillRect(0, -hw, len, hw * 2);

    g.strokeStyle = 'rgba(26,18,9,.42)';
    g.lineWidth = 1.4;
    for (let x = 8; x < len; x += 10) {
      g.beginPath(); g.moveTo(x, -hw + 2); g.lineTo(x, hw - 2); g.stroke();
    }
    g.strokeStyle = 'rgba(132,110,70,.8)';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, -hw + 2); g.lineTo(len, -hw + 2); g.stroke();
    g.beginPath(); g.moveTo(0, hw - 2); g.lineTo(len, hw - 2); g.stroke();

    // 上桥点的砂石台，交代这里是「从岸上踏上来」的地方
    const padR = BRIDGE_HALF + 10;
    const pg = g.createRadialGradient(-4, 0, 4, -4, 0, padR);
    pg.addColorStop(0, 'rgba(150,140,104,.26)');
    pg.addColorStop(1, 'rgba(132,124,92,0)');
    g.fillStyle = pg;
    g.beginPath(); g.ellipse(-4, 0, padR * 0.72, padR, 0, 0, 7); g.fill();
    g.restore();
  },

  paintBridge(g, b) {
    let dx = b.x2 - b.x1, dy = b.y2 - b.y1;
    let len = Math.hypot(dx, dy);
    let ang = Math.atan2(dy, dx);
    const hw = b.half;

    /* 桥不能画到岸线就停：引桥要一直爬到台地内侧，
       不然看着是「桥浮在水上、人凭空上了岛」。 */
    const ramp = this.bridgeRampOf(b);
    let deckLen = len, rampFrom = len;
    if (ramp) {
      const top = ramp.z1 === 1 ? { x: ramp.x1, y: ramp.y1 } : { x: ramp.x2, y: ramp.y2 };
      const along = (top.x - b.x1) * (dx / len) + (top.y - b.y1) * (dy / len);
      if (along > 0) {
        deckLen = along;
        rampFrom = Math.min(len, along * 0.42);
      }
    }

    g.save();
    g.translate(b.x1, b.y1);
    g.rotate(ang);

    /* 桥头栈台：逻辑上桥头有一小块干地（不然从侧面过来差一步就判成下水），
       画一块砂石滩把它交代清楚，别让人看着像在水面上走。 */
    const padR = b.half + 14;
    const pg0 = g.createRadialGradient(-4, 0, 4, -4, 0, padR);
    pg0.addColorStop(0, 'rgba(150,140,104,.26)');
    pg0.addColorStop(0.65, 'rgba(132,124,92,.15)');
    pg0.addColorStop(1, 'rgba(132,124,92,0)');
    g.fillStyle = pg0;
    g.beginPath(); g.ellipse(-4, 0, padR * 0.72, padR, 0, 0, 7); g.fill();

    // 落影（引桥爬上去那一段影子更贴脚）
    g.fillStyle = 'rgba(4,10,9,.4)';
    g.fillRect(-5, -hw + 5, deckLen + 10, hw * 2);

    // 桥面
    const bg = g.createLinearGradient(0, -hw, 0, hw);
    bg.addColorStop(0, '#4a3b25');
    bg.addColorStop(0.45, '#6f5a39');
    bg.addColorStop(1, '#41341e');
    g.fillStyle = bg;
    g.fillRect(0, -hw, deckLen, hw * 2);

    // 爬坡段：越靠近台地越亮（迎着光），并且收窄一点，像真的斜上去
    if (deckLen > rampFrom) {
      const lg = g.createLinearGradient(rampFrom, 0, deckLen, 0);
      lg.addColorStop(0, 'rgba(226,206,158,0)');
      lg.addColorStop(1, 'rgba(240,222,176,.13)');
      g.fillStyle = lg;
      const t = rampFrom / deckLen;
      g.beginPath();
      g.moveTo(rampFrom, -hw - 1);
      g.lineTo(deckLen, -hw * (1 - 0.1 * (1 - t)) - 1);
      g.lineTo(deckLen, hw * (1 - 0.1 * (1 - t)) + 1);
      g.lineTo(rampFrom, hw + 1);
      g.closePath(); g.fill();

      // 台阶
      g.strokeStyle = 'rgba(28,20,10,.30)';
      g.lineWidth = 2;
      for (let x = rampFrom + 8; x < deckLen - 2; x += 11) {
        const k = 1 - 0.1 * ((x - rampFrom) / (deckLen - rampFrom));
        g.beginPath(); g.moveTo(x, -hw * k * 0.94); g.lineTo(x, hw * k * 0.94); g.stroke();
        g.strokeStyle = 'rgba(236,218,170,.10)';
        g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(x - 2, -hw * k * 0.9); g.lineTo(x - 2, hw * k * 0.9); g.stroke();
        g.strokeStyle = 'rgba(28,20,10,.30)';
        g.lineWidth = 2;
      }
    }

    // 木板缝
    g.strokeStyle = 'rgba(26,18,9,.44)';
    g.lineWidth = 1.4;
    for (let x = 8; x < deckLen; x += 10) {
      g.beginPath(); g.moveTo(x, -hw + 2); g.lineTo(x, hw - 2); g.stroke();
    }

    // 栏杆
    g.strokeStyle = 'rgba(132,110,70,.82)';
    g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, -hw + 2); g.lineTo(deckLen, -hw + 2); g.stroke();
    g.beginPath(); g.moveTo(0, hw - 2); g.lineTo(deckLen, hw - 2); g.stroke();

    // 栏杆立柱
    g.strokeStyle = 'rgba(96,78,48,.8)';
    g.lineWidth = 2.4;
    for (let x = 4; x < deckLen; x += 22) {
      g.beginPath(); g.moveTo(x, -hw + 1); g.lineTo(x, -hw + 7); g.stroke();
      g.beginPath(); g.moveTo(x, hw - 1); g.lineTo(x, hw - 7); g.stroke();
    }

    g.restore();
  },


  /* ---------- 每帧 ---------- */
  render(now) {
    const g = this.ctx;
    g.clearRect(0, 0, this.W, this.H);
    g.drawImage(this.bg, 0, 0);

    this.drawBases(now);
    this.drawNodes(now);
    this.drawCrates(now);
    this.drawTotems(now);
    this.drawPets(now);
    this.drawGates(now);
    this.drawHealRange(now);
    this.drawOrderLines(now);   // 我方去向虚线（画在单位下面，不挡人）

    const list = Sim.units.slice().sort((a, b) => a.y - b.y);
    for (const u of list) this.drawUnit(u, now);
    this.drawShot();
    this.drawFx();
    this.drawNodeLabels();
  },

  /* 治疗射程：官方 40 码（=120 坐标）。常驻一圈极淡的虚线标出治疗职业
     够得着的范围，正在读条治疗时加亮并标出实际码数，谁也别想隔半张图奶人。 */
  /* 我方去向虚线：和 3D 同一套语义 —— 赶路才画 / 命令色 / 下发瞬闪。
     2D 用 setLineDash，末端画小箭头，脚下画一个小圆点。 */
  drawOrderLines(now) {
    const g = this.ctx;
    const mode = this.orderLineMode == null ? 1 : this.orderLineMode;
    if (mode === 0 || Sim.lineMode === 0 || !Sim.lineTarget) return;
    const COL = {
      assault: '#e0664a', defend: '#6fa8dc', steal: '#c9a6ff',
      support: '#8fd2b0', regroup: '#d8c27a', retreat: '#b9b0a0',
    };
    g.save();
    g.lineWidth = 1.2;
    for (const u of Sim.units) {
      if (u.dead || u.side !== 'p') continue;
      const t = Sim.lineTarget(u);
      if (!t) continue;
      const ang = Math.atan2(t.y - u.y, t.x - u.x);
      const len = Math.hypot(t.x - u.x, t.y - u.y);
      if (mode === 1 && len <= t.r + 40) continue;
      const ax = t.x - Math.cos(ang) * t.r * 0.55;
      const ay = t.y - Math.sin(ang) * t.r * 0.55;
      const since = Sim.t - t.flashAt;
      g.globalAlpha = (t.ordered && since >= 0 && since < 0.6)
        ? 0.95 : (t.ordered ? 0.5 : 0.2);
      g.strokeStyle = t.ordered ? (COL[t.verb] || '#e0d2a0') : '#93a88f';
      g.setLineDash([6, 5]);
      g.beginPath(); g.moveTo(u.x, u.y - 2); g.lineTo(ax, ay); g.stroke();
      g.setLineDash([]);
      g.beginPath(); g.arc(u.x, u.y - 2, 2, 0, 6.283);
      g.fillStyle = g.strokeStyle; g.fill();
      for (const side of [-1, 1]) {
        const wa = ang + Math.PI + side * 0.42;
        g.beginPath(); g.moveTo(ax, ay);
        g.lineTo(ax + Math.cos(wa) * 13, ay + Math.sin(wa) * 13); g.stroke();
      }
    }
    g.restore();
  },
  drawHealRange(now) {
    const g = this.ctx;
    const t = now / 1000;
    for (const u of Sim.units) {
      if (u.dead) continue;
      const cls = CLASSES[u.cls] || CLASSES.warrior;
      const h = cls.skills && cls.skills.heal;
      if (!h) continue;
      const R = h.range || HEAL_RANGE;
      const casting = u.castKind === 'heal';
      g.save();
      g.globalAlpha = casting ? 0.34 + Math.sin(t * 5) * 0.07 : 0.10;
      g.strokeStyle = '#8fe4a6';
      g.lineWidth = casting ? 1.5 : 1;
      g.setLineDash(casting ? [5, 5] : [3, 8]);
      g.beginPath(); g.arc(u.x, u.y, R, 0, 7); g.stroke();
      if (casting) {
        g.setLineDash([]);
        g.globalAlpha = 0.72;
        g.fillStyle = '#bdf3cc';
        g.font = '10px ui-monospace,monospace';
        g.textAlign = 'center';
        g.shadowColor = '#000'; g.shadowBlur = 3;
        g.fillText(Math.round(R / YARD) + ' 码', u.x, u.y - R - 5);
      }
      g.restore();
    }
  },

  /* 箱盖上的小标记：疗愈=一片叶子 / 疾行=一只短靴 / 锋锐=一把剑。
     只有十二三像素见方，所以只用剪影 + 一层深色投影，不画细节；
     真正的识别靠颜色（绿/蓝/橙），图标负责「差一点点也能认出来」。 */
  crateMark(g, icon, color) {
    g.save();
    g.translate(0, -14.5);
    g.scale(1.15, 1.15);
    g.shadowColor = 'rgba(0,0,0,.9)';
    g.shadowBlur = 3;
    g.fillStyle = color;
    g.strokeStyle = 'rgba(10,22,10,.75)';
    g.lineJoin = 'round';
    if (icon === 'leaf') {
      // 叶尖朝上、主脉到底，斜着长在箱盖上
      g.rotate(-0.42);
      g.beginPath();
      g.moveTo(0, -6.6);
      g.bezierCurveTo(6.6, -3.2, 5.8, 3.6, 0, 5.8);
      g.bezierCurveTo(-5.8, 3.6, -6.6, -3.2, 0, -6.6);
      g.fill();
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, -5.2); g.lineTo(0, 5.2); g.stroke();
    } else if (icon === 'boot') {
      // 一只短靴：靴筒、脚踝、鞋头、鞋底
      g.beginPath();
      g.moveTo(-3.0, -6.8);
      g.lineTo(1.8, -6.8);
      g.lineTo(1.8, 0.4);
      g.lineTo(6.4, 1.1);
      g.lineTo(6.4, 4.8);
      g.lineTo(-3.0, 4.8);
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(8,18,30,.55)';
      g.fillRect(-3.0, 3.9, 9.4, 1.1);
    } else {
      // 一把直立的剑：剑尖朝上、护手、柄、柄头
      g.rotate(0.18);
      g.beginPath();
      g.moveTo(0.4, -8.0);
      g.lineTo(2.2, -4.6);
      g.lineTo(2.2, 1.0);
      g.lineTo(-2.0, 1.0);
      g.lineTo(-2.0, -4.6);
      g.closePath();
      g.fill();
      g.fillRect(-3.9, 1.3, 7.8, 1.5);   // 护手
      g.fillRect(-1.2, 2.8, 2.4, 3.0);   // 柄
      g.fillRect(-2.0, 5.8, 4.0, 1.2);   // 柄头
    }
    g.restore();
  },

  /* 物资箱：木箱 + 微微上下浮的空投光，谁捡走后立刻消失。
     光斑、包边、箱顶标记都按物资类型上色，扫一眼就知道是疗愈/疾行/锋锐。 */
  /* 萨满图腾：地上的实体。范围光斑 + 图腾柱 + 血条，被单体打掉时飘一帧碎裂。 */
  drawTotems(now) {
    const g = this.ctx;
    const t = now / 1000;
    for (const o of Sim.totems || []) {
      const col = o.color || '#0070DE';
      const left = Math.max(0, o.until - Sim.t);
      // 范围光斑（减速/治疗/光环都靠它看出作用范围）
      g.save();
      g.globalAlpha = 0.10 + Math.sin(t * 2 + o.id) * 0.03;
      g.strokeStyle = col;
      g.lineWidth = 1;
      g.setLineDash([5, 5]);
      g.beginPath(); g.ellipse(o.x, o.y, o.r, o.r * 0.46, 0, 0, 7); g.stroke();
      g.restore();
      // 图腾柱：底影 + 竖杆 + 顶部的元素菱形
      const bob = Math.sin(t * 3 + o.id) * 1.5;
      g.save();
      g.translate(o.x, o.y + bob);
      g.fillStyle = 'rgba(8,12,10,.5)';
      g.beginPath(); g.ellipse(0, 6, 10, 4, 0, 0, 7); g.fill();
      g.fillStyle = '#6b5433';
      g.fillRect(-2.5, -16, 5, 22);
      g.fillStyle = col;
      g.beginPath();
      g.moveTo(0, -24); g.lineTo(7, -16); g.lineTo(0, -8); g.lineTo(-7, -16);
      g.closePath(); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 1; g.stroke();
      // 血条：只有掉血了才显示，满血不挡视野
      if (o.hp < o.maxHp) {
        g.fillStyle = 'rgba(0,0,0,.55)';
        g.fillRect(-10, 9, 20, 3);
        g.fillStyle = col;
        g.fillRect(-10, 9, 20 * Math.max(0, o.hp / o.maxHp), 3);
      }
      g.restore();
      if (left < 4) {   // 快到期时闪烁提示
        g.save();
        g.globalAlpha = 0.3 + Math.sin(t * 10) * 0.25;
        g.fillStyle = col;
        g.font = '9px sans-serif';
        g.textAlign = 'center';
        g.fillText(left.toFixed(1) + 's', o.x, o.y - 28);
        g.restore();
      }
    }
  },

  /* 兽王猎宠物：跟随猎人身边的小兽。四态用颜色/形状区分 ——
     跟随=实心点、攻击=尖角朝目标、召回=虚线圈、阵亡=不画。带血条。 */
  drawPets(now) {
    const g = this.ctx;
    for (const p of (Sim.pets || [])) {
      if (p.state === 'dead') continue;
      const col = p.color || '#D2A679';
      g.save();
      g.translate(p.x, p.y);
      g.fillStyle = 'rgba(8,12,10,.5)';
      g.beginPath(); g.ellipse(0, 5, 8, 3, 0, 0, 7); g.fill();
      if (p.state === 'recall') {
        g.strokeStyle = col; g.lineWidth = 1.5; g.setLineDash([3, 2]);
        g.beginPath(); g.arc(0, -2, 7, 0, 7); g.stroke();
      } else if (p.state === 'attack') {
        g.fillStyle = col;
        g.beginPath(); g.moveTo(8, -2); g.lineTo(-4, -6); g.lineTo(-4, 2); g.closePath(); g.fill();
      } else {
        g.fillStyle = col;
        g.beginPath(); g.arc(0, -2, 5, 0, 7); g.fill();
      }
      g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 1; g.stroke();
      if (p.hp < p.maxHp) {
        g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(-9, 8, 18, 3);
        g.fillStyle = col; g.fillRect(-9, 8, 18 * Math.max(0, p.hp / p.maxHp), 3);
      }
      g.restore();
    }
  },

  /* 恶魔之门：A/B 两座紫色传送门 + 之间一条虚线，队友走到 A 门才传送 */
  drawGates(now) {
    const g = this.ctx;
    const t = now / 1000;
    for (const gate of (Sim.gates || [])) {
      const col = gate.color || '#8B4AE0';
      const left = Math.max(0, gate.until - Sim.t);
      g.save();
      g.globalAlpha = left < 4 ? 0.35 + Math.sin(t * 9) * 0.25 : 0.85;
      g.strokeStyle = col; g.lineWidth = 1.4; g.setLineDash([6, 6]);
      g.beginPath(); g.moveTo(gate.a.x, gate.a.y - 10); g.lineTo(gate.b.x, gate.b.y - 10); g.stroke();
      g.setLineDash([]);
      for (const [p, label] of [[gate.a, 'A'], [gate.b, 'B']]) {
        g.strokeStyle = col; g.lineWidth = 2.2;
        g.beginPath(); g.ellipse(p.x, p.y - 10, 11, 18, 0, 0, 7); g.stroke();
        g.globalAlpha *= 0.55;
        g.beginPath(); g.ellipse(p.x, p.y - 10, 6, 12, 0, 0, 7); g.stroke();
        g.globalAlpha = left < 4 ? 0.6 : 1;
        g.fillStyle = '#F3E8FF'; g.font = 'bold 9px ui-monospace,monospace';
        g.textAlign = 'center'; g.fillText(label, p.x, p.y - 32);
      }
      g.restore();
    }
  },

  drawCrates(now) {
    const g = this.ctx;
    const t = now / 1000;
    for (const c of Sim.crates || []) {
      if (c.taken) continue;
      const ty = crateTypeOf(c.kind);
      const bob = Math.sin(t * 2.2 + c.bob) * 2.2;
      const x = c.x, y = c.y + bob;

      // 地面的光斑
      g.save();
      g.globalAlpha = 0.34 + Math.sin(t * 2.6 + c.bob) * 0.09;
      const halo = g.createRadialGradient(c.x, c.y, 2, c.x, c.y, 26);
      halo.addColorStop(0, ty.color);
      halo.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = halo;
      g.beginPath(); g.ellipse(c.x, c.y, 26, 12, 0, 0, 7); g.fill();
      g.restore();

      // 箱体：暗木 + 按类型上色的包边
      g.save();
      g.translate(x, y);
      g.fillStyle = 'rgba(12,16,10,.45)';
      g.beginPath(); g.ellipse(0, 9 - bob, 11, 4, 0, 0, 7); g.fill();
      g.fillStyle = '#6b4a28';
      g.fillRect(-9, -7, 18, 15);
      g.fillStyle = '#8a6236';
      g.fillRect(-9, -7, 18, 4);
      g.fillStyle = ty.color;
      g.globalAlpha = 0.5;
      g.fillRect(-9, -3.4, 18, 1.8);
      g.globalAlpha = 1;
      g.strokeStyle = ty.color;
      g.lineWidth = 1.6;
      g.strokeRect(-9, -7, 18, 15);
      g.strokeStyle = 'rgba(24,16,8,.55)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-9, -3); g.lineTo(9, -3);
      g.moveTo(0, -7); g.lineTo(0, 8);
      g.stroke();
      // 箱顶的标记：叶子 / 短靴 / 剑
      this.crateMark(g, ty.icon, ty.color);
      g.restore();
    }
  },

  drawBases(now) {
    const g = this.ctx;
    for (const side of ['p', 'e']) {
      const b = BASES[side];
      const c = this.color(side);
      const pulse = 0.5 + 0.5 * Math.sin(now / 620 + (side === 'p' ? 0 : 3));
      g.save();
      g.fillStyle = 'rgba(' + c.rgb + ',.13)';
      g.beginPath(); g.ellipse(b.x, b.y, b.r, b.r * 0.74, 0, 0, 7); g.fill();
      g.setLineDash([8, 6]);
      g.lineWidth = 2.6;
      g.strokeStyle = 'rgba(' + c.rgb + ',' + (0.55 + pulse * 0.3) + ')';
      g.beginPath(); g.ellipse(b.x, b.y, b.r, b.r * 0.74, 0, 0, 7); g.stroke();
      g.setLineDash([]);
      // 营地旗
      g.strokeStyle = 'rgba(12,16,10,.6)';
      g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(b.x, b.y + 10); g.lineTo(b.x, b.y - 30); g.stroke();
      g.fillStyle = c.main;
      g.shadowColor = 'rgba(' + c.rgb + ',.6)';
      g.shadowBlur = 10;
      g.beginPath();
      g.moveTo(b.x + 1, b.y - 30);
      g.lineTo(b.x + 22, b.y - 23);
      g.lineTo(b.x + 1, b.y - 15);
      g.closePath(); g.fill();
      g.shadowBlur = 0;
      g.fillStyle = 'rgba(10,14,9,.9)';
      g.beginPath(); g.arc(b.x, b.y + 8, 3, 0, 7); g.fill();
      g.restore();
    }
  },

  drawNodes(now) {
    const g = this.ctx;
    for (const n of Sim.nodes) {
      const own = n.owner;
      const c = own ? this.color(own) : null;
      const ry = n.r * 0.72;
      const contested = n.pIn > 0 && n.eIn > 0;

      g.save();

      // 底座
      const rg = g.createRadialGradient(n.x, n.y, n.r * 0.1, n.x, n.y, n.r);
      if (c) {
        rg.addColorStop(0, 'rgba(' + c.rgb + ',.05)');
        rg.addColorStop(0.72, 'rgba(' + c.rgb + ',.10)');
        rg.addColorStop(1, 'rgba(' + c.rgb + ',.32)');
        g.shadowColor = 'rgba(' + c.rgb + ',.5)';
        g.shadowBlur = 20;
      } else {
        rg.addColorStop(0, 'rgba(206,182,128,.03)');
        rg.addColorStop(0.72, 'rgba(206,182,128,.07)');
        rg.addColorStop(1, 'rgba(206,182,128,.20)');
      }
      g.fillStyle = rg;
      g.beginPath(); g.ellipse(n.x, n.y, n.r, ry, 0, 0, 7); g.fill();
      g.shadowBlur = 0;

      // 圈边
      g.strokeStyle = c ? 'rgba(' + c.rgb + ',.95)' : 'rgba(208,186,132,.52)';
      g.lineWidth = c ? 3.2 : 2.2;
      g.beginPath(); g.ellipse(n.x, n.y, n.r, ry, 0, 0, 7); g.stroke();

      // 内侧虚线
      g.globalAlpha = 0.32;
      g.setLineDash([5, 8]);
      g.strokeStyle = c ? c.lt : 'rgba(220,200,150,.6)';
      g.lineWidth = 1;
      g.beginPath(); g.ellipse(n.x, n.y, n.r - 7, ry - 5, 0, 0, 7); g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;

      // 争夺中：中心闪一圈
      if (contested) {
        const k = 0.5 + 0.5 * Math.sin(now / 150);
        g.globalAlpha = 0.16 + k * 0.34;
        g.strokeStyle = '#f0c96a';
        g.lineWidth = 1.6;
        g.beginPath(); g.ellipse(n.x, n.y, n.r * 0.44, ry * 0.44, 0, 0, 7); g.stroke();
        g.globalAlpha = 1;
      }
      // 刚被拿下：亮一下
      if (n.doneT > 0) {
        const k = 1 - n.doneT / 1.6;
        g.globalAlpha = (1 - k) * 0.7;
        g.strokeStyle = c ? c.lt : '#f0c96a';
        g.lineWidth = 3;
        g.beginPath(); g.ellipse(n.x, n.y, n.r * (0.4 + k * 1.4), ry * (0.4 + k * 1.4), 0, 0, 7); g.stroke();
        g.globalAlpha = 1;
      }

      g.restore();

      this.drawNodeDeco(n);
      this.drawFlag(n, now);
    }
  },

  /* 据点里的建筑剪影：画在地面层，部队会压在上面 */
  drawNodeDeco(n) {
    const g = this.ctx;
    const k = n.r / 62;
    g.save();
    g.translate(n.x, n.y + 10);
    g.scale(k, k * 0.9);
    g.strokeStyle = 'rgba(176,160,116,.7)';
    g.fillStyle = 'rgba(48,54,38,.92)';
    g.lineWidth = 2.1;

    if (n.id === 'bs') {
      // 铁匠铺：石屋 + 烟囱 + 炉火
      g.beginPath(); g.rect(-26, -10, 52, 26); g.fill(); g.stroke();
      g.beginPath();
      g.moveTo(-31, -10); g.lineTo(0, -30); g.lineTo(31, -10);
      g.closePath(); g.fill(); g.stroke();
      g.fillStyle = 'rgba(12,16,10,.7)';
      g.fillRect(14, -36, 8, 16);
      g.fillRect(-8, 4, 11, 12);
      g.fillStyle = 'rgba(226,124,52,.5)';
      g.fillRect(-7, 6, 4, 8);
    } else if (n.id === 'farm') {
      g.fillStyle = 'rgba(58,72,38,.5)';
      for (let i = 0; i < 3; i++) g.fillRect(-28, -14 + i * 10, 56, 5);
      g.strokeStyle = 'rgba(12,16,10,.32)';
      for (let i = 0; i < 3; i++) {
        g.beginPath(); g.moveTo(-28, -14 + i * 10); g.lineTo(28, -14 + i * 10); g.stroke();
      }
    } else if (n.id === 'st') {
      g.beginPath(); g.rect(-30, -8, 60, 18); g.fill(); g.stroke();
      g.beginPath();
      g.moveTo(-34, -8); g.lineTo(0, -22); g.lineTo(34, -8);
      g.closePath(); g.fill(); g.stroke();
      g.strokeStyle = 'rgba(12,16,10,.4)';
      for (let i = -2; i <= 2; i++) {
        g.beginPath(); g.moveTo(i * 12, -6); g.lineTo(i * 12, 12); g.stroke();
      }
    } else if (n.id === 'mill') {
      g.fillStyle = 'rgba(50,38,22,.7)';
      for (let i = 0; i < 3; i++) {
        g.beginPath(); g.rect(-24 + i * 4, 2 - i * 7, 34, 6); g.fill(); g.stroke();
      }
      g.beginPath(); g.rect(-2, -24, 7, 18); g.fill(); g.stroke();
    } else {
      // 矿洞：洞口
      g.beginPath();
      g.moveTo(-24, 12); g.lineTo(-24, -6);
      g.arc(0, -6, 24, Math.PI, 0);
      g.lineTo(24, 12); g.closePath();
      g.fill(); g.stroke();
      g.fillStyle = 'rgba(6,8,6,.85)';
      g.beginPath();
      g.moveTo(-13, 12); g.lineTo(-13, -4);
      g.arc(0, -4, 13, Math.PI, 0);
      g.lineTo(13, 12); g.closePath();
      g.fill();
    }
    g.restore();
  },

  /* 旗：中立是灰的，谁开了就挂谁的色 */
  drawFlag(n, now) {
    const g = this.ctx;
    const k = n.r / 64;
    const bx = n.x, by = n.y + 16;
    const h = 56 * k;

    // 杆影
    g.strokeStyle = 'rgba(4,8,5,.45)';
    g.lineWidth = 6.5;
    g.beginPath(); g.moveTo(bx + 2.5, by); g.lineTo(bx + 2.5, by - h); g.stroke();

    // 杆
    g.strokeStyle = 'rgba(88,68,38,1)';
    g.lineWidth = 4;
    g.beginPath(); g.moveTo(bx, by); g.lineTo(bx, by - h); g.stroke();
    g.strokeStyle = 'rgba(160,132,84,.4)';
    g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(bx - 0.8, by - 2); g.lineTo(bx - 0.8, by - h + 2); g.stroke();

    // 杆顶
    g.fillStyle = 'rgba(196,168,110,.9)';
    g.beginPath(); g.arc(bx, by - h, 2.4, 0, 7); g.fill();

    // 旗座
    g.fillStyle = 'rgba(38,32,18,.72)';
    g.beginPath(); g.ellipse(bx, by, 7 * k, 3 * k, 0, 0, 7); g.fill();

    // 旗面：确认期内旗已被突袭方换成他们的旗（真实阿拉希的占领确认期）
    const side = n.assaultBy || n.owner || n.capSide;
    const c = side ? this.color(side) : null;
    const wave = Math.sin(now / 420 + n.x * 0.02) * 2 * k;
    const fw = 21 * k, fh = 16 * k;

    g.beginPath();
    g.moveTo(bx + 1, by - h);
    g.quadraticCurveTo(bx + fw * 0.62, by - h + wave, bx + fw, by - h + fh * 0.44 + wave);
    g.lineTo(bx + 1, by - h + fh);
    g.closePath();

    if (c) {
      g.fillStyle = c.main;
      g.shadowColor = 'rgba(' + c.rgb + ',.55)';
      g.shadowBlur = 9;
    } else {
      g.fillStyle = 'rgba(146,138,112,.6)';
    }
    g.fill();
    g.shadowBlur = 0;
    g.strokeStyle = c ? c.lt : 'rgba(178,170,142,.42)';
    g.lineWidth = 1;
    g.stroke();

    // 被打断：闪一下
    if (n.failT > 0) {
      g.save();
      g.globalAlpha = (n.failT / 0.9) * 0.85;
      g.strokeStyle = '#ff8a6a';
      g.lineWidth = 2;
      g.beginPath(); g.arc(bx, by - h * 0.5, 15, 0, 7); g.stroke();
      g.restore();
    }

    // 守点人拉响的警报：旗顶一个跳动的「!」，旗圈外一圈脉冲
    const alarmed = n.alarm && (n.alarm.p > Sim.t || n.alarm.e > Sim.t);
    if (alarmed) {
      const ac = n.alarm.p > Sim.t ? this.color('p') : this.color('e');
      const pulse = 0.5 + 0.5 * Math.sin(now / 170);
      g.save();
      g.globalAlpha = 0.3 + pulse * 0.4;
      g.strokeStyle = ac.lt;
      g.lineWidth = 2;
      g.beginPath(); g.ellipse(n.x, n.y, n.r * (1.12 + pulse * 0.08), n.r * 0.72 * (1.12 + pulse * 0.08), 0, 0, 7); g.stroke();
      // 感叹号
      const ax = bx + fw * 0.5, ay = by - h - 12;
      g.globalAlpha = 0.75 + pulse * 0.25;
      g.fillStyle = '#ffdc7a';
      g.fillRect(ax - 1.4, ay - 8, 2.8, 8);
      g.beginPath(); g.arc(ax, ay + 3.4, 1.7, 0, 7); g.fill();
      g.restore();
    }
  },

  /* 据点外圈绕一圈的读条环：整个圈子一点点被填满，混战里也一眼看得见 */
  drawCapRing(n) {
    if (!n.capBy || n.capT <= 0.02) return;
    const g = this.ctx;
    const c = this.color(n.capSide);
    const f = Math.min(1, n.capT / n.capNeed);
    const R = n.r + 13, RY = n.r * 0.72 + 13;

    g.save();
    g.lineCap = 'round';

    g.strokeStyle = 'rgba(3,6,3,.5)';
    g.lineWidth = 10;
    g.beginPath(); g.ellipse(n.x, n.y, R, RY, 0, 0, 7); g.stroke();

    g.strokeStyle = c.main;
    g.lineWidth = 6.5;
    g.shadowColor = 'rgba(' + c.rgb + ',.9)';
    g.shadowBlur = 16;
    g.beginPath();
    g.ellipse(n.x, n.y, R, RY, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * f);
    g.stroke();
    g.restore();
  },

  /* 据点标签单独一遍画在所有单位之上，混战里也认得出哪个点归谁 */
  drawNodeLabels() {
    const g = this.ctx;
    g.save();
    g.textAlign = 'center';
    for (const n of Sim.nodes) {
      this.drawCapRing(n);

      const c = (n.assaultBy || n.owner) ? this.color(n.assaultBy || n.owner) : null;
      const ry = n.r * 0.72;
      const ly = n.y + ry + 32 * this.uiK;
      const nz = terrainAt(n.x, n.y);
      const label = n.name + (nz > 0 ? ' ▲' : nz < 0 ? ' ▼' : '');

      g.font = '700 ' + Math.round(15 * this.uiK) + 'px "PingFang SC","Microsoft YaHei",system-ui,sans-serif';
      const tw = g.measureText(label).width;
      g.fillStyle = 'rgba(6,9,5,.62)';
      g.fillRect(n.x - tw / 2 - 6 * this.uiK, ly - 13 * this.uiK, tw + 12 * this.uiK, 18 * this.uiK);
      g.lineWidth = 3.4;
      g.strokeStyle = 'rgba(6,9,5,.85)';
      g.strokeText(label, n.x, ly);
      g.fillStyle = c ? c.lt : 'rgba(222,208,172,.92)';
      g.fillText(label, n.x, ly);

      // 正在开旗：显示秒数，比百分比直观
      if (n.capBy) {
        const left = Math.max(0, n.capNeed - n.capT);
        g.font = '800 ' + Math.round(12 * this.uiK) + 'px ui-monospace,monospace';
        g.lineWidth = 3.2;
        g.strokeText(left.toFixed(1) + 's', n.x, n.y + ry - 6);
        g.fillStyle = this.color(n.capSide).lt;
        g.fillText(left.toFixed(1) + 's', n.x, n.y + ry - 6);
      } else if (n.assaultBy) {
        // 占领确认期：旗已易手但还没守满，倒计时归零才算完全占领
        const left = Math.max(0, n.assaultUntil - Sim.t);
        g.font = '800 ' + Math.round(12 * this.uiK) + 'px ui-monospace,monospace';
        g.lineWidth = 3.2;
        g.strokeText('守' + Math.ceil(left) + 's', n.x, n.y + ry - 6);
        g.fillStyle = this.color(n.assaultBy).lt;
        g.fillText('守' + Math.ceil(left) + 's', n.x, n.y + ry - 6);
      }

      if (n.pIn || n.eIn) {
        const t = n.pIn + ' · ' + n.eIn;
        g.font = '700 ' + Math.round(11.5 * this.uiK) + 'px ui-monospace,monospace';
        g.lineWidth = 3;
        g.strokeText(t, n.x, ly + 15 * this.uiK);
        g.fillStyle = n.pIn > n.eIn ? this.color('p').lt : n.eIn > n.pIn ? this.color('e').lt : 'rgba(224,212,178,.86)';
        g.fillText(t, n.x, ly + 15 * this.uiK);
      }
    }
    g.restore();
  },

  drawUnit(u, now) {
    const g = this.ctx;
    const c = this.color(u.side);
    const role = ROLES[u.role];

    if (u.dead) {
      const k = Math.min(1, u.deadT / 0.75);
      if (k >= 1) return;
      g.save();
      g.globalAlpha = (1 - k) * 0.62;
      g.fillStyle = 'rgba(26,10,8,.9)';
      g.beginPath();
      g.ellipse(u.x, u.y + 2, role.rr * (1.5 + k * 1.4), role.rr * (0.55 + k * 0.4), 0, 0, 7);
      g.fill();
      g.restore();
      return;
    }

    /* 潜行：真隐身，上帝视角这里只压半透明 + 虚线影子圈提示。
       实战里只要没被 5 码内的敌人「察觉」，敌方索敌、守点视野、
       回防判断都完全看不到他；被察觉时圈会转成琥珀色标「潜!」，
       但仍然不会现形 —— 要真挨打或出手才破潜。 */
    const sneaking = !!u.stealth;
    if (sneaking) { g.save(); g.globalAlpha = 0.5; }

    const wet = inRiver(u.x, u.y);
    const hz = heightAt(u.x, u.y);
    // 站在台地上的人看着高一点，坑里的人矮一点
    const lift = hz === 'r' ? 2 : hz > 0 ? 4.5 : hz < 0 ? -3.5 : 0;
    // 吃喝时坐下：圆点压扁、位置下沉、不再左右晃
    const eating = Sim.t < u.foodT;
    const rr = role.rr * this.uiK * (u.state === 'capture' ? 1.04 : eating ? 0.9 : 1);
    const bob = eating ? 0 : Math.sin((u.walk || 0) * 1.5 + u.sway) * (u.moving ? 1.1 : 0.35);
    const cy = u.y - (wet ? 5 : 9) - lift + bob + (eating ? 2.5 : 0);

    // 水里：先画一圈波纹，看着像半身泡在水里
    if (wet) {
      const kk = 0.5 + 0.5 * Math.sin(now / 240 + u.sway);
      g.strokeStyle = 'rgba(186,228,232,' + (0.24 + kk * 0.2) + ')';
      g.lineWidth = 1.2;
      g.beginPath(); g.ellipse(u.x, u.y + 1, rr * (1.5 + kk * 0.5), rr * (0.6 + kk * 0.24), 0, 0, 7); g.stroke();
      g.beginPath(); g.ellipse(u.x, u.y + 1, rr * (2.1 + kk * 0.6), rr * (0.8 + kk * 0.3), 0, 0, 7); g.stroke();
    }

    // 影子
    g.fillStyle = 'rgba(6,10,6,.42)';
    g.beginPath(); g.ellipse(u.x, u.y + 1, rr * 1.05, rr * 0.42, 0, 0, 7); g.fill();

    // 交战光环
    if (u.engaged > 0) {
      g.strokeStyle = 'rgba(' + c.rgb + ',.45)';
      g.lineWidth = 1.4;
      g.beginPath(); g.arc(u.x, cy, rr + 4.5, 0, 7); g.stroke();
    }

    // 物资箱增益：虚线转圈 + 头顶小三角，颜色跟着吃到的物资走（绿/蓝/橙）
    const buffEnd = Math.max(u.healT || 0, u.dmgT || 0, u.spdT || 0);
    if (Sim.t < buffEnd) {
      const k = Sim.t / 0.35;
      const bc = u.buffColor || '#f4ce6e';
      g.save();
      g.strokeStyle = bc;
      g.globalAlpha = 0.85;
      g.lineWidth = 1.8;
      g.setLineDash([3, 3]);
      g.lineDashOffset = -k * 14;
      g.beginPath(); g.arc(u.x, cy, rr + 6.5, 0, 7); g.stroke();
      g.setLineDash([]);
      g.fillStyle = bc;
      const ax = u.x, ay = cy - rr - 9 + Math.sin(k * 2.4) * 1.4;
      g.beginPath();
      g.moveTo(ax, ay - 4.5); g.lineTo(ax + 3.4, ay + 1.8); g.lineTo(ax - 3.4, ay + 1.8);
      g.closePath(); g.fill();
      g.restore();
    }

    // 圆点本体：内圆职业色，外圈阵营色（联盟蓝 / 部落红）
    const r = rr;
    const cls = CLASSES[u.cls] || CLASSES.warrior;
    const ring = Math.max(1.8, r * 0.24);
    const factionHex = u.side === 'p' ? '#5b9bd8' : '#c4553c';
    g.fillStyle = 'rgba(6,10,6,.72)';
    g.beginPath(); g.arc(u.x, cy, r, 0, 7); g.fill();
    g.fillStyle = cls.color;
    g.beginPath(); g.arc(u.x, cy, r - ring, 0, 7); g.fill();
    g.strokeStyle = factionHex;
    g.lineWidth = ring;
    g.beginPath(); g.arc(u.x, cy, r - ring / 2, 0, 7); g.stroke();
    g.strokeStyle = 'rgba(8,12,8,.68)';
    g.lineWidth = 1;
    g.beginPath(); g.arc(u.x, cy, r, 0, 7); g.stroke();

    // 受击闪白
    if (u.hitFlash > 0) {
      g.fillStyle = 'rgba(255,240,220,' + Math.min(0.8, u.hitFlash * 4.2) + ')';
      g.beginPath(); g.arc(u.x, cy, r - ring, 0, 7); g.fill();
    }

    /* 职业徽记：13 个职业各一个小图标，压在职业色圆盘上。
       原来这里只画「近战实心点 / 远程空心圈 / 机动三角」区分兵种，
       但兵种本来就由职业决定，改成职业图标信息量更大。 */
    const ir = (r - ring) * 0.95;
    g.drawImage(classIcon(u.cls, cls.color), u.x - ir, cy - ir, ir * 2, ir * 2);

    // 致死打击减疗：头顶紫色叉号
    if (Sim.t < u.healCutT) {
      const hx = u.x, hy = cy - r - 8;
      g.strokeStyle = '#A330C9';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(hx - 3, hy - 3); g.lineTo(hx + 3, hy + 3);
      g.moveTo(hx + 3, hy - 3); g.lineTo(hx - 3, hy + 3);
      g.stroke();
    }

    /* 硬控中：头顶三颗绕圈的星，持续整段控制时间。
       光靠一次性 fx 不够 —— 那个只有 0.75 秒，控 1.2 秒时会出现
       「星星先散了，人还在原地不动」，看起来像卡住了。 */
    if (Sim.t < (u.ccT || 0)) {
      g.save();
      g.fillStyle = '#ffd66e';
      const spin = Sim.t * 7;
      for (let i = 0; i < 3; i++) {
        const a = spin + i * 2.094;
        const sx = u.x + Math.cos(a) * (r + 3);
        const sy = cy - r + 2 + Math.sin(a) * 3.2;
        g.beginPath(); g.arc(sx, sy, 1.7, 0, 7); g.fill();
      }
      g.restore();
    }

    /* 圣盾术：金色双圈，和普通减伤的蓝圈一眼分开。 */
    if (Sim.t < (u.immuneT || 0)) {
      g.save();
      g.strokeStyle = 'rgba(255,225,130,.95)';
      g.lineWidth = 2;
      g.beginPath(); g.arc(u.x, cy, r + 5, 0, 7); g.stroke();
      g.strokeStyle = 'rgba(255,225,130,.45)';
      g.lineWidth = 1;
      g.beginPath(); g.arc(u.x, cy, r + 8, 0, 7); g.stroke();
      g.restore();
    }

    /* 减伤护罩。反击开着时换成橙红一圈，一眼分出「扛」和「弹」。 */
    if (Sim.t < (u.drT || 0)) {
      g.save();
      g.strokeStyle = (u.reflectMul > 0 && Sim.t < u.reflectT)
        ? 'rgba(255,150,90,.72)' : 'rgba(140,200,255,.55)';
      g.lineWidth = 1.6;
      g.beginPath(); g.arc(u.x, cy, r + 3.5, 0, 7); g.stroke();
      g.restore();
    }

    // 正在开旗：头顶一圈读条
    if (u.state === 'capture' && u.side === 'p') {
      g.strokeStyle = 'rgba(240,201,106,.5)';
      g.lineWidth = 1.6;
      g.beginPath(); g.arc(u.x, cy, r + 6, 0, 7); g.stroke();
    }

    /* 开旗读条：每个人头顶一条自己的进度，颜色是阵营色。
       同圈里可以有好几条同时跑，谁先读完谁拿旗 —— 所以不再画成
       「一个旗手」的样式，而是每个读条单位各画各的。 */
    if (u.capNode && u.capNeed > 0 && !u.dead) {
      const done = Math.max(0, Math.min(1, u.capT / u.capNeed));
      const w = 30 * this.uiK, h = 3.4 * (this.uiK > 1.2 ? 1.3 : 1);
      const bx = u.x - w / 2, by = cy - r - (u.hp < u.maxHp - 0.5 ? 18 : 11);
      g.save();
      g.fillStyle = 'rgba(6,9,7,.82)';
      g.fillRect(bx - 1, by - 1, w + 2, h + 2);
      g.fillStyle = u.side === 'p' ? '#5b9bd8' : '#c4553c';
      g.fillRect(bx, by, w * done, h);
      g.strokeStyle = 'rgba(240,201,106,.75)';
      g.lineWidth = 0.7;
      g.strokeRect(bx - 1, by - 1, w + 2, h + 2);
      g.restore();
    }

    // 读条：技能名 + 金色进度条；蓄力技能换成三段蓄力条（0.5/1.0 刻度，
    // 低/中/满三档配色，满蓄段发光；大招窗口直接填满显示【满蓄力】；
    // 被打断红闪 0.5 秒）—— 与 3D 端蓄力条同一套视觉语言。
    if (u.castKind) {
      const csk = u.castSkill;
      const isCharge = csk && (csk.charge || csk.chargeHeal);
      const done = Math.max(0, Math.min(1, 1 - (u.castT - Sim.t) / (u.castDur || 1)));
      const w = 34 * this.uiK, h = 3.2 * (this.uiK > 1.2 ? 1.3 : 1);
      const bx = u.x - w / 2, by = cy - r - (u.hp < u.maxHp - 0.5 ? 18 : 11);
      g.save();
      g.fillStyle = 'rgba(6,9,7,.8)';
      g.fillRect(bx - 1, by - 1, w + 2, h + 2);
      if (isCharge) {
        const burstOn = Sim.t < (u.burstT || 0);
        const broken = Sim.t < (u.chargeBreakT || 0);
        const fire = u.castStyle === 'fire';
        const cols = broken ? ['#ff5544', '#ff5544', '#ff5544']
          : ['#9adfca', fire ? '#ffb35c' : '#67E8C8', fire ? '#ff7a3c' : '#aef2c9'];
        for (let i = 0; i < 3; i++) {
          const segFull = burstOn || done >= (i + 1) / 3;
          g.globalAlpha = i === 2 ? (burstOn || segFull ? 1 : 0.35) : (segFull ? (i === 0 ? 0.55 : 0.85) : 0.3);
          g.fillStyle = cols[i];
          const sw = (w - 4) / 3;
          if (segFull) g.fillRect(bx + 2 + i * sw, by + 0.6, sw - 1, h - 1.2);
          else if (done > i / 3) g.fillRect(bx + 2 + i * sw, by + 0.6, Math.max(1, (done - i / 3) * (w - 4)), h - 1.2);
        }
        g.globalAlpha = 1;
        g.fillStyle = 'rgba(255,255,255,.5)';
        g.fillRect(bx + w / 3, by + 0.6, 0.8, h - 1.2);
        g.fillRect(bx + w * 2 / 3, by + 0.6, 0.8, h - 1.2);
        if (broken) { g.globalAlpha = 0.45; g.fillStyle = '#ff5544'; g.fillRect(bx - 1, by - 1, w + 2, h + 2); g.globalAlpha = 1; }
        if (burstOn) {
          g.fillStyle = '#ffe98a';
          g.font = 'bold 9px ui-monospace,monospace';
          g.textAlign = 'center';
          g.fillText('满蓄力', u.x, by + h + 8);
        }
      } else {
        g.fillStyle = u.castKind === 'heal' ? '#8fe4a6'
          : u.castKind === 'channel' ? '#C084FC' : '#f0c96a';
        g.fillRect(bx, by, w * done, h);
      }
      g.strokeStyle = 'rgba(255,255,255,.28)';
      g.lineWidth = 0.6;
      g.strokeRect(bx - 1, by - 1, w + 2, h + 2);
      g.fillStyle = '#f2ead6';
      g.font = 'bold 9px ui-monospace,monospace';
      g.textAlign = 'center';
      g.shadowColor = '#000'; g.shadowBlur = 3;
      g.fillText(u.castName, u.x, by - 3);
      g.restore();
    }

    // 血条（掉血才显示）
    if (u.hp < u.maxHp - 0.5) {
      const w = 22 * this.uiK, h = 3.2 * (this.uiK > 1.2 ? 1.3 : 1);
      const bx = u.x - w / 2, by = cy - r - 7;
      g.fillStyle = 'rgba(0,0,0,.62)';
      g.fillRect(bx - 0.6, by - 0.6, w + 1.2, h + 1.2);
      const f = Math.max(0, u.hp / u.maxHp);
      g.fillStyle = u.side === 'p' ? '#66b0e6' : '#d06a4c';
      g.fillRect(bx, by, w * f, h);
      /* 刚掉的那一截用红色残留 0.55 秒：原来血条只有 19px 宽、
         掉 20% 才缩 4px，加上受击闪白也容易看成「血条没动」。 */
      if (Sim.t < (u.hpGhostT || 0) && u.hpGhost > u.hp) {
        const gf = Math.min(1, u.hpGhost / u.maxHp);
        g.save();
        g.globalAlpha = 0.55 * Math.min(1, (u.hpGhostT - Sim.t) / 0.55);
        g.fillStyle = '#ff7a52';
        g.fillRect(bx + w * f, by, Math.max(0, w * (gf - f)), h);
        g.restore();
      }
    }

    /* 护盾：血条上方一条浅钢色细条。它单独画而不是并进血条，
       否则「满血但有盾」和「满血没盾」在画面上完全一样 ——
       坦克最需要被看懂的就是这两者的区别。 */
    if (u.shieldHp > 0 && Sim.t < u.shieldT && !u.dead) {
      const sw = 22 * this.uiK;
      const sbx = u.x - sw / 2, sby = cy - r - 11.6;
      const sf = Math.max(0.06, Math.min(1, u.shieldHp / u.maxHp));
      g.fillStyle = 'rgba(0,0,0,.6)';
      g.fillRect(sbx - 0.6, sby - 0.6, sw + 1.2, 2.6);
      g.fillStyle = '#cfe0ea';
      g.fillRect(sbx, sby, sw * sf, 1.6);
    }

    /* 怒气条：只有带资源的职业才有，贴在血条下沿，1.6px 细条。
       攒够 40（能放致死打击）时亮成血红，不够是暗红 ——
       一眼看出「这个战士现在敢不敢贴上去」。 */
    if (u.rageMax > 0 && !u.dead) {
      const rw = 22 * this.uiK;
      const rbx = u.x - rw / 2, rby = cy - r - 3.0;
      const rf = Math.max(0, Math.min(1, u.rage / u.rageMax));
      g.fillStyle = 'rgba(0,0,0,.55)';
      g.fillRect(rbx - 0.6, rby - 0.6, rw + 1.2, 2.2);
      const res = (typeof CLASSES !== 'undefined' && CLASSES[u.cls]?.skills?.resource) || null;
      if (res && res.color2) {
        const grad = g.createLinearGradient(rbx, 0, rbx + rw, 0);
        grad.addColorStop(0, res.color);
        grad.addColorStop(1, res.color2);
        g.fillStyle = grad;
      } else {
        g.fillStyle = res ? (rf >= 0.5 ? res.color : '#6d5a50') : (u.rage >= 40 ? '#ef5a42' : '#8d3327');
      }
      g.fillRect(rbx, rby, rw * rf, 1.6);
      /* 精华迸发：整条闪光 + 满仓末端高亮 */
      if (res && Sim.t < (u.essenceFlashT || 0)) {
        g.save(); g.globalAlpha = 0.55; g.fillStyle = '#ffffff';
        g.fillRect(rbx, rby, rw * rf, 1.6); g.restore();
      } else if (res && u.rage >= u.rageMax) {
        g.save();
        g.globalAlpha = 0.4 + 0.3 * Math.abs(Math.sin(Sim.t * 9));
        g.fillStyle = '#ffffff';
        g.fillRect(rbx + rw * rf - 2, rby, 2, 1.6);
        g.restore();
      }
    }

    // 击杀多的点个小星
    if (u.kills >= 3) {
      g.fillStyle = '#f0c96a';
      g.beginPath(); g.arc(u.x + r * 0.95, cy - r * 0.95, 2.1, 0, 7); g.fill();
    }

    // 吃喝：头顶小碗 + 进度环
    if (eating) {
      g.save();
      const left = Math.max(0, Math.min(1, (u.foodT - Sim.t) / FOOD_TIME));
      g.strokeStyle = 'rgba(246,217,134,.95)';
      g.lineWidth = 1.4;
      g.beginPath(); g.arc(u.x, cy - rr - 12, 3.4, 0.2, Math.PI - 0.2); g.stroke();
      g.strokeStyle = 'rgba(246,217,134,.55)';
      g.lineWidth = 1.8;
      g.beginPath(); g.arc(u.x, cy - rr - 5, rr * 0.85, -Math.PI / 2, -Math.PI / 2 + (1 - left) * Math.PI * 2); g.stroke();
      g.restore();
    }

    if (sneaking) {
      g.restore();   // 结束半透明
      g.save();
      // 虚线圈随移动缓慢旋转，一眼看出「这个是潜行的」；被察觉变琥珀色
      const noticed = !!u.spotted;
      g.strokeStyle = noticed ? 'rgba(246,190,120,.95)' : 'rgba(150,220,190,.85)';
      g.lineWidth = 1.3;
      g.setLineDash([4, 4]);
      g.lineDashOffset = -(u.walk || 0) * 6;
      g.beginPath(); g.arc(u.x, cy, r + 5.5, 0, 7); g.stroke();
      g.setLineDash([]);
      g.fillStyle = noticed ? 'rgba(246,190,120,.98)' : 'rgba(150,220,190,.95)';
      g.font = 'bold 8px ui-monospace,monospace';
      g.textAlign = 'center';
      g.shadowColor = '#000'; g.shadowBlur = 3;
      g.fillText(noticed ? '潜!' : '潜', u.x, cy - r - 11);
      g.restore();
    }
  },

  drawShot() {
    const g = this.ctx;
    const magic = {
      arcane: '#c58be8', bolt: '#8adcf5', frost: '#4fb8ff',
      fire: '#ff4326', shadow: '#a97fd8', holy: '#ffeeb4',
    };
    for (const s of Sim.shots) {
      if (s.done) continue;
      const c = this.color(s.side);
      const st = magic[s.style];
      if (!st) {
        g.strokeStyle = c.lt;
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(s.x - 4, s.y + 1.5);
        g.lineTo(s.x + 4, s.y - 1.5);
        g.stroke();
        continue;
      }
      /* 火球 = 红色带火花拖尾，寒冰箭 = 蓝色冰晶箭矢，一眼能分出来 */
      const ang = s.tgt ? Math.atan2((s.tgt.y - 8) - s.y, s.tgt.x - s.x) : 0;
      g.save();
      if (s.style === 'fire') {
        g.globalAlpha = 0.6;
        g.strokeStyle = '#ff8a3c'; g.lineWidth = 7;
        g.beginPath(); g.moveTo(s.x - Math.cos(ang) * 26, s.y - Math.sin(ang) * 26); g.lineTo(s.x, s.y); g.stroke();
        g.globalAlpha = 0.3;
        g.fillStyle = '#ff4326';
        g.beginPath(); g.arc(s.x, s.y, 15, 0, 7); g.fill();
        g.globalAlpha = 1;
        const rg = g.createRadialGradient(s.x - 2, s.y - 2, 0.5, s.x, s.y, 8.6);
        rg.addColorStop(0, '#fff4c8'); rg.addColorStop(0.45, '#ff9d2e'); rg.addColorStop(1, '#ef2c14');
        g.fillStyle = rg;
        g.beginPath(); g.arc(s.x, s.y, 8.6, 0, 7); g.fill();
      } else if (s.style === 'frost') {
        g.translate(s.x, s.y); g.rotate(ang);
        g.globalAlpha = 0.65;
        g.strokeStyle = '#bfefff'; g.lineWidth = 4.6;
        g.beginPath(); g.moveTo(-26, 0); g.lineTo(-4, 0); g.stroke();
        g.globalAlpha = 0.32;
        g.fillStyle = '#4fb8ff';
        g.beginPath(); g.arc(0, 0, 12, 0, 7); g.fill();
        g.globalAlpha = 1;
        g.fillStyle = '#e6f9ff';
        g.beginPath(); g.moveTo(11, 0); g.lineTo(-5.5, -6); g.lineTo(-2, 0); g.lineTo(-5.5, 6); g.closePath(); g.fill();
        g.fillStyle = '#3aa6ff';
        g.beginPath(); g.arc(0, 0, 3.6, 0, 7); g.fill();
      } else {
        g.globalAlpha = 0.42;
        g.strokeStyle = st; g.lineWidth = 3.2;
        g.beginPath(); g.moveTo(s.x - Math.cos(ang) * 7, s.y - Math.sin(ang) * 7); g.lineTo(s.x, s.y); g.stroke();
        g.globalAlpha = 1;
        g.fillStyle = st;
        g.beginPath(); g.arc(s.x, s.y, 2.9, 0, 7); g.fill();
      }
      g.restore();
    }
  },

  drawFx() {
    const g = this.ctx;
    for (const p of Sim.fx) {
      if (p.kind === 'slash') {
        const k = p.t / 0.22;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * 0.85;
        g.strokeStyle = '#f4e6c4';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(p.x, p.y, 9 + k * 4, p.ang - 0.7, p.ang + 0.7);
        g.stroke();
        g.restore();
      } else if (p.kind === 'mortal') {
        const k = p.t / 0.45;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = 1 - k;
        g.strokeStyle = '#A330C9';
        g.lineWidth = 2.2;
        const s = 4 + k * 5;
        g.beginPath();
        g.moveTo(p.x - s, p.y - s); g.lineTo(p.x + s, p.y + s);
        g.moveTo(p.x + s, p.y - s); g.lineTo(p.x - s, p.y + s);
        g.stroke();
        g.restore();
      } else if (p.kind === 'hit') {
        const k = p.t / 0.24;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = 1 - k;
        g.fillStyle = '#ffd9a8';
        g.beginPath(); g.arc(p.x, p.y, 2 + k * 4, 0, 7); g.fill();
        g.restore();
      } else if (p.kind === 'cast') {
        /* 读满条的一瞬间，施法者脚下炸开一圈法术色光环 */
        const k = p.t / 0.35;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * 0.85;
        g.strokeStyle = p.color || '#f0c96a';
        g.lineWidth = 2.6 * (1 - k) + 0.6;
        g.beginPath(); g.arc(p.x, p.y, 8 + k * 22, 0, 7); g.stroke();
        g.globalAlpha = (1 - k) * 0.38;
        g.fillStyle = p.color || '#f0c96a';
        g.beginPath(); g.arc(p.x, p.y, 5 + k * 7, 0, 7); g.fill();
        g.restore();
      } else if (p.kind === 'dmg') {
        /* 实际掉血数字：按法术配色往上飘，一眼看出这一发打没打中 */
        const k = p.t / 0.8;
        if (k > 1) continue;
        const dmColor = {
          fire: '#ffa04d', frost: '#8fd8ff', shadow: '#c9a4ee',
          holy: '#ffe9a8', arcane: '#dcaaf5', bolt: '#9fe4ff',
        };
        g.save();
        g.globalAlpha = Math.min(1, (1 - k) * 1.9);
        g.fillStyle = dmColor[p.style] || '#ffe0b0';
        g.font = 'bold 13px ui-monospace,monospace';
        g.textAlign = 'center';
        g.shadowColor = '#000'; g.shadowBlur = 4;
        g.fillText('-' + p.text, p.x, p.y - k * 18);
        g.restore();
      } else if (p.kind === 'down') {
        const k = p.t / 0.6;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * 0.5;
        g.strokeStyle = this.color(p.side).lt;
        g.lineWidth = 1.4;
        g.beginPath(); g.arc(p.x, p.y - 6, 6 + k * 16, 0, 7); g.stroke();
        g.restore();
      } else if (p.kind === 'cap') {
        const k = p.t / 1.4;
        if (k > 1) continue;
        const c = this.color(p.side);
        g.save();
        g.globalAlpha = (1 - k) * 0.7;
        g.strokeStyle = c.lt;
        g.lineWidth = 2.4;
        g.beginPath(); g.ellipse(p.x, p.y, p.r * (0.7 + k * 1.0), p.r * 0.72 * (0.7 + k), 0, 0, 7); g.stroke();
        g.restore();
      } else if (p.kind === 'break') {
        const k = p.t / 0.6;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * 0.85;
        g.strokeStyle = '#ff9a72';
        g.lineWidth = 2.2;
        const r = 8 + k * 20;
        for (let i = 0; i < 4; i++) {
          const a = i * Math.PI / 2 + 0.5;
          g.beginPath();
          g.moveTo(p.x + Math.cos(a) * r * 0.5, p.y + Math.sin(a) * r * 0.5);
          g.lineTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
          g.stroke();
        }
        g.restore();
      } else if (p.kind === 'drop') {
        const k = p.t / 0.5;
        if (k > 1) continue;
        /* 落地按职业分三档：滑翔无伤(青) / 轻身减半(金) / 普通重伤(土黄) */
        const grade = p.grade || 'full';
        const col = grade === 'glide' ? '#8fe6ff'
                  : grade === 'soft' ? '#ffd27a'
                  : 'rgba(194,176,132,.85)';
        const text = grade === 'glide' ? '滑翔·无伤'
                   : grade === 'soft' ? '轻身·减半' : '重伤';
        g.save();
        g.globalAlpha = (1 - k) * 0.7;
        g.strokeStyle = col;
        g.lineWidth = grade === 'full' ? 1.6 : 2.2;
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3 + 0.4;
          g.beginPath();
          g.arc(p.x, p.y, 6 + k * 24, a - 0.22, a + 0.22);
          g.stroke();
        }
        g.globalAlpha = 1 - k;
        g.fillStyle = col;
        g.font = 'bold 10px ui-monospace,monospace';
        g.textAlign = 'center';
        g.fillText(text, p.x, p.y - 16 - k * 12);
        g.restore();
      } else if (p.kind === 'charge') {
        /* 冲锋拖尾：从起点到落点一条渐隐的残影带 + 落点尘土 */
        const k = p.t / 0.45;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * 0.65;
        g.strokeStyle = p.color || '#ffffff';
        g.lineWidth = 7 * (1 - k * 0.6);
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(p.x, p.y);
        g.lineTo(p.x2, p.y2);
        g.stroke();
        g.globalAlpha = (1 - k) * 0.5;
        g.fillStyle = 'rgba(196,176,132,.8)';
        for (let i = 0; i < 5; i++) {
          const a = i * Math.PI * 2 / 5 + k * 2;
          const rr = 5 + k * 13;
          g.beginPath();
          g.arc(p.x2 + Math.cos(a) * rr, p.y2 + Math.sin(a) * rr * 0.5, Math.max(0.5, 2.2 - k * 2), 0, 7);
          g.fill();
        }
        g.restore();
      } else if (p.kind === 'wings') {
        /* DH / 龙人 / 鸟德跳落差：两片翅膀展开再收拢，缓慢飘落的仪式感 */
        const dur = p.dur || 1.2;
        const k = p.t / dur;
        if (k > 1) continue;
        let spread, lift;
        if (k < 0.3) { spread = k / 0.3; lift = 7 * spread; }
        else if (k < 0.75) { spread = 1; lift = 7 + Math.sin((k - 0.3) * 14) * 2; }
        else { spread = 1 - (k - 0.75) / 0.25; lift = 7 * spread; }
        const col = p.cls === 'bdruid' ? '#c9a6ff'
          : p.cls === 'devastation' || p.cls === 'preservation' ? '#67e8c8'
          : '#c77dff';
        g.save();
        g.globalAlpha = 0.7 * spread;
        g.strokeStyle = col;
        g.fillStyle = col;
        g.lineWidth = 1.4;
        for (const side of [-1, 1]) {
          const wx = p.x + side * (4 + 15 * spread);
          const wy = p.y - 16 - lift;
          g.beginPath();
          g.moveTo(p.x + side * 3, p.y - 12 - lift);
          g.quadraticCurveTo(p.x + side * (9 + 10 * spread), p.y - 22 - lift, wx, p.y - 15 - lift);
          g.quadraticCurveTo(p.x + side * (8 + 8 * spread), p.y - 11 - lift, p.x + side * 3, p.y - 9 - lift);
          g.stroke();
        }
        g.restore();
      } else if (p.kind === 'splash') {
        // 从高处扑进水里：只溅水花，不扣血
        const k = p.t / 0.55;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * 0.85;
        g.strokeStyle = '#cfeae6';
        g.fillStyle = '#e2f4f1';
        g.lineWidth = 2.2 - k * 1.2;
        for (let i = 0; i < 2; i++) {
          const rr = 4 + (k + i * 0.3) * 24;
          g.beginPath(); g.ellipse(p.x, p.y, rr, rr * 0.46, 0, 0, 7); g.stroke();
        }
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3 + 0.4;
          const rr = 7 + k * 17;
          g.beginPath();
          g.arc(p.x + Math.cos(a) * rr,
            p.y + Math.sin(a) * rr * 0.5 - Math.sin(k * Math.PI) * 9,
            Math.max(0.4, 1.9 - k), 0, 7);
          g.fill();
        }
        g.restore();
      } else if (p.kind === 'loot') {
        const k = p.t / 0.7;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = 1 - k;
        const lc = p.color || '#f6d986';
        g.strokeStyle = lc;
        g.lineWidth = 2.2;
        g.beginPath(); g.ellipse(p.x, p.y, 8 + k * 34, (8 + k * 34) * 0.5, 0, 0, 7); g.stroke();
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          const rr = 6 + k * 30;
          g.fillStyle = lc;
          g.beginPath();
          g.arc(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr * 0.5 - Math.sin(k * Math.PI) * 16,
            Math.max(0.4, 2.4 - k * 2), 0, 7);
          g.fill();
        }
        g.restore();
      } else if (p.kind === 'food') {
        const k = p.t / 0.55;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = 1 - k;
        g.fillStyle = '#f6d986';
        g.font = 'bold 10px ui-monospace,monospace';
        g.textAlign = 'center';
        g.fillText('吃喝', p.x, p.y - k * 13);
        g.restore();
      } else if (p.kind === 'breath') {
        /* 蓄力吐息：60° 锥形洪流（湮灭红黑 / 恩护翡翠），满蓄时更宽更亮 */
        if (p.t < 0.6) {
          const k = p.t / 0.6;
          const alpha = Math.max(0, 1 - k);
          const len = (p.len || 18 * 2.5) * (0.55 + 0.45 * Math.min(1, k * 3));
          const spread = (p.full ? 0.62 : 0.52) * (1 + k * 0.35);
          const grad = g.createRadialGradient(p.x, p.y, 4, p.x, p.y, len);
          if (p.heal) { grad.addColorStop(0, 'rgba(160,255,200,.9)'); grad.addColorStop(1, 'rgba(103,232,200,0)'); }
          else if (p.full) { grad.addColorStop(0, 'rgba(255,140,60,.95)'); grad.addColorStop(1, 'rgba(60,10,10,0)'); }
          else { grad.addColorStop(0, 'rgba(255,120,70,.75)'); grad.addColorStop(1, 'rgba(80,20,15,0)'); }
          g.save();
          g.globalAlpha = alpha;
          g.fillStyle = grad;
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.arc(p.x, p.y, len, p.ang - spread, p.ang + spread);
          g.closePath();
          g.fill();
          g.restore();
        }
      } else if (p.kind === 'beam') {
        /* 眼棱：从施法者眼睛射出的邪能锯齿光束，每跳闪一次 */
        const pts = p.pts || [];
        if (pts.length >= 2 && p.t < 0.5) {
          const a = pts[0], b = pts[1];
          const dx = b.x - a.x, dy = b.y - a.y;
          const segs = Math.max(5, Math.round(Math.hypot(dx, dy) / 9));
          const alpha = Math.max(0, 1 - p.t / 0.5);
          g.save();
          g.globalAlpha = alpha;
          g.lineCap = 'round';
          g.shadowColor = p.color || '#A330C9'; g.shadowBlur = 9;
          g.strokeStyle = p.color || '#A330C9'; g.lineWidth = 5;
          g.beginPath(); g.moveTo(a.x, a.y);
          for (let q = 1; q <= segs; q++) {
            const f = q / segs;
            const j = q < segs ? Math.sin(q * 3.1 + p.t * 40) * 3.5 : 0;
            g.lineTo(a.x + dx * f - dy / (Math.hypot(dx, dy) || 1) * j,
                     a.y + dy * f + dx / (Math.hypot(dx, dy) || 1) * j);
          }
          g.stroke();
          g.shadowBlur = 0; g.strokeStyle = '#E9D5FF'; g.lineWidth = 1.4; g.stroke();
          g.restore();
        }
      } else if (p.kind === 'gate') {
        const left = Math.max(0, 1 - p.t / 1.2);
        g.save(); g.globalAlpha = left;
        g.strokeStyle = p.color || '#8B4AE0'; g.lineWidth = 2;
        g.beginPath(); g.ellipse(p.x, p.y, 13 + p.t * 8, 7 + p.t * 4, 0, 0, 7); g.stroke();
        g.restore();
      } else if (p.kind === 'aura') {
        const left = Math.max(0, 1 - p.t / 1.2);
        g.save(); g.globalAlpha = left * 0.5;
        g.strokeStyle = p.color || '#FF7A29'; g.lineWidth = 2;
        g.beginPath(); g.ellipse(p.x, p.y, p.r || 30, (p.r || 30) * 0.48, 0, 0, 7); g.stroke();
        g.restore();
      } else if (p.kind === 'chain') {
        /* 闪电链：从施法者弹到主目标、再逐节跳到周围敌人。
           和治疗链（绿色链环）区分——这是蓝白锯齿电弧，每节有分支小叉。 */
        const pts = p.pts || [];
        if (pts.length < 2) continue;
        const life = 0.95;
        if (p.t > life) continue;
        const fadeAll = Math.max(0, 1 - p.t / life);
        g.save();
        g.lineCap = 'round';
        g.shadowColor = '#8fd8ff';
        g.shadowBlur = 6;
        for (let i = 1; i < pts.length; i++) {
          const t0 = (i - 1) * 0.11;
          if (p.t < t0) continue;
          const kp = Math.min(1, (p.t - t0) / 0.16);
          const a = pts[i - 1], b = pts[i];
          const reached = kp;
          const dx = b.x - a.x, dy = b.y - a.y;
          const al = Math.max(0, 1 - Math.max(0, p.t - t0 - 0.16) / 0.5) * fadeAll;
          if (al <= 0) continue;

          // 锯齿主弧：沿直线分成小段，每段中点垂直抖动，越抖越像闪电
          const segs = Math.max(4, Math.round(Math.hypot(dx, dy) / 11));
          const endSeg = Math.max(1, Math.floor(segs * reached));
          g.globalAlpha = Math.min(1, al);
          g.strokeStyle = '#bfe9ff';
          g.lineWidth = 2.0;
          g.beginPath();
          g.moveTo(a.x, a.y);
          for (let q = 1; q <= endSeg; q++) {
            const f = q / segs;
            const mx = a.x + dx * f, my = a.y + dy * f;
            if (q < segs) {
              // 固定相位抖动：同一节每帧位置一致，不会闪成噪声
              const amp = 5.5 * Math.sin(q * 2.7 + i * 1.3);
              const px = -dy, py = dx;
              const plen = Math.hypot(px, py) || 1;
              g.lineTo(mx + px / plen * amp, my + py / plen * amp);
            } else {
              g.lineTo(mx, my);
            }
          }
          g.stroke();

          // 芯线：更细更亮的一条
          g.globalAlpha = Math.min(1, al);
          g.strokeStyle = '#ffffff';
          g.lineWidth = 0.8;
          g.stroke();

          // 落点亮球：弹到这一节的目标身上
          if (reached >= 1) {
            const rg = g.createRadialGradient(b.x, b.y, 0.4, b.x, b.y, 8);
            rg.addColorStop(0, '#ffffff'); rg.addColorStop(0.35, '#8fd8ff');
            rg.addColorStop(1, 'rgba(70,180,255,0)');
            g.globalAlpha = Math.min(1, al);
            g.fillStyle = rg;
            g.beginPath(); g.arc(b.x, b.y, 8, 0, 7); g.fill();
          }
        }
        g.restore();
      } else if (p.kind === 'healchain') {
        /* 治疗链：链子从萨满身上出发，一节一节跳到三个队友身上。
           底层一条淡绿虚线先给出整条路线，然后逐段点亮链环 + 一个亮球
           沿路径飞过去，最后在每个人头顶标序号，锁死「链到了哪三个人」。 */
        const pts = p.pts || [];
        if (pts.length < 2) continue;
        const life = 0.95;
        if (p.t > life) continue;
        const fadeAll = Math.max(0, 1 - p.t / life);
        g.save();
        g.lineCap = 'round';

        // 路线底纹
        g.globalAlpha = 0.16 * Math.min(1, fadeAll * 2.4);
        g.strokeStyle = '#8ff0bf';
        g.lineWidth = 1.2;
        g.setLineDash([3, 4]);
        g.beginPath();
        g.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
        g.stroke();
        g.setLineDash([]);

        for (let i = 1; i < pts.length; i++) {
          const t0 = (i - 1) * 0.12;
          if (p.t < t0) continue;
          const kp = Math.min(1, (p.t - t0) / 0.20);
          const a = pts[i - 1], b = pts[i];
          const dx = b.x - a.x, dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const reached = len * kp;
          const ang = Math.atan2(dy, dx);
          // 每节链子连上后停留一小会儿再淡出
          const al = Math.max(0, 1 - Math.max(0, p.t - t0 - 0.20) / 0.55) * fadeAll * 1.15;
          if (al <= 0) continue;

          // 链环：沿路径每 7px 一枚小椭圆环，像真的锁链
          g.globalAlpha = Math.min(1, al) * 0.9;
          g.strokeStyle = '#b8f7cf';
          g.lineWidth = 1.05;
          for (let s2 = 6; s2 <= reached; s2 += 7) {
            const lx = a.x + dx / len * s2, ly = a.y + dy / len * s2;
            g.beginPath();
            g.ellipse(lx, ly, 2.7, 1.6, ang, 0, 7);
            g.stroke();
          }

          // 已连上的那段：细亮线
          g.globalAlpha = Math.min(1, al);
          g.strokeStyle = 'rgba(186,255,212,.92)';
          g.lineWidth = 1.5;
          g.beginPath(); g.moveTo(a.x, a.y);
          g.lineTo(a.x + dx / len * reached, a.y + dy / len * reached);
          g.stroke();

          // 链头亮球：正在往下一个队友身上跳
          if (kp < 1) {
            const hx = a.x + dx / len * reached, hy = a.y + dy / len * reached;
            const rg = g.createRadialGradient(hx, hy, 0.4, hx, hy, 7.5);
            rg.addColorStop(0, '#f4fff8'); rg.addColorStop(0.4, '#7bf0a6');
            rg.addColorStop(1, 'rgba(60,220,140,0)');
            g.globalAlpha = 1;
            g.fillStyle = rg;
            g.beginPath(); g.arc(hx, hy, 7.5, 0, 7); g.fill();
          }
        }

        // 头顶序号：1 / 2 / 3，对应 15% / 7.5% / 3.8%
        for (let i = 1; i < pts.length; i++) {
          const appear = (i - 1) * 0.12 + 0.08;
          if (p.t < appear) continue;
          const b = pts[i];
          const al = Math.min(1, (p.t - appear) / 0.12) * Math.min(1, fadeAll * 2.6);
          if (al <= 0) continue;
          g.globalAlpha = al;
          g.fillStyle = 'rgba(10,30,20,.85)';
          g.beginPath(); g.arc(b.x + 11, b.y - 4, 5.4, 0, 7); g.fill();
          g.strokeStyle = '#8ff0bf'; g.lineWidth = 1.1;
          g.beginPath(); g.arc(b.x + 11, b.y - 4, 5.4, 0, 7); g.stroke();
          g.fillStyle = '#d8ffe6';
          g.font = 'bold 7px ui-monospace,monospace';
          g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(String(i), b.x + 11, b.y - 3.4);
          g.textBaseline = 'alphabetic';
        }
        g.restore();
      } else if (p.kind === 'heal') {
        const k = p.t / 0.55;
        if (k > 1) continue;
        g.save();
        /* 给队友加血时从施法者拉一条绿色光束过去，一眼看出不是在奶自己。
           治疗链已经由 healchain 画了整条链，这里不再重复拉直线。 */
        if (p.ally && p.fromX != null && p.chain == null) {
          g.globalAlpha = (1 - k) * 0.7;
          g.strokeStyle = '#a9f2bb';
          g.lineWidth = 1.8;
          g.setLineDash([4, 3]);
          g.beginPath(); g.moveTo(p.fromX, p.fromY); g.lineTo(p.x, p.y + 14); g.stroke();
          g.setLineDash([]);
        }
        g.globalAlpha = 1 - k;
        g.strokeStyle = '#8fe5a4';
        g.lineWidth = 2;
        g.beginPath(); g.arc(p.x, p.y, 3 + k * 8, 0, 7); g.stroke();
        g.fillStyle = '#c2f5cb';
        g.textAlign = 'center';
        if (p.pct) {
          g.font = 'bold 9px ui-monospace,monospace';
          g.fillText('+' + (p.pct * 100).toFixed(p.pct < 0.1 ? 1 : 0) + '%', p.x, p.y - 7 - k * 8);
        } else {
          g.font = 'bold 12px ui-monospace,monospace';
          g.fillText('+', p.x, p.y - 7 - k * 8);
        }
        g.restore();
      } else if (p.kind === 'skill') {
        const k = p.t / 0.55;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * (p.soft ? 0.5 : 1);
        g.fillStyle = p.color || '#f0e6c8';
        g.font = (p.soft ? '' : 'bold ') + (p.soft ? '8.5' : '10') + 'px ui-monospace,monospace';
        g.textAlign = 'center';
        g.fillText(p.text, p.x, p.y - k * (p.soft ? 9 : 15));
        g.restore();
      } else if (p.kind === 'aoe') {
        const k = p.t / 0.5;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * 0.7;
        g.strokeStyle = p.color || '#ffb060';
        g.lineWidth = 2;
        g.beginPath(); g.ellipse(p.x, p.y, p.r * (0.35 + k * 0.65), p.r * 0.5 * (0.35 + k * 0.65), 0, 0, 7); g.stroke();
        g.restore();
      } else if (p.kind === 'dodge') {
        const k = p.t / 0.45;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = 1 - k;
        g.fillStyle = '#b8f0ff';
        g.font = 'bold 10px ui-monospace,monospace';
        g.textAlign = 'center';
        g.fillText('闪避', p.x, p.y - k * 11);
        g.restore();
      } else if (p.kind === 'stun') {
        /* 眩晕：头顶三颗绕圈的小星，转两圈就散 */
        const k = p.t / 0.75;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * 0.9;
        g.fillStyle = '#ffd66e';
        for (let i = 0; i < 3; i++) {
          const a = p.t * 7 + i * 2.094;
          const sx = p.x + Math.cos(a) * 8, sy = p.y - 4 + Math.sin(a) * 3.2;
          g.beginPath(); g.arc(sx, sy, 1.7, 0, 7); g.fill();
        }
        g.restore();
      } else if (p.kind === 'imm') {
        const k = p.t / 0.7;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = 1 - k;
        g.fillStyle = '#9fd4ff';
        g.font = 'bold 9.5px ui-monospace,monospace';
        g.textAlign = 'center';
        g.fillText('免疫', p.x, p.y - k * 12);
        g.restore();
      } else if (p.kind === 'absorb') {
        /* 护盾吃掉这一刀：一圈钢色环往外扩，快扩快散，别抢视线 */
        const k = p.t / 0.32;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = (1 - k) * 0.7;
        g.strokeStyle = '#cfe0ea';
        g.lineWidth = 1.2;
        g.beginPath(); g.arc(p.x, p.y, 4 + k * 9, 0, 7); g.stroke();
        g.restore();
      } else if (p.kind === 'kick') {
        const k = p.t / 0.5;
        if (k > 1) continue;
        g.save();
        g.globalAlpha = 1 - k;
        g.strokeStyle = '#ff7a5c';
        g.lineWidth = 1.8;
        g.beginPath();
        g.moveTo(p.x - 5, p.y - 5 + k * 6); g.lineTo(p.x + 5, p.y + 5 + k * 6);
        g.moveTo(p.x + 5, p.y - 5 + k * 6); g.lineTo(p.x - 5, p.y + 5 + k * 6);
        g.stroke();
        g.restore();
      } else if (p.kind === 'rise') {
        const k = p.t / 0.5;
        if (k > 1) continue;
        const c = this.color(p.side);
        g.save();
        g.globalAlpha = (1 - k) * 0.55;
        g.strokeStyle = c.lt;
        g.lineWidth = 1.6;
        g.beginPath(); g.arc(p.x, p.y - 6, 3 + k * 12, 0, 7); g.stroke();
        g.restore();
      }
    }
  },
};
