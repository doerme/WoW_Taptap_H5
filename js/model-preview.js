import * as THREE from 'three';
import { OrbitControls } from '../lib/three/addons/controls/OrbitControls.js';
import { defaultEquipment, UnitFigures } from './unit-figures.js';
import { modelScale, unitForm, unitModelHeight } from './unit-forms.js';
import { isWearableForm } from './unit-biped.js';
import { animateGatePortal, animatePetModel, companionLunge, createGatePortal, createGhoulModel, createPetModel, createTotemModel, disposeSummonModel } from './summon-models.js';

const PREVIEW_CAST_TIME = 1.5;
const PREVIEW_RELEASE_TIME = 0.30;
const PREVIEW_CAST_PAUSE = 0.75;

export function createModelPreview(panel) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x111810);
  const camera = new THREE.PerspectiveCamera(33, 1, 1, 500);
  const halfFovSlope = Math.tan(camera.fov * Math.PI / 360);
  camera.position.set(58, 42, 86);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.domElement.setAttribute('aria-label', '角色模型预览');
  panel.append(renderer.domElement);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 15, 0);
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.minDistance = 48;
  controls.maxDistance = 190;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xc4d9ff, 0x555143, 2));
  const keyLight = new THREE.DirectionalLight(0xffe6ba, 2.4);
  keyLight.position.set(30, 60, 36);
  scene.add(keyLight);
  const ground = new THREE.GridHelper(140, 14, 0x535d42, 0x2e382d);
  scene.add(ground);

  let appearance, outfit, unit, summon, framing, frameRequest, pose = 'idle', poseStart = 0;
  const figures = new UnitFigures(scene, 1, {
    modelFor: () => appearance || {}, equipmentFor: () => outfit, showIndicators: false, forceEquipmentDetail: true,
    summonFor: () => summon?.appearance || {},
  });
  const floor = () => 0;

  function previewHandGlowSchool(cls) {
    const { attacks = [], burst, heal } = CLASSES[cls].skills || {};
    const spell = [...attacks, burst, heal].find(skill => skill?.cast) || heal || burst;
    return spell?.handGlowSchool || spell?.fxSchool || spell?.style || (spell === heal && heal ? 'holy' : 'arcane');
  }
  new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = panel;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    if (frameRequest) frameCamera(...frameRequest);
  }).observe(panel);

  function frameCamera(height, distance, targetRatio = 0.45, halfWidth = 0) {
    frameRequest = [height, distance, targetRatio, halfWidth];
    const fitDistance = Math.max(distance, halfWidth / (halfFovSlope * camera.aspect));
    const key = height + '/' + fitDistance + '/' + targetRatio;
    if (framing === key) return;
    framing = key;
    controls.maxDistance = Math.max(190, fitDistance);
    const offset = camera.position.clone().sub(controls.target).setLength(fitDistance);
    controls.target.y = height * targetRatio;
    camera.position.copy(controls.target).add(offset);
    controls.update();
  }

  function showUnit(cls, settings, action, equipment, fitting, modelGender) {
    if (unit?.cls !== cls) {
      unit = { id: 1, cls, role: CLASSES[cls].role, side: 'p', x: 0, y: 0, castStyle: previewHandGlowSchool(cls) };
    }
    unit.cloneT = 0;
    unit.modelGender = modelGender;
    appearance = settings;
    outfit = equipment;
    unit.mounted = action === 'ride';
    const form = unitForm(unit, 0, settings || {});
    const height = unitModelHeight(unit, 0, settings || {}, form);
    const grip = outfit?.weaponLoadout?.grip ?? settings?.equipment?.grip ?? defaultEquipment(unit, form).grip;
    const needsRoom = !unit.mounted && isWearableForm(form) && (grip === 'twoHanded' || grip === 'staff');
    const padding = needsRoom ? 12 : fitting ? 5 : 8;
    const distance = Math.max(fitting ? 64 : 100, (height / 2 + padding) / halfFovSlope);
    const gait = action === 'run' || action === 'walk';
    const halfWidth = gait && ['bear', 'cat', 'wolf'].includes(form) ? 24 * modelScale(form, settings) : 0;
    frameCamera(height, distance, needsRoom ? 0.54 : 0.45, halfWidth);
    if (pose !== action) {
      pose = action;
      poseStart = performance.now() / 1000;
    }
  }

  function clearSummon() {
    if (!summon) return;
    for (const model of summon.models) disposeSummonModel(model);
    summon = undefined;
  }

  function frame(timestamp) {
    requestAnimationFrame(frame);
    if ((!unit && !summon) || panel.hidden) return;
    const now = timestamp / 1000;
    if (unit) animateUnit(now);
    else if (['wolves', 'skelWarrior', 'skelMage'].includes(summon.id)) {
      for (const wolf of summon.pack.members) wolf.strike = { time: now - ((now + wolf.id * 0.22) % 1.8), yaw: wolf.yaw };
      figures.sync([], now, floor, [summon.pack]);
    } else for (const model of summon.models) model.animate(timestamp);
    controls.update();
    renderer.render(scene, camera);
  }

  function animateUnit(now) {
    const elapsed = Math.max(0, now - poseStart);
    const showSpell = pose === 'cast' || pose === 'instant';
    const castTime = pose === 'cast' ? PREVIEW_CAST_TIME : 0;
    const phase = elapsed % (castTime + PREVIEW_RELEASE_TIME + PREVIEW_CAST_PAUSE);
    unit.castKind = phase < castTime ? 'attack' : '';
    unit.castDur = castTime;
    unit.castT = now - phase + castTime;
    unit.spellPoseAt = unit.castT;
    unit.spellPoseUntil = showSpell && !unit.castKind ? unit.spellPoseAt + PREVIEW_RELEASE_TIME : 0;
    unit.spellPoseFromCast = castTime > 0;
    unit.handGlowSchool = unit.castStyle;
    unit.mountCastUntil = pose === 'summon' ? Infinity : 0;
    unit.mounted = pose === 'ride';
    unit.y = unit.mounted ? Math.sin(elapsed * 2) * 7 : 0;
    unit.previewMoveSpeed = pose === 'run' ? 42 : pose === 'walk' ? 26 : 0;
    unit.slowT = pose === 'walk' ? Infinity : 0;
    unit.manualYaw = unit.previewMoveSpeed ? -Math.PI / 6 : undefined;
    unit.weaponStrike = pose === 'strike' ? {
      time: now - (elapsed % 0.8), yaw: 0.6, hand: Math.floor(elapsed / 0.8) % 2 ? -1 : 1,
    } : null;
    figures.sync([unit], now, floor);
  }
  requestAnimationFrame(frame);
  return {
    update(cls, settings, action, { equipment, fitting = false, modelGender } = {}) {
      clearSummon();
      renderer.domElement.setAttribute('aria-label', '角色模型预览');
      showUnit(cls, settings, action, equipment, fitting, modelGender);
    },
    updateSummon(cls, id, settings) {
      const { scale, color } = settings;
      const key = cls + '/' + id + '/' + scale + '/' + color;
      if (summon?.key === key) return;
      clearSummon();
      renderer.domElement.setAttribute('aria-label', '召唤物模型预览');
      summon = { id, key, appearance: settings, models: [] };
      if (id === 'clones') {
        showUnit(cls, {}, 'strike', undefined, false);
        unit.cloneT = Infinity;
        frameCamera(30, 110 + scale * 19);
        return;
      }
      unit = undefined;
      figures.sync([], 0, floor);
      if (id === 'wolves') {
        const members = [-1, 1].map(side => ({ id: side + 1, x: side * 11, y: side * 4, yaw: 0.96 + side * 0.24 }));
        summon.pack = { kind: 'wolves', ownerCls: cls, side: 'p', hp: 1, until: Infinity, members };
        frameCamera(19 * scale, Math.max(72, 60 + scale * 38));
        return;
      }
      if (id === 'skelWarrior' || id === 'skelMage') {
        summon.pack = { kind: 'scourge', ownerCls: cls, side: 'p', hp: 1, until: Infinity,
          members: [{ id: 1, x: 0, y: 0, yaw: 0.4, skelKind: id === 'skelMage' ? 'mage' : 'warrior' }] };
        frameCamera(16 * scale, Math.max(60, 70 * scale));
        return;
      }
      if (id === 'portal') {
        for (const side of [-1, 1]) {
          const model = createGatePortal(color, scale);
          model.grp.position.x = side * 18 * scale;
          summon.models.push({ ...model, animate: now => animateGatePortal(model, now) });
        }
        frameCamera(31 * scale, Math.max(80, 105 * scale));
      } else if (id === 'pet') {
        const model = createPetModel(settings);
        summon.models.push({ ...model, animate: now => {
          const lunge = companionLunge(now / 1000 % 1.8);
          model.grp.position.set(0, lunge * 2, lunge * 6);
          model.grp.rotation.x = -lunge * 0.18;
          animatePetModel(model, now, 0.12, lunge);
        } });
        frameCamera(20 * scale, Math.max(70, 86 * scale));
      } else if (id === 'ghoul') {
        const model = createGhoulModel(settings);
        summon.models.push({ ...model, animate: now => {
          const lunge = companionLunge(now / 1000 % 1.8);
          model.grp.position.set(0, lunge * 2, lunge * 6);
          model.grp.rotation.x = -lunge * 0.18;
          animatePetModel(model, now, 0.12, lunge);
        } });
        frameCamera(20 * scale, Math.max(70, 86 * scale));
      } else {
        const model = createTotemModel(id, settings);
        summon.models.push({ ...model, animate: now => model.animate(now, id === 'fireele' ? companionLunge(now / 1000 % 2) : 0) });
        frameCamera((id === 'spring' ? 26 : 35) * scale, Math.max(64, 87 * scale));
      }
      for (const model of summon.models) scene.add(model.grp);
    },
  };
}
