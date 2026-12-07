import * as THREE from '../lib/three/three.module.min.js';
import { LANDMARKS, buildSpawnShelter } from './landmarks.js';

function animateFlagCloth(flag, now) {
  const vertices = flag.geometry.attributes.position;
  const halfWidth = flag.geometry.parameters.width / 2;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i);
    vertices.setZ(i, Math.sin(x * 0.16 - now / 160) * (x + halfWidth) * 0.11);
  }
  vertices.needsUpdate = true;
}

const roadSegments = ARATHI_ROADS.flatMap(({ halfWidth, segments }) => segments.map(([x1, z1, x2, z2]) => ({
  x1, z1, x2, z2, halfWidth,
  minX: Math.min(x1, x2), maxX: Math.max(x1, x2),
  minZ: Math.min(z1, z2), maxZ: Math.max(z1, z2),
})));

function roadDistance(x, z, limit) {
  let nearest = limit;
  for (const { x1, z1, x2, z2, halfWidth, minX, maxX, minZ, maxZ } of roadSegments) {
    const reach = halfWidth + nearest;
    if (x < minX - reach || x > maxX + reach || z < minZ - reach || z > maxZ + reach) continue;
    nearest = Math.min(nearest, segDistTo(x, z, x1, z1, x2, z2) - halfWidth);
  }
  return nearest;
}

function buildBasinScenery(map, buildingBounds) {
  let seed = 46219;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const transform = new THREE.Object3D();
  const trunks = [], pines = [], crowns = [], stones = [], reeds = [];
  const graveyards = Object.values(ARATHI_GRAVEYARDS);
  const supplies = Object.values(ARATHI_SUPPLY_POINTS);
  const color = new THREE.Color();
  const material = new THREE.MeshLambertMaterial();
  function place(batch, tint, x, height, z, sx, sy, sz, rotation, tilt = 0) {
    transform.position.set(x, height, z);
    transform.scale.set(sx, sy, sz);
    transform.rotation.set(tilt, rotation, tilt * 0.6);
    transform.updateMatrix();
    batch.push({ matrix: transform.matrix.clone(), tint });
  }
  function clear(x, z, radius) {
    return x > radius && x < map.W - radius && z > radius && z < map.H - radius
      && !buildingBounds.some(b => x >= b.min.x - radius && x <= b.max.x + radius
        && z >= b.min.z - radius && z <= b.max.z + radius)
      && !NODES.some(n => Math.hypot(x - n.x, z - n.y) < n.r + radius + 9)
      && !Object.values(BASES).some(base => Math.hypot(x - base.x, z - base.y) < base.r + radius + 12)
      && !graveyards.some(site => Math.hypot(x - site.x, z - site.y) < radius + (12 + site.spread) / ARATHI_SCALE)
      && !supplies.some(site => Math.hypot(x - site.x, z - site.y) < radius + 10)
      && !RAMPS.some(ramp => segDistTo(x, z, ramp.x1, ramp.y1, ramp.x2, ramp.y2) <= ramp.half + radius)
      && !onBridgePad(x, z) && !onBridgeAt(x, z)
      && roadDistance(x, z, radius) >= radius;
  }

  const groves = [
    [135, 337, 97, 145, 49], [175, 725, 115, 162, 72], [251, 980, 162, 119, 79],
    [453, 135, 122, 98, 66], [874, 134, 170, 102, 61], [1330, 143, 107, 86, 34],
    [1381, 541, 105, 171, 72], [989, 1038, 136, 74, 56], [588, 1023, 97, 75, 41],
    [552, 432, 32, 52, 11], [973, 572, 43, 58, 11],
  ];
  const firColors = [0x304939, 0x3f5942, 0x526b4b];
  const oakColors = [0x50643a, 0x6a7c43, 0x7a8d4d, 0x8a9654];
  for (const [index, [cx, cz, rx, rz, count]] of groves.entries()) {
    for (let i = 0; i < count; i++) {
      const angle = random() * Math.PI * 2, spread = Math.sqrt(random());
      const x = cx + rx * Math.cos(angle) * spread, z = cz + rz * Math.sin(angle) * spread;
      const size = 21 + random() * 29;
      if (!clear(x, z, size * 0.44 + 5) || inRiver(x, z) || heightAt(x, z) === -1) continue;
      const y = map.groundY(x, z);
      if (Math.abs(map.groundY(x + 9, z + 6) - y) > 8) continue;
      const oak = random() < (index === 1 || index === 2 ? 0.18 : 0.66);
      const tint = random();
      place(trunks, 0x584631, x, y + size * 0.23, z, size * 0.05, size * 0.62, size * 0.05, angle);
      if (oak) {
        for (let layer = 0; layer < 3; layer++) {
          const theta = angle + layer * 2.4;
          place(crowns, oakColors[(Math.floor(tint * oakColors.length) + layer) % oakColors.length],
            x + Math.cos(theta) * size * 0.16, y + size * (0.64 + layer * 0.08), z + Math.sin(theta) * size * 0.15,
            size * 0.30, size * 0.29, size * 0.28, theta);
        }
      } else {
        for (let layer = 0; layer < firColors.length; layer++) {
          const radius = size * (0.35 - layer * 0.063);
          place(pines, firColors[layer], x, y + size * (0.50 + 0.22 * layer), z,
            radius, size * (0.66 - 0.05 * layer), radius, angle + layer * 0.35);
        }
      }
    }
  }

  const rockColors = [0x777c71, 0x969081, 0x62685f, 0x858475];
  function stone(x, z, size, angle, tint) {
    const exposed = arathiSteepGround(x, z);
    place(stones, tint, x, map.groundY(x, z) - size * (exposed ? 0.23 : 0.32), z,
      size * 1.48, size * (exposed ? 0.8 : 0.53), size, angle, random() * 0.42);
  }
  for (let i = 0; i < 520; i++) {
    const across = 19 + random() * 142;
    const along = random();
    const x = i % 2 ? along * map.W : i % 4 === 0 ? across : map.W - across;
    const z = i % 2 ? i % 4 === 1 ? across : map.H - across : along * map.H;
    const size = 5 + random() ** 1.8 * 30;
    if (basinRimHeight(x, z) < 15 || !clear(x, z, size * 1.55)) continue;
    stone(x, z, size, random() * Math.PI, rockColors[i % rockColors.length]);
  }
  // 崖线上的石片沿台沿走向排列，留出真正的坡道和旗圈。
  for (const region of TERRAIN) {
    for (let i = 0; i < 98; i++) {
      const angle = (i + random()) * Math.PI * 2 / 98;
      const k = (0.90 + random() * 0.10) * terrainOutline(angle, region);
      const x = region.cx + Math.cos(angle) * region.ra * k;
      const z = region.cy + Math.sin(angle) * region.rb * k;
      const size = 4 + random() ** 1.5 * (region.bays ? 10 : 18);
      if (!clear(x, z, size * 1.45 + 3) || beachAt(x, z) || inRiver(x, z)) continue;
      stone(x, z, size, -angle - Math.PI / 2, rockColors[i % rockColors.length]);
    }
  }
  function plantBank(x, z, angle, i) {
    if (!clear(x, z, 12) || beachAt(x, z)) return;
    const y = Math.max(WATER_LEVEL, map.groundY(x, z));
    const size = 3 + random() * 10;
    if (i % 4 === 0 || Math.sin(5 * angle + 1) < -0.6) {
      stone(x, z, size * 0.80, angle, rockColors[i % rockColors.length]);
      return;
    }
    for (const offset of [-1, 0, 1]) {
      place(reeds, offset === 0 ? 0x869057 : 0x657b49, x + offset * 2.8, y + size * 0.45, z,
        1.5, size * (1 - Math.abs(offset) * 0.21), 1.5, angle + offset, offset * 0.20);
    }
  }
  for (let i = 0; i < 270; i++) {
    const angle = random() * Math.PI * 2;
    const distance = waterOutline(angle) * (0.982 + random() * 0.058);
    const x = WATER.cx + Math.cos(angle) * WATER.oa * distance;
    const z = WATER.cy + Math.sin(angle) * WATER.ob * distance;
    if (farmChannelK(x, z) < 1 || Math.sin(5 * angle + 1) + 0.55 * Math.sin(9 * angle - 0.77) < 0.3 && random() < 0.75) continue;
    plantBank(x, z, angle, i);
  }
  for (let i = 0; i < 64; i++) {
    const x = FARM_CHANNEL_START + (i + random()) * (FARM_CHANNEL_END - FARM_CHANNEL_START) / 64;
    const { y, half, cap } = farmChannelAt(x);
    const side = i % 2 ? -1 : 1;
    const z = y + side * (half * Math.sqrt(1 - cap * cap) + 4 * random());
    if (waterK(x, z) >= 1 && Math.cos(i * 1.78) > -0.52) plantBank(x, z, side * Math.PI / 2, i);
  }

  const batches = [
    [trunks, new THREE.CylinderGeometry(0.65, 1, 1, 5), true],
    [pines, new THREE.ConeGeometry(1, 1, 6), true],
    [crowns, new THREE.IcosahedronGeometry(1, 1), true],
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

function basinGroundMaterial() {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 vBasinGround;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvBasinGround = position.xz;');
    shader.fragmentShader = `
      varying vec2 vBasinGround;
      float groundHash(vec2 point) {
        return fract(sin(dot(point, vec2(127.1, 311.7))) * 43758.5453);
      }
      float groundGrain(vec2 point) {
        vec2 cell = floor(point);
        vec2 t = fract(point);
        t = t * t * (3.0 - 2.0 * t);
        return mix(mix(groundHash(cell), groundHash(cell + vec2(1, 0)), t.x),
                   mix(groundHash(cell + vec2(0, 1)), groundHash(cell + vec2(1, 1)), t.x), t.y);
      }
    ` + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      diffuseColor.rgb *= 0.84 + 0.24 * groundGrain(vBasinGround * 0.28) + 0.08 * groundGrain(vBasinGround * 0.07);
    `);
  };
  return material;
}

function buildOuterHills(map, terrain, colors) {
  const { cols, rows, dx, dy, values } = ELEVATION_GRID;
  const rim = [
    ...Array.from({ length: cols }, (_, i) => [i, 0]),
    ...Array.from({ length: rows }, (_, j) => [cols, j]),
    ...Array.from({ length: cols }, (_, i) => [cols - i, rows]),
    ...Array.from({ length: rows }, (_, j) => [0, rows - j]),
  ];
  const rings = [0, 16, 40, 74, 124, 185, 264, 360, 480, 630, 820, 1040, 1360, 1770];
  const positions = [], tints = [], faces = [];
  const color = new THREE.Color(), edge = new THREE.Color(), hill = new THREE.Color();
  const shade = new THREE.Color(0x465939), high = new THREE.Color(0x757b5c), distant = new THREE.Color(0x778780);
  const cx = map.W / 2, cz = map.H / 2;
  const samples = rim.map(([i, j]) => {
    const index = j * (cols + 1) + i;
    const nx = (i * dx - cx) / cx, nz = (j * dy - cz) / cz;
    const grade = (values[index] - map.groundY(i * dx - nx * 12, j * dy - nz * 12)) / 12;
    return { index, nx, nz, grade: THREE.MathUtils.clamp(grade, -0.87, 0.87) };
  });
  for (const distance of rings) {
    const blend = smoothElevation(distance / 280);
    const haze = smoothElevation((distance - 320) / 1150);
    for (const { index, nx, nz, grade } of samples) {
      const x = nx * (cx + distance), z = nz * (cz + distance);
      const wave = Math.sin(x * 0.012 + z * 0.004) * Math.cos(z * 0.009 - x * 0.005);
      const shoulder = Math.abs(Math.sin(x * 0.005 - z * 0.008 + wave * 0.68));
      const height = 37 + wave * 27 + shoulder ** 1.6 * 98;
      const rise = grade * Math.min(distance, 36) * (1 - blend);
      positions.push(x, THREE.MathUtils.lerp(values[index], height, blend) + rise, z);
      edge.fromArray(colors, index * 3);
      hill.lerpColors(shade, high, 0.39 + wave * 0.27 + shoulder * 0.21);
      color.lerpColors(edge, hill, blend).lerp(distant, haze * 0.77);
      tints.push(color.r, color.g, color.b);
    }
  }
  for (let ring = 1; ring < rings.length; ring++) {
    for (let i = 0; i < rim.length; i++) {
      const a = (ring - 1) * rim.length + i;
      const b = (ring - 1) * rim.length + (i + 1) % rim.length;
      faces.push(a, b, a + rim.length, b, b + rim.length, a + rim.length);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tints, 3));
  geometry.setIndex(faces);
  geometry.computeVertexNormals();
  const hills = new THREE.Mesh(geometry, terrain.material);
  hills.name = 'arathi-outer-hills';
  hills.position.copy(terrain.position);
  hills.receiveShadow = true;
  map.landscape.add(hills);
}

const ArathiScene = {
  buildTerrain() {
    const { cols, rows, dx, dy, values } = ELEVATION_GRID;
    const nx = cols + 1, nz = rows + 1;
    const geo = new THREE.PlaneGeometry(this.W, this.H, cols, rows);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const grass = new THREE.Color(0x47613d), meadow = new THREE.Color(0x83934f);
    const dry = new THREE.Color(0x99834c), gravel = new THREE.Color(0x766651);
    const rock = new THREE.Color(0x5e685f), strata = new THREE.Color(0x929081);
    const road = new THREE.Color(0xa28a61), shoulder = new THREE.Color(0x716342);
    const silt = new THREE.Color(0x877d56), wetSand = new THREE.Color(0x5a654b);
    const waterBed = new THREE.Color(0x2b4b42), rockColor = new THREE.Color();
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
        const variation = 0.50 + 0.26 * Math.sin(x * 0.012 + z * 0.008) * Math.cos(z * 0.016)
          + 0.14 * Math.sin((x + z) * 0.048) * Math.cos((x - z) * 0.039);
        const dryLand = 1 - THREE.MathUtils.smoothstep(Math.hypot(x - farm.x - 65, z - farm.y - 25), 169, 440);
        const layer = heightAt(x, z);
        const channel = farmChannelK(x, z);
        if (channel < 1 || inLakeWater(x, z)) {
          color.lerpColors(wetSand, waterBed, THREE.MathUtils.smoothstep(WATER_LEVEL - height, 1, 15));
        } else {
          color.lerpColors(grass, meadow, variation).lerp(dry, dryLand * 0.52);
          if (layer === -1) color.lerp(gravel, 0.67 + variation * 0.26);
          if (waterK(x, z) < 1.12 || channel < 1.65 || beachAt(x, z)) {
            const sand = 1 - THREE.MathUtils.smoothstep(height - WATER_LEVEL, 3, 23);
            color.lerp(silt, sand * (0.68 + variation * 0.24));
          }
          const exposure = THREE.MathUtils.smoothstep(slope + (variation - 0.5) * 0.23, 0.22, 1.08);
          const band = 0.48 + 0.32 * Math.sin(height * 0.20 + x * 0.022 - z * 0.015);
          rockColor.lerpColors(rock, strata, band);
          color.lerp(rockColor, exposure);
          const edge = roadDistance(x, z, 15) + (variation - 0.5) * 7;
          const verge = 1 - THREE.MathUtils.smoothstep(edge, -2, 13);
          const path = 1 - THREE.MathUtils.smoothstep(edge, -6, 4);
          color.lerp(shoulder, verge * 0.57).lerp(road, path * (0.66 + variation * 0.24));
        }
        color.multiplyScalar(0.89 + variation * 0.23);
        color.toArray(colors, idx * 3);
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, basinGroundMaterial());
    /* PlaneGeometry 以原点为中心，而战场坐标是 0..W / 0..H，平移对齐 */
    mesh.name = 'arathi-ground';
    mesh.position.set(this.W / 2, 0, this.H / 2);
    mesh.receiveShadow = true;
    this.landscape.add(mesh);

    buildOuterHills(this, mesh, colors);
    this.buildWater();
    this.buildBridges();
  },

  buildWater() {
    // 湖面和支流用同一张水面网格，河床也在支流桥下连续通过。
    const { cols, rows, dx, dy, values } = ELEVATION_GRID;
    const stride = cols + 1;
    const wet = Uint8Array.from(values, (height, i) => {
      if (height >= WATER_LEVEL) return 0;
      const x = i % stride * dx, z = Math.floor(i / stride) * dy;
      return farmChannelK(x, z) < 1 || inLakeWater(x, z) ? 1 : 0;
    });
    const indices = new Int32Array(values.length).fill(-1);
    const positions = [], colors = [], faces = [];
    const deep = new THREE.Color(0x264d5c), shallows = new THREE.Color(0x59817b);
    const shore = new THREE.Color(0x778c75);
    const color = new THREE.Color();
    function vertex(i) {
      if (indices[i] !== -1) return indices[i];
      const x = i % stride * dx, z = Math.floor(i / stride) * dy;
      const u = x - WATER.cx, v = z - WATER.cy;
      const depth = WATER_LEVEL - values[i];
      color.lerpColors(shore, shallows, THREE.MathUtils.smoothstep(depth, 0, 5));
      color.lerp(deep, THREE.MathUtils.smoothstep(depth, 4, 15));
      const ripple = Math.sin(v * 0.18 + 1.5 * Math.sin(u * 0.026)) * Math.cos(u * 0.046 - v * 0.013);
      const current = Math.sin((u + v) * 0.053 + Math.cos(v * 0.071)) * Math.cos(u * 0.059);
      color.multiplyScalar(1 + 0.14 * ripple + 0.075 * current);
      indices[i] = positions.length / 3;
      positions.push(x, 0, z);
      colors.push(color.r, color.g, color.b);
      return indices[i];
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const a = row * stride + col, b = a + 1, c = a + stride, d = c + 1;
        if (wet[a] || wet[b] || wet[c]) faces.push(vertex(a), vertex(c), vertex(b));
        if (wet[b] || wet[c] || wet[d]) faces.push(vertex(b), vertex(c), vertex(d));
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(faces);
    geometry.computeVertexNormals();
    const material = new THREE.MeshPhongMaterial({
      vertexColors: true, transparent: true, opacity: 0.93, shininess: 32, specular: 0x243734,
    });
    this.water = new THREE.Mesh(geometry, material);
    this.water.receiveShadow = true;
    this.water.position.y = WATER_LEVEL;
    this.landscape.add(this.water);
  },

  buildBridges() {
    const wood = new THREE.MeshLambertMaterial();
    const woodDark = new THREE.MeshLambertMaterial({ color: 0x624a32 });
    const masonry = new THREE.MeshLambertMaterial({ color: 0x868274 });
    const capstone = new THREE.MeshLambertMaterial({ color: 0x9e9682 });
    for (const b of BRIDGES) {
      const len = Math.hypot(b.x2 - b.x1, b.y2 - b.y1);
      const bridge = new THREE.Group();
      bridge.name = b.channel ? 'farm-mine-bridge' : 'timber-bridge';
      bridge.position.set((b.x1 + b.x2) / 2, 0, (b.y1 + b.y2) / 2);
      bridge.rotation.y = -Math.atan2(b.y2 - b.y1, b.x2 - b.x1);
      const count = Math.ceil(len / 8);
      const step = len / count;
      const riseAt = distance => bridgeDeckAt(b, distance / len) - BRIDGE_DECK;
      const deck = new THREE.InstancedMesh(new THREE.BoxGeometry(step - 0.35, BRIDGE_DECK, b.half * 2), wood, count);
      const plankMatrix = new THREE.Matrix4();
      const plankColor = new THREE.Color();
      const tones = [0x8c7757, 0xaa8d62, 0x826d50, 0x9a805c, 0x927757];
      for (let i = 0; i < count; i++) {
        const start = riseAt(i * step), end = riseAt((i + 1) * step);
        plankMatrix.makeRotationZ(Math.atan2(end - start, step));
        plankMatrix.setPosition((i + 0.5) * step - len / 2, (BRIDGE_DECK + start + end) / 2, 0);
        deck.setMatrixAt(i, plankMatrix);
        deck.setColorAt(i, plankColor.setHex(tones[i % tones.length]));
      }
      deck.castShadow = deck.receiveShadow = true;
      bridge.add(deck);

      const addBeam = (material, w, h, d, distance, y, z) => {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
        beam.position.set(distance - len / 2, y, z);
        beam.castShadow = beam.receiveShadow = true;
        bridge.add(beam);
        return beam;
      };
      for (const side of [-1, 1]) {
        const z = side * (b.half + 1);
        const bays = Math.ceil((len - 12) / 28);
        const bayWidth = (len - 12) / bays;
        for (let i = 0; i <= bays; i++) {
          const distance = 6 + bayWidth * i;
          const rise = riseAt(distance);
          const t = distance / len;
          const x = b.x1 + (b.x2 - b.x1) * t - (b.y2 - b.y1) * z / len;
          const groundZ = b.y1 + (b.y2 - b.y1) * t + (b.x2 - b.x1) * z / len;
          const foot = this.groundY(x, groundZ) - 2;
          if (rise > foot) addBeam(masonry, 7.5, rise - foot, 7, distance, (rise + foot) / 2, z);
          addBeam(capstone, 6.5, 3, 6.5, distance, rise + 1, z);
          addBeam(woodDark, 3.4, 15, 3.8, distance, rise + 8, z);
          if (i === bays) continue;
          const nextRise = riseAt(distance + bayWidth);
          const angle = Math.atan2(nextRise - rise, bayWidth);
          for (const level of [6, 14]) {
            const rail = addBeam(woodDark, Math.hypot(bayWidth, nextRise - rise), 2.5, 2.5,
              distance + bayWidth / 2, level + (rise + nextRise) / 2, z);
            rail.rotation.z = angle;
          }
        }
      }
      this.landscape.add(bridge);
    }
  },

  /* ================= 静态物件 ================= */

  buildMine(landmarks, node) {
    const mine = new THREE.Group();
    mine.name = 'mine-entrance';
    // 装卸区留在旗圈和物资箱刷新带的外侧。
    const building = ARATHI_BUILDINGS.mine;
    const x = node.x + building.x, z = node.y + building.z;
    mine.position.set(x, this.groundY(x, z), z);
    mine.rotation.y = building.yaw;

    const rock = new THREE.MeshLambertMaterial({ color: 0x706b60, flatShading: true });
    const shale = new THREE.MeshLambertMaterial({ color: 0x868074, flatShading: true });
    const wood = new THREE.MeshLambertMaterial({ color: 0x896544 });
    const iron = new THREE.MeshLambertMaterial({ color: 0x777a76 });
    const ore = new THREE.MeshLambertMaterial({ color: 0xb88c4f, flatShading: true });
    const lamp = new THREE.MeshBasicMaterial({ color: 0xffc66a });
    const addBox = (material, w, h, d, px, py, pz) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      mesh.position.set(px, py, pz);
      mine.add(mesh);
      return mesh;
    };

    const rockShape = new THREE.DodecahedronGeometry(1, 0);
    // 洞口框架和两侧岩体使用地面碰撞中的尺寸，入口向内退一截。
    for (const [material, w, h, d, px, py, pz, tilt] of building.parts.slice(1)) {
      if (material === 'wood') {
        addBox(wood, w, h, d, px, py, pz).rotation.z = tilt;
      } else {
        const block = new THREE.Mesh(rockShape, rock);
        block.position.set(px, py, pz);
        block.scale.set(w * 0.56, h * 0.58, d * 0.56);
        mine.add(block);
      }
    }
    for (const [px, py, pz, sx, sy, sz, angle] of [
      [-21, 38, -23, 25, 20, 25, 0.58], [12, 44, -22, 30, 16, 24, 0.12],
      [32, 32, -13, 18, 17, 20, -0.51], [-31, 26, -5, 19, 7, 21, 0.38],
    ]) {
      const ledge = new THREE.Mesh(rockShape, shale);
      ledge.position.set(px, py, pz);
      ledge.scale.set(sx, sy, sz);
      ledge.rotation.y = angle;
      mine.add(ledge);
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
    for (const side of [-1, 1]) {
      addBox(iron, 2.2, 1.2, 88, side * 7, 2, 36);
      addBox(wood, 4.5, 11, 7, side * 17, 29, 16).rotation.z = -side * 0.6;
      addBox(iron, 5.2, 9, 6, side * 18.5, 24.5, 19.7);
      addBox(lamp, 3.1, 5.8, 1.1, side * 18.5, 24.5, 23);
    }
    addBox(wood, 51, 6, 12, 0, 32, 15);
    addBox(shale, 50, 6, 32, 0, 37, 3).rotation.x = 0.15;
    for (let distance = -7; distance <= 78; distance += 8) addBox(wood, 22, 1.4, 3, 0, 1, distance);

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
    landmarks.add(mine);
  },

  buildStatics() {
    const landmarks = new THREE.Group();
    const sampleGround = (x, z) => this.groundY(x, z);
    const buildingBounds = [];
    this.siteBounds = new Map();
    for (const node of NODES) {
      const site = new THREE.Group();
      site.name = 'arathi-' + node.id;
      if (node.id === 'mine') this.buildMine(site, node);
      else LANDMARKS[node.id](site, node, sampleGround);
      const bounds = new THREE.Box3();
      for (const group of site.children) {
        const box = new THREE.Box3().setFromObject(group);
        bounds.union(box);
        buildingBounds.push(box);
      }
      bounds.expandByPoint(new THREE.Vector3(node.x, this.groundY(node.x, node.y), node.y));
      this.siteBounds.set(node.id, bounds);
      landmarks.add(site);
    }
    for (const side of ['p', 'e']) {
      buildSpawnShelter(landmarks, BASES[side], side, sampleGround);
      buildingBounds.push(new THREE.Box3().setFromObject(landmarks.children.at(-1)));
    }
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
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(20, 12, 8, 3), flagMat);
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
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(26, 16, 8, 3), flagMat);
      flag.position.set(b.x + 13, baseY + 38, b.y);
      this.landscape.add(flag);
      this.baseFlagMeshes.push(flag);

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
    for (const flag of this.baseFlagMeshes) animateFlagCloth(flag, now);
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
        animateFlagCloth(fm.flag, now);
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
    W: FIELD.w, H: FIELD.h, mapRoot: root, landscape, flagMeshes: new Map(), baseFlagMeshes: [], startGateMeshes: [],
    overviewScale: ARATHI_SCALE, focusScale: ARATHI_SCALE,
    placeGroundRing: view.placeGroundRing.bind(view),
    focusBuilding(id) {
      const box = this.siteBounds.get(id);
      if (!box) return false;
      const regionId = id === 'mill' ? 'hill' : id === 'mine' ? 'pit' : null;
      if (!regionId) {
        const bounds = box.clone().expandByScalar(24);
        const corners = [bounds.min.x, bounds.max.x].flatMap(x => [bounds.min.z, bounds.max.z].flatMap(z =>
          [bounds.min.y, bounds.max.y].map(y => new THREE.Vector3(x, y, z).multiplyScalar(ARATHI_SCALE))));
        view.focusBounds(corners, [0, 520, 410]);
        return true;
      }
      const { cx, cy, ra, rb, elevation } = TERRAIN.find(region => region.id === regionId);
      // 给场地轮廓和建筑留出空间，俯一点可以看到矿场坡口和坑底。
      const minY = Math.min(elevation, BASIN_FLOOR);
      const maxY = Math.max(box.max.y, BASIN_FLOOR);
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
