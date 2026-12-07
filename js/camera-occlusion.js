import { Box3, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Ray, Raycaster, Vector3 } from '../lib/three/three.module.min.js';

const CELL_SIZE = 128;
const LARGE_MESH_FACES = 5000;
const RAY_EPSILON = 0.001;
const cellIndex = value => Math.floor(value / CELL_SIZE);
const cellKey = (x, z) => x + ':' + z;
const doubleSided = new MeshBasicMaterial({ side: DoubleSide });
const insideRay = new Vector3(1, 0.317, 0.618).normalize();
const UP = new Vector3(0, 1, 0);
const CORNERS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const solid = material => material?.visible && material.depthWrite && !material.transparent;
const hasSolid = material => Array.isArray(material) ? material.some(solid) : solid(material);

// Index the static map in XZ. Ground meshes are indexed by face so a short
// camera ray never tests the entire terrain. Model batches are indexed per instance.
export class CameraOcclusion {
  constructor(root) {
    this.cells = new Map();
    this.raycaster = new Raycaster();
    this.probe = new Mesh(undefined, doubleSided);
    this.localRay = new Ray();
    this.hits = [];
    this.seen = new Set();
    this.points = [new Vector3(), new Vector3(), new Vector3()];
    this.hit = new Vector3();
    this.direction = new Vector3();
    this.right = new Vector3();
    this.up = new Vector3();
    this.nearCenter = new Vector3();
    this.corners = CORNERS.map(() => new Vector3());

    root.updateMatrixWorld(true);
    const instance = new Matrix4();
    root.traverse(object => {
      if (!object.isMesh || object.isBatchedMesh || object.userData.cameraOcclusion === false) return;
      if (!hasSolid(object.material)) return;
      const geometry = object.geometry;
      const position = geometry.getAttribute('position');
      if (!position?.count) return;
      const world = object.matrixWorld.clone();
      if (object.isInstancedMesh) {
        for (let i = 0; i < object.count; i++) {
          object.getMatrixAt(i, instance);
          this.indexMesh(object, world, world.clone().multiply(instance));
        }
      } else if (Math.min(geometry.drawRange.count, geometry.index?.count ?? position.count) / 3 > LARGE_MESH_FACES) {
        this.indexFaces(object, world);
      } else {
        this.indexMesh(object, world, world);
      }
    });
  }

  add(x, z, entry) {
    const key = cellKey(x, z);
    let cell = this.cells.get(key);
    if (!cell) this.cells.set(key, cell = []);
    cell.push(entry);
  }

  indexMesh(object, world, matrix) {
    const geometry = object.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const bounds = new Box3().copy(geometry.boundingBox).applyMatrix4(matrix);
    const entry = { object, world, matrix, bounds, inverse: matrix.clone().invert() };
    for (let x = cellIndex(bounds.min.x); x <= cellIndex(bounds.max.x); x++) {
      for (let z = cellIndex(bounds.min.z); z <= cellIndex(bounds.max.z); z++) this.add(x, z, entry);
    }
  }

  indexFaces(object, world) {
    const { index, drawRange } = object.geometry;
    const position = object.geometry.getAttribute('position');
    const inverse = world.clone().invert();
    const faces = new Map();
    const [a, b, c] = this.points;
    const end = Math.min(drawRange.start + drawRange.count, index?.count ?? position.count);
    for (let i = drawRange.start; i + 2 < end; i += 3) {
      this.readFace(i, index, position);
      a.applyMatrix4(world);
      b.applyMatrix4(world);
      c.applyMatrix4(world);
      for (let x = cellIndex(Math.min(a.x, b.x, c.x)); x <= cellIndex(Math.max(a.x, b.x, c.x)); x++) {
        for (let z = cellIndex(Math.min(a.z, b.z, c.z)); z <= cellIndex(Math.max(a.z, b.z, c.z)); z++) {
          const key = cellKey(x, z);
          let entry = faces.get(key);
          if (!entry) {
            faces.set(key, entry = { object, world, inverse, faces: [] });
            this.add(x, z, entry);
          }
          entry.faces.push(i);
        }
      }
    }
  }

  readFace(i, index, position) {
    for (let j = 0; j < 3; j++) this.points[j].fromBufferAttribute(position, index ? index.getX(i + j) : i + j);
  }

  visible(entry) {
    // Gate and cutaway visibility can change after indexing the map.
    if (!entry.object.matrixWorld.equals(entry.world)) return false;
    for (let node = entry.object; node; node = node.parent) {
      if (!node.visible) return false;
    }
    return hasSolid(entry.object.material);
  }

  solidFace(entry, start) {
    const { material, geometry } = entry.object;
    if (!Array.isArray(material)) return solid(material);
    return geometry.groups.some(group => start >= group.start && start < group.start + group.count
      && solid(material[group.materialIndex]));
  }

  raycastMesh(entry, limit, minimum = 0) {
    this.probe.geometry = entry.object.geometry;
    this.probe.matrixWorld.copy(entry.matrix);
    this.raycaster.near = minimum;
    this.raycaster.far = limit;
    this.hits.length = 0;
    this.probe.raycast(this.raycaster, this.hits);
  }

  // A near-plane ray alone cannot detect an eye already wholly inside a solid mesh.
  containsSolid(point) {
    const entries = this.cells.get(cellKey(cellIndex(point.x), cellIndex(point.z)));
    if (!entries) return false;
    for (const entry of entries) {
      if (entry.faces || !entry.bounds.containsPoint(point) || !this.visible(entry)) continue;
      if (this.exitsSolid(entry, point, 1) && this.exitsSolid(entry, point, -1)) return true;
    }
    return false;
  }

  exitsSolid(entry, point, sign) {
    const ray = this.raycaster.ray;
    ray.origin.copy(point);
    ray.direction.copy(insideRay).multiplyScalar(sign);
    this.raycastMesh(entry, Infinity);
    let first;
    for (const hit of this.hits) {
      if (hit.distance < RAY_EPSILON || !this.solidFace(entry, hit.faceIndex * 3)) continue;
      if (!first || hit.distance < first.distance) first = hit;
    }
    this.localRay.copy(ray).applyMatrix4(entry.inverse);
    return first?.face.normal.dot(this.localRay.direction) > 0;
  }

  segmentClear(from, to, minimum = 0) {
    this.direction.subVectors(to, from);
    const length = this.direction.length();
    if (length < RAY_EPSILON) return true;
    const limit = length + RAY_EPSILON;
    return this.distance(from, this.direction.divideScalar(length), limit, minimum) === limit;
  }

  poseClear(position, forward, camera, near = camera.near) {
    if (this.containsSolid(position)) return false;
    const depth = near + 0.15;
    const halfHeight = Math.tan(camera.getEffectiveFOV() * Math.PI / 360) * depth;
    this.nearCenter.copy(position).addScaledVector(forward, depth);
    if (!this.segmentClear(position, this.nearCenter)) return false;
    this.right.crossVectors(forward, UP).normalize();
    if (!this.right.lengthSq()) this.right.set(1, 0, 0);
    this.up.crossVectors(this.right, forward);
    for (const [index, [x, y]] of CORNERS.entries()) {
      const corner = this.corners[index].copy(this.nearCenter)
        .addScaledVector(this.right, x * halfHeight * camera.aspect)
        .addScaledVector(this.up, y * halfHeight);
      if (!this.segmentClear(position, corner)) return false;
    }
    // Check the near plane itself for thin walls sliding between the sampled rays.
    return this.segmentClear(this.corners[0], this.corners[3])
      && this.segmentClear(this.corners[1], this.corners[2]);
  }

  distance(origin, direction, limit, minimum = 0) {
    const ray = this.raycaster.ray.set(origin, direction);
    this.seen.clear();
    let nearest = limit;
    let x = cellIndex(origin.x), z = cellIndex(origin.z);
    const stepX = Math.sign(direction.x), stepZ = Math.sign(direction.z);
    const stepDistanceX = stepX ? CELL_SIZE / Math.abs(direction.x) : Infinity;
    const stepDistanceZ = stepZ ? CELL_SIZE / Math.abs(direction.z) : Infinity;
    let nextX = stepX ? ((x + (stepX > 0 ? 1 : 0)) * CELL_SIZE - origin.x) / direction.x : Infinity;
    let nextZ = stepZ ? ((z + (stepZ > 0 ? 1 : 0)) * CELL_SIZE - origin.z) / direction.z : Infinity;
    for (;;) {
      const entries = this.cells.get(cellKey(x, z));
      if (entries) {
        for (const entry of entries) {
          if (this.seen.has(entry) || !this.visible(entry)) continue;
          this.seen.add(entry);
          if (entry.faces) {
            const { index } = entry.object.geometry;
            const position = entry.object.geometry.getAttribute('position');
            this.localRay.copy(ray).applyMatrix4(entry.inverse);
            for (const i of entry.faces) {
              if (!this.solidFace(entry, i)) continue;
              this.readFace(i, index, position);
              const [a, b, c] = this.points;
              if (!this.localRay.intersectTriangle(a, b, c, false, this.hit)) continue;
              const distance = this.hit.applyMatrix4(entry.world).distanceTo(origin);
              if (distance >= minimum && distance < nearest) nearest = distance;
            }
          } else if (ray.intersectBox(entry.bounds, this.hit) && (entry.bounds.containsPoint(origin) || this.hit.distanceTo(origin) <= nearest)) {
            this.raycastMesh(entry, nearest, minimum);
            for (const hit of this.hits) {
              if (this.solidFace(entry, hit.faceIndex * 3)) nearest = Math.min(nearest, hit.distance);
            }
          }
        }
      }
      const boundary = Math.min(nextX, nextZ);
      if (!Number.isFinite(boundary) || boundary > nearest) break;
      if (nextX <= nextZ) {
        x += stepX;
        nextX += stepDistanceX;
      } else {
        z += stepZ;
        nextZ += stepDistanceZ;
      }
    }
    return nearest;
  }
}
