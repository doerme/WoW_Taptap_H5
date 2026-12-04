import { Box3, DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Ray, Raycaster, Vector3 } from '../lib/three/three.module.min.js';

const CELL_SIZE = 128;
const LARGE_MESH_FACES = 5000;
const cellIndex = value => Math.floor(value / CELL_SIZE);
const cellKey = (x, z) => x + ':' + z;
const doubleSided = new MeshBasicMaterial({ side: DoubleSide });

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
    this.end = new Vector3();

    root.updateMatrixWorld(true);
    const instance = new Matrix4();
    root.traverse(object => {
      if (!object.isMesh || object.isBatchedMesh || object.userData.cameraOcclusion === false) return;
      const materials = [].concat(object.material);
      if (!materials.some(material => !material.transparent && material.depthWrite && material.visible)) return;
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
    const entry = { object, world, matrix, bounds };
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
    return true;
  }

  distance(origin, direction, limit) {
    const ray = this.raycaster.ray;
    ray.set(origin, direction);
    this.end.copy(origin).addScaledVector(direction, limit);
    this.seen.clear();
    let nearest = limit;
    for (let x = cellIndex(Math.min(origin.x, this.end.x)); x <= cellIndex(Math.max(origin.x, this.end.x)); x++) {
      for (let z = cellIndex(Math.min(origin.z, this.end.z)); z <= cellIndex(Math.max(origin.z, this.end.z)); z++) {
        const entries = this.cells.get(cellKey(x, z));
        if (!entries) continue;
        for (const entry of entries) {
          if (this.seen.has(entry) || !this.visible(entry)) continue;
          this.seen.add(entry);
          if (entry.faces) {
            const { index } = entry.object.geometry;
            const position = entry.object.geometry.getAttribute('position');
            this.localRay.copy(ray).applyMatrix4(entry.inverse);
            for (const i of entry.faces) {
              this.readFace(i, index, position);
              const [a, b, c] = this.points;
              if (!this.localRay.intersectTriangle(a, b, c, false, this.hit)) continue;
              const distance = this.hit.applyMatrix4(entry.world).distanceTo(origin);
              if (distance < nearest) nearest = distance;
            }
          } else if (ray.intersectBox(entry.bounds, this.hit) && (entry.bounds.containsPoint(origin) || this.hit.distanceTo(origin) <= nearest)) {
            this.probe.geometry = entry.object.geometry;
            this.probe.matrixWorld.copy(entry.matrix);
            this.raycaster.far = nearest;
            this.hits.length = 0;
            this.probe.raycast(this.raycaster, this.hits);
            for (const hit of this.hits) nearest = Math.min(nearest, hit.distance);
          }
        }
      }
    }
    return nearest;
  }
}
