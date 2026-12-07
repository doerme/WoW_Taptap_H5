import {
  BufferGeometry, DataTexture, Float32BufferAttribute, LinearFilter, LinearMipmapLinearFilter, MathUtils, SRGBColorSpace,
} from '../lib/three/three.module.min.js';

export const MALE_SKIN = 0xc69777;
export const FEMALE_SKIN = 0xd3a38d;

const MALE_SECTIONS = [
  [-2.44, 0, 0, 0.57], [-2.34, 0.79, 0.74, 0.49], [-2.12, 1.27, 1.20, 0.36],
  [-1.81, 1.55, 1.46, 0.25], [-1.48, 1.70, 1.58, 0.17], [-1.15, 1.77, 1.67, 0.12],
  [-0.88, 1.79, 1.72, 0.11], [-0.66, 1.85, 1.76, 0.11], [-0.47, 1.90, 1.75, 0.12],
  [-0.20, 1.95, 1.78, 0.12], [0.06, 1.96, 1.80, 0.095], [0.30, 1.95, 1.79, 0.09],
  [0.55, 1.95, 1.81, 0.08], [0.78, 1.96, 1.85, 0.06], [1.11, 1.93, 1.86, 0.015],
  [1.48, 1.81, 1.75, -0.09], [1.88, 1.48, 1.42, -0.15], [2.25, 0.98, 0.91, -0.21], [2.47, 0, 0, -0.27],
];
const FEMALE_SECTIONS = [
  [-2.42, 0, 0, 0.63], [-2.32, 0.65, 0.74, 0.52], [-2.09, 1.015, 1.17, 0.38],
  [-1.78, 1.275, 1.39, 0.29], [-1.43, 1.46, 1.51, 0.24], [-1.15, 1.57, 1.62, 0.16],
  [-0.88, 1.68, 1.67, 0.13], [-0.66, 1.79, 1.70, 0.14], [-0.47, 1.88, 1.73, 0.13],
  [-0.20, 1.93, 1.76, 0.12], [0.06, 1.91, 1.77, 0.09], [0.30, 1.88, 1.78, 0.08],
  [0.55, 1.89, 1.79, 0.075], [0.78, 1.91, 1.82, 0.055], [1.11, 1.87, 1.83, 0.015],
  [1.48, 1.76, 1.72, -0.09], [1.88, 1.44, 1.42, -0.15], [2.25, 0.94, 0.90, -0.21], [2.47, 0, 0, -0.27],
];
const PALETTES = [
  { skin: MALE_SKIN, cheek: [185, 118, 95], brow: [65, 44, 36], iris: [76, 92, 82], upperLip: [148, 96, 83], lowerLip: [177, 122, 102] },
  { skin: FEMALE_SKIN, cheek: [201, 120, 111], brow: [79, 51, 43], iris: [77, 101, 86], upperLip: [164, 91, 87], lowerLip: [194, 123, 113] },
];
const MAP_WIDTH = 384;
const MAP_HEIGHT = 288;
const MAP_Y = 2.5;
const TURN = 2 * Math.PI;
const SCLERA = [216, 205, 193];
const EYE_SHADE = [141, 115, 105];
const LID_CREASE = [123, 82, 68];
const LASH = [66, 42, 37];
const PUPIL = [34, 32, 29];
const GLINT = [236, 232, 217];
const LIP_SEAM = [97, 54, 52];
const NOSE_SHADOW = [124, 70, 58];

const bell = (offset, radius) => Math.exp(-((offset / radius) ** 2));

function sculptFront(x, y, female) {
  const side = Math.abs(x);
  const bridge = bell(x, female ? 0.255 : 0.28) * bell(y + 0.06, 0.73) * (female ? 0.32 : 0.39);
  const nose = bell(x, female ? 0.33 : 0.39) * bell(y + 0.46, 0.31) * (female ? 0.41 : 0.46);
  const nostril = bell(side - 0.29, 0.195) * bell(y + 0.57, 0.16) * 0.125;
  const socket = bell(side - 0.81, 0.53) * bell(y - 0.34, 0.34) * 0.097;
  const brow = bell(side - 0.81, 0.63) * bell(y - 0.68, 0.26) * (female ? 0.095 : 0.155);
  const cheek = bell(side - 1.27, 0.55) * bell(y + 0.28, 0.52) * (female ? 0.16 : 0.135);
  const chin = bell(x, 0.78) * bell(y + 1.87, 0.27) * (female ? 0.09 : 0.16);
  const lips = bell(x, 0.74) * bell(y + 1.13, 0.36) * 0.075;
  return bridge + nose + nostril + brow + cheek + chin + lips - socket;
}

function makeFaceGeometry(sections, model) {
  const sides = 40, rowLength = sides + 1;
  const positions = [], uvs = [], indices = [];
  for (const [y, width, depth, offset] of sections) {
    for (let side = 0; side <= sides; side++) {
      const fraction = side / sides;
      const angle = TURN * (fraction - 0.5);
      const forward = Math.cos(angle);
      const x = width * Math.sin(angle);
      const relief = width > 0 ? MathUtils.smoothstep(forward, 0, 0.55) * sculptFront(x, y, model === 1) : 0;
      positions.push(x, y, offset + depth * forward + relief);
      uvs.push((model * MAP_WIDTH + 0.5 + fraction * (MAP_WIDTH - 1)) / (2 * MAP_WIDTH), (y + MAP_Y) / (2 * MAP_Y));
    }
  }
  for (let row = 0; row < sections.length - 1; row++) {
    for (let side = 0; side < sides; side++) {
      const a = row * rowLength + side, b = a + 1, c = a + rowLength;
      if (row > 0) indices.push(a, b, c);
      if (row < sections.length - 2) indices.push(b, c + 1, c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.attributes.normal;
  for (let row = 0; row < sections.length; row++) {
    const a = row * rowLength, b = a + sides;
    if (row === 0 || row === sections.length - 1) {
      for (let side = 0; side <= sides; side++) normals.setXYZ(a + side, 0, row === 0 ? -1 : 1, 0);
    } else {
      const x = normals.getX(a) + normals.getX(b);
      const y = normals.getY(a) + normals.getY(b);
      const z = normals.getZ(a) + normals.getZ(b);
      const length = Math.hypot(x, y, z);
      normals.setXYZ(a, x / length, y / length, z / length);
      normals.setXYZ(b, x / length, y / length, z / length);
    }
  }
  return geometry;
}

function mix(color, tint, amount) {
  for (let i = 0; i < 3; i++) color[i] += (tint[i] - color[i]) * amount;
}

function paintFeatures(color, palette, x, y, female) {
  const side = Math.abs(x);
  mix(color, palette.cheek, (female ? 0.18 : 0.095) * bell(side - 1.25, 0.64) * bell(y + 0.34, 0.48));
  const eyeX = female ? 0.79 : 0.81;
  const axis = (side - eyeX) / (female ? 0.55 : 0.52);
  if (Math.abs(axis) < 1 && y > 0.09 && y < 0.94) {
    const arch = Math.max(0, 1 - axis * axis) ** 0.76;
    const eyeY = 0.32 + axis * (female ? 0.054 : 0.028);
    const dy = y - eyeY;
    const edge = Math.min((female ? 0.151 : 0.124) * arch - dy, dy + (female ? 0.102 : 0.085) * arch);
    const opening = MathUtils.smoothstep(edge, -0.007, 0.013);
    const rim = MathUtils.smoothstep(edge + 0.022 * arch, -0.009, 0.012);
    const lid = (female ? 0.199 : 0.173) * arch;
    mix(color, LID_CREASE, bell(dy - lid, 0.025) * arch * (female ? 0.38 : 0.28));
    mix(color, LASH, rim * 0.92);
    if (opening > 0) {
      mix(color, SCLERA, opening);
      mix(color, EYE_SHADE, (0.22 * MathUtils.smoothstep(dy, 0.035, 0.12) + 0.17 * axis * axis) * opening);
      const irisX = x - Math.sign(x) * (eyeX - 0.035);
      const irisY = y - 0.333;
      const radius = Math.hypot(irisX, irisY * 0.96);
      mix(color, palette.iris, (1 - MathUtils.smoothstep(radius, 0.112, 0.138)) * opening);
      mix(color, PUPIL, (1 - MathUtils.smoothstep(radius, 0.053, 0.080)) * opening);
      mix(color, GLINT, (1 - MathUtils.smoothstep(Math.hypot(irisX + 0.038, irisY - 0.042), 0.015, 0.029)) * opening);
    }
    const browY = (female ? 0.64 : 0.643) + (female ? 0.118 : 0.067) * arch + axis * (female ? 0.057 : 0.041);
    const browHeight = (female ? 0.042 : 0.062) * arch * (1 - axis * 0.33);
    mix(color, palette.brow, MathUtils.smoothstep(browHeight - Math.abs(y - browY), -0.014, 0.015) * arch);
  }
  if (side < 0.60 && y > -0.88 && y < -0.48) {
    mix(color, NOSE_SHADOW, bell(side - (female ? 0.26 : 0.29), 0.105) * bell(y + 0.622 - side * 0.16, 0.039) * 0.58);
  }
  const mouthX = x / (female ? 0.57 : 0.60);
  if (Math.abs(mouthX) < 1 && y < -0.88 && y > -1.43) {
    const fullness = (1 - mouthX * mouthX) ** 0.62;
    const seamY = -1.15 + 0.068 * mouthX * mouthX;
    const cupid = 0.019 * bell(Math.abs(mouthX) - 0.28, 0.24);
    const dy = y - seamY;
    const upperEdge = ((female ? 0.064 : 0.046) + cupid) * fullness - dy;
    const lowerEdge = dy + (female ? 0.109 : 0.079) * fullness;
    const lip = MathUtils.smoothstep(Math.min(upperEdge, lowerEdge), -0.014, 0.014);
    mix(color, dy > 0 ? palette.upperLip : palette.lowerLip, lip * 0.86);
    mix(color, LIP_SEAM, bell(dy, 0.019) * fullness * 0.79);
  }
}

function makeFaceMap() {
  const width = MAP_WIDTH * 2;
  const pixels = new Uint8Array(width * MAP_HEIGHT * 4);
  const color = [0, 0, 0];
  for (const [model, sections] of [MALE_SECTIONS, FEMALE_SECTIONS].entries()) {
    const palette = PALETTES[model];
    const red = palette.skin >> 16, green = (palette.skin >> 8) & 255, blue = palette.skin & 255;
    let row = 0;
    for (let v = 0; v < MAP_HEIGHT; v++) {
      const y = (v + 0.5) / MAP_HEIGHT * (2 * MAP_Y) - MAP_Y;
      while (row < sections.length - 2 && y > sections[row + 1][0]) row++;
      const [y0, radius0] = sections[row], [y1, radius1] = sections[row + 1];
      const radius = MathUtils.lerp(radius0, radius1, MathUtils.clamp((y - y0) / (y1 - y0), 0, 1));
      for (let u = 0; u < MAP_WIDTH; u++) {
        const fraction = u / (MAP_WIDTH - 1);
        const index = 4 * (v * width + model * MAP_WIDTH + u);
        color[0] = red;
        color[1] = green;
        color[2] = blue;
        if (fraction > 0.25 && fraction < 0.75) {
          paintFeatures(color, palette, radius * Math.sin(TURN * (fraction - 0.5)), y, model === 1);
        }
        pixels[index] = color[0];
        pixels[index + 1] = color[1];
        pixels[index + 2] = color[2];
        pixels[index + 3] = 255;
      }
    }
  }
  const map = new DataTexture(pixels, width, MAP_HEIGHT);
  map.colorSpace = SRGBColorSpace;
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export const humanFaceGeometries = {
  maleFace: makeFaceGeometry(MALE_SECTIONS, 0),
  femaleFace: makeFaceGeometry(FEMALE_SECTIONS, 1),
};
export const humanFaceMap = makeFaceMap();
