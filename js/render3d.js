/* ==========================================================
   3D 渲染层：three.js 场景 + pixelfx 像素特效（billboard 纹理）
   ----------------------------------------------------------
   渲染器消费当前对局状态，地图由对应战场挂载：
     · 地形：从 2D 画布时代的高度场生成起伏地形 mesh
     · 单位：职业色圆盘 + 阵营环 + 血条 sprite，同 draw.js 的视觉语言
     · 特效：pixelfx 渲染到离屏 canvas → CanvasTexture → Sprite
   ========================================================== */

import * as THREE from '../lib/three/three.module.min.js';
import { OrbitControls } from '../lib/three/addons/controls/OrbitControls.js';
import { BattleCamera } from './battle-camera.js';
import { BattleMinimap } from './battle-minimap.js';
import { createBattleSky } from './battle-sky.js';
import { CameraOcclusion } from './camera-occlusion.js';
import { UnitFigures } from './unit-figures.js';
import { unitModelHeight } from './unit-forms.js';
import { assignEquipment, skillModelAppearance } from './visual-config.js';
import { animateGatePortal, animatePetModel, companionLunge, createGatePortal, createGhoulModel, createPetModel, createTotemModel, disposeSummonModel } from './summon-models.js';
import { CastHud } from './cast-hud.js';
import { createPixelSprite } from './pixel-animation.js';
import { pixelEffectFor, projectileColors, sceneEffectFor, spellSchool } from './combat-fx.js';
import { FREEZE_ZONE, SceneSpellEffects, TYPHOON_DURATION } from './scene-spell-fx.js';
import { SkillTrails, skillLegVisible, skillPointVisible, skillTrailLeg } from './skill-trails.js';
import { mountBattlefieldServices } from './battlefield-services.js';

function disposeObjects(root, retainedGeometry) {
  const resources = new Set();
  root.traverse(object => {
    if (object.geometry && !object.isSprite && object.geometry !== retainedGeometry) resources.add(object.geometry);
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!material) continue;
      resources.add(material);
      if (material.map) resources.add(material.map);
    }
  });
  for (const resource of resources) resource.dispose();
}

const MAX_PIXEL_EFFECTS = 40;
const PIXEL_PAINT_BUDGET_MS = 6;
const PROJECTILE_UP = new THREE.Vector3(0, 1, 0);
/* 去向虚线配色：命令类型着色，玩家一眼分得出「突击 / 防守 / 偷点」 */
const ORDER_COLORS = {
  assault: 0xe0664a, defend: 0x6fa8dc, steal: 0xc9a6ff,
  support: 0x8fd2b0, regroup: 0xd8c27a, retreat: 0xb9b0a0,
};

function fitView(camera, target, direction, samples, near, far, margin, bottomInset = 0) {
  const probe = camera.clone();
  const projection = new THREE.Vector3();
  const fittedTarget = target.clone();
  // Pan along the ground to leave room below the overview for its controls.
  const shift = direction.clone().setY(0).normalize()
    .multiplyScalar(bottomInset * Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2));
  const limit = 1 - margin;
  const bottom = -limit + 2 * bottomInset;
  for (let i = 0; i < 13; i++) {
    const distance = (near + far) / 2;
    fittedTarget.copy(target).addScaledVector(shift, distance);
    probe.position.copy(fittedTarget).addScaledVector(direction, distance);
    probe.lookAt(fittedTarget);
    probe.updateMatrixWorld(true);
    const fits = samples.every(point => {
      projection.copy(point).project(probe);
      return Math.abs(projection.x) <= limit && projection.y >= bottom && projection.y <= limit
        && Math.abs(projection.z) <= 1;
    });
    if (fits) far = distance;
    else near = distance;
  }
  return { distance: far, target: fittedTarget.copy(target).addScaledVector(shift, far) };
}

function formationBounds(sim, units) {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const unit of units) {
    if (!unit || unit.side !== 'p' || unit.dead || unit.npc) continue;
    const { x, y: z } = unit;
    const floor = sim.elevationAt(x, z, unit);
    const top = floor + unitModelHeight(unit, sim.t) + 12;
    box.expandByPoint(point.set(x - 16, floor, z - 16));
    box.expandByPoint(point.set(x + 16, top, z + 16));
  }
  if (box.isEmpty()) return null;
  const { min, max } = box;
  return [min.x, max.x].flatMap(x => [min.y, max.y].flatMap(y => [min.z, max.z].map(z => new THREE.Vector3(x, y, z))));
}

var V3 = {

  /* ================= 生命周期 ================= */

  init(container, directionPad, minimapCanvas) {
    this.container = container;
    this.battleWrap = container.closest('.wrap');

    /* 渲染器：抗锯齿开，像素比封顶 2（4K 屏不爆帧） */
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);
    this.castHud = new CastHud(container);
    this.entryMarker = container.querySelector('#entry-marker');
    this.feedback = container.querySelector('#character-feedback');
    this.feedbackText = this.feedback.querySelector('#character-feedback-text');
    this.castTime = this.feedback.querySelector('#character-cast-time');
    this.castProgress = this.feedback.querySelector('#character-cast-progress');
    this.hudProjection = new THREE.Vector3();

    this.scene = new THREE.Scene();
    this.sky = createBattleSky();
    this.scene.background = this.sky.material.uniforms.horizonColor.value;
    this.scene.fog = new THREE.Fog(this.scene.background, 1600, 2600);
    this.scene.add(this.sky);

    /* 自由镜头与角色跟随共用轨道控制，背后视角使用独立镜头。 */
    this.camera = new THREE.PerspectiveCamera(46, 4 / 3, 10);
    this.camera.position.set(760, 900, 1520);
    this.camera.lookAt(760, 0, 570);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(760, 0, 570);
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.49;   // 别钻到地下
    this.controls.minDistance = 300;
    this.controls.screenSpacePanning = false;
    this.battleCamera = new BattleCamera(this.camera, this.controls, container, directionPad);
    if (minimapCanvas) {
      this.minimap = new BattleMinimap(minimapCanvas,
        () => !this.isChaseView && this.battleCamera.inputAvailable(),
        (x, z) => this.centerTacticalView(x, z));
    }
    this.followRing = new THREE.Mesh(
      new THREE.RingGeometry(12, 14.4, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe09a, depthWrite: false }),
    );
    // 让地形先写入深度，选中环随后绘制并保留墙体遮挡。
    this.followRing.renderOrder = 1;
    this.followRing.visible = false;
    this.scene.add(this.followRing);

    /* 光照：暖阳 + 冷天光，影子朝东南，同 2D 的「左上亮」 */
    const sun = new THREE.DirectionalLight(0xfff2cc, 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    this.sun = sun;
    this.setField(FIELD);
    this.scene.add(sun);
    this.scene.add(new THREE.HemisphereLight(0x9db8d8, 0x2a3320, 0.85));

    /* 单位批次与通用特效容器 */
    this.figures = new UnitFigures(this.scene, SQUAD_SIZE * 2, { equipmentFor: unit => this.outfits?.get(unit) });
    this.fxSprites = [];              // pixelfx 活动 sprite
    this.fxSeed = 0;
    this.spellLinks = [];
    this.projectiles = new Map();
    this.projectileGeometry = new THREE.OctahedronGeometry(1);
    this.chaseClip = new THREE.Matrix4();
    this.chaseFrustum = new THREE.Frustum();
    this.resetDynamic();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  },

  resetDynamic() {
    if (this.dynamicRoot) {
      while (this.fxSprites.length) this.removePixelFx(this.fxSprites.length - 1);
      this.sceneSpells.clear();
      this.skillTrails.clear();
      disposeObjects(this.dynamicRoot, this.projectileGeometry);
      this.dynamicRoot.removeFromParent();
      this.figures.sync([], 0, () => 0);
      this.castHud.reset();
    }
    this.dynamicRoot = new THREE.Group();
    this.scene.add(this.dynamicRoot);
    this.nextPixelFx = null;
    this.skillTrails = new SkillTrails(this.dynamicRoot, this.projectileGeometry);
    this.chaseViewer = null;
    this.seenProjectiles = new WeakSet();
    this.sceneSpells = new SceneSpellEffects(this.dynamicRoot,
      (x, y, point) => this.sim.elevationAt(x, y, point), point => this.canSee(point));
    this.sceneCasts = [];
    this.crateMeshes = new Map();
    this.gateMeshes = new Map();      // 恶魔之门：gate 对象 → { aGrp, bGrp, anim... }
    this.totemMeshes = new Map();
    this.petMeshes = new Map();
    this.projectiles.clear();
    this.spellLinks.length = 0;
    this.charges = [];
    this.wingsFx = [];
    this.breaths = [];                // 蓄力吐息：60° 锥形洪流（恩护/湮灭）
    this.orderLines = new Map();      // 我方去向虚线：unitId → { line, geo, mat }
    this.orderLineMode = 1;           // 0 关 / 1 仅赶路（默认）/ 2 全部（H 键切换）
  },

  showBattle(mode, sim) {
    if (this.sim === sim) return;
    const changed = this.mode !== mode;
    this.minimap?.cancelDrag();
    this.battleCamera.clearInput();
    this.battleCamera.stopFollowing();
    this.battleCamera.resetOcclusion();
    this.sim = sim;
    this.outfits = assignEquipment(sim.units);
    this.resetDynamic();
    if (changed) {
      this.map?.unmount?.();
      this.cameraOcclusion = null;
      if (this.mapRoot) {
        disposeObjects(this.mapRoot);
        this.mapRoot.removeFromParent();
      }
      this.mode = mode;
      this.setField(sim.field);
      this.mapRoot = new THREE.Group();
      this.mapRoot.name = mode.id + '-map';
      this.scene.add(this.mapRoot);
      this.map = mode.mountScene(this, this.mapRoot);
      this.updateServices = mountBattlefieldServices(this.mapRoot, mode.services || [], sim);
      this.updateOverviewZoomLimit();
    }
    this.map.reset?.(sim);
    this.showStartingView();
  },

  assignUnitEquipment(unit) {
    this.outfits.set(unit, assignEquipment([unit]).get(unit));
  },

  setEntryMarker(point) {
    this.entryPoint = point;
    if (!point) this.entryMarker.hidden = true;
  },

  updateEntryMarker(camera) {
    const point = this.entryPoint;
    if (!point) return;
    const ground = this.sim.elevationAt(point.x, point.y, point);
    this.positionStageLabel(this.entryMarker, point.x, ground + 24, point.y, camera);
  },

  positionStageLabel(label, x, height, z, camera) {
    const projected = this.hudProjection.set(x, height, z).project(camera);
    const visible = Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && Math.abs(projected.z) < 1;
    label.hidden = !visible;
    if (visible) {
      label.style.left = ((projected.x + 1) * 50) + '%';
      label.style.top = ((1 - projected.y) * 50) + '%';
    }
  },

  updateCharacterFeedback(control, pose, camera) {
    const unit = control?.unit;
    const { t, mountCastTime } = this.sim;
    const casting = Boolean(unit?.castKind && unit.castDur > 0);
    const mounting = unit?.mountCastUntil > t;
    const hasProgress = casting || mounting;
    const outOfRange = control?.message === CONTROL_RANGE_MESSAGE && t < control.rangeWarningUntil;
    if (!pose || (!hasProgress && !outOfRange)) {
      if (!this.feedback.hidden) {
        this.feedback.hidden = true;
        this.feedbackText.textContent = '';
      }
      return;
    }
    this.positionStageLabel(this.feedback, pose.x, pose.top + 6, pose.z, camera);
    if (this.feedback.hidden) return;

    const kind = hasProgress ? 'cast' : 'range';
    if (this.feedback.dataset.kind !== kind) {
      this.feedback.dataset.kind = kind;
      this.castTime.hidden = this.castProgress.hidden = !hasProgress;
    }
    const text = casting ? unit.castName : mounting ? '召唤坐骑' : CONTROL_RANGE_MESSAGE;
    if (this.feedbackText.textContent !== text) this.feedbackText.textContent = text;
    if (hasProgress) {
      const until = casting ? unit.castT : unit.mountCastUntil;
      const duration = casting ? unit.castDur : mountCastTime;
      const remaining = Math.max(0, until - t);
      const time = remaining.toFixed(1) + ' 秒';
      if (this.castTime.textContent !== time) this.castTime.textContent = time;
      this.castProgress.value = 1 - remaining / duration;
    }
  },

  setField({ w, h }) {
    this.W = w;
    this.H = h;
    const scale = Math.max(w / FIELD.w, h / FIELD.h);
    this.fieldZoomLimit = 5400 * scale;
    this.controls.maxDistance = this.fieldZoomLimit;
    this.camera.far = 7500 * scale;
    this.camera.updateProjectionMatrix();
    const chaseCamera = this.battleCamera.chaseCamera;
    chaseCamera.far = this.camera.far;
    chaseCamera.updateProjectionMatrix();

    this.sun.position.set(-500 * scale, 900 * scale, -300 * scale);
    const shadow = this.sun.shadow.camera;
    shadow.left = shadow.bottom = -1100 * scale;
    shadow.right = shadow.top = 1100 * scale;
    shadow.far = 3000 * scale;
    shadow.updateProjectionMatrix();
  },

  overviewTarget() {
    return this.map?.overviewCenter ?? new THREE.Vector3(
      this.W / 2, this.sim?.groundAt(this.W / 2, this.H / 2) ?? 0, this.H / 2,
    );
  },

  overviewOffset() {
    return new THREE.Vector3(...(this.mode?.overviewOffset || [0, 900, this.H / 2 + 380]));
  },

  overviewBottomInset() {
    if (!(this.map?.overviewScale > 1) || this.container.clientWidth > 500) return 0;
    const frame = this.container.getBoundingClientRect();
    const controls = this.container.parentElement.querySelector('.camera-controls').getBoundingClientRect();
    if (!controls.height) return 0;
    return THREE.MathUtils.clamp((frame.bottom - controls.top + 6) / Math.max(1, frame.height), 0, 0.6);
  },

  updateOverviewZoomLimit() {
    const factor = this.mode?.overviewZoomLimit;
    const samples = this.map?.overviewBounds;
    if (!factor || !samples?.length) return;

    // Fit the full map independently of the current camera and the old viewport's limit.
    const { distance } = fitView(this.camera, this.overviewTarget(), this.overviewOffset().normalize(),
      samples, this.controls.minDistance, this.fieldZoomLimit, 0.05, this.overviewBottomInset());
    this.controls.maxDistance = distance * factor;
  },

  resetCamera() {
    this.battleCamera.clearInput();
    this.battleCamera.stopFollowing();
    this.battleCamera.setTacticalView(false);
    this.updateOverviewZoomLimit();
    this.battleCamera.fitOnResize = true;
    this.battleCamera.setView(() => {
      this.cameraBounds = null;
      const target = this.controls.target;
      target.copy(this.overviewTarget());
      this.camera.position.copy(target).add(this.overviewOffset());
      this.fitCamera();
    });
  },

  showStartingView() {
    if (!this.sim) return;
    const point = this.sim.spawnPoint({ side: 'p', dead: false });
    const exit = this.mode?.startingExit;
    this.startingYaw = exit ? Math.atan2(exit.x - point.x, exit.y - point.y) : Math.PI;
    this.centerTacticalView(point.x, point.y, {
      elevation: this.sim.elevationAt(point.x, point.y, point) + 12,
      startingView: true,
      startingYaw: this.startingYaw,
      startingPitch: this.mode?.startingPitch,
    });
  },

  centerTacticalView(x, z, options) {
    this.map?.clearCutaway?.();
    this.cameraBounds = null;
    this.battleCamera.centerOn(this.sim, x, z, options);
  },

  focusBounds(bounds, offset = this.mode?.focusOffset || [0, 360, 350], viewMode = 'free') {
    this.battleCamera.clearInput();
    this.battleCamera.stopFollowing(viewMode);
    if (viewMode === 'free') this.battleCamera.setTacticalView(false);
    this.battleCamera.fitOnResize = true;
    this.battleCamera.setView(() => {
      this.cameraBounds = bounds;
      const center = new THREE.Box3().setFromPoints(bounds).getCenter(new THREE.Vector3());
      this.controls.target.copy(center);
      const [dx, dy, dz] = offset;
      this.camera.position.set(center.x + dx, center.y + dy, center.z + dz);
      this.fitCamera();
    });
  },

  focusFriendlyFormation() {
    const { sim, startingYaw } = this;
    const bounds = formationBounds(sim, sim.units);
    if (bounds) this.focusBounds(bounds, [-Math.sin(startingYaw) * 260, 380, -Math.cos(startingYaw) * 260]);
  },

  trackFriendlyFormation(unitIds, dt) {
    const { sim, battleCamera } = this;
    if (!battleCamera.fitOnResize || !this.cameraBounds) return;
    const units = unitIds?.map(id => sim.unitById(id)) ?? sim.units;
    const bounds = formationBounds(sim, units);
    if (!bounds) return;
    this.cameraBounds = bounds;
    const center = bounds[0].clone().lerp(bounds.at(-1), 0.5);
    const target = this.controls.target;
    const previous = target.clone();
    target.lerp(center, 1 - Math.exp(-6 * dt));
    this.camera.position.x += target.x - previous.x;
    this.camera.position.z += target.z - previous.z;
    this.camera.lookAt(target);
    battleCamera.rememberPose();
  },

  focusPoint(x, z, elevation, range = 1, viewMode = 'free') {
    if (!this.sim || !Number.isFinite(x) || !Number.isFinite(z)) return;
    this.map?.clearCutaway?.();
    const y = Number.isFinite(elevation) ? elevation : this.sim.groundAt(x, z);
    const scale = (this.map?.focusScale ?? 1) * (Number.isFinite(range) && range > 0 ? range : 1);
    const bounds = [-82, 82].flatMap(dx => [-74, 74].map(dz =>
      new THREE.Vector3(x + dx * scale, y, z + dz * scale)));
    bounds.push(new THREE.Vector3(x, y + 68 * scale, z));
    this.focusBounds(bounds, undefined, viewMode);
  },

  focusBuilding(id, view) { return this.map?.focusBuilding?.(id, view) ?? false; },

  focusArea(id) { return this.map?.focusArea?.(id) ?? false; },

  overview() {
    this.map?.clearCutaway?.();
    this.resetCamera();
  },

  get followedUnitId() { return this.battleCamera?.followedUnitId ?? null; },

  get isChaseView() { return this.battleCamera?.isChaseView ?? false; },

  followUnit(unitId) {
    if (!this.battleCamera || window.FXDEMO) return;
    if (unitId === null || unitId === this.followedUnitId) {
      this.battleCamera.stopFollowing();
      return;
    }
    const unit = this.sim?.unitById(unitId);
    if (!unit) return;
    this.map?.clearCutaway?.();
    this.battleCamera.follow(unit, this.sim, unit.dead ? 'third-person' : 'chase');
  },

  toggleChaseView() {
    if (!this.sim || window.FXDEMO) return;
    this.battleCamera.toggleChaseView(this.sim);
  },

  canSee(entity) { return this.map?.visible?.(entity) ?? true; },

  resize() {
    const box = this.container.getBoundingClientRect();
    const w = Math.max(1, box.width), h = Math.max(1, box.height);
    this.renderer.setSize(w, h, false);
    this.castHud.resize(w, h, this.renderer.getPixelRatio());
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const chaseCamera = this.battleCamera.chaseCamera;
    chaseCamera.aspect = this.camera.aspect;
    chaseCamera.updateProjectionMatrix();
    this.updateOverviewZoomLimit();
    if (this.battleCamera.fitOnResize) this.battleCamera.setView(() => this.fitCamera());
  },

  /* 自动取景沿当前视线后退，确保地图提供的取景点全部落在画框内。 */
  fitCamera(margin = 0.05, center = this.controls?.target, blend = 1) {
    if (!this.controls || !this.sim) return;
    const target = this.controls.target;
    const dir = this.camera.position.clone().sub(target);
    if (dir.lengthSq() < 1) dir.set(0, 0.62, 0.78);
    dir.normalize();

    const samples = this.cameraBounds || this.map?.overviewBounds || [
      ...[0, this.W].flatMap(x => [0, this.H].map(z => new THREE.Vector3(x, this.sim.groundAt(x, z), z))),
      ...(this.map?.bounds || []),
    ];

    const overview = !this.cameraBounds && this.map?.overviewScale > 1;
    const fit = fitView(this.camera, overview ? this.overviewTarget() : center, dir, samples,
      this.controls.minDistance, this.controls.maxDistance, margin, overview ? this.overviewBottomInset() : 0);
    const distance = THREE.MathUtils.lerp(this.camera.position.distanceTo(target), fit.distance, blend);
    target.lerp(fit.target, blend);
    this.camera.position.copy(target).addScaledVector(dir, distance);
  },

  /* ================= pixelfx 特效 ================= */

  spawnPixelFx(event) {
    if (!this.canSee(event)) return;
    const definition = pixelEffectFor(event);
    if (!definition || !Number.isFinite(event.x) || !Number.isFinite(event.y)) return;
    if (this.fxSprites.length >= MAX_PIXEL_EFFECTS) this.removePixelFx(0);
    const effect = createPixelSprite(definition, event, ++this.fxSeed);
    const z = event.worldY ?? event.y;
    const lift = event.kind === 'hit' ? 10 : event.kind === 'splash' ? 2 : 7;
    effect.sprite.position.set(event.x, this.sim.elevationAt(event.x, z, event) + lift, z);
    this.dynamicRoot.add(effect.sprite);
    this.fxSprites.push({ ...effect, event });
  },

  removePixelFx(index) {
    const [effect] = this.fxSprites.splice(index, 1);
    this.dynamicRoot.remove(effect.sprite);
    effect.sprite.material.dispose();
    effect.texture.dispose();
  },

  updatePixelFx(dt) {
    if (!this.fxSprites.length) return;
    const sprites = this.fxSprites;
    const start = Math.max(0, sprites.indexOf(this.nextPixelFx));
    const inPaintOrder = [...sprites.slice(start), ...sprites.slice(0, start)];
    const deadline = performance.now() + PIXEL_PAINT_BUDGET_MS;
    this.nextPixelFx = null;
    for (const effect of inPaintOrder) {
      const { animation } = effect;
      const visible = this.canSee(effect.event);
      const paint = visible && performance.now() < deadline;
      const changed = animation.advance(dt, paint);
      if (animation.done) {
        this.removePixelFx(sprites.indexOf(effect));
        continue;
      }
      // 每帧继续推进动画，用下一帧的绘制预算先处理本帧延后的可见特效。
      if (visible && !paint) this.nextPixelFx ??= effect;
      effect.sprite.visible = visible;
      effect.sprite.material.opacity = animation.opacity;
      if (changed) effect.texture.needsUpdate = true;
    }
  },

  spawnSpellLink(event, visibleLeg) {
    if (!event.pts || event.pts.length < 2) return;
    const lightning = event.kind === 'chain';
    const school = lightning ? 'lightning' : event.school || 'holy';
    const travel = event.travelPoints;
    const track = Boolean(visibleLeg && travel);
    const endpoints = (track ? travel : event.pts).map(point => {
      if (track) return new THREE.Vector3(point.x, point.height + 2, point.y);
      const z = point.worldY ?? point.y;
      return new THREE.Vector3(point.x, this.sim.elevationAt(point.x, z, point) + 14, z);
    });
    const points = [];
    const legs = [];
    const shown = [];
    for (let i = 1; i < endpoints.length; i++) {
      const from = endpoints[i - 1], to = endpoints[i];
      const path = [from];
      if (lightning && from.distanceToSquared(to) >= 16) {
        const tangent = new THREE.Vector3().subVectors(to, from);
        const sideways = new THREE.Vector3(tangent.z, 0, -tangent.x).normalize();
        for (let j = 1; j < 5; j++) {
          const bend = new THREE.Vector3().lerpVectors(from, to, j / 5);
          bend.addScaledVector(sideways, j % 2 ? 3.4 : -3.4);
          bend.y += j % 2 ? 4 : -2;
          path.push(bend);
        }
      }
      path.push(to);
      if (travel) {
        const leg = { from: travel[i - 1], to: travel[i], points: path };
        legs.push(leg);
        if (track) {
          if (!visibleLeg(leg)) continue;
          shown.push(leg);
        }
      }
      for (let j = 1; j < path.length; j++) points.push(path[j - 1], path[j]);
      if (lightning && i <= 4 && path.length > 2) {
        this.spawnPixelFx({ ...event.pts[i], kind: 'hit', fxClass: event.fxClass, fxSkill: event.fxSkill, school, x: to.x, y: to.z });
      }
    }
    const flightSeen = event.shot && this.seenProjectiles.has(event.shot);
    const duration = track ? this.skillTrails.add(event, spellSchool({ school: event.travelSchool || school }),
      flightSeen ? legs.slice(1) : legs, visibleLeg) : 0;
    if (!points.length) return;
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color: projectileColors[school] ?? projectileColors.holy,
      transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const line = new THREE.LineSegments(geometry, material);
    line.renderOrder = 19;
    this.dynamicRoot.add(line);
    this.spellLinks.push({ line, points: event.pts, tracked: track, legs: track ? shown : legs,
      remaining: Math.max(lightning ? 0.25 : 0.34, (duration || 0) + 0.10) });
  },

  updateSpellLinks(dt, visibleLeg) {
    for (let i = this.spellLinks.length - 1; i >= 0; i--) {
      const link = this.spellLinks[i];
      link.remaining -= dt;
      if (link.remaining > 0 && (!link.tracked || visibleLeg)) {
        link.line.visible = visibleLeg && link.legs.length
          ? link.legs.every(visibleLeg)
          : link.points.every(point => this.canSee(point));
        link.line.material.opacity = Math.min(1, link.remaining * 5);
        continue;
      }
      this.dynamicRoot.remove(link.line);
      link.line.geometry.dispose();
      link.line.material.dispose();
      this.spellLinks.splice(i, 1);
    }
  },

  syncProjectiles(chaseUnit) {
    const shots = new Set();
    const canSee = point => this.canSee(point);
    const controlled = this.sim.control?.unit === chaseUnit ? chaseUnit : null;
    for (const shot of this.sim.shots) {
      if (shot.done || !shot.tgt || shot.tgt.dead || !this.canSee(shot.tgt)) continue;
      if (chaseUnit && (!skillPointVisible({ ...shot.origin, x: shot.originX, y: shot.originY }, chaseUnit, this.sim, canSee, shot.source || shot.from)
          || !skillPointVisible(shot.tgt, chaseUnit, this.sim, canSee, shot.tgt))) continue;
      const ownShot = shot.from === controlled && Boolean(shot.skill);
      // 飞行过短时，沿用命中轨迹补播，让贴身施放也能看见弹道。
      if (ownShot && Math.hypot(shot.tgt.x - shot.originX, shot.tgt.y - shot.originY) < shot.sp * 0.08) continue;
      shots.add(shot);
      const school = spellSchool(shot);
      let marker = this.projectiles.get(shot);
      if (!marker) {
        const material = new THREE.MeshBasicMaterial({ color: projectileColors[school] ?? projectileColors.physical });
        marker = new THREE.Mesh(this.projectileGeometry, material);
        marker.name = 'combat-projectile';
        this.dynamicRoot.add(marker);
        this.projectiles.set(shot, marker);
      }
      // 模拟中的弹道 x/y 沿用 2D 坐标；高度由实际出手点和目标脚下高度插值。
      const z = shot.y + 6;
      const traveled = Math.hypot(shot.x - shot.originX, z - shot.originY);
      const left = Math.hypot(shot.tgt.x - shot.x, shot.tgt.y - z);
      const progress = traveled / Math.max(1, traveled + left);
      const targetY = this.sim.elevationAt(shot.tgt.x, shot.tgt.y, shot.tgt) + 12;
      marker.position.set(shot.x, THREE.MathUtils.lerp(shot.originHeight, targetY, progress), z);
      const direction = new THREE.Vector3(shot.tgt.x - shot.x, targetY - marker.position.y, shot.tgt.y - z);
      if (!chaseUnit || this.chaseFrustum.containsPoint(marker.position)) this.seenProjectiles.add(shot);
      direction.normalize();
      if (direction.lengthSq() > 0) marker.quaternion.setFromUnitVectors(PROJECTILE_UP, direction);
      const tail = ownShot || shot.source ? Math.min(20, traveled) / 2 : 0;
      const width = ownShot || shot.source ? 2.6 : 1.7;
      marker.position.addScaledVector(direction, -tail);
      marker.scale.set(width, (school === 'physical' ? 6 : 5) + tail, width);
    }
    for (const [shot, marker] of this.projectiles) {
      if (shots.has(shot)) continue;
      this.dynamicRoot.remove(marker);
      marker.material.dispose();
      this.projectiles.delete(shot);
    }
  },

  /* ================= 每帧渲染 ================= */

  render(now, dt, sim, mode, {
    allowIdleFollow = false, allowOccludedFreeView = false, showCastLabels = true,
    avoidObstacles = Boolean(this.battleWrap?.hasAttribute('data-training')),
  } = {}) {
    if (!this.renderer || !this.figures) return;
    this.showBattle(mode, sim);
    const chaseUnit = this.battleCamera.chaseUnit(sim, () => this.overview());
    if (this.chaseViewer !== chaseUnit) {
      this.skillTrails.clear();
      for (const link of this.spellLinks) if (link.tracked) link.remaining = 0;
      this.seenProjectiles = new WeakSet();
      this.chaseViewer = chaseUnit;
    }
    const control = sim.control?.unit === chaseUnit ? sim.control : null;
    this.map.update?.(sim, now);
    const units = sim.units.filter(unit => this.canSee(unit)
      && (!chaseUnit || unit.side === chaseUnit.side || !unit.stealth || !sim.isHidden(unit, chaseUnit)));
    const jumper = sim.control?.unit;
    const jumpProgress = jumper ? sim.controlJumpProgress(jumper) : null;
    const canSee = point => this.canSee(point);
    const detailView = {
      camera: this.battleCamera.activeCamera,
      viewportHeight: this.renderer.domElement.clientHeight,
      followed: chaseUnit ?? sim.unitById(this.followedUnitId),
      startingYaw: this.startingYaw,
      canSee,
      waterDepthAt: sim.waterDepthAt,
      controlJump: jumpProgress == null ? null : { unit: jumper, progress: jumpProgress, lift: sim.controlJumpHeight(jumper) },
      showChaseModel: chaseUnit ? pose => {
        if (avoidObstacles) this.cameraOcclusion ??= new CameraOcclusion(this.mapRoot);
        this.battleCamera.updateChasePose(pose, control?.pitch, dt, avoidObstacles ? this.cameraOcclusion : undefined);
        return !this.battleCamera.chaseAtEye;
      } : undefined,
    };
    const chasePose = this.figures.sync(units, sim.t, sim.elevationAt, sim.totems, chaseUnit, detailView);
    const unitYaw = unit => this.figures.views.get(unit)?.state.renderedYaw;
    const unitJumpTop = unit => this.figures.views.get(unit)?.state.jumpTop;
    this.map.syncFlags?.(sim, now, { unitYaw, unitJumpTop, chaseUnit, chasePose });
    const overviewScale = this.map.overviewScale ?? 1;
    const followed = this.battleCamera.update(dt, sim, this.W, this.H, overviewScale, {
      now, allowIdleFollow: allowIdleFollow && !sim.control?.unit,
      minimapDragging: this.minimap?.pointer != null, units, canSee,
      unitYaw,
      getOcclusion: () => this.cameraOcclusion ??= new CameraOcclusion(this.mapRoot),
      framedFocus: Boolean(this.cameraBounds && this.battleCamera.fitOnResize),
      allowOccludedFreeView,
      avoidObstacles,
      restoreOverview: () => this.overview(),
    });
    this.updateServices?.(sim, this.battleCamera.activeCamera, canSee, now);
    const visibleLeg = chaseUnit ? leg => skillLegVisible(leg, chaseUnit, sim, canSee) : null;
    if (chaseUnit) {
      const camera = this.battleCamera.activeCamera;
      camera.updateMatrixWorld();
      this.chaseFrustum.setFromProjectionMatrix(this.chaseClip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }

    this.syncOrderLines(Boolean(chaseUnit));

    /* --- 物资箱 --- */
    this.syncCrates(now);

    /* --- 恶魔之门 --- */
    this.syncGates(now);

    /* --- 图腾 --- */
    this.syncTotems(now);

    /* --- 兽王猎宠物 --- */
    this.syncPets(now, chaseUnit);

    this.updateCharges();
    this.updateBreaths();
    this.updateWingsFx();

    const visibleTravel = visibleLeg || (({ from, to }) => canSee(from) && canSee(to));
    this.dispatchFx(visibleLeg, visibleTravel);
    this.skillTrails.update(dt, visibleTravel);
    this.syncSceneSpells();
    this.syncProjectiles(chaseUnit);

    /* --- 推进 pixelfx --- */
    this.updatePixelFx(dt);
    this.updateSpellLinks(dt, visibleLeg);

    const ringUnit = chaseUnit ? this.controlTarget : followed;
    this.followRing.visible = Boolean(ringUnit && !ringUnit.dead && this.canSee(ringUnit)
      && (!chaseUnit || sim.targetableForControl(chaseUnit, ringUnit) && sim.canAffect(chaseUnit, ringUnit)));
    if (this.followRing.visible) {
      const { x, y } = ringUnit;
      const floor = sim.elevationAt(x, y, ringUnit);
      this.followRing.position.set(x, floor + 1.5, y);
      this.followRing.material.color.setHex(chaseUnit ? 0xff3d30 : 0xffe09a);
      const slopeX = chaseUnit ? (sim.elevationAt(x + 4, y, ringUnit) - sim.elevationAt(x - 4, y, ringUnit)) / 8 : 0;
      const slopeZ = chaseUnit ? (sim.elevationAt(x, y + 4, ringUnit) - sim.elevationAt(x, y - 4, ringUnit)) / 8 : 0;
      this.followRing.rotation.set(Math.atan(-slopeZ), 0, Math.atan(slopeX));
    }
    const camera = this.battleCamera.activeCamera;
    const target = this.battleCamera.activeTarget;
    const distance = chaseUnit ? 0 : camera.position.distanceTo(target);
    this.scene.fog.near = Math.max(1600, distance - 250 * overviewScale);
    this.scene.fog.far = Math.max(2600, distance + 1500 * overviewScale);
    this.sky.material.uniforms.time.value = now / 1000;
    this.renderer.render(this.scene, camera);
    this.minimap?.render(now, {
      visible: !this.isChaseView && !window.FXDEMO && !this.battleWrap?.hasAttribute('data-training'),
      sim, mode, camera, target, units, canSee,
    });
    this.updateEntryMarker(camera);
    this.updateCharacterFeedback(control, chasePose, camera);
    const castLabelsVisible = showCastLabels && !chaseUnit && distance <= (mode.castLabelDistance ?? Infinity);
    if (castLabelsVisible) this.castHud.render(sim, camera, now, sim.elevationAt, entity => this.canSee(entity));
    else if (this.castLabelsVisible) this.castHud.reset();
    this.castLabelsVisible = castLabelsVisible;
  },

  // 一条模拟事件只派发一次，范围、弹射和治疗各走自己的表现。
  dispatchFx(visibleLeg, visibleTravel) {
    for (const event of this.sim.fx) {
      if (event._v3) continue;
      event._v3 = true;
      if (event.kind === 'skillTravel') {
        if ((visibleLeg || event.summon) && (!event.shot || !this.seenProjectiles.has(event.shot))) {
          const ownShot = event.shot && event.shot.from === this.sim.control?.unit;
          const leg = skillTrailLeg(event.from, event.to, event.travelStyle === 'slash' || ownShot);
          this.skillTrails.add(event, spellSchool(event), [leg], visibleTravel);
        }
        continue;
      }
      if (visibleLeg && event.travelPoints) {
        this.spawnSpellLink(event, visibleLeg);
        continue;
      }
      if (!(event.pts ? event.pts.every(point => this.canSee(point)) : this.canSee(event))) continue;
      if (event.kind === 'chain' || event.kind === 'healchain' || event.kind === 'beam') {
        this.spawnSpellLink(event);
      } else if (event.kind === 'breath') {
        this.spawnBreathFx(event);
      } else if (event.kind === 'typhoon') {
        const effect = sceneEffectFor(event);
        if (effect) this.sceneCasts.push({
          key: event, point: event, effect, r: event.r, dx: event.dx, dy: event.dy, knock: event.kn,
          start: this.sim.t, until: this.sim.t + TYPHOON_DURATION, short: true,
        });
      } else if (event.kind === 'charge') {
        this.spawnChargeFx(event);
      } else if (event.kind === 'wings') {
        this.spawnWingsFx(event);
      } else {
        this.spawnPixelFx(event);
      }
    }
  },

  /* --- 蓄力吐息：60° 锥形洪流（湮灭熔岩 / 恩护翡翠），满蓄更宽更亮 --- */
  spawnBreathFx(event) {
    const heal = !!event.heal;
    const color = heal ? 0x67e8c8 : (event.full ? 0xff7a3c : 0xe0664a);
    const len = event.len || 18 * 2.5;
    const spread = (event.full ? 0.62 : 0.52);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(Math.tan(spread) * len * 0.55, len, 24, 1, true),
      new THREE.MeshBasicMaterial({
        color, transparent: true, opacity: heal ? 0.30 : 0.42,
        side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
      })
    );
    cone.renderOrder = 17;
    cone.rotation.order = 'YXZ';
    cone.rotation.y = -event.ang + Math.PI / 2;
    cone.rotation.x = Math.PI / 2;
    cone.position.set(event.x, this.sim.elevationAt(event.x, event.y, event) + 5, event.y);
    this.dynamicRoot.add(cone);
    this.breaths.push({ cone, t0: this.sim.t, dur: 0.6, heal, base: heal ? 0.30 : 0.42 });
  },

  updateBreaths() {
    for (let i = this.breaths.length - 1; i >= 0; i--) {
      const b = this.breaths[i];
      const p = (this.sim.t - b.t0) / b.dur;
      if (!(p >= 0) || p >= 1) {
        b.cone.removeFromParent();
        b.cone.geometry.dispose();
        b.cone.material.dispose();
        this.breaths.splice(i, 1);
        continue;
      }
      b.cone.material.opacity = b.base * Math.max(0, 1 - p);
      b.cone.scale.setScalar(0.55 + 0.45 * Math.min(1, p * 3));
    }
  },

  syncSceneSpells() {
    const { sim } = this;
    this.sceneCasts = this.sceneCasts.filter(cast => sim.t < cast.until);
    const sources = [...this.sceneCasts];
    for (const zone of sim.zones) {
      if (sim.t >= zone.until || this.skillTrails.has(zone.travel)) continue;
      const effect = zone.kind === 'freeze' ? FREEZE_ZONE : sceneEffectFor(zone);
      if (effect) sources.push({
        key: zone, point: zone, effect, r: zone.r, until: zone.until, dx: zone.dx, dy: zone.dy,
      });
    }
    for (const unit of sim.units) {
      if (unit.dead || sim.t >= unit.auraT || !unit.auraVisual?.fxScene) continue;
      const effect = sceneEffectFor(unit.auraVisual);
      if (effect) sources.push({
        key: unit.auraVisual, point: unit, effect, r: unit.auraR || 90, until: unit.auraT,
        dx: unit.face || 1, dy: 0,
      });
    }
    this.sceneSpells.sync(sim.t, sources);
  },

  /* --- 冲锋残影：从起点到落点拉一条渐隐的残影带 + 落点小尘土 ---
     没有 它冲锋和瞬移没区别；有了这条带，冲了多远、朝哪个冲一眼可见。 */
  spawnChargeFx(event) {
    const dx = event.x2 - event.x, dz = event.y2 - event.y;
    const len = Math.max(6, Math.hypot(dx, dz));
    const gy = this.sim.elevationAt((event.x + event.x2) / 2, (event.y + event.y2) / 2, event);
    const trail = new THREE.Mesh(
      new THREE.BoxGeometry(7, 12, len),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(event.color || '#ffffff'),
        transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending,
      })
    );
    trail.position.set((event.x + event.x2) / 2, gy + 7, (event.y + event.y2) / 2);
    trail.rotation.y = Math.atan2(dx, dz);
    trail.renderOrder = 17;
    this.dynamicRoot.add(trail);
    this.charges.push({ trail, point: event, t0: this.sim.t, dur: 0.45 });
  },

  updateCharges() {
    for (let i = this.charges.length - 1; i >= 0; i--) {
      const c = this.charges[i];
      const p = (this.sim.t - c.t0) / c.dur;
      if (!(p >= 0) || p >= 1) {
        this.dynamicRoot.remove(c.trail);
        c.trail.geometry.dispose();
        c.trail.material.dispose();
        this.charges.splice(i, 1);
        continue;
      }
      c.trail.visible = this.canSee(c.point);
      c.trail.material.opacity = 0.5 * (1 - p);
      c.trail.scale.x = 1 - 0.55 * p;   // 残影往中间收窄，像被风扯散
    }
  },

  /* --- 跳落差展翅：DH / 龙人 / 鸟德落地时两片翅膀展开再收拢 ---
     滑翔类职业跳下来不该和战士一样「啪叽」砸地；翅膀给足仪式感。 */
  spawnWingsFx(event) {
    const wingColor = event.cls === 'bdruid' ? 0xc9a6ff
      : event.cls === 'devastation' || event.cls === 'preservation' ? 0x67e8c8
      : 0xa330c9;   // DH 的邪能紫
    const grp = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: wingColor, transparent: true, opacity: 0.62,
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.quadraticCurveTo(14, 8, 22, 4);
    wingShape.quadraticCurveTo(13, 2.6, 0, -3);
    wingShape.closePath();
    const geo = new THREE.ShapeGeometry(wingShape);
    const wings = [];
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(geo, mat);
      w.scale.x = side;
      grp.add(w);
      wings.push(w);
    }
    grp.position.set(event.x, this.sim.elevationAt(event.x, event.y, event) + 20, event.y);
    grp.renderOrder = 18;
    this.dynamicRoot.add(grp);
    this.wingsFx.push({ grp, wings, mat, geo, point: event, t0: this.sim.t, dur: event.dur || 1.2 });
  },

  updateWingsFx() {
    for (let i = this.wingsFx.length - 1; i >= 0; i--) {
      const w = this.wingsFx[i];
      const p = (this.sim.t - w.t0) / w.dur;
      if (!(p >= 0) || p >= 1) {
        this.dynamicRoot.remove(w.grp);
        w.geo.dispose();
        w.mat.dispose();
        this.wingsFx.splice(i, 1);
        continue;
      }
      /* 展开（0→0.3）→ 展翅保持并轻扇（0.3→0.75）→ 收拢渐隐（0.75→1） */
      let spread, lift;
      if (p < 0.3) { spread = p / 0.3; lift = 6 * spread; }
      else if (p < 0.75) { spread = 1; lift = 6 + Math.sin((p - 0.3) * 14) * 2; }
      else { spread = 1 - (p - 0.75) / 0.25; lift = 6 * spread; }
      for (const wing of w.wings) {
        wing.scale.y = 0.6 + 0.4 * spread;
        wing.rotation.y = (1 - spread) * 1.1 + Math.sin(p * 18) * 0.1 * spread;
      }
      w.grp.visible = this.canSee(w.point);
      w.grp.position.y = this.sim.elevationAt(w.grp.position.x, w.grp.position.z, w.point) + 20 + lift;
      w.grp.rotation.x = -(1 - spread) * 0.5;
      w.mat.opacity = 0.62 * spread;
    }
  },

  /* ================= 我方去向虚线 =================
     每个在编单位一条 LineSegments（14 段虚线 + 2 段箭头），几何体预分配、
     只更新 position，绝不每帧新建；按地形高度采样贴地，桥面/高台不会穿模。
     有命令 = 命令色高亮 + 下发 0.6 秒瞬闪；没命令 = 淡灰（AI 日常分岗）。
     三档：0 关 / 1 仅赶路（默认，防糊屏）/ 2 全部。 */
  syncOrderLines(hide = false) {
    if (!this.orderLines) this.orderLines = new Map();
    if (hide) {
      for (const { line } of this.orderLines.values()) line.visible = false;
      return;
    }
    let mode = this.orderLineMode == null ? 1 : this.orderLineMode;
    if (this.sim.lineMode === 0) mode = 0;       // sim 层总开关（headless 也能关）
    const SEG = 14, PTS = (SEG + 2) * 2;
    const alive = new Set();
    if (mode !== 0) {
      for (const u of this.sim.units) {
        if (u.dead || u.side !== 'p' || !this.canSee(u)) continue;
        const t = this.sim.lineTarget(u);
        if (!t) continue;
        const len = Math.hypot(t.x - u.x, t.y - u.y);
        if (mode === 1 && len <= t.r + 40) continue;
        let rec = this.orderLines.get(u.id);
        if (!rec) {
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position',
            new THREE.BufferAttribute(new Float32Array(PTS * 3), 3));
          const mat = new THREE.LineBasicMaterial({
            transparent: true, opacity: 0.4, depthWrite: false,
          });
          const line = new THREE.LineSegments(geo, mat);
          line.frustumCulled = false;
          this.dynamicRoot.add(line);
          rec = { line, geo, mat };
          this.orderLines.set(u.id, rec);
        }
        alive.add(u.id);
        rec.line.visible = true;
        const pos = rec.geo.attributes.position.array;
        rec.mat.color.setHex(t.ordered
          ? (ORDER_COLORS[t.verb] || 0xe0d2a0) : 0x93a88f);
        const since = this.sim.t - t.flashAt;
        rec.mat.opacity = (t.ordered && since >= 0 && since < 0.6)
          ? 0.95 - since * 0.7
          : (t.ordered ? 0.52 : 0.19);
        let k = 0;
        const put = (x, y) => {
          pos[k++] = x;
          pos[k++] = this.sim.elevationAt(x, y, u) + 3.2;
          pos[k++] = y;
        };
        for (let s = 0; s < SEG; s++) {
          const a0 = s / SEG, a1 = a0 + 0.56 / SEG;
          put(u.x + (t.x - u.x) * a0, u.y + (t.y - u.y) * a0);
          put(u.x + (t.x - u.x) * a1, u.y + (t.y - u.y) * a1);
        }
        /* 末端小箭头：从目标圈边往回画两翼，指出「往哪去」 */
        const ang = Math.atan2(t.y - u.y, t.x - u.x);
        const ax = t.x - Math.cos(ang) * t.r * 0.55;
        const ay = t.y - Math.sin(ang) * t.r * 0.55;
        for (const side of [-1, 1]) {
          put(ax, ay);
          const wa = ang + Math.PI + side * 0.42;
          put(ax + Math.cos(wa) * 15, ay + Math.sin(wa) * 15);
        }
        rec.geo.attributes.position.needsUpdate = true;
        rec.geo.setDrawRange(0, PTS);
      }
    }
    /* 死亡 / 复活传送 / 命令取消 / 切换模式 → 清掉幽灵虚线 */
    for (const [id, rec] of this.orderLines) {
      if (alive.has(id)) continue;
      rec.line.removeFromParent();
      rec.geo.dispose(); rec.mat.dispose();
      this.orderLines.delete(id);
    }
  },

  /* --- 据点占领圈：透明环 + 占领进度 --- */
  placeGroundRing(ring, x, z, point, heading = 0) {
    const geometry = ring.geometry;
    geometry.rotateX(-Math.PI / 2);
    if (heading) geometry.rotateY(heading);
    const points = geometry.attributes.position;
    for (let i = 0; i < points.count; i++) {
      points.setY(i, this.sim.elevationAt(x + points.getX(i), z + points.getZ(i), point) + 0.7);
    }
    ring.position.set(x, 0, z);
  },

  /* --- 战斗宠物（猎人宠物 / 邪DK食尸鬼，按 summonModel 分型） --- */
  makePet(p) {
    const id = p.summonModel || 'pet';
    const factory = id === 'ghoul' ? createGhoulModel : createPetModel;
    const { grp, legs, jaw, mats } = factory(skillModelAppearance('summon-models', p.ownerCls, id));
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(10.6, 12.8, 24),
      new THREE.MeshBasicMaterial({ color: 0x5b9bd8, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.9;
    grp.add(ring);

    // 血条：只在掉血时显示，和单位血条同一套画法
    const canvas = document.createElement('canvas');
    canvas.width = 64; canvas.height = 10;
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    const bar = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
    bar.scale.set(26, 4, 1);
    bar.position.y = 25;
    bar.renderOrder = 10;
    bar.visible = false;
    grp.add(bar);

    this.dynamicRoot.add(grp);
    return { grp, legs, jaw, ring, bar, tex, ctx: canvas.getContext('2d'), mats, yaw: 0, lastFill: -1 };
  },

  syncPets(now, chaseUnit) {
    const seen = new Set();
    for (const p of (this.sim.pets || [])) {
      seen.add(p);
      let m = this.petMeshes.get(p);
      if (!m) { m = this.makePet(p); this.petMeshes.set(p, m); }
      const gone = p.state === 'dead';
      m.grp.visible = !gone && this.canSee(p);
      if (gone) continue;

      /* 朝向：咬人时盯目标，其余时候跟主人的方向一致。
         p.tgt 存的是单位 id（数字），要回表拿坐标。 */
      const owner = this.sim.unitById(p.owner);
      const target = (p.state === 'attack' && p.tgt) ? this.sim.unitById(p.tgt) : null;
      const face = target || owner;
      let yaw = m.yaw;
      if (face) {
        const want = Math.atan2(face.x - p.x, face.y - p.y);
        let d = want - yaw;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        yaw += d * 0.22;
      }
      m.yaw = yaw;

      const floor = this.sim.elevationAt(p.x, p.y, p);
      const lunge = companionLunge(this.sim.t - p.strike?.time);
      const bob = p.moving ? Math.abs(Math.sin(now / 95)) * 1.8 : Math.sin(now / 400 + p.id) * 0.7;
      const attackYaw = lunge ? p.strike.yaw : yaw;
      m.grp.position.set(p.x + Math.sin(attackYaw) * lunge * 5, floor + bob + lunge * 2,
        p.y + Math.cos(attackYaw) * lunge * 5);
      m.grp.rotation.set(-lunge * 0.18, attackYaw, 0, 'YXZ');
      animatePetModel(m, now, p.moving ? 1 : 0.08, lunge);

      // 召回态半透明，对应 2D 版的虚线圈
      const alpha = p.state === 'recall' ? 0.5 : 1;
      for (const mat of m.mats) {
        mat.transparent = alpha < 1;
        mat.opacity = alpha;
      }
      m.ring.visible = !chaseUnit;
      m.ring.material.color.set(p.side === 'p' ? 0x5b9bd8 : 0xc4553c);
      m.ring.material.opacity = p.state === 'recall' ? 0.22 : 0.5;

      m.bar.visible = chaseUnit ? chaseUnit.side !== p.side : p.hp < p.maxHp - 0.5;
      m.bar.material.depthTest = Boolean(chaseUnit);
      if (m.bar.visible) {
        const color = chaseUnit ? '#e56752' : p.side === 'p' ? '#66b0e6' : '#d06a4c';
        const fill = Math.round(60 * Math.max(0, p.hp / p.maxHp));
        if (fill !== m.lastFill || color !== m.lastColor) {
          m.lastFill = fill;
          m.lastColor = color;
          const ctx = m.ctx;
          ctx.clearRect(0, 0, 64, 10);
          ctx.fillStyle = 'rgba(0,0,0,.72)';
          ctx.fillRect(0, 0, 64, 10);
          ctx.fillStyle = color;
          ctx.fillRect(1, 1, fill, 8);
          m.tex.needsUpdate = true;
        }
      }
    }
    for (const [p, m] of this.petMeshes) {
      if (!seen.has(p)) {
        disposeObjects(m.grp);
        this.dynamicRoot.remove(m.grp);
        this.petMeshes.delete(p);
      }
    }
  },

  /* --- 箱盖小标记：疗愈=一片叶子 / 疾行=一双飞翼短靴 / 锋锐=一把大宝剑。
     2D 时代箱盖上就有剪影小图标，3D 里用低模几何还原 —— 立在箱盖上，
     跟着箱子一起旋转，远处一眼分清是哪种物资。 */
  makeCrateIcon(kind) {
    const grp = new THREE.Group();
    const leafMat = new THREE.MeshLambertMaterial({ color: 0x5cbf62 });
    const stemMat = new THREE.MeshLambertMaterial({ color: 0x3a7a3e });
    const bootMat = new THREE.MeshLambertMaterial({ color: 0x6a5a3c });
    const wingMat = new THREE.MeshLambertMaterial({
      color: 0xe8f2ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide });
    const steelMat = new THREE.MeshLambertMaterial({ color: 0xc8d5d5 });
    const goldMat = new THREE.MeshLambertMaterial({ color: 0xd0a94e });
    if (kind === 'heal') {
      /* 叶子：压扁的球体 + 短叶柄，斜插在箱盖上 */
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(4.2, 8, 6), leafMat);
      leaf.scale.set(1.15, 0.32, 0.62);
      leaf.position.set(1.1, 1.6, 0);
      leaf.rotation.z = -0.5;
      grp.add(leaf);
      const stem = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.6, 0.9), stemMat);
      stem.position.set(-1.9, 1.0, 0);
      stem.rotation.z = 0.5;
      grp.add(stem);
    } else if (kind === 'spd') {
      /* 飞翼短靴：两只小靴子，鞋跟各挂一片白翅膀 */
      for (const side of [-1, 1]) {
        const boot = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.2, 4.6), bootMat);
        boot.position.set(side * 2.4, 1.7, 0);
        grp.add(boot);
        const toe = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.4, 1.6), bootMat);
        toe.position.set(side * 2.4, 1.1, 2.9);
        grp.add(toe);
        const wingGeo = new THREE.Shape();
        wingGeo.moveTo(0, 0);
        wingGeo.quadraticCurveTo(4.5, 2.6, 7, 1.2);
        wingGeo.quadraticCurveTo(4, 0.6, 0, -1.2);
        wingGeo.closePath();
        const wing = new THREE.Mesh(new THREE.ShapeGeometry(wingGeo), wingMat);
        wing.position.set(side * 3.4, 2.8, -1.6);
        wing.rotation.y = side * 0.9;
        grp.add(wing);
      }
    } else {
      /* 大宝剑：剑身 + 护手 + 柄头，斜插在箱盖上 */
      const blade = new THREE.Mesh(new THREE.BoxGeometry(1.7, 9.5, 0.8), steelMat);
      blade.position.set(0, 5.6, 0);
      grp.add(blade);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.4, 4), steelMat);
      tip.position.y = 11.4;
      grp.add(tip);
      const guard = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.1, 1.3), goldMat);
      guard.position.y = 0.8;
      grp.add(guard);
      const hilt = new THREE.Mesh(new THREE.BoxGeometry(1.1, 2.6, 1.1), bootMat);
      hilt.position.y = -1.4;
      grp.add(hilt);
      const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.9, 6, 5), goldMat);
      pommel.position.y = -2.9;
      grp.add(pommel);
      grp.rotation.z = 0.34;
    }
    return grp;
  },

  /* --- 物资箱：小木箱 + 底光 + 箱盖标记 --- */
  syncCrates(now) {
    const seen = new Set();
    for (const c of (this.sim.crates || [])) {
      if (c.taken) continue;
      seen.add(c);
      let m = this.crateMeshes.get(c);
      if (!m) {
        const ty = crateTypeOf(c.kind);
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(16, 14, 16),
          new THREE.MeshLambertMaterial({ color: 0x8a6236 })
        );
        box.castShadow = true;
        const glow = new THREE.Mesh(
          new THREE.CircleGeometry(22, 20),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(ty.color), transparent: true, opacity: 0.3 })
        );
        glow.rotation.x = -Math.PI / 2;
        glow.position.y = 0.3;
        const grp = new THREE.Group();
        grp.add(box); grp.add(glow);
        this.dynamicRoot.add(grp);
        this.crateMeshes.set(c, { grp, box, glow });
        /* 箱盖标记挂在 box 上：跟着箱子一起旋转，立在箱盖顶面 */
        const icon = this.makeCrateIcon(c.kind === 'heal' ? 'heal' : c.kind === 'spd' ? 'spd' : 'dmg');
        icon.position.y = 7.4;
        box.add(icon);
        m = this.crateMeshes.get(c);
      }
      const bob = Math.sin(now / 450 + c.bob) * 2.2;
      m.grp.position.set(c.x, this.sim.elevationAt(c.x, c.y, c) + 9 + bob, c.y);
      m.box.rotation.y = now / 1400;
    }
    for (const [c, m] of this.crateMeshes) {
      if (seen.has(c)) continue;
      this.dynamicRoot.remove(m.grp);
      m.grp.traverse(child => {
        child.geometry?.dispose();
        child.material?.dispose();
      });
      this.crateMeshes.delete(c);
    }
  },

  /* --- 恶魔之门：邪能石门框 + 漩涡门面 + 上升邪能粒子（参考魔兽恶魔传送门） --- */
  makeGatePortal: createGatePortal,

  /* --- 恶魔之门同步：A/B 两座门 + 朝向互指 + 到期前闪烁 --- */
  syncGates(now) {
    const seen = new Set();
    for (const gate of (this.sim.gates || [])) {
      seen.add(gate);
      let rec = this.gateMeshes.get(gate);
      if (!rec) {
        const { color, scale } = skillModelAppearance('summon-models', gate.ownerCls, 'portal');
        const aGrp = this.makeGatePortal(color || gate.color, scale);
        const bGrp = this.makeGatePortal(color || gate.color, scale);
        this.dynamicRoot.add(aGrp.grp);
        this.dynamicRoot.add(bGrp.grp);
        rec = this.gateMeshes.set(gate, { aGrp, bGrp }).get(gate);
      }
      /* 摆位：贴地 + 门面正对 A→B 连线（从门里穿过即奔向另一端） */
      const dx = gate.b.x - gate.a.x, dy = gate.b.y - gate.a.y;
      const yaw = Math.atan2(dx, dy);
      const left = Math.max(0, gate.until - this.sim.t);
      const flicker = left < 4 ? 0.45 + Math.abs(Math.sin(now / 160)) * 0.55 : 1;
      for (const [pt, r] of [[gate.a, rec.aGrp], [gate.b, rec.bGrp]]) {
        r.grp.position.set(pt.x, this.sim.elevationAt(pt.x, pt.y, pt), pt.y);
        r.grp.rotation.y = yaw;
        r.grp.visible = this.canSee(pt);
        animateGatePortal(r, now, flicker);
      }
    }
    for (const [gate, rec] of this.gateMeshes) {
      if (seen.has(gate)) continue;
      disposeSummonModel(rec.aGrp);
      disposeSummonModel(rec.bGrp);
      this.gateMeshes.delete(gate);
    }
  },

  syncTotems(now) {
    const seen = new Set();
    for (const o of (this.sim.totems || [])) {
      if (o.kind === 'wolves') continue;
      seen.add(o);
      let m = this.totemMeshes.get(o);
      if (!m) {
        m = createTotemModel(o.kind, { color: o.color, ...skillModelAppearance('summon-models', o.ownerCls, o.kind) });
        this.dynamicRoot.add(m.grp);
        this.totemMeshes.set(o, m);
      }
      m.grp.visible = this.canSee(o);
      m.grp.position.set(o.x, this.sim.elevationAt(o.x, o.y, o), o.y);
      if (m.grp.visible) {
        if (o.strike) m.grp.rotation.y = o.strike.yaw;
        m.animate(now, companionLunge(this.sim.t - o.strike?.time));
      }
    }
    for (const [o, m] of this.totemMeshes) {
      if (seen.has(o)) continue;
      disposeSummonModel(m);
      this.totemMeshes.delete(o);
    }
  },
};

window.V3 = V3;
export { V3 };
