import * as THREE from 'three';
import { MeshBVH, CENTER, acceleratedRaycast, estimateMemoryInBytes } from 'three-mesh-bvh';
import type { GameModeId } from '../../data/gameModes';

const samplePoints = [new THREE.Vector3(0, .65, .2), new THREE.Vector3(-.3, .85, .2), new THREE.Vector3(.3, .85, .2), new THREE.Vector3(0, 1.3, .2)];

/** Exact triangle queries; the render buffers and the seven station silhouettes stay intact. */
export class ScenePicker {
  readonly raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private center = new THREE.Vector3();
  private sample = new THREE.Vector3();
  private direction = new THREE.Vector3();
  private hits: THREE.Intersection[] = [];
  private originalRaycasts = new Map<THREE.Mesh, THREE.Mesh['raycast']>();
  private trees = new Set<THREE.BufferGeometry>();
  readonly stats = { trees: 0, buildMs: 0, bytes: 0, includingGeometryBytes: 0 };

  constructor(private meshes: THREE.Object3D[], readonly accelerated: boolean) {
    if (!accelerated) return;
    const start = performance.now();
    for (const object of meshes) {
      if (!(object instanceof THREE.Mesh)) continue;
      const geometry = object.geometry;
      geometry.computeBoundingBox();
      const triangles = (geometry.index?.count || geometry.attributes.position.count) / 3;
      if (triangles < 128) continue;
      if (!this.trees.has(geometry)) {
        // indirect avoids reindexing or reordering any rendered triangle or material group.
        const tree = new MeshBVH(geometry, { indirect: true, strategy: CENTER, targetLeafSize: 12 });
        geometry.boundsTree = tree;
        this.trees.add(geometry);
        const buffers = MeshBVH.serialize(tree, { cloneBuffers: false });
        this.stats.bytes += buffers.roots.reduce((sum, buffer) => sum + buffer.byteLength, 0) + (buffers.indirectBuffer?.byteLength || 0);
        this.stats.includingGeometryBytes += estimateMemoryInBytes(tree);
      }
      this.originalRaycasts.set(object, object.raycast);
      object.raycast = acceleratedRaycast;
    }
    this.stats.trees = this.trees.size;
    this.stats.buildMs = performance.now() - start;
    this.raycaster.firstHitOnly = true;
  }

  private nearest() {
    this.hits.length = 0;
    this.raycaster.intersectObjects(this.meshes, false, this.hits);
    return this.hits[0];
  }

  hit(x: number, y: number, rect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>, camera: THREE.Camera): GameModeId | null {
    this.ndc.set((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1);
    this.raycaster.near = 0;
    this.raycaster.far = Infinity; // Never inherit a label ray's finite far plane.
    this.raycaster.setFromCamera(this.ndc, camera);
    return this.nearest()?.object.userData.modeId ?? null;
  }

  visible(id: GameModeId, station: THREE.Group, camera: THREE.Camera) {
    this.center.setFromMatrixPosition(station.matrixWorld);
    if (this.center.z < .35) return false;
    let visible = false;
    for (const point of samplePoints) {
      this.sample.copy(point).applyMatrix4(station.matrixWorld);
      this.direction.copy(this.sample).sub(camera.position);
      const distance = this.direction.length();
      this.raycaster.near = 0;
      this.raycaster.far = this.accelerated ? distance + .75 : Infinity;
      this.raycaster.set(camera.position, this.direction.multiplyScalar(1 / distance));
      if (this.nearest()?.object.userData.modeId === id) {
        visible = true;
        if (this.accelerated) return true;
      }
    }
    return visible;
  }

  /** Benchmark/test-only caller compares accelerated depth picking with original Three raycasts. */
  parity(ndc: THREE.Vector2, camera: THREE.Camera) {
    this.raycaster.near = 0; this.raycaster.far = Infinity;
    this.raycaster.setFromCamera(ndc, camera);
    const fast = this.nearest(); const accelerated = { id: fast?.object.userData.modeId ?? null, distance: fast?.distance ?? null };
    this.originalRaycasts.forEach((fn, object) => { object.raycast = fn; });
    try {
      const slow = this.nearest();
      return { accelerated, original: { id: slow?.object.userData.modeId ?? null, distance: slow?.distance ?? null } };
    } finally { this.originalRaycasts.forEach((_, object) => { object.raycast = acceleratedRaycast; }); }
  }

  dispose() {
    this.originalRaycasts.forEach((fn, object) => { object.raycast = fn; });
    this.trees.forEach(geometry => { geometry.boundsTree = undefined; });
    this.originalRaycasts.clear(); this.trees.clear();
  }
}
