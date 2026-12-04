/* ==========================================================
   职业徽记：29 个活跃专精各一枚矢量图标，画在单位的职业色圆盘上

   为什么不用网上找的官方位图：单位圈在 1520 宽的战场里只有 19px
   直径，24~56px 的图标缩到这个尺寸会糊成一团色块；矢量画法在任何
   缩放下都清楚，而且 file:// 直开、离线也能用，不用担心跨域污染
   画布。形状取自各专精官方图标最标志性的那一件东西，再按 19px
   可辨识度做减法 —— 官方细节太密的（火焰爆炸、龙头）改成几何剪影。

   2026-12 重画：旧版 8 个新专精是「复用旧图 + 加一个点」的偷懒画法
   （affwarlock 复用骷髅、havoc 复用恶魔眼、双龙共用龙爪），缩小后
   完全分不出专精；另有一批老图标和官方意象对不上（武器战/奶骑/
   惩戒骑/戒律牧/暗牧/踏风/守护德）。本版按官方图标逐个重画。

   坐标约定：每个 glyph 画在以 (0,0) 为圆心、半径 1 的内圆里，
   y 轴向下（和 canvas 一致），所以「上」是负 y。
   镂空细节用 destination-out 挖，圆盘底色会透出来。
   ========================================================== */

/* 挖空：在已经画好的形状上打洞 */
function iconCut(c, fn) {
  c.save();
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = '#000';
  c.strokeStyle = '#000';
  fn(c);
  c.restore();
}

/* 描边用的圆头 */
function iconStroke(c, w, fn) {
  c.save();
  c.lineWidth = w;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  fn(c);
  c.restore();
}

var CLS_GLYPH = {
  /* ========== 战士 ========== */
  /* 武器战：官方是交叉双剑带血，但 19px 下两把剑会糊成一块。
     改成一把斜置宽刃剑 + 血槽，轮廓更硬、缩到小图仍是「剑」。 */
  warrior(c) {
    c.save(); c.rotate(-0.58);
    c.beginPath();
    c.moveTo(0, -0.88);
    c.lineTo(0.16, -0.54);
    c.lineTo(0.16, 0.16);
    c.lineTo(-0.16, 0.16);
    c.lineTo(-0.16, -0.54);
    c.closePath(); c.fill();
    iconCut(c, k => k.fillRect(-0.032, -0.68, 0.064, 0.70));  // 血槽
    c.fillRect(-0.38, 0.16, 0.76, 0.12);                       // 护手
    c.fillRect(-0.065, 0.28, 0.13, 0.34);                      // 柄
    c.beginPath(); c.arc(0, 0.67, 0.10, 0, 7); c.fill();        // 配重
    c.restore();
  },

  /* 防护战：官方是蓝钢塔盾，方形肩 + 尖底 + 中央竖脊 */
  pwar(c) {
    c.beginPath();
    c.moveTo(-0.58, -0.62);
    c.lineTo(0.58, -0.62);
    c.lineTo(0.58, 0.06);
    c.quadraticCurveTo(0.52, 0.52, 0, 0.80);
    c.quadraticCurveTo(-0.52, 0.52, -0.58, 0.06);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.fillRect(-0.07, -0.46, 0.14, 0.78);
      k.beginPath(); k.arc(-0.33, -0.32, 0.075, 0, 7); k.fill();
      k.beginPath(); k.arc(0.33, -0.32, 0.075, 0, 7); k.fill();
    });
  },

  /* ========== 圣骑士 ========== */
  /* 奶骑：官方是金色圣光爆裂（放射光斑），不是盾牌。
     中心圆 + 八道长短相间的光芒，24px 内仍能看出「光」。 */
  hpal(c) {
    c.beginPath(); c.arc(0, 0, 0.24, 0, 7); c.fill();
    iconStroke(c, 0.13, k => {
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        const r0 = 0.36, r1 = i % 2 ? 0.64 : 0.84;
        k.beginPath();
        k.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
        k.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        k.stroke();
      }
    });
    iconCut(c, k => {
      k.fillRect(-0.055, -0.17, 0.11, 0.34);
      k.fillRect(-0.17, -0.055, 0.34, 0.11);
    });
  },

  /* 惩戒骑：官方是紫金战锤，不是立剑。锤头 + 柄，锤面挖十字 */
  retpal(c) {
    c.beginPath();
    c.moveTo(-0.46, -0.54);
    c.lineTo(0.46, -0.54);
    c.lineTo(0.37, -0.04);
    c.lineTo(-0.37, -0.04);
    c.closePath(); c.fill();
    c.fillRect(-0.075, -0.04, 0.15, 0.72);
    c.fillRect(-0.20, 0.68, 0.40, 0.10);
    iconCut(c, k => {
      k.fillRect(-0.055, -0.46, 0.11, 0.32);
      k.fillRect(-0.25, -0.36, 0.50, 0.11);
    });
  },

  /* ========== 猎人 ========== */
  /* 射击猎：官方是瞄准镜红点，保留准星 + 十字线，加粗保证小尺寸清晰 */
  markhunter(c) {
    iconStroke(c, 0.10, k => {
      k.beginPath(); k.arc(0, 0, 0.52, 0, Math.PI * 2); k.stroke();
    });
    c.beginPath(); c.arc(0, 0, 0.17, 0, Math.PI * 2); c.fill();
    iconStroke(c, 0.08, k => {
      k.beginPath();
      k.moveTo(-0.82, 0); k.lineTo(-0.34, 0);
      k.moveTo(0.34, 0); k.lineTo(0.82, 0);
      k.moveTo(0, -0.82); k.lineTo(0, -0.34);
      k.moveTo(0, 0.34); k.lineTo(0, 0.82);
      k.stroke();
    });
  },

  /* 生存猎：官方是拉满的猎弓。弓臂 + 弓弦 + 搭箭，箭尖朝右 */
  survhunter(c) {
    iconStroke(c, 0.13, k => {
      k.beginPath();
      k.moveTo(0.30, -0.78);
      k.quadraticCurveTo(-0.42, 0, 0.30, 0.78);
      k.stroke();
      k.beginPath();
      k.moveTo(0.30, -0.78); k.lineTo(0.30, 0.78);
      k.stroke();
    });
    iconStroke(c, 0.07, k => {
      k.beginPath(); k.moveTo(-0.52, 0); k.lineTo(0.52, 0); k.stroke();
    });
    c.beginPath();
    c.moveTo(0.84, 0); c.lineTo(0.52, -0.22); c.lineTo(0.52, 0.22);
    c.closePath(); c.fill();
  },

  /* 兽王猎：兽爪三趾 + 中心掌垫，和准星/弓的另两个猎人专精区分 */
  bmhunter(c) {
    const pad = () => {
      c.beginPath(); c.ellipse(0, 0.24, 0.30, 0.24, 0, 0, Math.PI * 2); c.fill();
    };
    pad();
    iconStroke(c, 0.055, k => {
      k.beginPath(); k.ellipse(0, 0.24, 0.30, 0.24, 0, 0, Math.PI * 2); k.stroke();
    });
    for (const [tx, ty] of [[-0.48, -0.34], [0, -0.56], [0.48, -0.34]]) {
      c.beginPath(); c.ellipse(tx, ty, 0.15, 0.20, 0, 0, Math.PI * 2); c.fill();
    }
  },

  /* ========== 潜行者 ========== */
  /* 刺杀贼：官方是毒刃滴血。交叉双匕首 + 中央一滴毒 */
  assassin(c) {
    const dagger = () => {
      c.beginPath();
      c.moveTo(-0.085, 0.62); c.lineTo(0.085, 0.62);
      c.lineTo(0.05, -0.36); c.lineTo(0, -0.66); c.lineTo(-0.05, -0.36);
      c.closePath(); c.fill();
    };
    c.save(); c.rotate(-0.72); dagger(); c.restore();
    c.save(); c.rotate(0.72); dagger(); c.restore();
    c.beginPath();
    c.moveTo(0, 0.20);
    c.bezierCurveTo(0.16, 0.40, 0.14, 0.58, 0, 0.58);
    c.bezierCurveTo(-0.14, 0.58, -0.16, 0.40, 0, 0.20);
    c.fill();
  },

  /* 敏锐贼：官方是兜帽下的双眼（潜行剪影），改用兜帽而不是匕首 */
  subtlety(c) {
    c.beginPath();
    c.moveTo(0, -0.74);
    c.quadraticCurveTo(0.64, -0.52, 0.58, 0.10);
    c.quadraticCurveTo(0.52, 0.52, 0.30, 0.68);
    c.lineTo(-0.30, 0.68);
    c.quadraticCurveTo(-0.52, 0.52, -0.58, 0.10);
    c.quadraticCurveTo(-0.64, -0.52, 0, -0.74);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.beginPath(); k.ellipse(-0.20, 0.04, 0.12, 0.085, -0.18, 0, 7); k.fill();
      k.beginPath(); k.ellipse(0.20, 0.04, 0.12, 0.085, 0.18, 0, 7); k.fill();
      k.beginPath();
      k.moveTo(-0.28, 0.40); k.lineTo(0.28, 0.40);
      k.lineTo(0.16, 0.56); k.lineTo(-0.16, 0.56);
      k.closePath(); k.fill();
    });
  },

  /* ========== 牧师 ========== */
  /* 戒律牧：官方是圣典（打开的书）+ 十字 */
  discpriest(c) {
    c.beginPath();
    c.moveTo(0, -0.48);
    c.quadraticCurveTo(-0.38, -0.62, -0.72, -0.46);
    c.lineTo(-0.68, 0.48);
    c.quadraticCurveTo(-0.34, 0.34, 0, 0.52);
    c.quadraticCurveTo(0.34, 0.34, 0.68, 0.48);
    c.lineTo(0.72, -0.46);
    c.quadraticCurveTo(0.38, -0.62, 0, -0.48);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.fillRect(-0.055, -0.34, 0.11, 0.66);
      k.fillRect(-0.26, -0.14, 0.52, 0.11);
      iconStroke(k, 0.06, s => {
        s.beginPath(); s.moveTo(0, -0.34); s.lineTo(0, 0.32); s.stroke();
      });
    });
  },

  /* 暗牧：官方是暗影骷髅。骷髅头 + 外圈暗环，和痛苦术的绿骷髅靠环区分 */
  shadowpriest(c) {
    iconStroke(c, 0.10, k => {
      k.beginPath(); k.arc(0, 0, 0.74, 0.5, 5.9); k.stroke();
    });
    c.beginPath(); c.arc(0, -0.16, 0.44, 0, 7); c.fill();
    c.beginPath();
    c.moveTo(-0.27, 0.12); c.lineTo(0.27, 0.12);
    c.lineTo(0.21, 0.52); c.lineTo(-0.21, 0.52);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.beginPath(); k.ellipse(-0.17, -0.20, 0.12, 0.14, 0, 0, 7); k.fill();
      k.beginPath(); k.ellipse(0.17, -0.20, 0.12, 0.14, 0, 0, 7); k.fill();
      k.beginPath();
      k.moveTo(0, 0.0); k.lineTo(0.08, 0.13); k.lineTo(-0.08, 0.13);
      k.closePath(); k.fill();
      k.fillRect(-0.19, 0.32, 0.38, 0.05);
    });
  },

  /* ========== 萨满 ========== */
  /* 恢复萨：官方是治疗之泉图腾，用水滴 + 十字（团刷意象） */
  rstsham(c) {
    c.beginPath();
    c.moveTo(0, -0.76);
    c.bezierCurveTo(0.44, -0.24, 0.58, 0.06, 0.58, 0.30);
    c.arc(0, 0.30, 0.58, 0, Math.PI, false);
    c.bezierCurveTo(-0.58, 0.06, -0.44, -0.24, 0, -0.76);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.fillRect(-0.10, -0.06, 0.20, 0.56);
      k.fillRect(-0.33, 0.14, 0.66, 0.17);
    });
  },

  /* 元素萨：闪电 + 电弧环 */
  elsham(c) {
    iconStroke(c, 0.14, k => {
      k.beginPath(); k.arc(0, 0, 0.62, 0, 7); k.stroke();
    });
    c.beginPath();
    c.moveTo(0.28, -0.60);
    c.lineTo(-0.26, 0.02);
    c.lineTo(0.04, 0.02);
    c.lineTo(-0.20, 0.64);
    c.lineTo(0.38, -0.08);
    c.lineTo(0.06, -0.08);
    c.closePath(); c.fill();
  },

  /* 增强萨：官方是交叉双斧 + 闪电 */
  ensham(c) {
    iconStroke(c, 0.14, k => {
      k.beginPath(); k.moveTo(-0.52, -0.52); k.lineTo(0.48, 0.48); k.stroke();
      k.beginPath(); k.moveTo(0.52, -0.52); k.lineTo(-0.48, 0.48); k.stroke();
    });
    c.beginPath();
    c.moveTo(0.14, -0.44); c.lineTo(-0.18, 0.02); c.lineTo(0.02, 0.02);
    c.lineTo(-0.10, 0.44); c.lineTo(0.22, -0.04); c.lineTo(0.02, -0.04);
    c.closePath(); c.fill();
  },

  /* ========== 法师 ========== */
  /* 火法：官方是火焰爆裂。火焰 + 内焰挖空，形状比旧版水滴更饱满 */
  firemage(c) {
    c.beginPath();
    c.moveTo(0, -0.84);
    c.bezierCurveTo(0.34, -0.42, 0.56, -0.10, 0.56, 0.26);
    c.bezierCurveTo(0.56, 0.64, 0.30, 0.80, 0, 0.80);
    c.bezierCurveTo(-0.30, 0.80, -0.56, 0.64, -0.56, 0.26);
    c.bezierCurveTo(-0.56, -0.10, -0.34, -0.42, 0, -0.84);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.beginPath();
      k.moveTo(0, -0.28);
      k.bezierCurveTo(0.22, 0.02, 0.26, 0.36, 0, 0.52);
      k.bezierCurveTo(-0.26, 0.36, -0.22, 0.02, 0, -0.28);
      k.fill();
    });
  },

  /* 冰法：官方是冰晶簇。六向主枝 + 每枝两道小叉 */
  frostmage(c) {
    iconStroke(c, 0.10, k => {
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        const dx = Math.cos(a), dy = Math.sin(a);
        const px = -dy, py = dx;
        k.beginPath();
        k.moveTo(-dx * 0.80, -dy * 0.80);
        k.lineTo(dx * 0.80, dy * 0.80);
        k.stroke();
        k.beginPath();
        k.moveTo(dx * 0.42 + px * 0.20, dy * 0.42 + py * 0.20);
        k.lineTo(dx * 0.62, dy * 0.62);
        k.lineTo(dx * 0.42 - px * 0.20, dy * 0.42 - py * 0.20);
        k.moveTo(-dx * 0.42 + px * 0.20, -dy * 0.42 + py * 0.20);
        k.lineTo(-dx * 0.62, -dy * 0.62);
        k.lineTo(-dx * 0.42 - px * 0.20, -dy * 0.42 - py * 0.20);
        k.stroke();
      }
    });
    c.beginPath(); c.arc(0, 0, 0.12, 0, 7); c.fill();
  },

  /* ========== 术士 ========== */
  /* 痛苦术：官方是绿色痛苦面具。骷髅 + 外圈咒环，眼窝挖成竖椭圆 */
  affwarlock(c) {
    iconStroke(c, 0.09, k => {
      k.beginPath(); k.arc(0, 0, 0.74, 0, 7); k.stroke();
    });
    c.beginPath(); c.arc(0, -0.14, 0.47, 0, 7); c.fill();
    c.beginPath();
    c.moveTo(-0.29, 0.12); c.lineTo(0.29, 0.12);
    c.lineTo(0.23, 0.54); c.lineTo(-0.23, 0.54);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.beginPath(); k.ellipse(-0.18, -0.20, 0.13, 0.17, 0, 0, 7); k.fill();
      k.beginPath(); k.ellipse(0.18, -0.20, 0.13, 0.17, 0, 0, 7); k.fill();
      k.beginPath();
      k.moveTo(0, 0.02); k.lineTo(0.09, 0.16); k.lineTo(-0.09, 0.16);
      k.closePath(); k.fill();
      iconStroke(k, 0.055, s => {
        s.beginPath();
        s.moveTo(-0.22, 0.34); s.lineTo(0.22, 0.34);
        s.moveTo(0, 0.28); s.lineTo(0, 0.53);
        s.stroke();
      });
    });
  },

  /* 毁灭术：官方是混乱火球。八芒爆裂星 + 中心洞 */
  deswarlock(c) {
    c.beginPath();
    for (let i = 0; i < 16; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 8;
      const r = i % 2 ? 0.34 : 0.84;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.closePath(); c.fill();
    iconCut(c, k => { k.beginPath(); k.arc(0, 0, 0.22, 0, 7); k.fill(); });
  },

  /* ========== 武僧 ========== */
  /* 踏风僧：官方是白虎头。方脸 + 尖耳 + 眼窝，小尺寸仍是「兽」 */
  wwmonk(c) {
    c.beginPath();
    c.moveTo(-0.62, -0.58); c.lineTo(-0.36, -0.72); c.lineTo(-0.24, -0.40);
    c.lineTo(0.24, -0.40); c.lineTo(0.36, -0.72); c.lineTo(0.62, -0.58);
    c.lineTo(0.56, 0.24);
    c.quadraticCurveTo(0.46, 0.66, 0, 0.76);
    c.quadraticCurveTo(-0.46, 0.66, -0.56, 0.24);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.beginPath(); k.ellipse(-0.24, -0.06, 0.10, 0.13, -0.2, 0, 7); k.fill();
      k.beginPath(); k.ellipse(0.24, -0.06, 0.10, 0.13, 0.2, 0, 7); k.fill();
      k.beginPath();
      k.moveTo(-0.10, 0.28); k.lineTo(0.10, 0.28); k.lineTo(0, 0.44);
      k.closePath(); k.fill();
      iconStroke(k, 0.055, s => {
        s.beginPath();
        s.moveTo(-0.52, 0.30); s.lineTo(-0.30, 0.34);
        s.moveTo(0.52, 0.30); s.lineTo(0.30, 0.34);
        s.stroke();
      });
    });
  },

  /* 织雾僧：官方是绿雾/龙息。雾气托着一颗治疗珠 */
  mwmonk(c) {
    c.beginPath();
    c.moveTo(0, -0.72);
    c.quadraticCurveTo(0.42, -0.20, 0.52, 0.12);
    c.arc(0, 0.12, 0.52, 0, Math.PI);
    c.quadraticCurveTo(-0.42, -0.20, 0, -0.72);
    c.closePath(); c.fill();
    iconCut(c, k => {
      iconStroke(k, 0.10, s => {
        s.beginPath();
        s.moveTo(-0.44, 0.46); s.quadraticCurveTo(-0.22, 0.32, 0, 0.46);
        s.quadraticCurveTo(0.22, 0.60, 0.44, 0.46);
        s.stroke();
      });
    });
  },

  /* ========== 德鲁伊 ========== */
  /* 守护德：官方是蓝熊头。圆耳 + 宽脸 + 吻部 */
  gdruid(c) {
    c.beginPath(); c.arc(-0.44, -0.44, 0.24, 0, 7); c.fill();
    c.beginPath(); c.arc(0.44, -0.44, 0.24, 0, 7); c.fill();
    c.beginPath(); c.ellipse(0, 0.04, 0.56, 0.56, 0, 0, 7); c.fill();
    c.beginPath(); c.ellipse(0, 0.42, 0.30, 0.24, 0, 0, 7); c.fill();
    iconCut(c, k => {
      k.beginPath(); k.arc(-0.21, -0.06, 0.095, 0, 7); k.fill();
      k.beginPath(); k.arc(0.21, -0.06, 0.095, 0, 7); k.fill();
      k.beginPath(); k.ellipse(0, 0.38, 0.11, 0.08, 0, 0, 7); k.fill();
    });
  },

  /* 野性德：官方是豹头。尖耳 + 细长脸 + 竖瞳 */
  fdruid(c) {
    c.beginPath();
    c.moveTo(-0.62, -0.66); c.lineTo(-0.38, -0.10); c.lineTo(-0.22, -0.24);
    c.lineTo(0.22, -0.24); c.lineTo(0.38, -0.10); c.lineTo(0.62, -0.66);
    c.lineTo(0.56, 0.28);
    c.quadraticCurveTo(0, 0.76, -0.56, 0.28);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.beginPath(); k.ellipse(-0.24, -0.02, 0.085, 0.15, -0.18, 0, 7); k.fill();
      k.beginPath(); k.ellipse(0.24, -0.02, 0.085, 0.15, 0.18, 0, 7); k.fill();
      k.beginPath();
      k.moveTo(-0.09, 0.30); k.lineTo(0.09, 0.30); k.lineTo(0, 0.44);
      k.closePath(); k.fill();
    });
  },

  /* 恢复德：官方是绿叶。茎 + 两片叶 */
  rdruid(c) {
    iconStroke(c, 0.13, k => {
      k.beginPath(); k.moveTo(0, 0.74); k.quadraticCurveTo(0.06, 0.10, 0, -0.52); k.stroke();
    });
    c.beginPath();
    c.moveTo(0, -0.14);
    c.quadraticCurveTo(-0.72, -0.68, -0.56, -0.06);
    c.quadraticCurveTo(-0.38, 0.16, 0, -0.14);
    c.fill();
    c.beginPath();
    c.moveTo(0, -0.36);
    c.quadraticCurveTo(0.68, -0.90, 0.58, -0.28);
    c.quadraticCurveTo(0.40, -0.08, 0, -0.36);
    c.fill();
  },

  /* 平衡德：官方是紫月 + 星。月牙 + 一颗四角星 */
  bdruid(c) {
    c.beginPath();
    c.arc(0, 0, 0.66, 0.5, 5.8);
    c.arc(0.20, -0.04, 0.56, 5.8, 0.5, true);
    c.closePath(); c.fill();
    c.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 4;
      const r = i % 2 ? 0.09 : 0.24;
      const x = 0.46 + Math.cos(a) * r, y = -0.46 + Math.sin(a) * r;
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.closePath(); c.fill();
  },

  /* ========== 死亡骑士 ========== */
  /* 冰DK：官方是冰霜花纹。六向霜枝 + 中心环 */
  fdk(c) {
    iconStroke(c, 0.13, k => {
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI / 3;
        const dx = Math.cos(a), dy = Math.sin(a);
        k.beginPath();
        k.moveTo(-dx * 0.78, -dy * 0.78);
        k.lineTo(dx * 0.78, dy * 0.78);
        k.stroke();
      }
    });
    c.beginPath(); c.arc(0, 0, 0.17, 0, 7); c.fill();
    iconCut(c, k => { k.beginPath(); k.arc(0, 0, 0.08, 0, 7); k.fill(); });
  },

  /* 血DK：官方是血盾。盾形轮廓 + 一滴血 */
  bdk(c) {
    iconStroke(c, 0.13, k => {
      k.beginPath();
      k.moveTo(0, -0.82);
      k.lineTo(0.68, -0.55);
      k.lineTo(0.68, 0.12);
      k.quadraticCurveTo(0.68, 0.62, 0, 0.86);
      k.quadraticCurveTo(-0.68, 0.62, -0.68, 0.12);
      k.lineTo(-0.68, -0.55);
      k.closePath();
      k.stroke();
    });
    c.beginPath();
    c.moveTo(0, -0.52);
    c.bezierCurveTo(0.34, -0.12, 0.40, 0.14, 0.40, 0.28);
    c.arc(0, 0.28, 0.40, 0, Math.PI, true);
    c.bezierCurveTo(-0.40, 0.14, -0.34, -0.12, 0, -0.52);
    c.closePath(); c.fill();
  },

  /* ========== 恶魔猎手 ========== */
  /* 浩劫：官方是绿色愤怒恶魔脸。尖角 + 怒眉 + 獠牙，不用复用旧法眼 */
  havoc(c) {
    c.beginPath();
    c.moveTo(-0.80, -0.36); c.lineTo(-0.50, -0.78); c.lineTo(-0.24, -0.48);
    c.lineTo(0.24, -0.48); c.lineTo(0.50, -0.78); c.lineTo(0.80, -0.36);
    c.lineTo(0.56, 0.34);
    c.quadraticCurveTo(0, 0.82, -0.56, 0.34);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.beginPath(); k.ellipse(-0.24, -0.08, 0.12, 0.10, -0.30, 0, 7); k.fill();
      k.beginPath(); k.ellipse(0.24, -0.08, 0.12, 0.10, 0.30, 0, 7); k.fill();
      k.beginPath();
      k.moveTo(-0.28, 0.26); k.lineTo(0.28, 0.26);
      k.lineTo(0.16, 0.50); k.lineTo(-0.16, 0.50);
      k.closePath(); k.fill();
      k.beginPath();
      k.moveTo(-0.20, 0.26); k.lineTo(-0.12, 0.26); k.lineTo(-0.16, 0.44);
      k.closePath(); k.fill();
      k.beginPath();
      k.moveTo(0.20, 0.26); k.lineTo(0.12, 0.26); k.lineTo(0.16, 0.44);
      k.closePath(); k.fill();
    });
  },

  /* 复仇：官方是恶魔角盔。双角 + 面甲 + 眼缝，和浩劫的脸区分 */
  vengeance(c) {
    iconStroke(c, 0.15, k => {
      k.beginPath();
      k.moveTo(-0.30, -0.36);
      k.quadraticCurveTo(-0.80, -0.50, -0.72, -0.92);
      k.moveTo(0.30, -0.36);
      k.quadraticCurveTo(0.80, -0.50, 0.72, -0.92);
      k.stroke();
    });
    c.beginPath();
    c.moveTo(-0.46, -0.18);
    c.quadraticCurveTo(-0.46, -0.60, 0, -0.60);
    c.quadraticCurveTo(0.46, -0.60, 0.46, -0.18);
    c.lineTo(0.38, 0.54);
    c.quadraticCurveTo(0, 0.80, -0.38, 0.54);
    c.closePath(); c.fill();
    iconCut(c, k => {
      k.beginPath(); k.ellipse(-0.18, -0.06, 0.11, 0.075, -0.16, 0, 7); k.fill();
      k.beginPath(); k.ellipse(0.18, -0.06, 0.11, 0.075, 0.16, 0, 7); k.fill();
      k.fillRect(-0.05, 0.10, 0.10, 0.24);
    });
  },

  /* ========== 唤魔师 ========== */
  /* 湮灭：官方是红龙吐息/龙首。侧面龙首剪影 + 尖角，不用复用龙爪 */
  devastation(c) {
    c.beginPath();
    c.moveTo(-0.72, -0.18);
    c.quadraticCurveTo(-0.62, -0.66, -0.14, -0.62);
    c.lineTo(-0.34, -0.86);
    c.lineTo(0.06, -0.56);
    c.quadraticCurveTo(0.56, -0.48, 0.72, -0.12);
    c.lineTo(0.52, 0.04);
    c.lineTo(0.70, 0.24);
    c.lineTo(0.30, 0.24);
    c.quadraticCurveTo(0.04, 0.72, -0.44, 0.44);
    c.closePath(); c.fill();
    iconCut(c, k => { k.beginPath(); k.arc(0.18, -0.24, 0.085, 0, 7); k.fill(); });
  },

  /* 恩护：官方是绿龙/生命之环。龙头 + 环绕生命光环 */
  preservation(c) {
    iconStroke(c, 0.10, k => {
      k.beginPath(); k.arc(0, 0, 0.72, 0.6, 5.6); k.stroke();
    });
    c.beginPath();
    c.moveTo(-0.54, 0.06);
    c.quadraticCurveTo(-0.48, -0.48, -0.08, -0.52);
    c.lineTo(-0.24, -0.74);
    c.lineTo(0.10, -0.48);
    c.quadraticCurveTo(0.48, -0.40, 0.54, -0.06);
    c.lineTo(0.34, 0.06);
    c.lineTo(0.46, 0.22);
    c.lineTo(0.12, 0.22);
    c.quadraticCurveTo(-0.20, 0.52, -0.54, 0.22);
    c.closePath(); c.fill();
    iconCut(c, k => { k.beginPath(); k.arc(0.04, -0.22, 0.07, 0, 7); k.fill(); });
  },

  /* ========== 旧模型（只给老存档读取，不上场，保留最小实现） ========== */
  paladin(c) { CLS_GLYPH.hpal(c); },
  hunter(c) { CLS_GLYPH.markhunter(c); },
  rogue(c) { CLS_GLYPH.assassin(c); },
  priest(c) { CLS_GLYPH.discpriest(c); },
  shaman(c) { CLS_GLYPH.elsham(c); },
  mage(c) { CLS_GLYPH.firemage(c); },
  warlock(c) { CLS_GLYPH.deswarlock(c); },
  monk(c) { CLS_GLYPH.wwmonk(c); },
  druid(c) { CLS_GLYPH.gdruid(c); },
  dk(c) { CLS_GLYPH.fdk(c); },
  dh(c) { CLS_GLYPH.havoc(c); },
  evoker(c) { CLS_GLYPH.devastation(c); },
};

/* 圆盘底色深浅不同：浅色盘用深墨，深色盘用白墨 */
function iconInk(hex) {
  const h = (hex || '#888888').replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) || 0;
  const g = parseInt(h.slice(2, 4), 16) || 0;
  const b = parseInt(h.slice(4, 6), 16) || 0;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? 'rgba(14,16,12,.88)' : 'rgba(255,255,255,.95)';
}

/* 生成（并缓存）某个职业的图标画布；PX 是源分辨率，显示时缩放 */
function classIcon(key, color, PX) {
  const px = PX || 88;
  const cid = key + '|' + px + '|' + (color || '');
  if (classIcon.cache[cid]) return classIcon.cache[cid];
  const cv = document.createElement('canvas');
  cv.width = px; cv.height = px;
  const c = cv.getContext('2d');
  const s = px / 2;
  c.translate(s, s);
  c.scale(s, s);
  c.fillStyle = iconInk(color);
  c.strokeStyle = iconInk(color);
  (CLS_GLYPH[key] || CLS_GLYPH.warrior)(c);
  classIcon.cache[cid] = cv;
  return cv;
}
classIcon.cache = {};
