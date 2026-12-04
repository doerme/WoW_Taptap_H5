import * as THREE from '../lib/three/three.module.min.js';
import { LANDMARKS, buildSpawnShelter } from './landmarks.js';

function roadDistance(x, z, limit) {
  let nearest = limit;
  for (const [x1, y1, x2, y2] of ROADS) {
    if (x < Math.min(x1, x2) - limit || x > Math.max(x1, x2) + limit
        || z < Math.min(y1, y2) - limit || z > Math.max(y1, y2) + limit) continue;
    nearest = Math.min(nearest, segDistTo(x, z, x1, y1, x2, y2));
  }
  return nearest;
}

function buildBasinScenery(map, buildingBounds) {
  let seed = 46219;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const transform = new THREE.Object3D();
  const trunks = [], crowns = [], stones = [], reeds = [];
  const graveyards = Object.values(ARATHI_GRAVEYARDS);
  const color = new THREE.Color();
  const material = new THREE.MeshLambertMaterial();
  function place(batch, tint, x, height, z, sx, sy, sz, rotation, tilt = 0) {
    transform.position.set(x, height, z);
    transform.scale.set(sx, sy, sz);
    transform.rotation.set(tilt, rotation, tilt * 0.6);
    transform.updateMatrix();
    batch.push({ matrix: transform.matrix.clone(), tint });
  }
  function clear(x, z, distance) {
    return x > 13 && x < map.W - 13 && z > 12 && z < map.H - 12
      && !buildingBounds.some(b => x >= b.min.x && x <= b.max.x && z >= b.min.z && z <= b.max.z)
      && !NODES.some(n => Math.hypot(x - n.x, z - n.y) < n.r + 24)
      && !Object.values(BASES).some(base => Math.hypot(x - base.x, z - base.y) < base.r + 25)
      && !graveyards.some(site => Math.hypot(x - site.x, z - site.y) < distance + (12 + site.spread) / ARATHI_SCALE)
      && roadDistance(x, z, distance) >= distance;
  }

  const groves = [
    [105, 334, 72, 125, 36], [154, 769, 91, 143, 58], [251, 980, 151, 104, 64],
    [451, 134, 105, 77, 43], [899, 132, 169, 90, 57],
    [1428, 626, 70, 118, 37], [1042, 1030, 98, 61, 31], [626, 1020, 90, 64, 24],
  ];
  const greens = [0x364b36, 0x496247, 0x5d754a];
  for (const [cx, cz, rx, rz, count] of groves) {
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2, spread = Math.sqrt(random());
      const x = cx + rx * Math.cos(angle) * spread, z = cz + rz * Math.sin(angle) * spread;
      const size = 23 + random() * 29;
      if (!clear(x, z, 30) || waterK(x, z) < 1.09 || heightAt(x, z) === 'r' || heightAt(x, z) === -1) continue;
      const y = map.groundY(x, z);
      if (Math.abs(map.groundY(x + 9, z + 6) - y) > 12) continue;
      place(trunks, 0x544333, x, y + size * 0.24, z, 2.4, size * 0.60, 2.4, angle);
      for (let layer = 0; layer < greens.length; layer++) {
        const radius = size * (0.39 - layer * 0.075);
        place(crowns, greens[layer], x, y + size * (0.56 + 0.24 * layer), z,
          radius, size * (0.72 - 0.06 * layer), radius, angle + layer * 0.35);
      }
    }
  }

  const rockColors = [0x72796a, 0x8c8573, 0x62665f];
  for (let i = 0; i < 225; i++) {
    const x = 16 + random() * (map.W - 32);
    const z = i % 2 ? 16 + random() * 130 : map.H - 16 - random() * 130;
    if (!clear(x, z, 27)) continue;
    const y = map.groundY(x, z);
    if (y < 14) continue;
    const size = Math.min(5 + random() ** 1.7 * 33, Math.min(z, map.H - z) * 0.86);
    place(stones, rockColors[i % 3], x, y - size * 0.25, z,
      size * 1.7, size * 0.89, size, random() * Math.PI, random() * 0.72);
  }
  for (let i = 0; i < 232; i++) {
    const angle = random() * Math.PI * 2;
    const distance = waterOutline(angle) * (0.982 + random() * 0.076);
    const x = WATER.cx + Math.cos(angle) * WATER.oa * distance;
    const z = WATER.cy + Math.sin(angle) * WATER.ob * distance;
    if (!clear(x, z, 17) || onBridgePad(x, z) || onBridgeAt(x, z)) continue;
    const y = Math.max(WATER_LEVEL, map.groundY(x, z));
    const size = 3 + random() * 9;
    if (i % 4 === 0) {
      place(stones, rockColors[i % 3], x, y - size * 0.35, z, size * 1.35, size * 0.63, size, angle);
      continue;
    }
    for (const offset of [-1, 0, 1]) {
      place(reeds, offset === 0 ? 0x869057 : 0x657b49, x + offset * 2.8, y + size * 0.45, z,
        1.5, size * (1 - Math.abs(offset) * 0.21), 1.5, angle + offset, offset * 0.20);
    }
  }

  const batches = [
    [trunks, new THREE.CylinderGeometry(0.65, 1, 1, 5), true],
    [crowns, new THREE.ConeGeometry(1, 1, 6), true],
    [stones, new THREE.DodecahedronGeometry(1, 0), true],
    [reeds, new THREE.ConeGeometry(1, 1, 3), false],
  ];
  for (const [batch, geometry, shadow] of batches) {
    const mesh = new THREE.InstancedMesh(geometry, material, batch.length);
    for (let i = 0; i < batch.length; i++) {
      mesh.setMatrixAt(i, batch[i].matrix);
      mesh.setColorAt(i, color.setHex(batch[i].tint));
    }
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    map.landscape.add(mesh);
  }
}

const ArathiScene = {
  buildTerrain() {
    const { cols, rows, dx, dy, values } = ELEVATION_GRID;
    const nx = cols + 1, nz = rows + 1;
    const geo = new THREE.PlaneGeometry(this.W, this.H, cols, rows);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const grass = new THREE.Color(0x556c43), meadow = new THREE.Color(0x899762);
    const dry = new THREE.Color(0xa0915d), gravel = new THREE.Color(0x82715f);
    const rock = new THREE.Color(0x68716a), strata = new THREE.Color(0x8c8471);
    const road = new THREE.Color(0xa58c61), silt = new THREE.Color(0x8f9874);
    const waterBed = new THREE.Color(0x314d4b), rockColor = new THREE.Color();
    const color = new THREE.Color();
    const farm = NODES.find(node => node.id === 'farm');

    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const idx = j * nx + i;
        const x = i * dx, z = j * dy;
        const height = values[idx];
        pos.setY(idx, height);
        const slopeX = (values[j * nx + Math.min(cols, i + 1)] - values[j * nx + Math.max(0, i - 1)]) / (2 * dx);
        const slopeZ = (values[Math.min(rows, j + 1) * nx + i] - values[Math.max(0, j - 1) * nx + i]) / (2 * dy);
        const slope = Math.hypot(slopeX, slopeZ);
        const k = waterK(x, z);
        const variation = 0.48 + 0.22 * Math.sin(x * 0.019) * Math.cos(z * 0.023)
          + 0.19 * Math.sin((x + z) * 0.047) * Math.cos((x - z) * 0.041);
        const dryLand = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - farm.x - 65, z - farm.y - 25), 169, 440);
        const layer = heightAt(x, z);
        if (inRiver(x, z)) {
          color.lerpColors(waterBed, silt, THREE.MathUtils.smoothstep(k, 0.86, 1));
        } else {
          color.lerpColors(grass, meadow, variation).lerp(dry, dryLand * 0.61);
          if (layer === -1) color.lerp(gravel, 0.68 + variation * 0.24);
          if (Math.abs(k - 1) < 0.07 || beachAt(x, z)) {
            color.lerp(silt, 0.85 * (1 - THREE.MathUtils.smoothstep(Math.max(0, height), 6, 16)));
          }
          const exposure = THREE.MathUtils.smoothstep(slope, 0.28, 1.34);
          const band = 0.5 + 0.28 * Math.sin(height * 0.25 + x * 0.024 - z * 0.018);
          rockColor.lerpColors(rock, strata, band);
          color.lerp(rockColor, exposure);
          const track = 1 - THREE.MathUtils.smoothstep(roadDistance(x, z, 25), 5, 25);
          color.lerp(road, track * (layer === 'r' ? 0.92 : 0.88 - exposure * 0.48));
        }
        color.multiplyScalar(0.89 + variation * 0.19);
        color.toArray(colors, idx * 3);
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    /* PlaneGeometry 以原点为中心，而战场坐标是 0..W / 0..H，平移对齐 */
    mesh.position.set(this.W / 2, 0, this.H / 2);
    mesh.receiveShadow = true;
    this.landscape.add(mesh);

    this.buildWater();
    this.buildBridges();
  },

  buildWater() {
    // 水色由河床深度决定。地形遮住岛、沙滩和桥头，水面轮廓复用碰撞用的岸线。
    const geometry = new THREE.RingGeometry(0.38, 1, 160, 22);
    geometry.rotateX(-Math.PI / 2);
    const pos = geometry.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const deep = new THREE.Color(0x3c6069), shallow = new THREE.Color(0x749894);
    const color = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i), v = pos.getZ(i);
      const shape = waterOutline(Math.atan2(v, u));
      const x = u * WATER.oa * shape, z = v * WATER.ob * shape;
      pos.setXYZ(i, x, 0, z);
      const depth = WATER_LEVEL - this.groundY(WATER.cx + x, WATER.cy + z);
      color.lerpColors(shallow, deep, THREE.MathUtils.smoothstep(depth, 1, 14));
      const ripple = Math.sin(z * 0.165 + 1.5 * Math.sin(x * 0.029)) * Math.cos(x * 0.041 - z * 0.016);
      color.multiplyScalar(1 + 0.062 * ripple);
      color.toArray(colors, i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.89 });
    this.water = new THREE.Mesh(geometry, material);
    this.water.receiveShadow = true;
    this.water.position.set(WATER.cx, WATER_LEVEL, WATER.cy);
    this.landscape.add(this.water);
  },

  buildBridges() {
    const wood = new THREE.MeshLambertMaterial();
    const woodDark = new THREE.MeshLambertMaterial({ color: 0x503b29 });
    for (const b of BRIDGES) {
      const len = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
      const bridge = new THREE.Group();
      bridge.name = 'timber-bridge';
      bridge.position.set((b.x1 + b.x2) / 2, 0, (b.y1 + b.y2) / 2);
      bridge.rotation.y = -Math.atan2(b.y2 - b.y1, b.x2 - b.x1);
      const count = Math.ceil(len / 8);
      const step = len / count;
      const riseAt = distance => bridgeDeckAt(b, distance / len) - BRIDGE_DECK;
      const deck = new THREE.InstancedMesh(new THREE.BoxGeometry(step - 0.35, BRIDGE_DECK, BRIDGE_HALF * 2), wood, count);
      const plankMatrix = new THREE.Matrix4();
      const plankColor = new THREE.Color();
      const tones = [0x93764d, 0x80643f, 0x886c47, 0x9b7c52];
      for (let i = 0; i < count; i++) {
        const start = riseAt(i * step), end = riseAt((i + 1) * step);
        plankMatrix.makeRotationZ(Math.atan2(end - start, step));
        plankMatrix.setPosition((i + 0.5) * step - len / 2, (BRIDGE_DECK + start + end) / 2, 0);
        deck.setMatrixAt(i, plankMatrix);
        deck.setColorAt(i, plankColor.setHex(tones[i % tones.length]));
      }
      deck.castShadow = deck.receiveShadow = true;
      bridge.add(deck);

      for (const side of [-1, 1]) {
        const z = side * (BRIDGE_HALF - 2);
        const bays = Math.ceil((len - 12) / 28);
        const bayWidth = (len - 12) / bays;
        for (let i = 0; i <= bays; i++) {
          const distance = 6 + bayWidth * i;
          const rise = riseAt(distance);
          const post = new THREE.Mesh(new THREE.BoxGeometry(4, 17, 4), woodDark);
          post.position.set(distance - len / 2, 7 + rise, z);
          post.castShadow = true;
          bridge.add(post);
          if (i === bays) continue;
          const nextRise = riseAt(distance + bayWidth);
          const rail = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(bayWidth, nextRise - rise), 3, 3), woodDark);
          rail.position.set(distance + bayWidth / 2 - len / 2, 12 + (rise + nextRise) / 2, z);
          rail.rotation.z = Math.atan2(nextRise - rise, bayWidth);
          rail.castShadow = true;
          bridge.add(rail);
        }
      }
      this.landscape.add(bridge);
    }
  },

  /* ================= 静态物件 ================= */

  buildMine(node) {
    const mine = new THREE.Group();
    mine.name = 'mine-entrance';
    // 装卸区留在旗圈和物资箱刷新带的外侧。
    const building = ARATHI_BUILDINGS.mine;
    const x = node.x + building.x, z = node.y + building.z;
    mine.position.set(x, this.groundY(x, z), z);
    mine.rotation.y = building.yaw;

    const rock = new THREE.MeshLambertMaterial({ color: 0x746454, flatShading: true });
    const wood = new THREE.MeshLambertMaterial({ color: 0x9c6b3b });
    const iron = new THREE.MeshLambertMaterial({ color: 0x8b8880 });
    const ore = new THREE.MeshLambertMaterial({ color: 0xd0a14d, flatShading: true });
    const lamp = new THREE.MeshBasicMaterial({ color: 0xffc66a });
    const addBox = (material, w, h, d, px, py, pz) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(px, py, pz);
      mine.add(mesh);
      return mesh;
    };

    // 岩体围住洞口，洞口朝坑底，轨道从洞内伸到装卸区。
    const rockShape = new THREE.DodecahedronGeometry(1, 0);
    for (const [px, py, pz, sx, sy, sz, angle] of [
      [-32, 16, -10, 27, 29, 28, 0.4], [33, 16, -11, 28, 30, 27, -0.5],
      [-12, 39, -15, 31, 18, 24, -0.3], [23, 32, -19, 32, 24, 23, 0.8],
      [-48, 5, 16, 13, 9, 15, 0.5], [45, 6, 20, 14, 10, 13, 1.1],
    ]) {
      const mesh = new THREE.Mesh(rockShape, rock);
      mesh.position.set(px, py, pz);
      mesh.scale.set(sx, sy, sz);
      mesh.rotation.y = angle;
      mine.add(mesh);
    }
    const opening = new THREE.Shape();
    const [, width, height, , , , facadeZ] = building.parts[0];
    opening.moveTo(-width / 2, 0);
    opening.lineTo(width / 2, 0);
    opening.lineTo(width / 2, 24);
    opening.lineTo(15, height);
    opening.lineTo(-15, height);
    opening.lineTo(-width / 2, 24);
    opening.closePath();
    const tunnel = new THREE.Mesh(new THREE.ShapeGeometry(opening), new THREE.MeshBasicMaterial({ color: 0x15100b }));
    tunnel.position.z = facadeZ;
    mine.add(tunnel);
    for (const [, w, h, d, px, py, pz, tilt] of building.parts.slice(1)) {
      addBox(wood, w, h, d, px, py, pz).rotation.z = tilt;
    }
    for (const side of [-1, 1]) {
      addBox(iron, 2.5, 1.2, 76, side * 7, 2, 45);
    }
    addBox(wood, 48, 6, 9, 0, 34, 11);
    addBox(lamp, 4, 7, 4, -20, 24, 17);
    for (let d = 12; d <= 80; d += 9) addBox(wood, 24, 1.4, 3, 0, 1, d);

    // 侧板围出矿车车斗，露出矿石，便于从俯视角辨认。
    addBox(wood, 20, 3, 25, 0, 7, 58);
    for (const side of [-1, 1]) {
      addBox(wood, 2, 10, 25, side * 9, 12, 58);
      addBox(wood, 18, 10, 2, 0, 12, 58 + side * 11.5);
    }
    const wheelShape = new THREE.CylinderGeometry(3.5, 3.5, 2.5, 8);
    for (const px of [-9, 9]) {
      for (const pz of [50, 66]) {
        const wheel = new THREE.Mesh(wheelShape, iron);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(px, 5.5, pz);
        mine.add(wheel);
      }
    }
    for (const [px, py, pz, size] of [[-4, 13, 54, 5], [3, 14, 61, 6], [-4, 12, 64, 4], [48, 5, 32, 7], [40, 4, 36, 5]]) {
      const nugget = new THREE.Mesh(rockShape, ore);
      nugget.scale.setScalar(size);
      nugget.position.set(px, py, pz);
      mine.add(nugget);
    }
    mine.traverse(mesh => {
      if (mesh.isMesh && mesh.material.isMeshLambertMaterial) mesh.castShadow = mesh.receiveShadow = true;
    });
    this.landscape.add(mine);
  },

  buildStatics() {
    const landmarks = new THREE.Group();
    const sampleGround = (x, z) => this.groundY(x, z);
    for (const node of NODES) {
      if (node.id === 'mine') this.buildMine(node);
      else LANDMARKS[node.id](landmarks, node, sampleGround);
    }
    for (const side of ['p', 'e']) buildSpawnShelter(landmarks, BASES[side], side, sampleGround);
    const buildingBounds = landmarks.children.map(group => new THREE.Box3().setFromObject(group).expandByScalar(12));
    this.landscape.add(landmarks);
    buildBasinScenery(this, buildingBounds);

    /* 旗帜：每据点一根旗杆，旗面颜色随 owner 变 */
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x2c2618 });
    for (const { id, flag: site } of ArathiMap.nodes) {
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.6, 58, 6), poleMat);
      pole.position.y = 29;
      g.add(pole);
      const flagMat = new THREE.MeshLambertMaterial({ color: 0xd0ba84, side: THREE.DoubleSide });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(20, 12), flagMat);
      flag.position.set(10, 50, 0);
      g.add(flag);
      const x = site.x / ARATHI_SCALE, z = site.y / ARATHI_SCALE;
      g.position.set(x, this.groundY(x, z), z);
      this.landscape.add(g);
      this.flagMeshes.set(id, { group: g, flag, mat: flagMat });
    }

    /* 双方营地：地面圈 + 大旗 */
    for (const side of ['p', 'e']) {
      const b = BASES[side];
      const { x, y, r } = ArathiMap.bases[side];
      const col = side === 'p' ? 0x5b9bd8 : 0xc4553c;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(r * 0.86, r, 48),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.4, side: THREE.DoubleSide })
      );
      this.placeGroundRing(ring, x, y);
      this.mapRoot.add(ring);

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2, 44, 6), poleMat);
      const baseY = this.groundY(b.x, b.y);
      pole.position.set(b.x, baseY + 22, b.y);
      pole.castShadow = true;
      this.landscape.add(pole);
      const flagMat = new THREE.MeshLambertMaterial({ color: col, side: THREE.DoubleSide });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(26, 16), flagMat);
      flag.position.set(b.x + 13, baseY + 38, b.y);
      this.landscape.add(flag);

      const { x: gateX, y: gateZ, yaw, halfWidth, postWidth, height, leafDepth, leafHeight } = ARATHI_START_GATES[side];
      const gate = new THREE.Group();
      gate.position.set(gateX, this.groundY(gateX, gateZ), gateZ);
      gate.rotation.y = yaw;
      const posts = new THREE.BoxGeometry(postWidth, height, postWidth);
      const slats = new THREE.BoxGeometry(2, leafHeight, 2);
      const rail = new THREE.BoxGeometry(halfWidth, 2.5, leafDepth);
      const wood = new THREE.MeshLambertMaterial({ color: 0x68503c });
      const leaves = [];
      for (const end of [-1, 1]) {
        const post = new THREE.Mesh(posts, poleMat);
        post.position.set(end * halfWidth, height / 2, 0);
        gate.add(post);
        const leaf = new THREE.Group();
        leaf.position.x = end * halfWidth;
        for (const height of [6, 15]) {
          const beam = new THREE.Mesh(rail, wood);
          beam.position.set(-end * halfWidth / 2, height, 0);
          leaf.add(beam);
        }
        for (const fraction of [0.12, 0.37, 0.63, 0.88]) {
          const slat = new THREE.Mesh(slats, wood);
          slat.position.set(-end * fraction * halfWidth, 10, 0);
          leaf.add(slat);
        }
        gate.add(leaf);
        leaves.push({ leaf, end });
      }
      this.landscape.add(gate);
      this.startGateMeshes.push({ gate, leaves });
    }
  },


  groundY: terrainElevationAt,

  update(sim, now) {
    const closed = sim.startGatesClosed && sim.t === 0;
    for (const { leaves } of this.startGateMeshes) {
      for (const { leaf, end } of leaves) leaf.rotation.y = closed ? 0 : end * Math.PI / 2;
    }
    for (const n of sim.nodes) {
      const fm = this.flagMeshes.get(n.id);
      // 确认期间旗帜显示突袭方，反夺成功后恢复原守方的颜色。
      const shown = n.assaultBy || n.owner;
      if (fm && fm.mat.userData.owner !== shown) {
        fm.mat.userData.owner = shown;
        fm.mat.color.set(shown ? (shown === 'p' ? 0x5b9bd8 : 0xc4553c) : 0xd0ba84);
      }
      if (fm) {
        // 确认期旗面微微闪，提醒「这块还差一口气才真正归你」
        if (n.assaultBy) {
          const pulse = 0.16 + 0.16 * Math.sin(now / 130);
          fm.mat.emissive.copy(fm.mat.color).multiplyScalar(pulse);
        } else {
          fm.mat.emissive.setScalar(0);
        }
        fm.flag.rotation.y = Math.sin(now / 620 + n.i) * 0.06;
      }
    }

    this.updateNodeRings(sim, now);
  },

  updateNodeRings(sim, now) {
    if (!this.nodeRings) {
      this.nodeRings = new Map();
      for (const n of sim.nodes) {
        const grp = new THREE.Group();
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(n.r * 0.94, n.r, 144, 2),
          new THREE.MeshBasicMaterial({ color: 0xd0ba84, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
        );
        this.placeGroundRing(ring, n.x, n.y);
        grp.add(ring);
        const capture = new THREE.Mesh(
          new THREE.RingGeometry(n.flag.r * 0.9, n.flag.r, 96),
          new THREE.MeshBasicMaterial({ color: 0xf0c96a, transparent: true, opacity: 0.82, side: THREE.DoubleSide })
        );
        this.placeGroundRing(capture, n.flag.x, n.flag.y);
        grp.add(capture);
        this.mapRoot.add(grp);
        this.nodeRings.set(n.id, { ring, capture });
      }
    }
    const t = now / 1000;
    for (const n of sim.nodes) {
      const nr = this.nodeRings.get(n.id);
      if (!nr) continue;
      /* 确认期圈也先跟着突袭方变色：旗已经开走，只是还没守满 */
      const shown = n.assaultBy || n.owner;
      const c = shown === 'p' ? 0x5b9bd8 : shown === 'e' ? 0xc4553c : 0xd0ba84;
      nr.ring.material.color.set(c);
      const contested = n.pIn > 0 && n.eIn > 0;
      const confirming = !!n.assaultBy && n.assaultUntil > sim.t;
      nr.ring.material.opacity = contested ? 0.42 + 0.12 * Math.sin(t * 7) : 0.28;
      nr.capture.material.color.set(n.capSide === 'p' ? 0x8ec4ef : n.capSide === 'e' ? 0xe39a80 : 0xf0c96a);
      nr.capture.material.opacity = confirming ? 0.78 + 0.15 * Math.sin(t * 9) : 0.82;
    }
  },

};

export function mountArathiScene(view, root) {
  const landscape = new THREE.Group();
  landscape.name = 'arathi-landscape';
  landscape.scale.setScalar(ARATHI_SCALE);
  root.add(landscape);

  const map = Object.assign(Object.create(ArathiScene), {
    W: FIELD.w, H: FIELD.h, mapRoot: root, landscape, flagMeshes: new Map(), startGateMeshes: [],
    overviewScale: ARATHI_SCALE, focusScale: ARATHI_SCALE,
    placeGroundRing: view.placeGroundRing.bind(view),
    focusBuilding(id) {
      const regionId = id === 'mill' ? 'hill' : id === 'mine' ? 'pit' : null;
      if (!regionId) return false;
      const { cx, cy, ra, rb, elevation } = TERRAIN.find(region => region.id === regionId);
      // 给场地轮廓和建筑留出空间，俯一点可以看到矿场坡口和坑底。
      const minY = Math.min(elevation, BASIN_FLOOR);
      const maxY = Math.max(elevation + 62, BASIN_FLOOR);
      const bounds = [-ra * 1.16, ra * 1.16].flatMap(dx =>
        [-rb * 1.16, rb * 1.16].flatMap(dz => [minY, maxY].map(y =>
          new THREE.Vector3(cx + dx, y, cy + dz).multiplyScalar(ARATHI_SCALE))));
      for (const ramp of RAMPS) {
        if (ramp.region !== regionId) continue;
        const { x2, y2 } = ramp;
        bounds.push(new THREE.Vector3(x2, this.groundY(x2, y2), y2).multiplyScalar(ARATHI_SCALE));
      }
      view.focusBounds(bounds, [0, 720, 440]);
      return true;
    },
  });
  map.buildTerrain();
  map.buildStatics();
  map.bounds = TERRAIN.flatMap(region => {
    const top = region.elevation + (region.h > 0 ? 62 : 0);
    return [region.cx - region.ra, region.cx + region.ra].flatMap(x =>
      [region.cy - region.rb, region.cy + region.rb].map(z => new THREE.Vector3(x, top, z)));
  });
  for (let i = 0; i <= 12; i++) {
    const x = i * map.W / 12;
    for (const z of [0, map.H]) map.bounds.push(new THREE.Vector3(x, map.groundY(x, z) + 22, z));
  }
  for (const point of map.bounds) point.multiplyScalar(ARATHI_SCALE);
  return map;
}
