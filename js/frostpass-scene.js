import * as THREE from '../lib/three/three.module.min.js';
import {
  beveledFootprint, blueLake, bridgeDeckAt, bridgePoint, captainPosts, caves, cirqueHamlet, cirqueIce, contains, containsBeveled,
  elevationAt, forts, frostCave, frostpassBounds, frostPoolAt, glacier, groundAt, groundGridSpacing, hamlets, houses,
  iceBasins, iceCenterAt, iceFieldAt, iceFields, landmarks, ledgeBoardwalk, lowerBasin, lowerBasinRoads, mineFloorAt, mineInteriors,
  northBridge, northBridgePoint, northBunkers, objectives, passes, pineGorgeRoad, plainSouthSlope, plainTerrace,
  playableBounds, reliefNoise, ridgeLodge, ridgeRedoubt, rimeFalls, roadSegments, shaleHamlet, snowfield, snowfieldAt,
  snowlineBridge, southRampRoad, stoneWorkshop,
  terrainElevationAt as sceneryElevation, towerBuildings,
  valleyCenterAt, valleySideWidthAt, westSummit,
} from './frostpass-layout.js';
import { architectureShapes, bannerTexture, canopy, lantern, stoneCourses, stonePortal, timberFrame,
  windowInset } from './frostpass-architecture.js';
import { elevationAt as worldElevationAt, frostpassExpansion, frostpassScale } from './frostpass-map.js';
import { buildTowerFire, towerFireAssets } from './frostpass-tower-fire.js';
import { unitModelHeight } from './unit-forms.js';

const sideColor = { p: 0x58b8ed, e: 0xe56542, neutral: 0xa2a8a7 };
const snow = 0xd8e8ef;
const shades = {
  p: { wall: 0x7b92a0, dark: 0x485d6c, trim: 0xaebfc8, roof: 0x344f6e,
    stone: [0x748c9c, 0x69818e, 0x8fa3ad, 0x7f979d, 0x687f91], window: 0x9bb7b5 },
  e: { wall: 0x6b5848, dark: 0x3e302b, trim: 0xa47a58, roof: 0x824337,
    stone: [0x5d666a, 0x6b7170, 0x76807f, 0x545f64, 0x687273], window: 0xffb779 },
};

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const woodline = glacier.y - glacier.halfLength - 105;
const [, ridgeShelf] = landmarks;
const roofSnowCover = 0.74;
const hipRidge = 0.26;
const hipSnowDepth = 2 * (hipRidge + (0.5 - hipRidge) * roofSnowCover);
const groundUvScale = 94;

function randomSequence(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function createGable() {
  const outline = new THREE.Shape();
  outline.moveTo(-0.5, -0.5);
  outline.lineTo(0.5, -0.5);
  outline.lineTo(0, 0.5);
  outline.closePath();
  return new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

function createHippedRoof(ridge = hipRidge) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, 0.5,
    0, 0.5, -ridge, 0, 0.5, ridge,
  ], 3));
  geometry.setIndex([0, 4, 1, 1, 4, 5, 1, 5, 2, 2, 5, 3, 3, 5, 4, 3, 4, 0, 0, 1, 2, 0, 2, 3]);
  const roof = geometry.toNonIndexed();
  geometry.dispose();
  roof.computeVertexNormals();
  return roof;
}

function createArch() {
  const outline = new THREE.Shape();
  outline.moveTo(-0.5, 0.5);
  outline.lineTo(-0.5, -0.5);
  for (let step = 0; step <= 10; step++) {
    const angle = Math.PI * (1 - step / 10);
    outline.lineTo(0.36 * Math.cos(angle), -0.5 + 0.79 * Math.sin(angle));
  }
  outline.lineTo(0.5, -0.5);
  outline.lineTo(0.5, 0.5);
  outline.closePath();
  return new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

function createFrozenArch() {
  const profile = [
    [-0.59, -0.50], [-0.34, -0.50], [-0.33, -0.12], [-0.24, 0.12], [-0.12, 0.25],
    [0.09, 0.29], [0.23, 0.17], [0.32, -0.06], [0.35, -0.50], [0.58, -0.50],
    [0.54, 0.09], [0.45, 0.34], [0.17, 0.54], [-0.12, 0.49], [-0.37, 0.39], [-0.55, 0.07],
  ];
  const outline = new THREE.Shape(profile.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(outline, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
}

function createRidge() {
  const perimeter = [
    [-0.60, -0.23], [-0.25, -0.51], [0.36, -0.42], [0.55, 0.05],
    [0.28, 0.51], [-0.13, 0.44], [-0.49, 0.32],
  ];
  const heights = [0.16, 0.30, 0.10, 0.24, -0.13, 0.19, 0.26];
  const peak = [0.10, 0.52, 0.04];
  const vertices = [], colors = [];
  const rock = [0x8e9ca5, 0x778893, 0x9aa9af].map(value => new THREE.Color(value));
  const frost = [0xc8d8de, 0xe4edf0, 0xd8e4e7].map(value => new THREE.Color(value));
  function face(a, b, c, shade) {
    vertices.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colors.push(shade.r, shade.g, shade.b);
  }
  for (let i = 0; i < perimeter.length; i++) {
    const next = (i + 1) % perimeter.length;
    const [x1, z1] = perimeter[i], [x2, z2] = perimeter[next];
    const lowerA = [x1, -0.5, z1], lowerB = [x2, -0.5, z2];
    const upperA = [x1 * 0.52 + 0.05, heights[i], z1 * 0.54 - 0.08];
    const upperB = [x2 * 0.52 + 0.05, heights[next], z2 * 0.54 - 0.08];
    face(lowerA, upperA, lowerB, rock[i % 3]);
    face(lowerB, upperA, upperB, rock[(i + 1) % 3]);
    face(upperA, peak, upperB, frost[i % 3]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function createBough() {
  const tips = Array.from({ length: 14 }, (_, i) => {
    const turn = i * Math.PI / 7;
    const radius = i % 2 ? 0.32 : 0.46 + 0.045 * Math.sin(i * 4.1);
    return [Math.cos(turn) * radius, -0.38 + 0.09 * Math.cos(i * 3.2), Math.sin(turn) * radius];
  });
  const vertices = [];
  for (let i = 0; i < tips.length; i++) {
    const next = tips[(i + 1) % tips.length];
    vertices.push(...tips[i], 0.03, 0.51, -0.04, ...next, 0, -0.43, 0, ...tips[i], ...next);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const shapeGeometry = {
  ...architectureShapes,
  box: () => new THREE.BoxGeometry(),
  fir: () => new THREE.ConeGeometry(0.5, 1, 6, 1),
  bough: createBough,
  pillar: () => new THREE.CylinderGeometry(0.46, 0.5, 1, 6),
  stone: () => new THREE.DodecahedronGeometry(0.6, 0),
  wheel: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
  gable: createGable,
  hip: createHippedRoof,
  hipSnow: () => createHippedRoof(hipRidge / hipSnowDepth),
  arch: createArch,
  frozenArch: createFrozenArch,
  ridge: createRidge,
};

function mesh(root, geometry, material, x, y, z) {
  const object = new THREE.Mesh(geometry, material);
  object.position.set(x, y, z);
  object.receiveShadow = true;
  root.add(object);
  return object;
}

function newBatch() {
  const batches = new Map();
  const transform = new THREE.Object3D();
  return {
    add(kind, color, x, y, z, width, height, depth, yaw = 0, roll = 0, pitch = 0) {
      let entries = batches.get(kind);
      if (!entries) batches.set(kind, entries = []);
      transform.position.set(x, y, z);
      transform.rotation.set(pitch, yaw, roll, 'YXZ');
      transform.scale.set(width, height, depth);
      transform.updateMatrix();
      entries.push({ color, matrix: transform.matrix.clone() });
    },
    mount(root, castShadow = true) {
      const material = new THREE.MeshLambertMaterial();
      const tint = new THREE.Color();
      for (const [kind, entries] of batches) {
        const geometry = shapeGeometry[kind]();
        let surface = material;
        if (kind === 'glow') surface = new THREE.MeshBasicMaterial();
        if (geometry.hasAttribute('color')) surface = new THREE.MeshLambertMaterial({ vertexColors: true });
        const batch = new THREE.InstancedMesh(geometry, surface, entries.length);
        for (const [i, entry] of entries.entries()) {
          batch.setMatrixAt(i, entry.matrix);
          batch.setColorAt(i, tint.setHex(entry.color));
        }
        batch.castShadow = castShadow && kind !== 'glow';
        batch.receiveShadow = true;
        root.add(batch);
      }
    },
  };
}

function onRoad(x, z, padding = 0) {
  let traffic = 0;
  for (const { a, b, width, deck } of roadSegments) {
    if (deck) continue;
    const limit = width * 0.58 + padding;
    if (x < Math.min(a.x, b.x) - limit || x > Math.max(a.x, b.x) + limit
      || z < Math.min(a.y, b.y) - limit || z > Math.max(a.y, b.y) + limit) continue;
    const dx = b.x - a.x, dz = b.y - a.y;
    const along = clamp(((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    const distance = Math.hypot(x - a.x - dx * along, z - a.y - dz * along);
    traffic = Math.max(traffic, 1 - THREE.MathUtils.smoothstep(distance, limit * 0.43, limit));
  }
  return traffic;
}

function terrainSamples(outerMin, nearMin, nearMax, outerMax, anchors) {
  const points = [outerMin];
  function extendTo(end, step) {
    const start = points.at(-1);
    const pieces = Math.ceil((end - start) / step);
    for (let i = 1; i <= pieces; i++) points.push(lerp(start, end, i / pieces));
  }
  const first = Math.floor(nearMin / groundGridSpacing) * groundGridSpacing;
  const last = Math.ceil(nearMax / groundGridSpacing) * groundGridSpacing;
  extendTo(first - 610, 38);
  extendTo(first - 180, 18);
  extendTo(first, 11);
  for (let value = first + groundGridSpacing; value <= last; value += groundGridSpacing) points.push(value);
  extendTo(last + 180, 11);
  extendTo(last + 610, 18);
  extendTo(outerMax, 38);
  return [...new Set([...points, ...anchors])].sort((a, b) => a - b);
}

function iceSeams({ minX, minZ, maxX, maxZ }, size, seed) {
  const margin = size * 2;
  const startX = minX - margin;
  const startZ = minZ - margin;
  const columns = Math.ceil((maxX - minX + 2 * margin) / size);
  const rows = Math.ceil((maxZ - minZ + 2 * margin) / size);
  const random = randomSequence(seed);
  const cells = Array.from({ length: rows * columns }, (_, i) => ({
    x: startX + (i % columns + 0.14 + random() * 0.72) * size,
    z: startZ + (Math.floor(i / columns) + 0.14 + random() * 0.72) * size,
  }));
  return (x, z) => {
    const col = Math.floor((x - startX) / size), row = Math.floor((z - startZ) / size);
    let closest = Infinity, next = Infinity;
    for (let j = Math.max(0, row - 2); j <= Math.min(rows - 1, row + 2); j++) {
      for (let i = Math.max(0, col - 2); i <= Math.min(columns - 1, col + 2); i++) {
        const cell = cells[j * columns + i];
        const distance = (x - cell.x) ** 2 + (z - cell.z) ** 2;
        if (distance < closest) {
          next = closest;
          closest = distance;
        } else {
          next = Math.min(next, distance);
        }
      }
    }
    return 1 - THREE.MathUtils.smoothstep(Math.sqrt(next) - Math.sqrt(closest), 0.7, 4.8);
  };
}

function iceSurfaceTexture() {
  const layers = iceBasins.map((fields, index) => {
    const widthAt = field => 1.1 * (field.halfWidth + Math.abs(field.drift)) + Math.abs(field.bend) + 5;
    const limits = {
      minX: Math.min(...fields.map(field => field.x - widthAt(field))),
      maxX: Math.max(...fields.map(field => field.x + widthAt(field))),
      minZ: Math.min(...fields.map(field => field.y - field.halfLength * 1.1 - 5)),
      maxZ: Math.max(...fields.map(field => field.y + field.halfLength * 1.1 + 5)),
    };
    return { ...limits, fields, baseTint: [0.21, 0.28, 0.20][index],
      seamAt: iceSeams(limits, [31, 22, 28][index], 9134 + index * 731) };
  });
  const minX = Math.floor(Math.min(...layers.map(layer => layer.minX)));
  const minZ = Math.floor(Math.min(...layers.map(layer => layer.minZ)));
  const step = 1.5;
  const width = Math.ceil((Math.max(...layers.map(layer => layer.maxX)) - minX) / step);
  const height = Math.ceil((Math.max(...layers.map(layer => layer.maxZ)) - minZ) / step);
  const data = new Uint8Array(width * height * 4);
  for (const layer of layers) {
    const { fields, seamAt, baseTint } = layer;
    for (let row = Math.floor((layer.minZ - minZ) / step); row < (layer.maxZ - minZ) / step; row++) {
      const z = minZ + (row + 0.5) * step;
      for (let column = Math.floor((layer.minX - minX) / step); column < (layer.maxX - minX) / step; column++) {
        const x = minX + (column + 0.5) * step;
        let cover = 0;
        for (const field of fields) cover = Math.max(cover, iceFieldAt(field, x, z));
        if (cover === 0) continue;
        const grain = reliefNoise(x / 34, z / 49);
        const wind = reliefNoise((x - z * 0.69) / 65, z / 39);
        const dust = THREE.MathUtils.smoothstep(wind + grain * 0.38, -0.34, 0.52);
        const seam = seamAt(x + 8.5 * grain, z + 9.2 * wind);
        const bands = Math.sin(0.28 * (x - z * 0.48) + grain * 6) * 0.04;
        const tint = clamp(baseTint + grain * 0.10 + bands + seam * (0.34 - dust * 0.17), 0, 1);
        const index = (row * width + column) * 4;
        data[index] = lerp(234, 79, tint);
        data[index + 1] = lerp(246, 143, tint);
        data[index + 2] = lerp(243, 165, tint);
        data[index + 3] = 255 * cover * (1 - dust * 0.72);
      }
    }
  }
  const texture = new THREE.DataTexture(data, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { texture, extent: new THREE.Vector4(minX, minZ, width * step, height * step) };
}

function groundMaterial() {
  const snowGrain = snowGrainTexture();
  const ice = iceSurfaceTexture();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, map: snowGrain });
  material.onBeforeCompile = shader => {
    shader.uniforms.iceSurface = { value: ice.texture };
    shader.uniforms.iceExtent = { value: ice.extent };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
      attribute float iceMask;
      varying float vIceMask;`).replace('#include <uv_vertex>', `#include <uv_vertex>
      vIceMask = iceMask;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D iceSurface;
      uniform vec4 iceExtent;
      varying float vIceMask;`).replace('#include <color_fragment>', `#include <color_fragment>
      vec4 ice = texture2D(iceSurface, (vMapUv * ${groundUvScale.toFixed(1)} - iceExtent.xy) / iceExtent.zw);
      diffuseColor.rgb = mix(diffuseColor.rgb, ice.rgb, ice.a * vIceMask);`);
  };
  material.addEventListener('dispose', () => ice.texture.dispose());
  return material;
}

function snowGrainTexture() {
  const size = 128;
  const random = randomSequence(6061);
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    const grain = 224 + Math.round(random() ** 0.8 * 31);
    pixels[i] = pixels[i + 1] = pixels[i + 2] = grain;
    pixels[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function buildGround(root) {
  const { w, h } = frostpassBounds;
  const { minX, maxX, minY, maxY } = playableBounds;
  const horizon = h * 0.65;
  const masks = caves.flatMap(cave => [cave.cover, cave.mouth]);
  const xs = terrainSamples(-horizon, minX, maxX, w + horizon,
    [westSummit.x, ...masks.flatMap(mask => [mask.minX, mask.maxX])]);
  const zs = terrainSamples(minY - horizon, minY, maxY, maxY + horizon,
    [westSummit.y, ...masks.flatMap(mask => [mask.minY, mask.maxY])]);
  const positions = new Float32Array(xs.length * zs.length * 3);
  const colors = new Float32Array(positions.length);
  const normals = new Float32Array(positions.length);
  const uvs = new Float32Array(xs.length * zs.length * 2);
  const iceMask = new Float32Array(xs.length * zs.length);
  const faces = [];
  const covers = Object.fromEntries(caves.map(cave => [cave.id, []]));
  const drift = new THREE.Color(0xb0c0c2), fresh = new THREE.Color(0xf8faf4);
  const slate = new THREE.Color(0x3b484a), scree = new THREE.Color(0x4a4f4a);
  const granite = new THREE.Color(0x83908c), ice = new THREE.Color(0x225c7e);
  const packedSnow = new THREE.Color(0x717d7e), trailEarth = new THREE.Color(0x7e7c70);
  const heath = new THREE.Color(0x727974);
  const gullyRock = new THREE.Color(0x27383d);
  const frost = new THREE.Color(0xa9d1dc);
  const plainGravel = new THREE.Color(0x596564);
  const distantSnow = new THREE.Color(0xd9e4e9);
  const colour = new THREE.Color(), exposedRock = new THREE.Color(), trail = new THREE.Color();
  const shelfIce = new THREE.Color();
  const southFort = forts.e;
  const courtyardFrom = southFort.gallery.maxX;
  const courtyardTo = southFort.gate.x;
  for (const [row, z] of zs.entries()) {
    const center = valleyCenterAt(z), westWidth = valleySideWidthAt(z, -1), eastWidth = valleySideWidthAt(z, 1);
    const south = THREE.MathUtils.smoothstep(z, woodline - 140, woodline + 310);
    const upland = Math.max(1 - THREE.MathUtils.smoothstep(z, 390, 950), south * 0.75);
    const courtWidth = southFort.gate.width;
    const courtyardWear = 0.73 * (1 - THREE.MathUtils.smoothstep(Math.abs(z - southFort.y), courtWidth * 0.11, courtWidth * 0.44));
    exposedRock.lerpColors(slate, scree, south);
    trail.lerpColors(packedSnow, trailEarth, south);
    for (const [column, x] of xs.entries()) {
      const elevation = sceneryElevation(x, z);
      const vertex = row * xs.length + column;
      const offset = vertex * 3;
      positions[offset] = x;
      positions[offset + 1] = elevation;
      positions[offset + 2] = z;
      uvs[vertex * 2] = x / groundUvScale;
      uvs[vertex * 2 + 1] = z / groundUvScale;
      const west = sceneryElevation(x - 8, z), east = sceneryElevation(x + 8, z);
      const north = sceneryElevation(x, z - 8), southBank = sceneryElevation(x, z + 8);
      const dx = east - west, dz = southBank - north;
      const slope = Math.hypot(dx, dz) / 16;
      const normal = 1 / Math.hypot(dx, 16, dz);
      normals[offset] = -dx * normal;
      normals[offset + 1] = 16 * normal;
      normals[offset + 2] = -dz * normal;
      const shoulder = Math.abs(x - center) - (x < center ? westWidth : eastWidth);
      const wind = reliefNoise((x + z * 0.30) / 43, z / 73);
      const grit = reliefNoise((x + z * 0.22) / 20, (z - x * 0.31) / 29);
      const grain = clamp(0.72 + wind * 0.20 + grit * 0.17, 0, 1);
      const coarse = reliefNoise((x - z * 0.27) / 39, (z + x * 0.22) / 43);
      const strata = reliefNoise((elevation + x * 0.11 + coarse * 8) / 12, (z - x * 0.32) / 66);
      const shelf = THREE.MathUtils.smoothstep(strata + coarse * 0.4, -0.38, 0.57);
      const screePatches = THREE.MathUtils.smoothstep(coarse + 0.31 * grit, -0.22, 0.62);
      const exposed = THREE.MathUtils.smoothstep(slope + (shelf - 0.6) * 0.13, 0.14 + wind * 0.07, 0.81);
      const crease = THREE.MathUtils.smoothstep((west + east + north + southBank - 4 * elevation) / 22, 0.07, 0.78);
      const gateTrail = courtyardWear * THREE.MathUtils.smoothstep(x, courtyardFrom - 6, courtyardFrom + 10)
        * (1 - THREE.MathUtils.smoothstep(x, courtyardTo - 5, courtyardTo + 17));
      const traffic = Math.max(onRoad(x, z), gateTrail);
      const thaw = reliefNoise(x / 65, z / 53) + 0.24 * wind;
      const field = snowfieldAt(x, z);
      const bareDrift = THREE.MathUtils.smoothstep(reliefNoise((x - z * 0.27) / 94, z / 105) + coarse * 0.33, -0.57, 0.55);
      const alpine = THREE.MathUtils.smoothstep(shoulder, -115, 83);
      colour.lerpColors(drift, fresh, grain);
      colour.lerp(granite, alpine * screePatches * (0.34 + 0.15 * upland));
      colour.lerp(exposedRock, exposed * (0.46 + shelf * 0.38 + screePatches * 0.14));
      colour.lerp(gullyRock, exposed * crease * 0.34);
      colour.lerp(fresh, field * (1 - exposed) * (0.46 + wind * 0.19));
      colour.lerp(plainGravel, field * (1 - exposed) * (0.14 + 0.75 * bareDrift) * (1 - traffic * 0.52));
      colour.lerp(heath, THREE.MathUtils.smoothstep(thaw, 0.38, 0.94) * south * (1 - exposed) * 0.42);
      iceMask[vertex] = (1 - THREE.MathUtils.smoothstep(slope, 0.19, 0.66)) * (1 - traffic * 0.84);
      const pond = frostPoolAt(x, z);
      if (pond > 0) colour.lerp(shelfIce.lerpColors(frost, ice, pond * (0.87 + 0.09 * coarse)), pond * (1 - traffic));
      const worn = THREE.MathUtils.smoothstep(traffic, 0.14, 0.94);
      colour.lerp(trail, worn * (0.43 + grain * 0.11 + coarse * 0.15 + grit * 0.16));
      const outside = Math.max(minX - x, x - maxX, minY - z, z - maxY);
      const haze = THREE.MathUtils.smoothstep(outside, 420, 1220);
      colour.lerp(distantSnow, haze * 0.58).multiplyScalar(1 + grain * 0.065).toArray(colors, offset);
      if (row === zs.length - 1 || column === xs.length - 1) continue;
      const cell = { x: (x + xs[column + 1]) / 2, y: (z + zs[row + 1]) / 2 };
      const cave = caves.find(cave => contains(cave.cover, cell));
      if (cave && contains(cave.mouth, cell)) continue;
      const layer = cave ? covers[cave.id] : faces;
      const a = row * xs.length + column, b = a + xs.length;
      if ((row + column) % 2) layer.push(a, b, a + 1, b, b + 1, a + 1);
      else layer.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const position = new THREE.BufferAttribute(positions, 3);
  const color = new THREE.BufferAttribute(colors, 3);
  const normal = new THREE.BufferAttribute(normals, 3);
  const uv = new THREE.BufferAttribute(uvs, 2);
  const mask = new THREE.BufferAttribute(iceMask, 1);
  const material = groundMaterial();
  function mountSurface(indices) {
    const ground = new THREE.BufferGeometry().setAttribute('position', position)
      .setAttribute('color', color).setAttribute('normal', normal).setAttribute('uv', uv)
      .setAttribute('iceMask', mask).setIndex(indices);
    return mesh(root, ground, material, 0, 0, 0);
  }
  mountSurface(faces);
  return Object.fromEntries(caves.map(cave => [cave.id, mountSurface(covers[cave.id])]));
}

function buildAlpineScenery(subject, camps) {
  const random = randomSequence(18041);
  const { minX, maxX, minY, maxY } = playableBounds;
  const pale = [0xa6bccd, 0xd2e1e9, 0xe2edf2];
  const alpine = [0x2b424a, 0x3e5962, 0x4e6970];
  const woodland = [0x303d33, 0x3b5240, 0x536744];
  const rock = [0x637482, 0x798a95, 0x4e6278];
  const towers = Object.values(towerBuildings);
  const portals = caves.map(cave => cave.entrance);
  function onOpenGround(x, z) {
    return x >= minX - 60 && x <= maxX + 60 && z >= minY - 70 && z <= maxY + 70
      && !iceFields.some(field => iceFieldAt(field, x, z) > 0.26) && onRoad(x, z, 26) < 0.16
      && snowfieldAt(x, z) < 0.15 && frostPoolAt(x, z) < 0.1
      && Math.hypot(x - ridgeShelf.x - 31, z - ridgeShelf.y) > 72
      && !objectives.some(node => Math.hypot(x - node.x, z - node.y) < node.radius + 25)
      && !camps.some(camp => Math.hypot(x - camp.x, z - camp.z) < 39)
      && !caves.some(cave => contains(cave.cover, { x, y: z }, -24))
      && !towers.some(tower => contains(tower.bounds, { x, y: z }, -14))
      && !contains(ridgeRedoubt.bounds, { x, y: z }, -15)
      && !houses.some(house => contains(house.bounds, { x, y: z }, -20))
      && !portals.some(portal => Math.hypot(x - portal.x, z - portal.y) < 52)
      && !Object.values(forts).some(fort => Math.abs(x - fort.x) < fort.width / 2 + 65
        && Math.abs(z - fort.y) < fort.depth / 2 + 36);
  }

  const groves = [
    [-1, 213, 99, 121, 41, 413], [1, 325, 125, 127, 49, 1177],
    [-1, 489, 105, 158, 42, 554], [1, 597, 88, 141, 39, 1253],
    [-1, 876, 70, 117, 35, 770], [1, 1018, 101, 133, 45],
    [-1, 1205, 89, 134, 47, 488], [1, 1376, 90, 145, 46, 1327],
    [-1, 1580, 104, 105, 51, 525], [1, 1615, 88, 102, 41, 1235],
    [-1, 1847, 110, 150, 71, 675], [1, 1874, 88, 113, 56, 1411],
    [-1, 2035, 95, 132, 71, 730], [1, 2189, 87, 151, 65, 1333],
    [-1, 2329, 98, 139, 60, 682], [1, 2424, 76, 109, 58, 1080],
    [-1, 2613, 94, 122, 61], [1, 2704, 95, 117, 63], [-1, 2841, 83, 128, 60],
    [-1, 3080, 85, 124, 73], [-1, 3332, 81, 145, 80, 784], [1, 3338, 77, 147, 86, 1518],
    [1, 3468, 94, 113, 65], [-1, 3487, 79, 105, 67, 967],
  ];
  for (const [side, center, rx, rz, count, shore] of groves) {
    const south = center > woodline;
    const fern = south ? woodland : alpine;
    for (let i = 0; i < count; i++) {
      const turn = random() * 2 * Math.PI, r = Math.sqrt(random());
      const z = center + Math.sin(turn) * r * rz;
      const cx = shore ?? valleyCenterAt(z) + side * (valleySideWidthAt(z, side) - (south ? 60 : 14));
      const x = cx + Math.cos(turn) * r * rx;
      const height = 19 + random() * (south ? 49 : 39), y = sceneryElevation(x, z);
      const slope = Math.hypot(sceneryElevation(x + 7, z) - y, sceneryElevation(x, z + 7) - y) / 7;
      if (!onOpenGround(x, z) || slope > 1.1) continue;
      subject.add('pillar', 0x574945, x, y + height * 0.20, z, height * 0.09, height * 0.50, height * 0.09, turn);
      for (let layer = 0; layer < 3; layer++) {
        const width = height * (0.54 - layer * 0.13);
        const baseY = y + height * (0.39 + layer * 0.225);
        const boughYaw = turn + layer * 0.61;
        subject.add('bough', fern[layer], x, baseY, z, width, height * 0.52, width, boughYaw);
        const crown = south ? 0.70 : 0.84;
        subject.add('bough', pale[layer], x + width * 0.037, baseY + height * (south ? 0.135 : 0.085), z,
          width * crown, height * 0.40, width * crown, boughYaw + 0.17);
      }
    }
  }
  for (let i = 0; i < 310; i++) {
    const z = minY + random() * (maxY - minY);
    const across = random() * 2 - 1;
    const x = valleyCenterAt(z) + across * (valleySideWidthAt(z, Math.sign(across)) + 44);
    if (!onOpenGround(x, z)) continue;
    const y = sceneryElevation(x, z), size = 5 + random() ** 1.65 * 27, turn = random() * Math.PI;
    const tilt = random() * 0.78 - 0.39;
    const seat = Math.min(y, sceneryElevation(x - size * 0.38, z), sceneryElevation(x + size * 0.38, z),
      sceneryElevation(x, z - size * 0.29), sceneryElevation(x, z + size * 0.29));
    if (y - seat > size * 0.62) continue;
    const bed = lerp(y, seat, 0.68);
    subject.add('stone', rock[i % 3], x, bed - size * 0.10, z, size * 1.60, size, size * 1.2, turn, tilt);
    if (size > 14) subject.add('stone', pale[i % 3], x, bed + size * 0.22, z,
      size * 1.42, size * 0.55, size, turn, tilt);
  }
}

function buildFortWindbreaks(batch) {
  const north = forts.p, south = forts.e;
  const trees = [
    [north.bounds.minX - 25, north.y - 42, 109], [north.bounds.minX - 33, north.y + 58, 92],
    [north.x - 67, north.bounds.maxY + 23, 78], [north.x + 20, north.bounds.minY - 31, 101],
    [north.x + 82, north.bounds.minY - 23, 86], [north.bounds.maxX + 51, north.bounds.minY + 21, 73],
    [south.x + 83, south.bounds.minY - 38, 104], [south.bounds.maxX + 26, south.y - 43, 126],
    [south.bounds.maxX + 27, south.y + 57, 87], [south.x + 38, south.bounds.maxY + 17, 96],
    [south.x - 100, south.bounds.maxY + 14, 83],
  ];
  for (const [x, z, height] of trees) {
    if (onRoad(x, z, 25) > 0.12 || northBunkers.some(bunker => contains(bunker.bounds, { x, y: z }, -9))) continue;
    const y = sceneryElevation(x, z);
    const yaw = (x + z) * 0.31;
    batch.add('pillar', 0x555045, x, y + height * 0.42, z, height * 0.065, height * 0.88, height * 0.058, yaw);
    for (let i = 0; i < 4; i++) {
      const width = height * (0.33 - i * 0.056);
      const centerY = y + height * (0.51 + i * 0.12);
      const tint = z > woodline ? 0x304e48 : 0x3b5e60;
      const twist = yaw + i * 0.64;
      batch.add('bough', tint, x, centerY, z, width, height * 0.28, width, twist);
      batch.add('bough', 0xaebfca, x + width * 0.05, centerY + height * 0.057, z,
        width * 0.74, height * 0.19, width * 0.86, twist + 0.26);
    }
  }
}

function buildOutcrops(root) {
  const random = randomSequence(63271);
  const stone = newBatch();
  function placeOutcrop(x, z, width, height, depth, tint, yaw, tilt) {
    const surface = sceneryElevation(x, z);
    const foot = Math.min(surface, sceneryElevation(x - width * 0.42, z), sceneryElevation(x + width * 0.42, z),
      sceneryElevation(x, z - depth * 0.38), sceneryElevation(x, z + depth * 0.38));
    const drop = surface - foot;
    if (drop > height * 0.78) return;
    stone.add('ridge', tint, x, surface - height * 0.27 - drop * 0.56, z, width, height, depth, yaw, tilt);
  }
  for (const side of [-1, 1]) {
    for (let z = -70 + side * 26; z < frostpassBounds.h + 90; z += 60 + random() * 78) {
      const x = valleyCenterAt(z) + side * (valleySideWidthAt(z, side) + 55 + random() * 119);
      const height = 38 + random() * 65;
      const width = 39 + random() * 51;
      const tilt = side * (0.10 + random() * 0.27);
      if (caves.some(cave => contains(cave.cover, { x, y: z }, -width / 2))) continue;
      placeOutcrop(x, z, width, height, width * (0.76 + random() * 0.54),
        z < woodline ? 0xddeaf6 : 0xd8c8b3, (random() - 0.5) * 0.58, tilt);
    }
  }
  for (const [x, z, width, height, depth, yaw] of [
    [322, 336, 115, 102, 110, 0.37], [787, 509, 79, 74, 119, 0.31],
    [881, 608, 79, 77, 81, -0.39], [1068, 621, 93, 86, 112, 0.28],
    [767, 832, 78, 68, 94, 0.33], [1081, 930, 98, 60, 115, -0.22],
    [616, 1135, 94, 74, 106, -0.47], [1231, 1310, 75, 79, 90, 0.23],
    [473, 1541, 84, 68, 91, 0.32], [753, 1794, 88, 70, 112, -0.34],
    [1399, 1658, 80, 97, 104, 0.40], [1210, 1789, 75, 63, 93, -0.27],
    [806, 1998, 82, 73, 100, -0.33], [1448, 2049, 94, 73, 103, 0.35],
    [591, 2241, 89, 62, 98, 0.19], [1290, 2280, 78, 73, 80, -0.35],
    [604, 2703, 83, 73, 97, 0.16], [1057, 2801, 70, 67, 91, -0.36],
    [762, 3095, 67, 59, 93, 0.22], [1382, 3078, 76, 64, 95, -0.42],
    [1571, 3310, 97, 90, 99, 0.27], [917, 3494, 69, 48, 83, -0.43],
  ]) {
    if (onRoad(x, z, 12) > 0.12 || snowfieldAt(x, z) > 0.16
        || iceFields.some(field => iceFieldAt(field, x, z) > 0.3)
        || caves.some(cave => contains(cave.cover, { x, y: z }, -Math.max(width, depth) / 2))) continue;
    placeOutcrop(x, z, width, height, depth, z < woodline ? 0xc3d4e0 : 0xc0b3a5, yaw, 0.24);
  }
  stone.mount(root, false);
}

function roomBounds(rect, base, height, padding = 0) {
  return [rect.minX - padding, rect.maxX + padding].flatMap(x => [rect.minY - padding, rect.maxY + padding].flatMap(z =>
    [base, base + height].map(y => new THREE.Vector3(x, y, z))));
}

function plainViewBounds() {
  const minX = Math.min(plainTerrace.x - 25, snowfield.x - snowfield.halfWidth - 26);
  const minZ = Math.min(ridgeRedoubt.bounds.minY, snowfield.y - snowfield.halfLength) - 24;
  const maxX = snowfield.x + snowfield.halfWidth + 28;
  const maxZ = Math.max(plainSouthSlope.y + 39, snowfield.y + snowfield.halfLength);
  const points = [minX, maxX].flatMap(x => [minZ, maxZ].map(z => new THREE.Vector3(x, groundAt(x, z), z)));
  points.push(...roomBounds(ridgeRedoubt.bounds, ridgeRedoubt.base, ridgeRedoubt.exteriorHeight + 27));
  for (const { x, y } of [snowfield, plainTerrace, plainSouthSlope]) {
    points.push(new THREE.Vector3(x, groundAt(x, y) + 38, y));
  }
  return points;
}

function northViewBounds(buildings) {
  const points = [forts.p, ...northBunkers].flatMap(layout =>
    roomBounds(layout.bounds, layout.base, buildings.get(layout.id).model.exteriorHeight + 14, 16));
  for (const fraction of [0, 0.5, 1]) {
    for (const offset of [-1, 1]) {
      const { x, y } = northBridgePoint(fraction, offset * (northBridge.width / 2 + 12));
      points.push(new THREE.Vector3(x, bridgeDeckAt(x, y) + 25, y));
    }
  }
  return points;
}

function iceViewBounds(field, margin = 21) {
  return Array.from({ length: 12 }, (_, index) => {
    const angle = index * Math.PI / 6;
    const along = Math.sin(angle);
    const x = iceCenterAt(field, along) + Math.cos(angle) * (field.halfWidth + margin);
    const z = field.y + along * (field.halfLength + margin);
    return new THREE.Vector3(x, sceneryElevation(x, z), z);
  });
}

function hamletViewBounds(hamlet) {
  return hamlet.houses.flatMap(house => roomBounds(house.bounds, house.base, house.height + house.roofRise + 7, 12));
}

function southFortViewBounds(buildings) {
  const fort = forts.e;
  const cave = buildings.get(frostCave.id).model;
  return [...roomBounds(fort.bounds, fort.base, buildings.get(fort.id).model.exteriorHeight + 14, 17),
    ...hamletViewBounds(shaleHamlet), ...hamletViewBounds(cirqueHamlet), ...iceViewBounds(cirqueIce),
    ...roomBounds(cave.views[0], frostCave.base, cave.exteriorHeight, 14)];
}

function cirqueViewBounds() {
  const { x, y } = rimeFalls.crest;
  const bridge = snowlineBridge;
  return [
    ...iceViewBounds(cirqueIce),
    ...hamletViewBounds(cirqueHamlet),
    new THREE.Vector3(bridge.x, bridgeDeckAt(bridge.x, bridge.y, bridge) + 26, bridge.y),
    new THREE.Vector3(x, sceneryElevation(x, y) + 6, y),
  ];
}

function mainIceViewBounds() {
  return iceBasins[0].flatMap(field => iceViewBounds(field, 36));
}

function lowerBasinViewBounds(buildings) {
  return [
    ...iceBasins[2].flatMap(field => iceViewBounds(field)),
    ...lowerBasinRoads.flat().map(({ x, y }) => new THREE.Vector3(x, groundAt(x, y) + 9, y)),
    ...[ridgeLodge, stoneWorkshop].flatMap(layout =>
      roomBounds(layout.bounds, layout.base, buildings.get(layout.id).model.exteriorHeight + 13, 12)),
  ];
}

function viewBounds(buildings) {
  const { minY, maxY } = playableBounds;
  const bounds = [];
  const centerZ = (minY + maxY) / 2;
  for (let i = 0; i <= 10; i++) {
    const z = lerp(minY + 18, maxY - 14, i / 10);
    for (const side of [-1, 1]) {
      const x = valleyCenterAt(z) + side * (valleySideWidthAt(z, side) + 23);
      bounds.push(new THREE.Vector3(x, groundAt(x, z), z));
    }
  }
  for (const { layout, model } of buildings.values()) {
    if (layout.portal) continue;
    bounds.push(...roomBounds(layout.bounds, layout.base, model.exteriorHeight, 14));
  }
  for (const site of objectives) {
    if (!site.floor) bounds.push(new THREE.Vector3(site.x, groundAt(site.x, site.y) + 64, site.y));
  }
  for (const { x, y } of passes) bounds.push(new THREE.Vector3(x, groundAt(x, y) + 45, y));
  for (const { x, y } of [...landmarks, ...Object.values(captainPosts)]) {
    bounds.push(new THREE.Vector3(x, groundAt(x, y) + 42, y));
  }
  for (const { x, y } of new Set(roadSegments.flatMap(road => [road.a, road.b]))) {
    bounds.push(new THREE.Vector3(x, elevationAt(x, y) + 14, y));
  }
  bounds.push(...plainViewBounds(), ...mainIceViewBounds(), ...southFortViewBounds(buildings), ...cirqueViewBounds());
  const centerX = (Math.min(...bounds.map(point => point.x)) + Math.max(...bounds.map(point => point.x))) / 2;
  return { bounds, center: new THREE.Vector3(centerX, groundAt(centerX, centerZ) + 18, centerZ) };
}

function structureBeam(batch, a, b, height, thickness, color, lift = 0, grade = groundAt) {
  const dx = b.x - a.x, dz = b.y - a.y;
  const length = Math.hypot(dx, dz);
  const startY = grade(a.x, a.y), endY = grade(b.x, b.y);
  batch.add('box', color, (a.x + b.x) / 2, (startY + endY) / 2 + height / 2 + lift, (a.y + b.y) / 2,
    thickness, height, Math.hypot(length, endY - startY), Math.atan2(dx, dz), 0, -Math.atan2(endY - startY, length));
}

function buildNorthBridge(batch) {
  const { a, b, width, span } = northBridge;
  const yaw = Math.atan2(b.x - a.x, b.y - a.y);
  const wood = 0x73533d, iron = 0x454a4a, masonry = shades.p.stone;
  const boards = Math.ceil(span / 5.6);
  for (let i = 0; i < boards; i++) {
    structureBeam(batch, northBridgePoint(i / boards), northBridgePoint((i + 0.968) / boards),
      3.5, width, [0x9e784f, 0x8e6745, 0xa08157, 0x896847][i % 4], -3.35, bridgeDeckAt);
  }
  for (const side of [-1, 1]) {
    const offset = side * (width / 2 - 1.7);
    structureBeam(batch, northBridgePoint(0, offset), northBridgePoint(1, offset), 6.8, 4.6, wood, -7, bridgeDeckAt);
    for (let i = 0; i <= 10; i++) {
      const p = northBridgePoint(i / 10, offset);
      const y = bridgeDeckAt(p.x, p.y);
      const end = i === 0 || i === 10;
      batch.add('box', end ? masonry[1] : wood, p.x, y + 4.7, p.y, end ? 8 : 3.6, 11.2, end ? 8 : 4.3, yaw);
      batch.add('box', end ? snow : iron, p.x, y + 10.5, p.y, end ? 8.6 : 4.1, 1.5, end ? 8.7 : 4.8, yaw);
      if (end) lantern(batch, p.x, y + 15, p.y);
      if (i === 10) continue;
      const next = northBridgePoint((i + 1) / 10, offset);
      structureBeam(batch, p, next, 2.4, 3.1, wood, 7, bridgeDeckAt);
      structureBeam(batch, p, next, 1.6, 2.4, iron, 3.2, bridgeDeckAt);
    }
  }
  for (const fraction of [0.23, 0.49, 0.75]) {
    for (const side of [-1, 1]) {
      const { x, y: z } = northBridgePoint(fraction, side * width * 0.33);
      const top = bridgeDeckAt(x, z) - 6;
      const bed = groundAt(x, z) - 2;
      if (top <= bed) continue;
      const height = top - bed;
      batch.add('battered', masonry[0], x, bed + height / 2, z, 15, height, 19, yaw);
      for (let lift = 8; lift < height - 5; lift += 12) {
        const taper = 1 - 0.19 * (lift / height);
        batch.add('octagon', masonry[2], x, bed + lift, z, 15.8 * taper, 1.8, 19.8 * taper, yaw);
      }
      batch.add('octagon', masonry[1], x, top, z, 16, 5, 20, yaw);
    }
    structureBeam(batch, northBridgePoint(fraction, -width / 2), northBridgePoint(fraction, width / 2),
      5.4, 12, wood, -7, bridgeDeckAt);
  }
}

function buildSnowlineBridge(root, batch) {
  const bridge = snowlineBridge;
  const { a, b, span, width } = bridge;
  const deck = (x, z) => bridgeDeckAt(x, z, bridge);
  const yaw = Math.atan2(b.x - a.x, b.y - a.y);
  const boards = Math.ceil(span / 4.6);
  for (let i = 0; i < boards; i++) {
    structureBeam(batch, bridgePoint(bridge, i / boards), bridgePoint(bridge, (i + 0.96) / boards),
      2.4, width, i % 3 ? 0x9a795a : 0x806248, -2.35, deck);
  }
  for (const side of [-1, 1]) {
    const offset = side * (width / 2 - 1.6);
    structureBeam(batch, bridgePoint(bridge, 0, offset), bridgePoint(bridge, 1, offset), 4.4, 3.2, 0x655244, -5.4, deck);
    for (const t of [0.08, 0.29, 0.50, 0.71, 0.92]) {
      const { x, y: z } = bridgePoint(bridge, t, offset);
      const surface = deck(x, z);
      batch.add('quoin', 0x725741, x, surface + 3.2, z, 3.4, 7.4, 3.4, yaw);
      if (t === 0.08 || t === 0.92) lantern(batch, x, surface + 9, z);
    }
    structureBeam(batch, bridgePoint(bridge, 0.08, offset), bridgePoint(bridge, 0.92, offset), 1.6, 2.5, 0x796049, 5.4, deck);
  }
  for (const t of [0.31, 0.67]) {
    const { x, y: z } = bridgePoint(bridge, t);
    const bed = groundAt(x, z) - 2, cap = deck(x, z) - 4.5;
    if (cap > bed) batch.add('battered', shades.e.stone[0], x, (bed + cap) / 2, z, width - 2, cap - bed, 9, yaw);
  }
  label(root, bridge.name, bridge.x, deck(bridge.x, bridge.y) + 18, bridge.y, 0.90);
}

function buildSouthRamp(batch) {
  for (let i = 1; i < southRampRoad.length - 1; i++) {
    const a = southRampRoad[i - 1], b = southRampRoad[i];
    const dx = b.x - a.x, dz = b.y - a.y;
    const length = Math.hypot(dx, dz), blocks = Math.floor(length / 11);
    const yaw = -Math.atan2(dz, dx);
    for (const side of [-1, 1]) {
      for (let index = 1; index < blocks - 1; index++) {
        const t = (index + 0.5) / blocks;
        const cx = lerp(a.x, b.x, t), cz = lerp(a.y, b.y, t);
        const x = cx - side * dz / length * 27.5, z = cz + side * dx / length * 27.5;
        const slope = groundAt(x, z), lane = groundAt(cx, cz);
        if (Math.abs(lane - slope) < 3 || onRoad(x, z) > 0.13) continue;
        const tone = shades.e.stone[(index + i) % shades.e.stone.length];
        batch.add('quoin', tone, x, slope - 1.4, z, length / blocks + 0.4, 8.2, 8, yaw);
        batch.add('quoin', snow, x, slope + 2.5, z, length / blocks + 0.6, 1.3, 8.4, yaw);
      }
    }
  }
}

function roof(batch, color, x, y, z, width, depth, rise, yaw = 0, shape = 'gable', gableSnowCover = roofSnowCover) {
  batch.add(shape, color, x, y + rise / 2, z, width, rise, depth, yaw);
  const hipped = shape === 'hip';
  const cover = hipped ? roofSnowCover : gableSnowCover;
  batch.add(hipped ? 'hipSnow' : 'gable', snow, x, y + rise * (1 - cover / 2) + 0.7, z,
    width * cover, rise * cover, depth * (hipped ? hipSnowDepth : 1.007), yaw);
}

function buildRoofDrifts(root, x, base, z, width, depth, rise) {
  const positions = [], colors = [], faces = [];
  const powder = new THREE.Color(0xe3eced), rim = new THREE.Color(0xcbd7d9);
  const tint = new THREE.Color();
  const strips = 30;
  for (const side of [-1, 1]) {
    const first = positions.length / 3;
    for (let row = 0; row <= strips; row++) {
      const station = z + (row / strips - 0.5) * depth;
      const wind = reliefNoise(station / 24, 5 + side * 3.7);
      const drift = clamp(0.40 + 0.23 * wind + 0.12 * reliefNoise(station / 15, 8 + side * 2.3), 0.12, 0.71);
      for (const ratio of [0, 0.76, 1]) {
        const cover = drift * ratio;
        positions.push(x + side * cover * width / 2, base + rise * (1 - cover) + 0.55, station);
        tint.lerpColors(powder, rim, ratio * ratio * (0.82 + 0.18 * wind)).toArray(colors, colors.length);
      }
      if (!row) continue;
      const a = first + (row - 1) * 3, b = a + 3;
      for (let column = 0; column < 2; column++) {
        const k = a + column, m = b + column;
        if (side > 0) faces.push(k, m, k + 1, m, m + 1, k + 1);
        else faces.push(k, k + 1, m, m, k + 1, m + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)).setIndex(faces);
  geometry.computeVertexNormals();
  mesh(root, geometry, new THREE.MeshLambertMaterial({ vertexColors: true }), 0, 0, 0);
}

function gableTimbers(batch, color, x, base, z, width, depth, rise) {
  const slope = Math.atan2(rise, width / 2);
  const rafter = Math.hypot(width / 2, rise);
  for (const end of [-1, 1]) {
    const face = z + end * (depth / 2 + 0.7);
    batch.add('box', color, x, base + 0.2, face, width, 2.5, 2.1);
    batch.add('box', color, x, base + rise * 0.46, face, 2.4, rise * 0.86, 2.1);
    for (const side of [-1, 1]) {
      batch.add('box', color, x + side * width / 4, base + rise / 2, face,
        rafter, 2.1, 2.4, 0, -side * slope);
    }
  }
}

function floorSlab(batch, bounds, y, color, thickness = 2) {
  const { minX, minY, maxX, maxY } = bounds;
  batch.add('box', color, (minX + maxX) / 2, y - thickness / 2, (minY + maxY) / 2,
    maxX - minX, thickness, maxY - minY);
}

function clipSlab(polygon, axis, limit, direction) {
  const result = [];
  let previous = polygon.at(-1);
  for (const point of polygon) {
    const from = (previous[axis] - limit) * direction;
    const to = (point[axis] - limit) * direction;
    if (from * to < 0) {
      const fraction = from / (from - to);
      result.push({ x: lerp(previous.x, point.x, fraction), y: lerp(previous.y, point.y, fraction) });
    }
    if (to >= 0) result.push(point);
    previous = point;
  }
  return result;
}

function beveledSlab(root, bounds, bevel, elevation, color, thickness, opening) {
  const footprint = beveledFootprint(bounds, bevel);
  let pieces = [footprint];
  if (opening) {
    const west = clipSlab(footprint, 'x', opening.maxX, -1);
    pieces = [clipSlab(footprint, 'x', opening.maxX, 1),
      clipSlab(west, 'y', opening.minY, -1), clipSlab(west, 'y', opening.maxY, 1)];
  }
  const shapes = pieces.map(piece => new THREE.Shape(piece.map(({ x, y }) => new THREE.Vector2(x, y))));
  const geometry = new THREE.ExtrudeGeometry(shapes, { depth: thickness, bevelEnabled: false }).rotateX(Math.PI / 2);
  mesh(root, geometry, new THREE.MeshLambertMaterial({ color }), 0, elevation, 0);
}

function wallMesh(batch, wall, y, color, height = wall.height) {
  const dx = wall.b.x - wall.a.x, dz = wall.b.y - wall.a.y;
  batch.add('box', color, (wall.a.x + wall.b.x) / 2, y + height / 2, (wall.a.y + wall.b.y) / 2,
    Math.hypot(dx, dz) + wall.thickness, height, wall.thickness, -Math.atan2(dz, dx));
}

function cutawayWalls(base, upper, walls, y, paint, { timber = false, flushTrim = false } = {}) {
  const sill = 8;
  const trimHeight = 3.2;
  for (const wall of walls) {
    const trimBase = wall.height - (flushTrim ? trimHeight : 2);
    const wallTop = flushTrim ? trimBase : wall.height;
    wallMesh(base, wall, y, paint.dark, sill);
    wallMesh(upper, wall, y + sill, paint.wall, wallTop - sill);
    const stoneHeight = timber ? 11 : trimBase - sill;
    stoneCourses(upper, wall, y + sill, stoneHeight, paint.stone);
    if (timber) timberFrame(upper, wall, y + sill + stoneHeight, wallTop - sill - stoneHeight, paint.dark);
    wallMesh(upper, wall, y + trimBase, paint.trim, trimHeight);
  }
}

function fortWallDetails(batch, wall, base, paint, masonry) {
  const { a, b, height, thickness } = wall;
  const dx = b.x - a.x, dz = b.y - a.y;
  const length = Math.hypot(dx, dz), yaw = -Math.atan2(dz, dx);
  const count = Math.floor(length / (masonry ? 17 : 8));
  if (masonry) {
    wallMesh(batch, { ...wall, thickness: thickness + 4 }, base - 4, paint.dark, 9);
    stoneCourses(batch, wall, base + 1, height - 4, paint.stone);
    wallMesh(batch, wall, base + height - 3, paint.trim, 4);
  } else {
    wallMesh(batch, { ...wall, thickness: thickness + 2 }, base - 2, paint.stone[0], 6);
    wallMesh(batch, { ...wall, thickness: thickness + 1 }, base + 10, paint.dark, 3);
  }
  for (let i = 1; i < count; i++) {
    const x = a.x + dx * i / count, z = a.y + dz * i / count;
    if (masonry) {
      batch.add('quoin', paint.stone[i % paint.stone.length], x, base + height + 4, z, 11, 9, thickness + 3, yaw);
      batch.add('quoin', snow, x, base + height + 8.4, z, 11.7, 1.8, thickness + 3.8, yaw);
    } else {
      const top = height - 1 + (i * 7 % 5) * 1.25;
      batch.add('pillar', i % 3 ? paint.wall : paint.dark, x, base + top / 2, z, 7.7, top, 10.4, yaw, (i % 3 - 1) * 0.035);
      batch.add('fir', paint.trim, x, base + top + 2.7, z, 7.8, 6.8, 10.4, yaw);
    }
  }
}

function buildCrenellations(batch, walls, top, paint) {
  for (const wall of walls) {
    const { a, b } = wall;
    const dx = b.x - a.x, dz = b.y - a.y;
    const length = Math.hypot(dx, dz);
    const yaw = -Math.atan2(dz, dx);
    const count = Math.max(1, Math.round(length / 15));
    wallMesh(batch, { ...wall, thickness: 10 }, top, paint.dark, 4);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count;
      const x = lerp(a.x, b.x, t), z = lerp(a.y, b.y, t);
      const width = Math.min(length / count - 1.2, 9);
      batch.add('quoin', paint.stone[i % paint.stone.length], x, top + 7, z, width, 8, 10, yaw);
      batch.add('quoin', snow, x, top + 11, z, width + 0.7, 1.9, 10.6, yaw);
    }
  }
}

function buildCourtyard(batch, fort) {
  const { side, base, direction, gate, yard } = fort;
  const paint = shades[side];
  const paving = side === 'p' ? 0xb1babc : 0x95816a;
  for (let i = 1; i <= 4; i++) {
    const x = lerp(yard.x, gate.x, i / 5);
    batch.add('box', paving, x, base + 0.57, yard.y, 7.6, 0.3, 24 + i * 3);
  }
  for (const edge of [-1, 1]) {
    const z = fort.y + edge * fort.depth / 3;
    const x = yard.x - direction * (edge > 0 ? 4 : 6);
    batch.add('box', paint.dark, x, base + 8.5, z, 24, 17, 20);
    roof(batch, paint.roof, x, base + 17, z, 29, 24, side === 'p' ? 8 : 12, 0, 'hip');
    batch.add('box', 0x9d7b54, x + direction * 16, base + 4, z + edge * 4, 8, 8, 9);
    batch.add('box', 0xc3a477, x + direction * 16, base + 8, z + edge * 4, 8.6, 1.2, 9.5);
  }
}

function buildNorthTerrace(batch, fort) {
  const { base, bounds } = fort;
  const paint = shades.p;
  const front = bounds.maxY + 12;
  const stations = [bounds.minX + 13, fort.x - 37, fort.x + 28, bounds.maxX - 18];
  for (let i = 1; i < stations.length; i++) {
    const a = { x: stations[i - 1], y: front + (i === 1 ? 13 : 0) };
    const b = { x: stations[i], y: front + (i === stations.length - 1 ? -8 : 0) };
    const x = (a.x + b.x) / 2, z = (a.y + b.y) / 2;
    const bottom = Math.min(base - 11, groundAt(x, z + 13) - 5);
    const wall = { a, b, thickness: 12, height: base - bottom };
    wallMesh(batch, wall, bottom, paint.dark);
    stoneCourses(batch, wall, bottom, wall.height, paint.stone, 7);
    wallMesh(batch, { ...wall, thickness: 14 }, base - 1, paint.trim, 3.3);
    wallMesh(batch, { ...wall, thickness: 14.6 }, base + 2.3, snow, 1.4);
  }
}

function buildFortGate(batch, moving, fort, wall, paint) {
  const { gate, base, side, direction } = fort;
  const { x, y: z, width } = gate;
  const masonry = side === 'p';
  const yaw = direction * Math.PI / 2;
  wallMesh(moving, wall, base, paint.dark);
  const slatWidth = width / 11;
  for (let slat = -5; slat <= 5; slat++) {
    moving.add('box', slat % 2 ? paint.wall : paint.trim, x, base + wall.height / 2, z + slat * slatWidth,
      wall.thickness + 1, wall.height - 0.5, slatWidth * 0.83);
  }
  for (const lift of [6, 19]) {
    moving.add('box', paint.dark, x, base + lift, z, wall.thickness + 2.5, 3.8, width);
    for (const across of [-0.28, 0, 0.28]) {
      moving.add('box', 0xa89b82, x + direction * 5.7, base + lift, z + across * width, 0.9, 1.6, 1.6);
    }
  }
  if (masonry) {
    stonePortal(batch, paint.dark, paint.stone, x, base - 1, z, width + 34, 60, 19, yaw);
    batch.add('octagon', paint.trim, x, base + 57.5, z, 26, 6, width + 33);
    batch.add('octagon', snow, x, base + 61.4, z, 27, 2.9, width + 34);
  } else {
    batch.add('box', paint.dark, x, base + 37, z, 23, 10, width + 27);
    batch.add('box', paint.trim, x + direction * 10, base + 40, z, 5, 4.5, width + 27);
    canopy(batch, paint.roof, snow, x, base + 41, z, 38, width + 34, 15, true);
  }
  for (const edge of [-1, 1]) {
    const postZ = z + edge * (width / 2 + 8);
    batch.add('battered', paint.dark, x, base + 6, postZ, 27, 14, 19);
    batch.add(masonry ? 'octagon' : 'box', masonry ? paint.stone[0] : paint.trim,
      x, base + 23.5, postZ, 21, 31, 14);
    batch.add('box', paint.dark, x + direction * 13.5, base + 24, postZ, 11, 2.3, 3.5);
    lantern(batch, x + direction * 17, base + 19.4, postZ);
  }
  for (let step = 0; step < 8; step++) {
    const px = x + direction * (6 + step * 3.65);
    const ground = groundAt(px, z);
    batch.add('quoin', paint.stone[step % paint.stone.length], px, ground - 0.8, z,
      width * 0.75 + step * 0.7, 3.7, 4.5, yaw);
  }
}

function buildBastions(batch, fort, paint) {
  const { base, direction, side } = fort;
  const masonry = side === 'p';
  for (const { x, y: z, width, depth, height, walls } of fort.bastions) {
    const shoulder = height * 0.56;
    batch.add('battered', paint.stone[1], x, base + shoulder / 2 - 2, z, width, shoulder + 5, depth);
    for (const fraction of [0.23, 0.48, 0.73, 0.97]) {
      const scale = 1.04 - fraction * 0.19;
      batch.add('octagon', paint.stone[2], x, base + fraction * shoulder, z, width * scale, 1.65, depth * scale);
    }
    const shaftHeight = height - shoulder;
    batch.add('octagon', masonry ? paint.stone[0] : paint.wall, x, base + shoulder + shaftHeight / 2, z,
      width * 0.81, shaftHeight, depth * 0.81);
    batch.add('octagon', paint.trim, x, base + shoulder + 1.4, z, width * 0.91, 3.2, depth * 0.91);
    windowInset(batch, x + direction * width * 0.404, base + shoulder + shaftHeight * 0.56, z,
      5, 9, direction * Math.PI / 2, paint.window);
    const end = Math.sign(z - fort.y);
    windowInset(batch, x, base + shoulder + shaftHeight * 0.56, z + end * depth * 0.404,
      5, 9, end < 0 ? Math.PI : 0, paint.window);
    const top = base + height;
    if (masonry) {
      batch.add('octagon', paint.dark, x, top, z, width + 1, 5, depth + 1);
      batch.add('octagon', snow, x, top + 2.5, z, width - 2, 1.3, depth - 2);
      buildCrenellations(batch, walls, top + 1.8, paint);
    } else {
      canopy(batch, paint.roof, snow, x, top, z, width + 8, depth + 8, 20, true);
    }
  }
}

function buildHallCanopy(batch, root, fort, paint) {
  const { hall, gallery, base, hallHeight, galleryHeight, direction, y: z, side } = fort;
  const masonry = side === 'p';
  const x = (hall.minX + hall.maxX) / 2;
  const width = hall.maxX - hall.minX, depth = hall.maxY - hall.minY;
  const top = base + hallHeight;
  const galleryX = (gallery.minX + gallery.maxX) / 2;
  roof(batch, paint.roof, galleryX, base + galleryHeight - 1, z, gallery.maxX - gallery.minX + 7,
    gallery.maxY - gallery.minY + 10, masonry ? 10 : 17, 0, 'hip');
  if (masonry) {
    batch.add('box', paint.trim, x, top + 1.5, z, width + 12, 5, depth + 10);
    roof(batch, paint.roof, x, top + 3, z, width + 14, depth + 10, 27, 0, 'hip');
    const chimneyX = x - width * 0.25, chimneyZ = z + depth * 0.27;
    batch.add('box', paint.stone[1], chimneyX, top + 19, chimneyZ, 11, 24, 13);
    batch.add('quoin', paint.dark, chimneyX, top + 32, chimneyZ, 14, 3, 15);
    batch.add('quoin', snow, chimneyX, top + 34, chimneyZ, 14.5, 1.8, 15.5);
    return hallHeight + 35;
  }
  const span = width + 17, length = depth + 18, rise = 59;
  batch.add('box', paint.dark, x, top + 0.5, z, span - 4, 4, length - 4);
  batch.add('gable', 0x4b3931, x, top + 2 + rise / 2, z, span, rise, length);
  buildRoofDrifts(root, x, top + 2, z, span, length, rise);
  const roofSlope = Math.atan2(rise, span / 2);
  for (const side of [-1, 1]) {
    for (const fraction of [0.28, 0.56, 0.84]) {
      batch.add('box', 0x654b3d, x + side * fraction * span / 2,
        top + 2.8 + rise * (1 - fraction), z, 2.9, 1.6, length - 2, 0, -side * roofSlope);
    }
  }
  gableTimbers(batch, paint.dark, x, top + 2, z, span, length, rise);
  for (const side of [-1, 1]) {
    const face = z + side * (length / 2 + 1.3);
    for (const lateral of [-1, 1]) {
      windowInset(batch, x + lateral * span * 0.14, top + 22, face, 7, 12, side < 0 ? Math.PI : 0, paint.window);
    }
    const dormerX = x + direction * span * 0.31;
    const dormerZ = z + side * length * 0.23;
    batch.add('box', paint.dark, dormerX, top + 22, dormerZ, 34, 23, 23);
    roof(batch, paint.roof, dormerX, top + 32, dormerZ, 30, 40, 21, Math.PI / 2, 'gable', 0.48);
    windowInset(batch, dormerX + direction * 17.5, top + 25, dormerZ, 8, 9, direction * Math.PI / 2, paint.window);
  }
  const chimneyX = x - direction * span * 0.17, chimneyZ = z - length * 0.29;
  batch.add('box', paint.stone[1], chimneyX, top + 54, chimneyZ, 11, 33, 14);
  batch.add('quoin', paint.dark, chimneyX, top + 70, chimneyZ, 14, 4, 17);
  batch.add('quoin', snow, chimneyX, top + 72.4, chimneyZ, 14.2, 1.3, 17.1);
  return hallHeight + 74;
}

function buildFort(batch, root, fort) {
  const { side, x, y: z, base, bounds, hall, gallery, direction } = fort;
  const paint = shades[side];
  const masonry = side === 'p';
  const gate = new THREE.Group();
  const hallWalls = new THREE.Group();
  const roofs = new THREE.Group();
  root.add(gate, hallWalls, roofs);
  const movingGate = newBatch(), walls = newBatch(), covers = newBatch();

  if (masonry) floorSlab(batch, bounds, base + 0.5, 0x91a0a4);
  for (const wall of fort.walls) {
    if (wall.gateSide) {
      buildFortGate(batch, movingGate, fort, wall, paint);
    } else {
      wallMesh(batch, wall, base, masonry ? paint.wall : paint.dark, masonry ? wall.height : wall.height - 4);
      fortWallDetails(batch, wall, base, paint, masonry);
    }
  }

  buildCourtyard(batch, fort);
  cutawayWalls(batch, walls, fort.hallWalls, base, paint, { timber: !masonry });
  wallMesh(batch, fort.galleryWall, base, paint.dark);
  floorSlab(batch, gallery, base + 0.9, paint.wall);
  floorSlab(batch, hall, base + 1.3, masonry ? 0x92908a : 0x886e55);
  for (const post of fort.galleryPosts) {
    const height = fort.galleryHeight - 1;
    batch.add('quoin', paint.stone[1], post.x, base + 2.5, post.y, 8.2, 5.4, 8.1);
    batch.add(masonry ? 'octagon' : 'box', masonry ? paint.trim : paint.dark,
      post.x, base + height / 2, post.y, 5.4, height, 5.4);
    batch.add('quoin', paint.trim, post.x, base + height - 1, post.y, 8.1, 3.8, 7.8);
  }
  const hallX = (hall.minX + hall.maxX) / 2;
  const hallDepth = hall.maxY - hall.minY;
  const hallWidth = hall.maxX - hall.minX;
  for (let plank = hall.minY + 8; plank < hall.maxY - 5; plank += 10) {
    batch.add('box', masonry ? 0x6a787e : 0x55423b, hallX, base + 1.4, plank, hallWidth - 7, 0.3, 0.8);
  }
  batch.add('quoin', paint.roof, fort.commander.x, base + 1.9, z, 27, 1.2, 43);
  batch.add('box', paint.trim, fort.commander.x, base + 2.6, z - 16, 25, 0.25, 1.8);
  batch.add('box', paint.trim, fort.commander.x, base + 2.6, z + 16, 25, 0.25, 1.8);
  for (const offset of [-1, 1]) {
    const edge = z + offset * (hallDepth / 2 - 5);
    batch.add('box', sideColor[side], hallX - direction * 19, base + 11, edge, 12, 20, 1.4);
    batch.add('box', paint.dark, hallX - direction * 19, base + 21, edge, 15, 1.7, 1.6);
    for (const px of [hall.minX + 5, hall.maxX - 5]) {
      walls.add('box', paint.trim, px, base + 22, edge, 6, 45, 6);
    }
    const armX = hallX + direction * 18;
    batch.add('box', paint.dark, armX, base + 20, edge, 2.1, 1.6, 12);
    lantern(batch, armX, base + 15, edge - offset * 5);
    const wallZ = z + offset * (hallDepth / 2 - 2);
    const stationX = hallX - direction * (masonry ? 16 : 23);
    batch.add('box', masonry ? 0x515f68 : 0x4f362d, stationX, base + 6, wallZ, 19, 11, 3.8);
    batch.add('box', paint.trim, stationX, base + 11.3, wallZ, 20, 1.8, 4);
    for (const slot of [-6, 0, 6]) {
      batch.add('box', masonry ? 0x98a7ac : 0xa38262, stationX + slot, base + 7, wallZ - offset * 1.7,
        1.05, 8, 0.7, 0, slot * 0.018);
    }
    if (!masonry) {
      const fireX = hallX + direction * 25;
      batch.add('octagon', paint.dark, fireX, base + 6.6, wallZ, 5.4, 2.4, 4.4);
      batch.add('glow', 0xffaf63, fireX, base + 8.4, wallZ, 3.2, 1.6, 2.6);
    }
  }
  const galleryX = (gallery.minX + gallery.maxX) / 2;
  for (const offset of [-1, 1]) {
    const z = fort.y + offset * (gallery.maxY - gallery.minY) * 0.43;
    batch.add('box', masonry ? 0x6f7c80 : 0x6e5142, galleryX, base + 1, z,
      gallery.maxX - gallery.minX - 5, 0.65, 2.2);
    lantern(batch, galleryX - direction * 8, base + 14, z);
  }
  if (!masonry) {
    for (const dx of [-0.32, 0, 0.32]) {
      covers.add('box', paint.dark, hallX + dx * hallWidth, base + fort.hallHeight - 6, z,
        4.8, 6, hallDepth - 4);
    }
  }
  floorSlab(covers, hall, base + fort.hallHeight, paint.trim, 2);
  const exteriorHeight = buildHallCanopy(covers, roofs, fort, paint);
  buildBastions(batch, fort, paint);
  const hallFront = direction > 0 ? hall.maxX : hall.minX;
  for (const across of [-0.43, 0, 0.43]) {
    windowInset(walls, hallFront + direction * 3.7, base + fort.hallHeight * 0.57, z + across * hallDepth,
      8, 10, direction * Math.PI / 2, paint.window);
  }
  const { spawn } = fort;
  const spawnY = groundAt(spawn.x, spawn.y);
  batch.add('pillar', paint.dark, spawn.x + direction * 24, spawnY + 11, spawn.y - 13, 2.6, 23, 2.6);
  batch.add('box', sideColor[side], spawn.x + direction * 30, spawnY + 19, spawn.y - 13, 13, 8, 1.3);

  movingGate.mount(gate);
  walls.mount(hallWalls);
  covers.mount(roofs);
  return {
    gate,
    exteriorHeight,
    exteriorBounds: masonry ? { ...bounds, maxY: bounds.maxY + 47 } : bounds,
    show(level) { roofs.visible = hallWalls.visible = level === 0; },
  };
}

function buildSupplyDepot(batch, fort) {
  const depot = fort.supply;
  if (!depot) return;
  const y = groundAt(depot.x, depot.y);
  const { side, direction } = fort;
  const shelterX = depot.x + direction * 25, shelterZ = depot.y + direction * 19;
  const shelterGround = groundAt(shelterX, shelterZ);
  roof(batch, shades[side].roof, shelterX, shelterGround + 13, shelterZ, 31, 24, 10);
  for (const dx of [-12, 12]) {
    for (const dz of [-9, 9]) {
      const ground = groundAt(shelterX + dx, shelterZ + dz);
      const height = Math.max(4, shelterGround + 14 - ground);
      batch.add('box', 0x655345, shelterX + dx, ground + height / 2, shelterZ + dz, 3, height, 3);
    }
  }
  batch.add('box', shades[side].trim, depot.x, y + 0.8, depot.y, 26, 1.6, 22);
  for (const [dx, dz, height] of [[-6, -3, 8], [6, 4, 10], [6, -5, 6]]) {
    const x = depot.x + dx, z = depot.y + dz;
    batch.add('box', 0xa67d54, x, y + height / 2, z, 9, height, 8, dx * 0.025);
    batch.add('box', 0xe1b266, x, y + height, z, 9.4, 1.4, 8.4, dx * 0.025);
  }
}

function guardPostMarker(root, post, side) {
  const geometry = new THREE.RingGeometry(11.8, 13, 18).rotateX(-Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({
    color: sideColor[side], transparent: true, opacity: 0.24, depthWrite: false,
  });
  return mesh(root, geometry, material, post.x, groundAt(post.x, post.y) + 1.3, post.y);
}

function groupAt(root, x, z) {
  const group = new THREE.Group();
  group.position.set(x, groundAt(x, z), z);
  root.add(group);
  return group;
}

function structureSite(site, offset) {
  let best, bestScore = Infinity;
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    const x = site.x + Math.sin(angle) * offset, z = site.y + Math.cos(angle) * offset;
    const point = { x, y: z };
    if (!contains(playableBounds, point, 10) || frostPoolAt(x, z) > 0.08
      || Object.values(forts).some(fort => contains(fort.bounds, point, -19))
      || Object.values(towerBuildings).some(tower => contains(tower.bounds, point, -19))) continue;
    const elevation = groundAt(x, z);
    const slope = Math.hypot(groundAt(x + 9, z) - elevation, groundAt(x, z + 9) - elevation) / 9;
    const neighbors = objectives.some(node => node.id !== site.id
      && Math.hypot(node.x - x, node.y - z) < node.radius + 16);
    const score = onRoad(x, z, 25) * 3 + slope + (neighbors ? 2 : 0);
    if (score < bestScore) {
      best = { x, z, elevation, angle };
      bestScore = score;
    }
  }
  return best || { x: site.x + offset, z: site.y, elevation: groundAt(site.x + offset, site.y), angle: Math.PI / 2 };
}

function buildWatchBand(batch, tower, deck, paint) {
  const { x, y: z, side, upperWalls } = tower;
  for (const wall of upperWalls) {
    const { a, b } = wall;
    const width = Math.hypot(b.x - a.x, b.y - a.y);
    const midX = (a.x + b.x) / 2, midZ = (a.y + b.y) / 2;
    let yaw = -Math.atan2(b.y - a.y, b.x - a.x);
    if (Math.sin(yaw) * (midX - x) + Math.cos(yaw) * (midZ - z) < 0) yaw += Math.PI;
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    wallMesh(batch, { ...wall, thickness: 8 }, deck, paint.trim, 4.2);
    wallMesh(batch, { ...wall, thickness: 8.3 }, deck + wall.height - 4, paint.dark, 5);
    wallMesh(batch, { ...wall, thickness: 9.1 }, deck + wall.height + 1, snow, 1.7);
    const slots = width > 32 ? [0.26, 0.5, 0.74] : [0.5];
    for (const t of slots) {
      const px = lerp(a.x, b.x, t) + nx * 2.9, pz = lerp(a.y, b.y, t) + nz * 2.9;
      windowInset(batch, px, deck + 17, pz, side === 'p' ? 4.3 : 6.5, 8, yaw,
        side === 'p' ? 0x748e97 : t === 0.5 ? paint.window : 0x8f633d);
    }
  }
}

function buildTower(root, tower, clothTexture, fireAssets) {
  const { x, y: z, base, rise, roofRise, bounds, door, bevel, platform, platformBevel, opening, stair, side } = tower;
  const paint = shades[side];
  const masonry = side === 'p';
  const { front } = door;
  const deckY = base + rise;
  const lowerWalls = new THREE.Group(), upperDeck = new THREE.Group();
  const upperWalls = new THREE.Group(), cap = new THREE.Group();
  const towerGroup = new THREE.Group();
  root.add(towerGroup);
  towerGroup.add(lowerWalls, upperDeck, cap);
  upperDeck.add(upperWalls);
  const ground = newBatch(), lower = newBatch(), deck = newBatch(), upper = newBatch(), cover = newBatch();

  beveledSlab(towerGroup, bounds, bevel, base + 0.65, paint.stone[1], 3.2);
  // The lower trim shares the railing's wall line. End it at the deck to avoid overlapping faces.
  cutawayWalls(ground, lower, tower.walls, base, paint, { timber: !masonry, flushTrim: true });
  cutawayWalls(deck, upper, tower.upperWalls, deckY, paint, { timber: !masonry });
  buildWatchBand(upper, tower, deckY, paint);
  const entrance = door.y + front * 0.8;
  if (masonry) {
    stonePortal(lower, paint.dark, paint.stone, x, base, entrance, door.width + 20, rise - 2, 8, front < 0 ? Math.PI : 0);
  } else {
    for (const offset of [-1, 1]) {
      const post = x + offset * (door.width / 2 + 5);
      lower.add('quoin', paint.stone[0], post, base + 3, entrance, 10, 7.2, 11);
      lower.add('box', paint.dark, post, base + rise / 2 - 1, entrance, 6, rise - 8, 10);
    }
    lower.add('box', paint.trim, x, base + rise - 5, entrance, door.width + 19, 7, 12);
  }
  for (const offset of [-1, 1]) {
    const px = x + offset * (door.width / 2 + 8);
    lower.add('box', paint.dark, px, base + 22, entrance + 3.5 * front, 2, 1.5, 8);
    lantern(lower, px, base + 17, entrance + 7 * front);
  }
  beveledSlab(upperDeck, platform, platformBevel, deckY, masonry ? 0x77888a : 0x78614e, 3.3, opening);
  for (let pz = platform.minY + 4; pz < platform.maxY; pz += 6) {
    const corner = Math.max(0, platformBevel - Math.min(pz - platform.minY, platform.maxY - pz));
    const left = pz >= opening.minY && pz <= opening.maxY ? opening.maxX : platform.minX + corner;
    const right = platform.maxX - corner;
    deck.add('box', masonry ? 0x66797e : 0x514236, (left + right) / 2, deckY + 0.15, pz,
      right - left - 0.5, 0.3, 0.65);
  }

  const { slopeStart, slopeEnd } = stair;
  const run = slopeEnd.y - slopeStart.y;
  const steps = Math.ceil(Math.abs(run) / 4.1);
  for (let i = 0; i < steps; i++) {
    const fraction = (i + 0.5) / steps;
    const pz = slopeStart.y + run * fraction;
    const top = base + rise * fraction;
    const tread = masonry ? paint.stone[i % paint.stone.length] : i % 2 ? 0x816e56 : 0x927d64;
    ground.add('box', tread, slopeStart.x, top - 1.6, pz,
      stair.width, 3.2, Math.abs(run) / steps + 0.3);
    if (i % 3 === 0) {
      for (const edge of [-1, 1]) {
        ground.add('box', 0x4a4241, slopeStart.x + edge * (stair.width / 2 - 1), top + 5, pz, 2.2, 11, 2.2);
      }
    }
  }
  for (const edge of [-1, 1]) {
    ground.add('box', 0x635547, slopeStart.x + edge * (stair.width / 2 - 1), base + rise / 2 + 10,
      (slopeStart.y + slopeEnd.y) / 2, 2.4, 2.4, Math.hypot(run, rise), 0, 0, Math.atan2(rise, -run));
  }
  const rackX = bounds.maxX - 4;
  ground.add('box', masonry ? 0x55646f : 0x614635, rackX, base + 5, z, 2.3, 9, 16);
  ground.add('box', paint.trim, rackX, base + 9.4, z, 2.8, 1.4, 17);
  lantern(ground, rackX - 1.5, base + 14, z + 10);
  const railX = opening.maxX - 1.6;
  const railA = opening.minY + 9, railB = opening.maxY - 2;
  for (const z of [railA, (railA + railB) / 2, railB]) {
    deck.add('box', paint.dark, railX, deckY + 3.8, z, 2.1, 7.6, 2.1);
  }
  deck.add('box', paint.trim, railX, deckY + 7.4, (railA + railB) / 2, 2.4, 1.7, railB - railA + 1.9);
  lantern(deck, bounds.maxX - 5, deckY + 11, z - 16);

  const canopyY = deckY + tower.upperWalls[0].height + 1;
  const span = bounds.maxX - bounds.minX;
  const depth = bounds.maxY - bounds.minY;
  if (masonry) {
    cover.add('octagon', paint.trim, x, canopyY + 1, z, span + 7, 5, depth + 7);
    cover.add('octagon', snow, x, canopyY + 3.5, z, span, 1.8, depth);
    buildCrenellations(cover, tower.upperWalls, canopyY + 2, paint);
  } else {
    const eaves = tower.supplyTower ? 13 : 18;
    cover.add('octagon', paint.dark, x, canopyY + 2, z, span + eaves, 5, depth + eaves);
    canopy(cover, paint.roof, snow, x, canopyY + 3, z, span + eaves + 2, depth + eaves + 2, roofRise, true);
    for (const offset of [-1, 1]) {
      const px = x + offset * span * 0.42;
      const pz = entrance + front * 4;
      upper.add('box', paint.dark, px, deckY + 8, pz, 6.5, 27, 7, 0, 0, -front * 0.32);
      upper.add('box', 0xb29575, px, deckY + 13, pz + front * 1.7, 7, 3.2, 7.8);
    }
  }
  if (tower.supplyTower) {
    lantern(upper, x - 12, deckY + 23, door.y + front * 5);
    lantern(upper, x + 12, deckY + 23, door.y + front * 5);
  }

  ground.mount(towerGroup);
  lower.mount(lowerWalls);
  deck.mount(upperDeck);
  upper.mount(upperWalls);
  cover.mount(cap);
  const structure = new Map();
  for (const group of [towerGroup, lowerWalls, upperDeck, upperWalls]) {
    for (const object of group.children) {
      if (object.isMesh) structure.set(object.material, object.material.color.clone());
    }
  }
  const marker = objectiveMarker(upperDeck, tower.flag, clothTexture);
  const roofTop = tower.crownElevation;
  const standard = bannerModel(cap, clothTexture, x, roofTop - 1.5, z, 25, 15, 16, sideColor[side]);
  const caption = label(towerGroup, tower.name, x, roofTop + 29, z, 1.12);
  const fire = buildTowerFire(towerGroup, tower, fireAssets);
  let level = 0, burnt = false;
  function show(next) {
    level = next;
    lowerWalls.visible = next !== 1;
    upperDeck.visible = next !== 1;
    upperWalls.visible = next === 0 && !burnt;
    cap.visible = next === 0 && !burnt;
    caption.visible = next === 0;
  }
  return {
    show,
    exteriorHeight: roofTop - base + 26,
    update(node, time, now) {
      if (burnt !== node.destroyed) {
        burnt = node.destroyed;
        const tint = burnt ? new THREE.Color(0x776763) : null;
        for (const [material, color] of structure) {
          material.color.copy(color);
          if (tint) material.color.multiply(tint);
        }
        show(level);
      }
      marker.update(node, now);
      if (cap.visible) standard.sway(now);
      fire.update(!node.destroyed && node.burningUntil > time, level, now);
    },
  };
}

function buildCamp(batch, site, post) {
  const { x, y: z, radius, owner, frontline } = site;
  for (const edge of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const px = x + edge * (radius + 10 + i * 3), pz = z - 24 + i * 16;
      if (onRoad(px, pz, 5) > 0.22) continue;
      const y = groundAt(px, pz), height = 9 + i * 2;
      const yaw = 0.3 - i * 0.18, lean = edge * 0.09;
      batch.add('quoin', 0x757b7a, px, y + 0.9, pz, 12, 3.2, 8, yaw);
      batch.add('quoin', 0x8299a8, px, y + height / 2, pz, 7.5, height, 4.4, yaw, lean);
      batch.add('quoin', snow, px - height * lean / 2, y + height - 0.4, pz, 7.8, 1.5, 4.8, yaw, lean);
    }
  }
  if (!post) return;
  const { x: px, z: pz, elevation: y, angle } = post;
  if (owner === 'e') {
    const paint = shades.e;
    const width = frontline ? 37 : 46, depth = frontline ? 35 : 42;
    const height = frontline ? 19 : 23;
    batch.add('battered', paint.stone[1], px, y + 1, pz, width + 5, 9, depth + 5, angle);
    batch.add('box', paint.wall, px, y + height / 2 + 2, pz, width, height, depth, angle);
    roof(batch, paint.roof, px, y + height + 2, pz, width + 11, depth + 10, 20, angle);
    const nx = -Math.sin(angle), nz = -Math.cos(angle);
    const faceX = px + nx * (depth / 2 + 0.8), faceZ = pz + nz * (depth / 2 + 0.8);
    batch.add('quoin', paint.dark, faceX, y + 9, faceZ, 9, 15, 3.4, angle);
    for (const offset of [-1, 1]) {
      const x = faceX + offset * nz * width * 0.34, z = faceZ - offset * nx * width * 0.34;
      windowInset(batch, x, y + 13, z, 4.5, 5.5, angle + Math.PI, paint.window);
      batch.add('box', paint.dark, x + nx * 2, y + 8, z + nz * 2, 3.4, 18, 4, angle, offset * 0.16);
    }
    lantern(batch, faceX + nx * 4 + nz * 7, y + 12, faceZ + nz * 4 - nx * 7);
  } else if (frontline) {
    const paint = shades[owner];
    batch.add('battered', paint.stone[1], px, y + 3, pz, 38, 9, 32, angle);
    batch.add('octagon', paint.stone[0], px, y + 12, pz, 31, 13, 26, angle);
    roof(batch, paint.roof, px, y + 18, pz, 39, 34, 13, angle, 'hip');
    const yaw = angle + Math.PI;
    windowInset(batch, px + Math.sin(yaw) * 13.2, y + 12.5, pz + Math.cos(yaw) * 13.2,
      4.3, 4.7, yaw, paint.window);
  } else {
    const hospital = site.id === 'bridge-camp';
    const body = hospital ? 0x9faeb1 : 0x778b95;
    const cap = hospital ? 0x4b777a : shades[owner].roof;
    const width = hospital ? 46 : 33, depth = hospital ? 38 : 27;
    batch.add('box', 0x566166, px, y + 1.5, pz, width + 3, 5, depth + 3, angle);
    batch.add('box', body, px, y + 12, pz, width, 20, depth, angle);
    roof(batch, cap, px, y + 22, pz, width + 5, depth + 5, 15, angle, 'hip');
    if (hospital) {
      const offset = depth / 2 + 0.3;
      batch.add('box', cap, px - Math.sin(angle) * offset, y + 14, pz - Math.cos(angle) * offset,
        width - 7, 5, 0.9, angle);
    }
  }
  const crateX = px - Math.cos(angle) * 24, crateZ = pz + Math.sin(angle) * 24;
  const crateY = groundAt(crateX, crateZ);
  batch.add('box', 0x9b7d55, crateX, crateY + 3.5, crateZ, 10, 8, 9, angle);
  batch.add('box', 0x514841, crateX, crateY + 7.5, crateZ, 10.3, 1.4, 9.5, angle);
}

function buildCaptainPost(root, batch, post) {
  const { x, y: z, side } = post;
  const paint = shades[side];
  const { x: px, z: pz, elevation: y, angle } = structureSite(post, 36);
  const timber = side === 'e';
  roof(batch, paint.roof, px, y + 16, pz, 30, 24, timber ? 12 : 9, angle, 'hip');
  for (const dx of [-11, 11]) {
    for (const dz of [-8, 8]) {
      const x = px + dx * Math.cos(angle) + dz * Math.sin(angle);
      const z = pz - dx * Math.sin(angle) + dz * Math.cos(angle);
      const foot = Math.min(y + 11, groundAt(x, z));
      const height = y + 17 - foot;
      batch.add(timber ? 'box' : 'quoin', timber ? paint.dark : paint.stone[1],
        x, foot + height / 2, z, 4.5, height, 4.5, angle);
    }
  }
  lantern(batch, px, y + 11, pz);
  label(root, post.name, x, groundAt(x, z) + 42, z, 0.88);
  return guardPostMarker(root, post, side);
}

function buildLandmarks(root, batch) {
  label(root, westSummit.name, westSummit.x, westSummit.height + 31, westSummit.y, 1.1);
  for (const site of landmarks) {
    const { x, y: z } = site;
    label(root, site.name, x, groundAt(x, z) + 35, z, site === snowfield ? 1.35 : 0.94);
    if (site.id !== ridgeShelf.id) continue;
    for (const [dx, dz, width, height] of [[39, -17, 48, 44], [66, 6, 39, 37], [53, 29, 33, 24]]) {
      const px = x + dx, pz = z + dz;
      batch.add('ridge', 0xaaa294, px, groundAt(px, pz) - height * 0.18, pz,
        width, height, width * 0.74, dx * 0.06, -0.22);
    }
  }
  for (const [site, offsets] of [
    [plainTerrace, [[-40, -16, 32, 22], [-30, 25, 25, 18], [-11, -38, 28, 14]]],
    [plainSouthSlope, [[-30, 21, 31, 21], [-42, 13, 25, 14], [21, 23, 26, 18]]],
  ]) {
    for (const [dx, dz, width, height] of offsets) {
      const x = site.x + dx, z = site.y + dz;
      if (onRoad(x, z, 8) > 0.10) continue;
      batch.add('ridge', 0xa4a8aa, x, groundAt(x, z) - height * 0.16, z, width, height, width * 0.83, dx * 0.045);
    }
  }
}

function buildRidgeRedoubt(root, batch) {
  const { name, x, y, base, bounds, bevel, gate, walls, blockhouse, exteriorHeight } = ridgeRedoubt;
  const paint = shades.p;
  beveledSlab(root, bounds, bevel, base + 0.25, 0x9aa6aa, 1.4);
  for (const wall of walls) {
    wallMesh(batch, wall, base, paint.wall);
    stoneCourses(batch, wall, base, wall.height, paint.stone, 5.8);
  }
  buildCrenellations(batch, walls, base + walls[0].height, paint);
  stonePortal(batch, paint.dark, paint.stone, gate.x, base, gate.y, gate.width + 13, 30, 8, -Math.PI / 2);
  for (const side of [-1, 1]) lantern(batch, gate.x - 5, base + 14, gate.y + side * (gate.width / 2 + 4));
  for (const wall of blockhouse.walls) {
    wallMesh(batch, wall, base, paint.dark);
    timberFrame(batch, wall, base, wall.height, 0x685446);
  }
  const inner = blockhouse.bounds;
  const cx = (inner.minX + inner.maxX) / 2, cz = (inner.minY + inner.maxY) / 2;
  const span = inner.maxX - inner.minX + 7, length = inner.maxY - inner.minY + 7;
  const rise = exteriorHeight - blockhouse.height - 0.7;
  roof(batch, 0x415655, cx, base + blockhouse.height, cz, span, length, rise);
  gableTimbers(batch, paint.dark, cx, base + blockhouse.height, cz, span, length, rise);
  windowInset(batch, cx, base + blockhouse.height + 8, cz + length / 2 + 1.2, 6.5, 7, 0, paint.window);
  const pathX = (gate.x + inner.minX) / 2;
  batch.add('box', 0xa2a6a0, pathX, base + 0.32, gate.y, inner.minX - gate.x, 0.35, 16);
  label(root, name, x, base + exteriorHeight + 24, y, 1.10);
  return { exteriorHeight };
}

function buildHamlets(root, batch) {
  const paint = shades.e;
  const cottages = hamlets.flatMap(hamlet => hamlet.houses);
  for (const [index, { x, y: z, name, bounds, base, height, roofRise, walls }] of cottages.entries()) {
    const width = bounds.maxX - bounds.minX, depth = bounds.maxY - bounds.minY;
    batch.add('box', paint.stone[1], x, base + 1.4, z, width + 3, 6, depth + 3);
    batch.add('box', index % 3 ? paint.wall : 0x756650, x, base + height / 2, z, width, height, depth);
    for (const wall of walls) timberFrame(batch, wall, base + 3, height - 3, paint.dark);
    roof(batch, index % 2 ? 0x624737 : 0x505752, x, base + height, z, width + 8, depth + 8,
      roofRise, 0, 'gable', 0.42 + (index % 4) * 0.08);
    gableTimbers(batch, paint.dark, x, base + height, z, width + 8, depth + 8, roofRise);
    windowInset(batch, x - width * 0.24, base + height * 0.49, bounds.maxY + 1.3, 3.7, 4.2, 0, paint.window);
    const doorway = x + width * 0.19;
    batch.add('quoin', paint.dark, doorway, base + 4.7, bounds.maxY + 1.1, 6.6, 10, 1.8);
    batch.add('box', paint.trim, doorway, base + 1.2, bounds.maxY + 3.5, 8, 2.2, 5.2);
    if (width >= 33) {
      lantern(batch, doorway + 6, base + 10.3, bounds.maxY + 3.7);
      windowInset(batch, x + width * 0.10, base + height * 0.52, bounds.minY - 1.3, 5.2, 5.6, Math.PI, paint.window);
    }
    if (width >= 48) {
      for (const wall of walls) stoneCourses(batch, wall, base - 1, 7, paint.stone, 6);
      const frontage = bounds.minY - 6.8;
      for (const offset of [-0.41, 0, 0.41]) {
        const px = x + offset * width, foot = Math.min(base, groundAt(px, frontage));
        batch.add('box', paint.dark, px, (foot + base + 12) / 2, frontage, 2.8, base + 12 - foot, 2.6);
      }
      roof(batch, 0x665446, x, base + 11.5, frontage + 1.4, width + 2, 12, 7, 0, 'hip');
      lantern(batch, x - width * 0.31, base + 8, frontage + 0.6);
    }
    if (name) label(root, name, x, base + height + roofRise + 12, z, 0.86);
  }
}

function buildRidgeLodge(batch, lodge) {
  const { x, y: z, bounds, base, height, roofRise, walls } = lodge;
  const width = bounds.maxX - bounds.minX, depth = bounds.maxY - bounds.minY;
  const stone = [0x71878d, 0x586c73, 0x627880, 0x889797];
  const timber = 0x3b403e, shingles = 0x35595e;
  floorSlab(batch, bounds, base + 11, stone[1], 16);
  for (const wall of walls) stoneCourses(batch, wall, base - 1, 12, stone, 4.5);

  const hallWidth = width * 0.65, wingWidth = width - hallWidth;
  const hallX = bounds.minX + hallWidth / 2, wingX = bounds.maxX - wingWidth / 2;
  const wingHeight = 25;
  batch.add('box', 0x666b62, hallX, base + height / 2, z, hallWidth, height, depth);
  batch.add('box', 0x4b5a55, wingX, base + wingHeight / 2, z, wingWidth, wingHeight, depth);
  batch.add('box', timber, hallX, base + height - 1, z, hallWidth + 2, 4, depth + 2);
  roof(batch, shingles, hallX, base + height, z, depth + 9, hallWidth + 7, roofRise, -Math.PI / 2, 'gable', 0.56);
  roof(batch, 0x485f5e, wingX, base + wingHeight, z, wingWidth + 9, depth + 9, 16, 0, 'hip');

  const entry = bounds.minX;
  batch.add('quoin', 0x302d2a, entry - 0.9, base + 10, z, 16, 20, 2, -Math.PI / 2);
  stonePortal(batch, stone[1], stone, entry - 2, base + 0.5, z, 26, 25, 5, -Math.PI / 2);
  batch.add('quoin', stone[0], entry - 4.6, base + 1.4, z, 9, 3.6, 28);
  batch.add('quoin', stone[2], entry - 7.8, base + 0.8, z, 5, 2, 29);
  windowInset(batch, entry - 3.8, base + height + 7, z, 9, 10, -Math.PI / 2, 0xffc488);
  for (const side of [-1, 1]) {
    const edge = z + side * depth / 2;
    batch.add('battered', stone[1], entry + 2.8, base + 10.5, edge - side * 3, 9, 22, 10);
    windowInset(batch, entry - 1.4, base + 27, z + side * 19, 6.6, 10, -Math.PI / 2, 0xe5b379);
    lantern(batch, entry - 3.2, base + 16, z + side * 17);
    for (const fraction of [0.25, 0.66]) {
      windowInset(batch, bounds.minX + hallWidth * fraction, base + 25, edge + side,
        8.4, 11, side > 0 ? 0 : Math.PI, 0xe5b379);
    }
    batch.add('box', timber, x, base + 11.5, edge, width, 2.7, 3);
    windowInset(batch, wingX, base + 17.5, edge + side, 6.5, 6, side > 0 ? 0 : Math.PI, 0xffbf7b);
  }
}

function buildStoneWorkshop(batch, workshop) {
  const { x, y: z, bounds, base, height, roofRise, walls } = workshop;
  const width = bounds.maxX - bounds.minX, depth = bounds.maxY - bounds.minY;
  const stone = [0x73635a, 0x8b786b, 0x686360, 0x847c70];
  const timber = 0x4b3630, top = base + height;
  batch.add('box', 0x766552, x, base + height / 2, z, width, height, depth);
  floorSlab(batch, bounds, base + 8, stone[0], 13);
  for (const wall of walls) {
    stoneCourses(batch, wall, base - 1, 10, stone, 4.5);
    timberFrame(batch, wall, base + 9, height - 9, timber);
  }
  roof(batch, 0x754a39, x, top, z, depth + 9, width + 8, roofRise, Math.PI / 2, 'gable', 0.51);

  const entry = bounds.maxX;
  batch.add('quoin', timber, entry + 1.8, base + 8, z, 18, 17, 2.9, Math.PI / 2);
  for (const offset of [-5, 0, 5]) {
    batch.add('box', 0x5d4840, entry + 3.4, base + 8, z + offset, 1.1, 13.8, 1.2);
  }
  roof(batch, 0x725047, entry + 2.6, base + 17.5, z, 24, 11, 6.5, Math.PI / 2, 'hip');
  lantern(batch, entry + 3.2, base + 11.8, z + 13);
  windowInset(batch, x + 12, base + 15, bounds.maxY + 2.2, 8.6, 6.4, 0, 0xffa461);
  const chimneyX = x - 18, chimneyZ = z - 14;
  batch.add('battered', stone[1], chimneyX, top + 3, chimneyZ, 11, 36, 12);
  batch.add('quoin', stone[2], chimneyX, top + 22, chimneyZ, 12.2, 2.8, 13.1);
  batch.add('quoin', snow, chimneyX, top + 24, chimneyZ, 12.2, 1.3, 13.1);
}

function buildRimeFalls(root, batch) {
  const { foot, crest } = rimeFalls;
  const dx = crest.x - foot.x, dz = crest.y - foot.y;
  const length = Math.hypot(dx, dz), nx = dz / length, nz = -dx / length;
  const positions = [], colors = [], triangles = [];
  const frost = new THREE.Color(0xcdeff1), deep = new THREE.Color(0x2a698e), color = new THREE.Color();
  const offsets = [-1, -0.64, -0.29, 0, 0.26, 0.61, 1];
  for (let row = 0; row <= 18; row++) {
    const t = row / 18;
    const width = lerp(18, 7.5, t) + Math.sin(t * 10.2) * 2.8;
    for (const [column, offset] of offsets.entries()) {
      const cross = offset * width + Math.sin(t * 8.3) * 3.1;
      const px = lerp(foot.x, crest.x, t) + nx * cross;
      const pz = lerp(foot.y, crest.y, t) + nz * cross;
      const layer = reliefNoise(offset * 6.6, t * 3.2);
      const vein = Math.abs(Math.sin(offset * 11 + t * 2));
      const elevation = sceneryElevation(px, pz) + 3 + (1 - Math.abs(offset)) * 1.6;
      positions.push(px, elevation, pz);
      color.lerpColors(deep, frost, clamp(0.34 + layer * 0.23 + Math.abs(offset) * 0.33 + vein * 0.30, 0, 1))
        .toArray(colors, colors.length);
      if (row === 18 || column === offsets.length - 1) continue;
      const a = row * offsets.length + column, b = a + offsets.length;
      triangles.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)).setIndex(triangles);
  geometry.computeVertexNormals();
  mesh(root, geometry, new THREE.MeshLambertMaterial({ vertexColors: true }), 0, 0, 0);
  for (const [t, cross, width, height] of [[0.21, -23, 24, 19], [0.34, 24, 30, 24], [0.65, -19, 21, 16], [0.81, 17, 23, 21]]) {
    const x = lerp(foot.x, crest.x, t) + nx * cross, z = lerp(foot.y, crest.y, t) + nz * cross;
    batch.add('ridge', 0x93abb8, x, sceneryElevation(x, z) - height * 0.39, z,
      width, height, width * 0.78, cross * 0.036, -0.12);
  }
}

function buildMineCliff(root, mine) {
  const { x, y } = mine.entrance;
  const cliff = newBatch();
  for (const [dx, dz, width, height, depth, yaw] of [
    [-10, -32, 33, 49, 26, -0.20], [-19, -47, 41, 57, 31, 0.36],
    [-11, 32, 37, 54, 30, 0.23], [-25, 45, 37, 64, 34, -0.17],
  ]) {
    const px = x + dx, pz = y + dz;
    const foot = sceneryElevation(px + width * 0.18, pz);
    cliff.add('ridge', 0xa4b1bf, px, foot - height * 0.18, pz, width, height, depth, yaw, yaw * 0.45);
  }
  cliff.mount(root);
}

function buildMineEntrance(batch, mine) {
  const { x, y: z, facing } = mine.entrance;
  const { entranceWidth, entranceHeight } = mine;
  const ground = groundAt(x, z), yaw = -facing * Math.PI / 2;
  const west = facing === 1;
  const rock = west ? 0x586979 : 0x665c55;
  const ore = west ? 0x996b50 : 0x91bccc;
  const { minX, minY, maxX, maxY } = mine.loadingBounds;
  const yardX = (minX + maxX) / 2, yardZ = (minY + maxY) / 2;
  const yardGround = groundAt(yardX, yardZ);
  batch.add('box', west ? 0x60717c : 0x73675b, yardX, yardGround + 0.38, yardZ,
    maxX - minX, 0.74, maxY - minY);
  for (const edge of [minY + 3, maxY - 3]) {
    batch.add('box', 0x9eaeb1, yardX, yardGround + 0.82, edge, maxX - minX - 7, 0.54, 1.3);
  }
  if (west) {
    stonePortal(batch, rock, shades.p.stone, x, ground - 1, z, entranceWidth, entranceHeight, 12, -yaw);
    for (const side of [-1, 1]) lantern(batch, x + 10, ground + 16, z + side * 25);
  } else {
    batch.add('arch', rock, x - facing * 3, ground + entranceHeight / 2 - 1, z,
      entranceWidth, entranceHeight, 12, yaw);
    for (const offset of [-1, 1]) {
      batch.add('box', 0x523b31, x + facing * 4, ground + 15, z + offset * 19,
        9.2, 34, 7.3, 0, offset * 0.13);
      batch.add('box', 0x7d6049, x + facing * 9, ground + 23, z + offset * 15,
        4.4, 17, 3.9, 0, -offset * 0.73);
    }
    batch.add('box', 0x6b4d3a, x + facing * 5, ground + 33, z, 10.5, 7, 47);
    batch.add('box', snow, x + facing * 5, ground + 37, z, 11.5, 1.8, 49);
  }
  for (const edge of [-1, 1]) {
    const footZ = z + edge * 23;
    const footY = Math.min(ground, groundAt(x + facing * 7, footZ));
    batch.add('box', 0x6e533d, x + facing * 8, (footY + ground + 27) / 2, footZ, 9, ground + 27 - footY, 6.6);
    batch.add('box', 0xe0ae64, x + facing * 13, ground + 17, footZ, 3, 6.7, 5.1);
    const heapX = x + facing * (edge > 0 ? 36 : 41), heapZ = z + edge * 28;
    const heapY = Math.min(groundAt(heapX, heapZ), groundAt(heapX + facing * 7, heapZ) + 4,
      groundAt(heapX, heapZ - edge * 8) + 4);
    batch.add('stone', rock, heapX, heapY + 2, heapZ, 19, 12, 22, edge * 0.23);
    batch.add('stone', ore, heapX + facing * 3, heapY + 5, heapZ - edge * 2, 8, 5, 10, edge * 0.32);
  }
  batch.add('box', 0x7a5e43, x + facing * 7, ground + 28, z, 10, 5.6, 54);
  batch.add('box', snow, x + facing * 7, ground + 31, z, 11, 1.8, 55);
  for (let plank = 0; plank < 8; plank++) {
    const start = x + facing * (3 + plank * 5.5), end = start + facing * 5.5;
    batch.add('box', 0x6a5344, start, groundAt(start, z) + 0.7, z, 2.1, 1.6, 15);
    for (const edge of [-1, 1]) {
      const rail = z + edge * 4.8;
      structureBeam(batch, { x: start, y: rail }, { x: end, y: rail }, 0.8, 1.3, 0x515d64, 1.25);
    }
  }
}

function buildFrostCaveEntrance(batch, cave) {
  const { x, y: z, facing } = cave.entrance;
  const { entranceWidth, entranceHeight } = cave;
  const floor = mineFloorAt(cave, x);
  batch.add('frozenArch', 0x526b76, x, floor + entranceHeight / 2 - 1, z,
    entranceWidth, entranceHeight, 16, facing * Math.PI / 2);
  for (const [dx, dz, span, rise, length, yaw] of [
    [-3, -34, 33, 58, 31, -0.27], [8, -52, 39, 68, 43, 0.21],
    [1, 33, 33, 48, 35, 0.16], [14, 48, 37, 63, 38, -0.40],
  ]) {
    const px = x + dx, pz = z + dz;
    const bed = Math.min(floor, groundAt(px, pz));
    batch.add('ridge', 0x829da8, px, bed + rise * 0.25, pz, span, rise, length, yaw, yaw * 0.33);
    batch.add('ridge', 0xbfdae1, px - 0.8, bed + rise * 0.50, pz,
      span * 0.55, rise * 0.55, length * 0.62, yaw, yaw * 0.33);
  }
  batch.add('ridge', 0xacc8d1, x + 6, floor + entranceHeight - 3, z - 6, 32, 24, 66, -0.14, -0.12);
  for (const [offset, length] of [[-15, 8], [-8, 13], [-1, 8], [9, 12], [16, 7]]) {
    batch.add('fir', 0xa3dcea, x - 8.6, floor + entranceHeight - length / 2 - 6, z + offset,
      3.6, length, 4.4, 0, Math.PI + offset * 0.013);
  }
  for (const offset of [-25, 26]) {
    const px = x - 16, pz = z + offset, base = groundAt(px, pz);
    batch.add('ridge', 0x90bbc9, px, base + 2, pz, 16, 15, 13, offset * 0.09);
    lantern(batch, px - 5, base + 7, pz);
  }
}

function buildCaveShell(root, roofLayer, sectionLayer, cave) {
  const spaces = [cave.mouth, ...cave.spaces];
  const xs = [...new Set(spaces.flatMap(space => [space.minX, space.maxX]))].sort((a, b) => a - b);
  const zs = [...new Set(spaces.flatMap(space => [space.minY, space.maxY]))].sort((a, b) => a - b);
  const filled = (i, j) => i >= 0 && i < xs.length - 1 && j >= 0 && j < zs.length - 1 &&
    spaces.some(space => contains(space, { x: (xs[i] + xs[i + 1]) / 2, y: (zs[j] + zs[j + 1]) / 2 }));
  const floor = { positions: [], colors: [] }, overhead = { positions: [], colors: [] };
  const section = { positions: [], colors: [] };
  const west = cave.entrance.facing > 0;
  const frozen = cave === frostCave;
  const dirt = frozen ? [0x586c74, 0x536971, 0x5e747c]
    : west ? [0x4d565e, 0x475058, 0x555b60] : [0x66564c, 0x5c4d45, 0x645c56];
  const rock = frozen ? [0x668592, 0x3c5969, 0x83a9b9]
    : west ? [0x52626d, 0x3a4550, 0x64727d] : [0x675951, 0x514844, 0x79685a];
  const tint = new THREE.Color();
  const vertex = (x, z, height) => [x, mineFloorAt(cave, x) + height, z];
  function panel(layer, a, b, c, d, shade, alternate = shade) {
    layer.positions.push(...a, ...b, ...c, ...a, ...c, ...d);
    if (frozen) {
      for (const [x, y, z] of [a, b, c, a, c, d]) {
        const weathering = 0.99 + 0.12 * reliefNoise((x + y * 0.39) / 18, (z + y * 0.62) / 23);
        tint.setHex(shade).multiplyScalar(weathering).toArray(layer.colors, layer.colors.length);
      }
      return;
    }
    for (const tone of [shade, alternate]) {
      tint.setHex(tone);
      for (let i = 0; i < 3; i++) layer.colors.push(tint.r, tint.g, tint.b);
    }
  }
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      if (!filled(i, j)) continue;
      const corners = [[xs[i], zs[j]], [xs[i], zs[j + 1]], [xs[i + 1], zs[j + 1]], [xs[i + 1], zs[j]]];
      const shade = (i * 2 + j) % dirt.length;
      const [a, b, c, d] = corners.map(p => vertex(...p, 0));
      panel(floor, a, b, c, d, dirt[shade], dirt[(shade + 1) % dirt.length]);
      const [topA, topB, topC, topD] = corners.map(p => vertex(...p, cave.height));
      panel(overhead, topD, topC, topB, topA, rock[1]);
      for (const [edge, dx, dz] of [[0, -1, 0], [1, 0, 1], [2, 1, 0], [3, 0, -1]]) {
        if (filled(i + dx, j + dz)) continue;
        const p = corners[edge], q = corners[(edge + 1) % corners.length];
        if (p[0] === cave.portal.a.x && q[0] === cave.portal.a.x) continue;
        const rim = 12 + ((i + j + edge) % 3) * 2;
        panel(floor, vertex(...p, 0), vertex(...q, 0), vertex(...q, rim), vertex(...p, rim),
          rock[shade], rock[(shade + 2) % rock.length]);
        panel(overhead, vertex(...p, rim), vertex(...q, rim), vertex(...q, cave.height), vertex(...p, cave.height),
          rock[(shade + 2) % rock.length], rock[1]);
      }
    }
  }
  const { minX, maxX, minY, maxY } = cave.cover;
  const cut = [[minX, minY], [minX, maxY], [maxX, maxY], [maxX, minY]];
  const bed = cut.map(p => vertex(...p, -8));
  panel(section, ...bed, rock[1], dirt[1]);
  for (let i = 0; i < cut.length; i++) {
    const next = (i + 1) % cut.length;
    const [a, b] = [cut[i], cut[next]];
    const surface = ([x, z]) => [x, sceneryElevation(x, z), z];
    // The inward faces leave a clear view from the near side of the section.
    panel(section, bed[next], bed[i], surface(a), surface(b), rock[0], rock[2]);
  }
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const sectionMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const [layer, group, paint] of [
    [floor, root, material], [overhead, roofLayer, material], [section, sectionLayer, sectionMaterial],
  ]) {
    const geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute(layer.positions, 3))
      .setAttribute('color', new THREE.Float32BufferAttribute(layer.colors, 3));
    geometry.computeVertexNormals();
    mesh(group, geometry, paint, 0, 0, 0);
  }
}

function buildMineFixtures(fixtures, mine) {
  const west = mine.entrance.facing > 0;
  const grade = x => mineFloorAt(mine, x);
  const track = [mine.portal.a, ...mine.path];
  for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i];
    const dx = b.x - a.x, dz = b.y - a.y, length = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const at = (t, offset) => ({
      x: lerp(a.x, b.x, t) + offset * dz / length, y: lerp(a.y, b.y, t) - offset * dx / length,
    });
    for (let t = 3 / length; t < 1; t += 5.5 / length) {
      const { x, y: z } = at(t, 0);
      fixtures.add('box', west ? 0x695544 : 0x7c5b41, x, grade(x) + 0.45, z, 15, 0.9, 2.1, yaw);
    }
    for (const side of [-1, 1]) {
      structureBeam(fixtures, at(0, side * 4.7), at(1, side * 4.7), 0.65, 0.95, 0x87918c, 0.9, grade);
    }
    if (i === 1) continue;
    const posts = [-1, 1].map(side => at(0.5, side * (west ? 11 : 13)));
    for (const post of posts) {
      fixtures.add('box', west ? 0x534940 : 0x73513c, post.x, grade(post.x) + 9, post.y, 2.2, 18, 2.2, yaw);
    }
    if (!west) structureBeam(fixtures, ...posts, 2.3, 2.8, 0x846247, 17.5, grade);
    lantern(fixtures, posts[0].x, grade(posts[0].x) + 13, posts[0].y);
  }
  const { x, y: z } = mine.chamber;
  const ore = west ? 0xcf9060 : 0x9cccd2;
  const wallX = west ? mine.room.minX + 6 : mine.room.maxX - 6;
  for (const [i, dz] of [-16, -11, -6, 15, 19].entries()) {
    fixtures.add('stone', ore, wallX, grade(wallX) + 2 + i % 3, z + dz, 5, 5 + i % 3, 4, i * 0.83);
  }
  const workZ = z + (west ? 17 : -22);
  const workY = grade(x);
  fixtures.add('box', 0x49352c, x, workY + 1.1, workZ, west ? 19 : 27, 2.2, 11);
  fixtures.add('box', 0x9b734e, x, workY + 4.2, workZ, 12, 5, 8);
  if (!west) {
    fixtures.add('box', 0x594942, x, workY + 7.5, workZ, 13, 5, 9);
    for (const dx of [-4.5, 4.5]) {
      for (const dz of [-4.6, 4.6]) {
        fixtures.add('wheel', 0x393733, x + dx, workY + 3, workZ + dz, 3.6, 1.25, 3.6, 0, 0, Math.PI / 2);
      }
    }
  }
  lantern(fixtures, wallX, grade(wallX) + 14, z + 5);
}

function buildFrostCaveFixtures(batch, cave) {
  const { room, path } = cave;
  const crystals = [
    [room.maxX - 8, room.minY + 11, 12, 21, 0.18], [room.maxX - 15, room.minY + 14, 8, 16, -0.31],
    [room.maxX - 10, room.minY + 25, 8, 13, 0.22], [room.minX + 12, room.maxY - 7, 10, 15, -0.32],
    [path[2].x - 8, path[2].y - 8, 7, 12, 0.35],
  ];
  for (const [x, z, width, height, tilt] of crystals) {
    const floor = mineFloorAt(cave, x);
    batch.add('ridge', 0x82b8ca, x, floor + height * 0.3, z, width, height, width * 0.79, tilt * 4, tilt);
    batch.add('ridge', 0xbce2e9, x - 1, floor + height * 0.54, z - 1.6,
      width * 0.56, height * 0.58, width * 0.53, tilt * 4, tilt);
  }
  for (const point of [path[1], path[4]]) {
    const z = point.y + 10;
    lantern(batch, point.x + 3, mineFloorAt(cave, point.x) + 11, z);
  }
}

function buildCave(root, batch, cave, cover, mineSite) {
  const roofLayer = new THREE.Group(), sectionLayer = new THREE.Group();
  sectionLayer.visible = false;
  root.add(roofLayer, sectionLayer);
  buildCaveShell(root, roofLayer, sectionLayer, cave);
  const fixtures = newBatch();
  const west = cave.entrance.facing > 0;
  let outside;
  let exteriorHeight;
  if (mineSite) {
    buildMineEntrance(batch, cave);
    if (west) buildMineCliff(roofLayer, cave);
    buildMineFixtures(fixtures, cave);
    const { entrance, loadingBounds } = cave;
    outside = {
      minX: Math.min(mineSite.x, entrance.x, loadingBounds.minX) - (west ? 40 : 15),
      maxX: Math.max(mineSite.x, entrance.x, loadingBounds.maxX) + 15,
      minY: loadingBounds.minY - (west ? 18 : 7), maxY: loadingBounds.maxY + (west ? 18 : 7),
    };
    exteriorHeight = cave.entranceHeight + (west ? 33 : 8);
  } else {
    const { x, y } = cave.entrance;
    const portal = newBatch();
    buildFrostCaveEntrance(portal, cave);
    portal.mount(roofLayer);
    buildFrostCaveFixtures(fixtures, cave);
    outside = { minX: x - 35, maxX: x + 38, minY: y - 58, maxY: y + 54 };
    exteriorHeight = cave.entranceHeight + 17;
    label(roofLayer, cave.name, x - 8, cave.base + exteriorHeight + 14, y, 0.95);
  }
  fixtures.mount(root);
  const { x, y } = cave.chamber;
  const caption = label(root, mineSite ? cave.name + '矿室' : '冰晶内洞', x, mineFloorAt(cave, x) + 19, y, 0.85);
  caption.visible = false;
  return {
    exteriorHeight,
    followHeight: Math.max(...[cave.portal.a, ...cave.path].map(({ x, y }) => sceneryElevation(x, y))) + 39,
    views: [outside, cave.bounds, cave.room],
    show(level, chase = false) {
      cover.visible = roofLayer.visible = level === 0 || chase;
      sectionLayer.visible = caption.visible = level !== 0 && !chase;
    },
  };
}

function buildSite(batch, site, camp) {
  const { x, y: z, kind, radius } = site;
  if (kind === 'graveyard') return buildCamp(batch, site, camp);

  const y = groundAt(x, z);
  const post = structureSite(site, radius + 11);
  batch.add('pillar', 0x7b8589, x, y + 0.4, z, 35, 2, 35);
  batch.add('box', 0x73675b, post.x, post.elevation + 12, post.z, 44, 24, 31, post.angle);
  roof(batch, 0x56676d, post.x, post.elevation + 24, post.z, 49, 36, 16, post.angle, 'hip');
  for (const edge of [-1, 1]) {
    const px = post.x + edge * Math.cos(post.angle) * 28;
    const pz = post.z - edge * Math.sin(post.angle) * 28;
    const y = groundAt(px, pz);
    batch.add('box', 0x95754c, px, y + 4, pz, 12, 8, 13, post.angle);
    batch.add('box', 0x514c48, px, y + 8, pz, 12.5, 1.5, 13.5, post.angle);
  }
}

function buildBoardwalk(batch) {
  for (let i = 1; i < ledgeBoardwalk.length; i++) {
    const a = ledgeBoardwalk[i - 1], b = ledgeBoardwalk[i];
    const dx = b.x - a.x, dz = b.y - a.y;
    const length = Math.hypot(dx, dz), count = Math.ceil(length / 5.3);
    const at = (fraction, edge = 0) => ({
      x: lerp(a.x, b.x, fraction) - edge * dz / length,
      y: lerp(a.y, b.y, fraction) + edge * dx / length,
    });
    for (let plank = 0; plank < count; plank++) {
      structureBeam(batch, at(plank / count), at((plank + 0.97) / count), 2.8, 27,
        plank % 3 ? 0x85735e : 0x725d4a, -0.9);
    }
    const next = ledgeBoardwalk[i + 1];
    if (next) {
      const yaw = Math.atan2(next.x - a.x, next.y - a.y);
      batch.add('box', 0x796651, b.x, groundAt(b.x, b.y) + 1.6, b.y, 27, 1.1, 4.3, yaw);
    }
    for (let post = 0; post < count; post += 3) {
      const edge = at(post / count, 13.7);
      const y = groundAt(edge.x, edge.y);
      batch.add('box', 0x5b5044, edge.x, y + 4, edge.y, 2.7, 15, 2.7);
      structureBeam(batch, edge, at(Math.min(1, (post + 3) / count), 13.7), 2.0, 2.4, 0x75624c, 8.1);
    }
  }
}

function buildPineGorge(batch) {
  for (let i = 1; i < pineGorgeRoad.length; i++) {
    const a = pineGorgeRoad[i - 1], b = pineGorgeRoad[i];
    const dx = b.x - a.x, dz = b.y - a.y;
    const length = Math.hypot(dx, dz);
    const yaw = -Math.atan2(dz, dx);
    for (const side of [-1, 1]) {
      for (let segment = 0; segment < 4; segment++) {
        const t = (segment + 0.5) / 4;
        const x = lerp(a.x, b.x, t) + side * 28 * dz / length;
        const z = lerp(a.y, b.y, t) - side * 28 * dx / length;
        const y = groundAt(x, z);
        const block = length / 4 - 0.5;
        batch.add('quoin', 0x607381, x, y - 2.8, z, block, 14.6, 7.5, yaw);
        batch.add('quoin', snow, x, y + 4.7, z, block + 0.2, 1.6, 8, yaw);
        if (segment === 1) lantern(batch, x, y + 9, z);
      }
    }
  }
}

function buildPass(root, batch, pass) {
  const { x, y: z } = pass;
  label(root, pass.name, x, groundAt(x, z) + 39, z, 0.9);
  if (pass.id === 'pine-gorge') {
    buildPineGorge(batch);
    return;
  }
  for (const side of [-1, 1]) {
    const px = x + side * 23;
    const y = groundAt(px, z);
    if (pass.id === 'west-ridge') {
      batch.add('stone', 0x73818a, px, y + 3, z, 20, 11, 15);
      batch.add('stone', 0x889ba5, px + 2, y + 9, z - 1, 13, 9, 11, side * 0.25);
      batch.add('stone', snow, px + 1, y + 14, z - 1, 9, 6, 8, side * -0.12);
    }
    batch.add('box', 0x6e5d4a, px, y + 10, z, 3, 20, 3, 0, side * 0.1);
    batch.add('box', 0xd4b479, px, y + 20, z, 5, 6, 5);
  }
}

function terrainRing(root, node) {
  const divisions = 48;
  const vertices = [], faces = [];
  const outerRadius = node.radius;
  for (let i = 0; i <= divisions; i++) {
    const angle = i * Math.PI * 2 / divisions;
    for (const radius of [outerRadius - 2.7, outerRadius]) {
      const x = node.x + Math.cos(angle) * radius, z = node.y + Math.sin(angle) * radius;
      vertices.push(x, elevationAt(x, z, node) + 1.1, z);
    }
    if (i < divisions) {
      const index = i * 2;
      faces.push(index, index + 2, index + 1, index + 1, index + 2, index + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setIndex(faces);
  const progressGeometry = geometry.clone();
  const base = mesh(root, geometry,
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0.62, depthWrite: false }), 0, 0, 0);
  const progress = mesh(root, progressGeometry,
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), 0, 0.65, 0);
  return { base, progress, divisions };
}

function signTexture(title) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 104;
  const context = canvas.getContext('2d');
  context.scale(2, 2);
  context.font = '700 31px "Microsoft YaHei", sans-serif';
  const width = Math.min(248, context.measureText(title).width + 26);
  const left = (256 - width) / 2;
  context.fillStyle = '#182932e8';
  context.fillRect(left, 5, width, 40);
  context.strokeStyle = '#b3cdd0a8';
  context.strokeRect(left + 0.5, 5.5, width - 1, 39);
  context.fillStyle = '#f3f9fc';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(title, 128, 26);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function label(root, title, x, y, z, scale = 1) {
  const texture = signTexture(title);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthWrite: false }));
  sprite.position.set(x, y, z);
  sprite.scale.set(138 * scale, 28 * scale, 1);
  const worldPosition = new THREE.Vector3();
  sprite.onBeforeRender = (_renderer, _scene, camera) => {
    const distance = camera.position.distanceTo(worldPosition.setFromMatrixPosition(sprite.matrixWorld));
    const size = scale * clamp(distance / 1250, 0.25, frostpassScale) / frostpassScale;
    sprite.scale.set(138 * size, 28 * size, 1);
    sprite.updateMatrixWorld();
  };
  root.add(sprite);
  return sprite;
}

function bannerModel(root, texture, x, base, z, mast, width, height, tint = 0xa2a8a7) {
  const anchor = new THREE.Group();
  root.add(anchor);
  anchor.position.set(x, base, z);
  anchor.rotation.y = -0.28;
  const wood = new THREE.MeshLambertMaterial({ color: 0x544c40 });
  const pole = mesh(anchor, new THREE.CylinderGeometry(1.2, 1.65, mast, 7), wood, 0, mast / 2, 0);
  pole.castShadow = true;
  const beam = new THREE.CylinderGeometry(0.73, 0.73, width + 5, 6).rotateZ(Math.PI / 2);
  mesh(anchor, beam, wood, 0, mast - 3.3, 1.2);
  const cloth = new THREE.PlaneGeometry(width, height, 7, 8);
  const fabric = mesh(anchor, cloth, new THREE.MeshLambertMaterial({
    map: texture, color: tint, alphaTest: 0.44, side: THREE.DoubleSide,
  }), 0, mast - 3.6 - height / 2, 1.5);
  const points = cloth.attributes.position;
  return {
    fabric,
    sway(now) {
      for (let i = 0; i < points.count; i++) {
        const drape = 0.5 - points.getY(i) / height;
        const ripple = Math.sin(now / 350 + points.getX(i) * 0.18 + drape * 2.1);
        points.setZ(i, drape * (1.2 + ripple * width * 0.13));
      }
      points.needsUpdate = true;
    },
  };
}

function objectiveMarker(root, site, texture) {
  const anchor = groupAt(root, site.x, site.y);
  anchor.position.y = elevationAt(site.x, site.y, site);
  const mast = site.floor ? 24 : 41;
  const size = site.floor ? 12 : 23;
  const plinth = newBatch();
  let foot = -1.8;
  if (!site.floor) {
    for (const [dx, dz] of [[-10, 0], [10, 0], [0, -9], [0, 9]]) {
      foot = Math.min(foot, groundAt(site.x + dx, site.y + dz) - anchor.position.y - 0.8);
    }
  }
  plinth.add('battered', 0x626e72, 0, (foot + 1.7) / 2, 0, size, 1.7 - foot, size * 0.91);
  plinth.add('octagon', 0x9caeb2, 0, 1.9, 0, size * 0.86, 1.65, size * 0.80);
  plinth.add('quoin', 0xd0dce0, -size * 0.15, 2.6, size * 0.10, size * 0.49, 0.6, size * 0.26, -0.39);
  plinth.add('octagon', 0x59676b, 0, 3.6, 0, size * 0.31, 2.0, size * 0.30);
  plinth.mount(anchor, false);
  const flag = bannerModel(anchor, texture, 0, 3.9, 0, mast, site.floor ? 16 : 23, site.floor ? 15 : 27);
  const gem = mesh(anchor, new THREE.OctahedronGeometry(2.6), new THREE.MeshBasicMaterial(), 0, mast + 5.6, 0);
  const { base, progress, divisions } = terrainRing(root, site);
  const caption = site.floor ? null : label(root, site.name, site.x, anchor.position.y + mast + 16, site.y);
  return {
    update(node, now) {
      const tint = sideColor[node.owner] || sideColor.neutral;
      const active = node.kind !== 'armory' || node.open;
      anchor.visible = base.visible = !node.destroyed;
      if (caption) caption.visible = !node.destroyed;
      const shown = sideColor[node.capturing || node.burningBy] || tint;
      flag.fabric.material.color.setHex(shown);
      gem.material.color.setHex(!active ? 0x787b7c : node.kind === 'armory' ? 0xf2bb65 : shown);
      base.material.color.setHex(tint);
      base.material.opacity = node.contested ? 0.45 + Math.sin(now / 140) * 0.15 : active ? 0.66 : 0.30;
      const progressCount = !node.destroyed && node.capturing ? Math.ceil(node.progress * divisions) * 6 : 0;
      progress.visible = progressCount > 0;
      progress.geometry.setDrawRange(0, progressCount);
      progress.material.color.setHex(shown);
      if (anchor.visible) flag.sway(now);
    },
  };
}

function wagonModel(root) {
  const anchor = new THREE.Group();
  anchor.scale.setScalar(frostpassExpansion);
  root.add(anchor);
  const batch = newBatch();
  batch.add('box', 0x715441, 0, 6, 0, 16, 5, 24);
  batch.add('box', 0x86694f, 0, 11, -3, 13, 9, 14);
  batch.add('box', 0xb89a6a, 0, 15, -3, 14, 2.1, 15);
  batch.add('box', 0x665046, 0, 5, 16, 5, 2, 15);
  for (const x of [-9, 9]) {
    for (const z of [-8, 8]) {
      batch.add('wheel', 0x433834, x, 4.6, z, 8.6, 2.4, 8.6, 0, Math.PI / 2);
    }
  }
  batch.mount(anchor);
  const lamp = mesh(anchor, new THREE.OctahedronGeometry(4), new THREE.MeshBasicMaterial(), 0, 23, 0);
  let current = null;
  return {
    update(wagon) {
      anchor.visible = Boolean(wagon);
      if (!wagon) { current = null; return; }
      if (current === wagon) {
        const dx = wagon.x - anchor.position.x, dz = wagon.y - anchor.position.z;
        if (dx * dx + dz * dz > 0.0001) anchor.rotation.y = Math.atan2(dx, dz);
      } else {
        anchor.rotation.y = forts[wagon.side].direction * -Math.PI / 2;
      }
      current = wagon;
      anchor.position.set(wagon.x, worldElevationAt(wagon.x, wagon.y), wagon.y);
      lamp.material.color.setHex(wagon.interceptProgress > 0 ? 0xffce63 : sideColor[wagon.side]);
    },
  };
}

function salvageModels(root) {
  const boxGeometry = new THREE.BoxGeometry();
  const gemGeometry = new THREE.OctahedronGeometry(1, 0);
  const boxMaterial = new THREE.MeshLambertMaterial({ color: 0xdba16b });
  const gemMaterial = new THREE.MeshBasicMaterial();
  const stamp = new THREE.Object3D();
  const tint = new THREE.Color();
  let capacity = 0, boxes, gems;

  function resize(size) {
    for (const previous of [boxes, gems]) {
      if (!previous) continue;
      previous.removeFromParent();
      previous.dispose();
    }
    capacity = size;
    boxes = new THREE.InstancedMesh(boxGeometry, boxMaterial, size);
    gems = new THREE.InstancedMesh(gemGeometry, gemMaterial, size);
    for (const instance of [boxes, gems]) {
      instance.count = 0;
      instance.frustumCulled = false;
      root.add(instance);
    }
  }
  resize(32);

  return {
    update(salvage, time, now) {
      if (salvage.length > capacity) resize(Math.max(salvage.length, capacity * 2));
      boxes.count = gems.count = salvage.length;
      for (const [i, piece] of salvage.entries()) {
        const unit = piece.carrier;
        const height = worldElevationAt(piece.x, piece.y, unit || piece);
        const lift = unit ? unitModelHeight(unit, time) + 6 : 0;
        const scale = unit ? 1 : frostpassExpansion;
        const size = Math.min(1.5, 0.9 + piece.amount * 0.095);
        stamp.position.set(piece.x, height + lift + 3 * scale, piece.y);
        stamp.rotation.set(0, (now / 1450 + i * 0.77) % (Math.PI * 2), 0);
        stamp.scale.set(7.5, 5.1, 6.3).multiplyScalar(size * scale);
        stamp.updateMatrix();
        boxes.setMatrixAt(i, stamp.matrix);
        stamp.position.y += (6 + size) * scale;
        stamp.scale.setScalar(2.4 * size * scale);
        stamp.updateMatrix();
        gems.setMatrixAt(i, stamp.matrix);
        gems.setColorAt(i, tint.setHex(sideColor[piece.side]));
      }
      boxes.instanceMatrix.needsUpdate = gems.instanceMatrix.needsUpdate = true;
      if (gems.instanceColor) gems.instanceColor.needsUpdate = true;
    },
  };
}

function reconModel(root, side) {
  const plane = new THREE.Group();
  plane.scale.setScalar(frostpassExpansion);
  root.add(plane);
  const skin = new THREE.BufferGeometry();
  const vertices = [
    0, 4, 29, -27, 0, -4, -9, 2, -19, 0, -1, -25,
    9, 2, -19, 27, 0, -4, 0, 7.5, 1,
  ];
  skin.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  skin.setIndex([0, 6, 1, 1, 6, 2, 2, 6, 3, 3, 6, 4, 4, 6, 5, 5, 6, 0]);
  skin.computeVertexNormals();
  const membrane = mesh(plane, skin,
    new THREE.MeshLambertMaterial({ color: 0xf3e0b1, side: THREE.DoubleSide }), 0, 0, 0);
  membrane.receiveShadow = false;

  const frame = newBatch();
  frame.add('box', 0x63483c, 0, 2, 0, 2, 1.8, 55, 0, 0, -0.092);
  frame.add('box', sideColor[side], 0, 2.1, -6, 48, 1.3, 2.8);
  frame.add('box', sideColor[side], 0, 1.3, -30, 5.5, 1.1, 14);
  frame.add('box', sideColor[side], 0, -1.5, -39, 3.5, 1.1, 11, 0, 0, 0.34);
  frame.add('box', 0x997d61, 0, -5.4, -5, 7, 7, 10);
  frame.mount(plane, false);
  const shadow = mesh(root, new THREE.CircleGeometry(0.5, 16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x2e4d60, transparent: true, opacity: 0.18, depthWrite: false }), 0, 0, 0);
  shadow.scale.set(46, 1, 37).multiplyScalar(frostpassExpansion);

  return {
    update(flight, now) {
      plane.visible = shadow.visible = Boolean(flight);
      if (!flight) return;
      const terrain = worldElevationAt(flight.x, flight.y);
      const axis = Math.PI / 2 - flight.heading;
      const beat = Math.sin(now / 350);
      const altitude = Math.max(terrain + 45 * frostpassExpansion, flight.altitude) + beat * 1.4 * frostpassExpansion;
      plane.position.set(flight.x, altitude, flight.y);
      plane.rotation.set(0.1 * beat, axis, 0.18 * Math.sin(now / 490), 'YXZ');
      shadow.position.set(flight.x, terrain + 1.65 * frostpassExpansion, flight.y);
      shadow.rotation.y = axis;
    },
  };
}

function readinessLamps(root, fort) {
  const baseX = fort.gate.x + fort.direction * 11, baseZ = fort.gate.y + fort.gate.width / 2 + 8;
  const geometry = new THREE.OctahedronGeometry(3.1);
  const lamps = [0, 8, 16].map(offset => mesh(root, geometry, new THREE.MeshBasicMaterial(),
    baseX, groundAt(baseX, baseZ) + 10 + offset, baseZ));
  return {
    update(value) {
      for (const [index, lamp] of lamps.entries()) lamp.material.color.setHex(value > index ? 0xffbf58 : 0x3c4247);
    },
  };
}

function observeBuildings(view, buildings) {
  const caveLevels = new Map([...buildings.values()].filter(({ layout }) => layout.portal)
    .map(building => [building.layout.floor, building]));
  const controls = document.createElement('div');
  controls.className = 'frost-build-view';
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', '建筑剖面');
  controls.hidden = true;
  controls.innerHTML = '<div class="frost-build-tabs"><span></span><button type="button" data-level="0">外观</button>' +
    '<button type="button" data-level="1">一楼</button><button type="button" data-level="2">二楼</button></div><small></small>';
  view.container.appendChild(controls);
  const buttons = [...controls.querySelectorAll('button')];
  const caption = controls.querySelector('span');
  const dimensions = controls.querySelector('small');
  let selected = null, level = 0, automatic = false, chase = false, caveFollowOffset = null;

  function show(building, next, enclosed = false) {
    if (selected === building && level === next && chase === enclosed) return;
    if (selected && selected !== building) selected.model.show?.(0);
    selected = building;
    level = next;
    chase = enclosed;
    controls.hidden = !selected || chase;
    if (!selected) return;
    selected.model.show?.(level, chase);
    const { layout, model } = selected;
    caption.textContent = layout.name;
    const cave = Boolean(layout.portal);
    const frozen = layout === frostCave;
    buttons[1].textContent = frozen ? '通道' : cave ? '坑道' : layout.stair ? '一楼' : '大厅';
    buttons[2].textContent = frozen ? '内洞' : cave ? '矿室' : '二楼';
    buttons[1].hidden = !cave && !layout.stair && !layout.hall;
    buttons[2].hidden = !cave && !layout.stair;
    for (const button of buttons) button.setAttribute('aria-pressed', String(Number(button.dataset.level) === level));
    dimensions.hidden = level !== 0;
    if (dimensions.hidden) return;
    const size = value => Math.round(value * frostpassScale);
    const { minX, maxX, minY, maxY } = layout.bounds;
    const height = layout.stair ? layout.crownElevation - layout.base : model.exteriorHeight;
    dimensions.textContent = (cave ? `${frozen ? '洞口' : '矿口'}宽 ${size(layout.entranceWidth)} · 高 ${size(layout.entranceHeight)}`
      : `占地 ${size(maxX - minX)} × ${size(maxY - minY)} · 高 ${size(height)}`) + ' 世界单位';
  }

  function focus(building, next) {
    automatic = false;
    show(building, next);
    const { bounds, hall, hallHeight, base, rise, upperWalls, side, direction, x, y } = building.layout;
    if (building.layout.portal) {
      const { entrance, chamber } = building.layout;
      const rect = building.model.views[next];
      const lower = next ? mineFloorAt(building.layout, chamber.x) : base;
      view.focusBounds(roomBounds(rect, lower, next === 0 ? building.model.exteriorHeight : 35, 8)
        .map(point => point.multiplyScalar(frostpassScale)),
      next ? [0, 500, 100] : [entrance.facing * 305, 190, 180]);
      return;
    }
    const elevation = next === 2 ? base + rise : base;
    const rect = (next ? hall : building.model.exteriorBounds) ?? bounds;
    const size = next ? hallHeight ?? (next === 2 ? upperWalls[0].height : rise) : building.model.exteriorHeight;
    const towardValley = Math.sign(valleyCenterAt(y) - x) || 1;
    const exteriorOffset = building.model.exteriorOffset ?? (direction ? [direction * 310, 232, side === 'p' ? 218 : -218]
      : side === 'p' ? [towardValley * 255, 212, -235] : [towardValley * 302, 230, 171]);
    view.focusBounds(roomBounds(rect, elevation, size, next ? 0 : 18).map(point => point.multiplyScalar(frostpassScale)),
      next ? undefined : exteriorOffset);
  }

  function clearCutaway() {
    automatic = false;
    caveFollowOffset = null;
    show(null, 0);
  }

  function followCave(unit, cave) {
    if (view.isChaseView || caveFollowOffset) return;
    caveFollowOffset = view.camera.position.clone().sub(view.controls.target);
    view.battleCamera.setView(() => {
      const y = worldElevationAt(unit.x, unit.y, unit);
      view.controls.target.set(unit.x, y + 14, unit.y);
      view.camera.position.set(unit.x, cave.model.followHeight * frostpassScale, unit.y + 36);
    });
  }

  function leaveCave() {
    if (!caveFollowOffset) return;
    view.battleCamera.setView(() => view.camera.position.copy(view.controls.target).add(caveFollowOffset));
    caveFollowOffset = null;
  }

  controls.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (selected && button) focus(selected, Number(button.dataset.level));
  });

  return {
    focusBuilding(id, viewType) {
      const building = buildings.get(id);
      if (!building) return false;
      const { layout } = building;
      const interior = layout.stair || layout.portal ? 2 : layout.hall ? 1 : 0;
      focus(building, viewType === 'exterior' ? 0 : interior);
      return true;
    },
    clearCutaway,
    track(sim) {
      if (view.battleCamera.isAutoFollowView) return;
      const unit = view.followedUnitId === null ? null : sim.unitById(view.followedUnitId);
      if (!unit) {
        if (automatic) clearCutaway();
        return;
      }
      automatic = true;
      const location = { x: unit.x / frostpassScale, y: unit.y / frostpassScale };
      const cave = caveLevels.get(unit.ramp || unit.floor);
      if (cave) {
        if (view.isChaseView) leaveCave();
        else followCave(unit, cave);
        show(cave, contains(cave.layout.room, location) ? 2 : 1, Boolean(view.isChaseView));
        return;
      }
      leaveCave();
      if (view.isChaseView) {
        const tower = buildings.get(sim.trainingTowerId);
        if (tower) {
          const { id, bounds, bevel } = tower.layout;
          if (unit.floor === id || unit.ramp === id || containsBeveled(bounds, bevel, location)) {
            show(tower, unit.floor === id && !unit.ramp ? 2 : 1, true);
            return;
          }
        }
        show(null, 0);
        return;
      }
      if (unit.floor || unit.ramp) {
        show(buildings.get(unit.ramp || unit.floor) || null, unit.floor ? 2 : 1);
        return;
      }
      for (const building of buildings.values()) {
        const { layout } = building;
        if (layout.portal || !building.model.show) continue;
        if (containsBeveled(layout.hall || layout.bounds, layout.bevel ?? 0, location)
            || (layout.gallery && contains(layout.gallery, location))) {
          show(building, 1);
          return;
        }
      }
      show(null, 0);
    },
    visible(entity) {
      const cave = caveLevels.get(entity.floor);
      if (cave) return cave === selected && level > 0;
      if (level && selected?.layout.portal) {
        return !contains(selected.layout.cover, {
          x: entity.x / frostpassScale, y: (entity.worldY ?? entity.y) / frostpassScale,
        }) || entity.ramp === selected.layout.floor;
      }
      if (!level || !selected?.layout.stair) return true;
      const { id, bounds, bevel } = selected.layout;
      if (entity.ramp === id) return true;
      const location = { x: entity.x / frostpassScale, y: (entity.worldY ?? entity.y) / frostpassScale };
      if (entity.floor === id || containsBeveled(bounds, bevel, location)) {
        return level === 2 ? entity.floor === id : entity.floor !== id;
      }
      return true;
    },
    unmount() { controls.remove(); },
  };
}

export function mountFrostpassScene(view, root) {
  root.add(new THREE.HemisphereLight(0xc2e5ff, 0x738ba1, 0.53));
  const landscape = new THREE.Group();
  landscape.scale.setScalar(frostpassScale);
  root.add(landscape);
  const caveCovers = buildGround(landscape);
  buildOutcrops(landscape);
  const batch = newBatch();
  const camps = new Map(objectives.filter(site => site.kind === 'graveyard' && site.id !== 'shale-camp')
    .map(site => [site.id, structureSite(site, site.radius + 24)]));
  buildAlpineScenery(batch, [...camps.values()]);
  buildFortWindbreaks(batch);
  buildNorthTerrace(batch, forts.p);
  buildNorthBridge(batch);
  buildSouthRamp(batch);
  buildSnowlineBridge(landscape, batch);
  buildHamlets(landscape, batch);
  buildRimeFalls(landscape, batch);
  const { x: bridgeX, y: bridgeY } = northBridge;
  label(landscape, northBridge.name, bridgeX, bridgeDeckAt(bridgeX, bridgeY) + 28, bridgeY, 1.06);
  buildBoardwalk(batch);
  for (const pass of passes) buildPass(landscape, batch, pass);
  buildLandmarks(landscape, batch);
  const sides = ['p', 'e'];
  const gates = {}, lamps = {}, recon = {}, posts = {}, captainMarkers = {};
  const buildings = new Map();
  buildings.set(ridgeRedoubt.id, { layout: ridgeRedoubt, model: buildRidgeRedoubt(landscape, batch) });
  buildings.set(frostCave.id, {
    layout: frostCave, model: buildCave(landscape, batch, frostCave, caveCovers[frostCave.id]),
  });
  for (const [layout, build, exteriorOffset] of [
    [ridgeLodge, buildRidgeLodge, [-310, 223, 170]],
    [stoneWorkshop, buildStoneWorkshop, [310, 215, 175]],
  ]) {
    build(batch, layout);
    const exteriorHeight = layout.height + layout.roofRise + 0.7;
    buildings.set(layout.id, { layout, model: { exteriorHeight, exteriorOffset } });
    label(landscape, layout.name, layout.x, layout.base + exteriorHeight + 12, layout.y, 0.87);
  }
  const wagons = new Map(), markers = new Map(), towers = new Map();
  const cargo = salvageModels(root);
  const cloth = bannerTexture();
  for (const side of sides) {
    const fort = forts[side];
    const model = buildFort(batch, landscape, fort);
    gates[side] = model.gate;
    buildings.set(fort.id, { layout: fort, model });
    lamps[side] = readinessLamps(landscape, fort);
    recon[side] = reconModel(root, side);
    posts[side] = fort.guardPosts.map(post => guardPostMarker(landscape, post, side));
    captainMarkers[side] = buildCaptainPost(landscape, batch, captainPosts[side]);
    buildSupplyDepot(batch, fort);
    const height = groundAt(fort.x, fort.y);
    label(landscape, fort.name, fort.x, height + model.exteriorHeight + 19, fort.y, 1.30);
  }
  const fireAssets = towerFireAssets();
  for (const site of objectives) {
    if (site.kind === 'tower') {
      const tower = towerBuildings[site.id];
      const model = buildTower(landscape, tower, cloth, fireAssets);
      towers.set(site.id, model);
      buildings.set(site.id, { layout: tower, model });
    } else {
      markers.set(site.id, objectiveMarker(landscape, site, cloth));
      if (site.kind === 'mine') {
        const layout = mineInteriors[site.id];
        buildings.set(site.id, { layout, model: buildCave(landscape, batch, layout, caveCovers[site.id], site) });
        wagons.set(site.id, wagonModel(root));
      } else {
        buildSite(batch, site, camps.get(site.id));
      }
    }
  }
  batch.mount(landscape);
  const { bounds, center } = viewBounds(buildings);
  for (const point of bounds) point.multiplyScalar(frostpassScale);
  center.multiplyScalar(frostpassScale);
  const observer = observeBuildings(view, buildings);
  const areas = new Map([
    [snowfield.id, { bounds: plainViewBounds(), offset: [26, 1650, 348] }],
    ['north-stronghold', { bounds: northViewBounds(buildings), offset: [77, 1470, 420] }],
    [blueLake.id, { bounds: mainIceViewBounds(), offset: [130, 1480, 415] }],
    [shaleHamlet.id, { bounds: southFortViewBounds(buildings), offset: [38, 1510, 310] }],
    [cirqueHamlet.id, { bounds: cirqueViewBounds(), offset: [160, 1080, -540] }],
    [lowerBasin.id, { bounds: lowerBasinViewBounds(buildings), offset: [48, 1470, 470] }],
  ]);
  for (const { bounds: points } of areas.values()) {
    for (const point of points) point.multiplyScalar(frostpassScale);
  }

  function update(sim, now) {
    observer.track(sim);
    for (const node of sim.nodes) {
      markers.get(node.id)?.update(node, now);
      towers.get(node.id)?.update(node, sim.t, now);
    }
    for (const side of sides) {
      gates[side].visible = !sim.fortGates[side];
      lamps[side].update(sim.readiness[side]);
      const flight = sim.reconFlights?.find(flight => flight.side === side);
      recon[side].update(flight, now);
      captainMarkers[side].visible = !sim.captains[side].dead;
      for (const [index, post] of posts[side].entries()) {
        post.visible = Boolean(sim.guards?.[side]?.[index] && !sim.guards[side][index].dead);
      }
    }
    for (const [id, wagon] of wagons) wagon.update(sim.wagons.find(active => active.mineId === id));

    cargo.update((sim.salvage || []).filter(observer.visible), sim.t, now);
  }

  return {
    bounds,
    overviewBounds: bounds,
    overviewCenter: center,
    overviewScale: frostpassExpansion,
    focusScale: frostpassScale,
    focusArea(id) {
      const area = areas.get(id);
      if (!area) return false;
      observer.clearCutaway();
      view.focusBounds(area.bounds, area.offset);
      return true;
    },
    focusBuilding: observer.focusBuilding,
    visible: observer.visible,
    clearCutaway: observer.clearCutaway,
    update,
    reset(sim) { update(sim, 0); },
    unmount() {
      observer.unmount();
      root.traverse(object => {
        if (object.isInstancedMesh) object.dispose();
      });
    },
  };
}
