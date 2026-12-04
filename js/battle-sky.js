import { BackSide, BoxGeometry, Color, Mesh, ShaderMaterial } from '../lib/three/three.module.min.js';

export function createBattleSky() {
  const material = new ShaderMaterial({
    uniforms: {
      horizonColor: { value: new Color(0xb8ccd6) },
      zenithColor: { value: new Color(0x4282bd) },
      cloudShade: { value: new Color(0xc2cdd6) },
      cloudLight: { value: new Color(0xfff8ed) },
      time: { value: 0 },
    },
    side: BackSide,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec3 skyDirection;

      void main() {
        skyDirection = position;
        // 只随镜头旋转，深度固定在远裁剪面。
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = clip.xyww;
      }
    `,
    fragmentShader: `
      uniform vec3 horizonColor, zenithColor, cloudShade, cloudLight;
      uniform float time;
      varying vec3 skyDirection;

      float hash(vec2 cell) {
        vec3 p = fract(vec3(cell.xyx) * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }

      float noise(vec2 point) {
        vec2 cell = floor(point);
        vec2 f = smoothstep(0.0, 1.0, fract(point));
        float a = mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x);
        float b = mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x);
        return mix(a, b, f.y);
      }

      void main() {
        vec3 direction = normalize(skyDirection);
        // 俯瞰时在地形边缘外保留较淡的蓝天和云层。
        float height = abs(direction.y);
        float upperSky = smoothstep(-0.20, 0.0, direction.y);
        float blue = pow(height, 0.48) * mix(0.80, 1.0, upperSky);
        vec3 color = mix(horizonColor, zenithColor, blue);

        if (height > 0.015) {
          // 低处的云沿地平线拉长，再逐渐融入雾色。
          vec2 wind = vec2(0.018, 0.008) * time;
          vec2 point = direction.xz * vec2(1.8, 2.6) / (height + 0.16) - wind;
          float density = 0.56 * noise(point)
                        + 0.25 * noise(point * 2.03 + vec2(6.1, 1.7))
                        + 0.13 * noise(point * 4.11 + vec2(2.3, 5.1))
                        + 0.06 * noise(point * 8.39 + vec2(1.7, 3.1));
          float fade = smoothstep(0.015, 0.16, height);
          float coverage = smoothstep(0.50, 0.66, density) * fade * mix(0.60, 1.0, upperSky);
          vec3 cloud = mix(cloudShade, cloudLight, smoothstep(0.52, 0.73, density));
          color = mix(color, cloud, coverage);
        }

        gl_FragColor = vec4(color, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new Mesh(new BoxGeometry(2, 2, 2), material);
  sky.name = 'battle-sky';
  sky.frustumCulled = false;
  sky.renderOrder = 100;
  return sky;
}
