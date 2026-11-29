import type { GlobeEngine } from '../GlobeEngine';
import type * as THREE from 'three';
import { createBenchmarkProbe } from './probe';
import { MeshBVH, acceleratedRaycast, CENTER } from 'three-mesh-bvh';

export function installEngineProbe(engine: GlobeEngine, canvas: HTMLCanvasElement) {
  const e = engine as unknown as { yaw: number; targetYaw: number; velocity: number; dirty: boolean; lastLabels: number; pointer: { dragging: boolean } | null; scene: THREE.Scene; renderer: THREE.WebGLRenderer; world: { village: THREE.Group; animateSnow: (...args: unknown[]) => void }; frame: (time: number) => void; dispose: () => void; };
  const ablation = new URLSearchParams(location.search).get('ablation');
  const undoAblation: (() => void)[] = [];
  if (ablation === 'labels-off') {
    const target = engine as unknown as { updateLabels: () => void };
    const original = target.updateLabels;
    target.updateLabels = () => {};
    undoAblation.push(() => { target.updateLabels = original; });
  }
  if (ablation === 'bvh') {
    const world = e.world as typeof e.world & { pickables: THREE.Mesh[] };
    const geometries = new Set<THREE.BufferGeometry>();
    for (const mesh of world.pickables) {
      if (!geometries.has(mesh.geometry)) { mesh.geometry.boundsTree = new MeshBVH(mesh.geometry, { indirect: true, strategy: CENTER, targetLeafSize: 12 }); geometries.add(mesh.geometry); }
      const original = mesh.raycast; mesh.raycast = acceleratedRaycast;
      undoAblation.push(() => { mesh.raycast = original; });
    }
    const picker = engine as unknown as { picker: { raycaster: THREE.Raycaster } };
    picker.picker.raycaster.firstHitOnly = true;
    undoAblation.push(() => geometries.forEach(geometry => { geometry.boundsTree = undefined; }));
  }
  const probe = createBenchmarkProbe({ canvas, scene: e.scene, renderer: e.renderer, backend: 'webgl',
    state: () => ({ yaw: e.yaw, targetYaw: e.targetYaw, velocity: e.velocity, dragging: !!e.pointer?.dragging }),
    setYaw: yaw => { e.yaw = yaw; e.targetYaw = yaw; e.velocity = 0; e.dirty = true; e.lastLabels = 0; e.renderer.shadowMap.needsUpdate = true; e.world.village.rotation.y = yaw; e.scene.updateMatrixWorld(true); },
    points: () => engine.diagnostics().objects.map(o => ({ id: o.id, x: o.screen.x, y: o.screen.y })),
    extra: () => { const d = engine.diagnostics() as unknown as { rotation?: { name: string }; picking?: unknown }; return { rotationProfile: d.rotation?.name || 'legacy', picking: d.picking, shadowEnabled: e.renderer.shadowMap.enabled, shadowPolicy: e.renderer.shadowMap.autoUpdate ? 'automatic' : 'scene-motion', optimizedCpu: new URLSearchParams(location.search).get('cpu') !== 'legacy', ablation }; },
  });
  probe.wrap(e, 'hit', 'inputHit'); probe.wrap(e, 'visible', 'occlusion'); probe.wrap(e, 'updateLabels', 'labelsTotal');
  probe.wrap(e.scene, 'updateMatrixWorld', 'matrix'); probe.wrap(e.world, 'animateSnow', 'sceneAnimation'); probe.wrap(e.renderer, 'render', 'renderSubmission');
  if (!e.scene.matrixWorldAutoUpdate) probe.wrap(e.world.village, 'updateMatrixWorld', 'matrix');
  const frame = e.frame;
  e.frame = time => { probe.frameStart(time); const start = performance.now(); frame(time); probe.record('frameTotal', performance.now() - start); probe.frameEnd(); };
  const dispose = e.dispose.bind(e); e.dispose = () => { probe.dispose(); undoAblation.reverse().forEach(fn => fn()); dispose(); };
  return probe;
}
