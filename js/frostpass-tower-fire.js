import * as THREE from '../lib/three/three.module.min.js';

const flameVertex = `
  varying vec2 vUv;
  varying float vPhase;
  #include <fog_pars_vertex>

  void main() {
    vUv = uv;
    vPhase = 11.0 * fract(dot(modelMatrix[3].xz, vec2(0.0017, 0.0031)));
    vec4 mvPosition = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec3 rise = viewMatrix[1].xyz * position.y * length(modelMatrix[1].xyz);
    // Keep the fire upright and give the flames a readable silhouette in the overhead view.
    rise.y = max(rise.y, 0.42 * position.y * length(modelMatrix[1].xyz));
    mvPosition.xyz += rise + vec3(position.x * length(modelMatrix[0].xyz), 0.0, 0.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const flameFragment = `
  uniform float clock;
  varying vec2 vUv;
  varying float vPhase;
  #include <fog_pars_fragment>

  float hash(vec2 cell) {
    vec3 p = fract(cell.xyx * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise(vec2 p) {
    vec2 cell = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float bottom = mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x);
    float top = mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x);
    return mix(bottom, top, f.y);
  }

  float tongue(vec2 uv, float offset, float width, float height, float t) {
    float y = uv.y / height;
    float bend = noise(vec2(y * 3.9 - t * 2.4, t * 0.55)) - 0.5;
    float center = offset * (0.45 + y) + y * (0.18 + bend * 0.9);
    float span = width * (0.65 + smoothstep(0.0, 0.19, y) * 0.5)
      * pow(max(0.0, 1.0 - y), 0.8);
    float edge = abs(uv.x - center) + 0.06 * (noise(vec2(uv.x * 8.0, y * 9.0 - t * 7.0)) - 0.5);
    return (1.0 - smoothstep(span * 0.46, span + 0.02, edge)) * (1.0 - smoothstep(0.85, 1.0, y));
  }

  void main() {
    vec2 uv = vec2(vUv.x * 2.0 - 1.0, vUv.y);
    float t = clock + vPhase;
    float left = tongue(uv, -0.34, 0.34, 0.52 + 0.19 * sin(t * 4.7), t + 2.8);
    float center = tongue(uv, 0.02, 0.47, 0.78 + 0.17 * sin(t * 3.9), t);
    float right = tongue(uv, 0.35, 0.30, 0.52 + 0.19 * sin(t * 5.1 + 1.4), t + 5.3);
    float body = max(center, max(left, right));
    float heat = body * (0.90 - 0.67 * uv.y) + 0.24 * noise(vec2(uv.x * 6.0, uv.y * 8.0 - t * 5.8));
    vec3 color = mix(vec3(0.78, 0.024, 0.003), vec3(1.0, 0.31, 0.009), smoothstep(0.08, 0.62, heat));
    color = mix(color, vec3(1.0, 0.80, 0.24), smoothstep(0.63, 1.08, heat));
    float alpha = body * smoothstep(0.0, 0.045, uv.y);
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function smokeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d');
  for (const [x, y, radius] of [[48, 47, 36], [34, 55, 26], [57, 61, 24], [68, 43, 23], [48, 32, 26], [29, 37, 17]]) {
    const gradient = ctx.createRadialGradient(x, y, radius * 0.16, x, y, radius);
    gradient.addColorStop(0, 'rgba(255,255,255,0.76)');
    gradient.addColorStop(0.55, 'rgba(255,255,255,0.38)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }
  return new THREE.CanvasTexture(canvas);
}

export function towerFireAssets() {
  const smoke = smokeTexture();
  return {
    flameShape: new THREE.PlaneGeometry().translate(0, 0.5, 0),
    flameMaterial: new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), clock: { value: 0 } },
      vertexShader: flameVertex,
      fragmentShader: flameFragment,
      fog: true,
      transparent: true,
      depthWrite: false,
    }),
    smoke,
    spillShape: new THREE.PlaneGeometry().rotateX(-Math.PI / 2),
    spillMaterial: new THREE.MeshBasicMaterial({
      map: smoke, color: 0xe85108, transparent: true, opacity: 0.40, depthWrite: false, blending: THREE.AdditiveBlending,
    }),
  };
}

export function buildTowerFire(parent, tower, { flameShape, flameMaterial, smoke, spillShape, spillMaterial }) {
  const { x, y: z, base, rise, platform, crownElevation, roofRise } = tower;
  const halfWidth = platform.maxX - x, halfDepth = platform.maxY - z;
  const deck = base + rise;
  const roof = crownElevation - (roofRise ? roofRise * 0.40 + 5 : 8);
  const group = new THREE.Group();
  group.name = tower.id + '-fire';
  group.position.set(x, deck, z);
  group.visible = false;
  parent.add(group);

  // Leave the stair opening and the flag approach clear in the cutaway.
  const deckSources = [[-0.12, -0.80, 20], [0.78, -0.56, 22], [0.79, 0.64, 16], [-0.18, 0.76, 19]];
  const roofSources = [[-0.54, -0.42, 30], [0.59, -0.40, 27], [0.49, 0.48, 34], [-0.53, 0.44, 24]];
  const flames = deckSources.map(() => new THREE.Mesh(flameShape, flameMaterial));
  const spills = new THREE.Group();
  for (const [dx, dz, height] of deckSources) {
    const spill = new THREE.Mesh(spillShape, spillMaterial);
    spill.position.set(dx * halfWidth, 0.4, dz * halfDepth);
    spill.scale.set(height * 0.92, 1, height * 0.65);
    spills.add(spill);
  }
  const puffs = Array.from({ length: 7 }, () => new THREE.Sprite(new THREE.SpriteMaterial({
    map: smoke, color: 0x30292c, depthWrite: false,
  })));
  const embers = Array.from({ length: 12 }, (_, i) => new THREE.Sprite(new THREE.SpriteMaterial({
    map: smoke, color: i % 3 ? 0xff9a21 : 0xffed9a, depthWrite: false, blending: THREE.AdditiveBlending,
  })));
  group.add(spills, ...flames, ...puffs, ...embers);

  return {
    update(active, level, now) {
      group.visible = active && level !== 1;
      if (!group.visible) return;
      const t = now / 1000;
      flameMaterial.uniforms.clock.value = t;
      const cutaway = level === 2;
      spills.visible = cutaway;
      spillMaterial.opacity = 0.38 + 0.07 * Math.sin(t * 5.3) + 0.04 * Math.sin(t * 9.7);
      const sourceY = cutaway ? 0.3 : roof - deck;
      const sources = cutaway ? deckSources : roofSources;
      for (const [i, flame] of flames.entries()) {
        const [dx, dz, height] = sources[i];
        flame.position.set(dx * halfWidth, sourceY, dz * halfDepth);
        flame.scale.set(height * 0.92, height, 1);
      }
      for (const [i, puff] of puffs.entries()) {
        const age = (t * 0.23 + i / puffs.length) % 1;
        const [dx, dz, height] = sources[i % sources.length];
        const size = height * (0.55 + age * 1.55);
        puff.position.set(dx * halfWidth + age * (13 + 11 * age) + Math.sin(t + i * 3) * age * 5,
          sourceY + height * (0.55 + age * 1.9), dz * halfDepth + age * 10);
        puff.scale.set(size, size * 0.82, 1);
        puff.material.rotation = i * 0.9 + t * (i % 2 ? 0.27 : -0.23);
        puff.material.opacity = 0.78 * Math.sin(Math.PI * age) * (1 - age * 0.55);
      }
      for (const [i, ember] of embers.entries()) {
        const age = (t * (0.58 + (i % 3) * 0.09) + i * 0.37) % 1;
        const [dx, dz, height] = sources[i % sources.length];
        const size = 0.95 + (i % 4) * 0.32;
        ember.position.set(dx * halfWidth + age * 9 + Math.sin(i * 2.1 + age * 7) * age * 6,
          sourceY + height * (0.22 + age * 1.54), dz * halfDepth + Math.cos(i * 2.4) * age * 11);
        ember.scale.set(size * (1 - age * 0.5), size * 1.9 * (1 - age * 0.58), 1);
        ember.material.opacity = 0.94 * Math.sin(Math.PI * age);
      }
    },
  };
}
