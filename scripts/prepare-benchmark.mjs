import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { resolve, relative, isAbsolute } from 'node:path';

// Instrument the archived local reference, never the user's Antigravity checkout.
const root = resolve(process.argv[2]);
const withinScratch = relative(resolve('.context/rotation'), root);
if (!withinScratch || withinScratch.startsWith('..') || isAbsolute(withinScratch)) throw new Error('Only archived copies inside .context/rotation may be instrumented.');
const reference = process.argv.includes('--reference');
const read = path => readFileSync(resolve(root, path), 'utf8');
const write = (path, source) => writeFileSync(resolve(root, path), source);
if (read('src/scene/SnowGlobeCanvas.tsx').includes(reference ? "import { createBenchmarkProbe" : "import { installEngineProbe")) {
  process.stdout.write('This archived copy is already instrumented; use a fresh archive for a new baseline.\n');
  process.exit(0);
}
mkdirSync(resolve(root, 'src/scene/benchmark'), { recursive: true });
copyFileSync('src/scene/benchmark/probe.ts', resolve(root, 'src/scene/benchmark/probe.ts'));
if (!reference) {
  let source = read('src/scene/SnowGlobeCanvas.tsx');
  source = source.replace("import { GlobeEngine }", "import { installEngineProbe } from './benchmark/installEngineProbe';\nimport { GlobeEngine }");
  source = source.replace('engine.current = instance;', "if (import.meta.env.MODE === 'benchmark') installEngineProbe(instance, canvas.current);\n      engine.current = instance;");
  write('src/scene/SnowGlobeCanvas.tsx', source);
  let engine = read('src/scene/GlobeEngine.ts');
  engine = engine.replace('const moving = Math.abs', 'const rotationStart = performance.now();\n      const moving = Math.abs');
  engine = engine.replace('this.world.village.rotation.y = this.yaw;', "window.__GLOBE_BENCH__?.record('rotation', performance.now() - rotationStart);\n      this.world.village.rotation.y = this.yaw;");
  write('src/scene/GlobeEngine.ts', engine);
  copyFileSync('src/scene/benchmark/installEngineProbe.ts', resolve(root, 'src/scene/benchmark/installEngineProbe.ts'));
} else {
  let source = read('src/scene/SnowGlobeCanvas.tsx');
  source = "import { createBenchmarkProbe, type BenchmarkProbe } from './benchmark/probe';\n" + source;
  source = source.replace('let disposed = false;', 'let probe: BenchmarkProbe | null = null;\n    let disposed = false;');
  source = source.replace('let lastTime = performance.now();', `const renderer = (window as unknown as { __BENCH_RENDERER__: object }).__BENCH_RENDERER__;
        probe = createBenchmarkProbe({ canvas, scene: sceneController.scene, renderer, backend: rendererHandle.backend,
          state: () => ({ yaw: yawRef.current.currentYaw, targetYaw: yawRef.current.targetYaw, velocity: dragVelocity, dragging: movedBeyondThreshold }),
          setYaw: yaw => { yawRef.current.currentYaw = yaw; yawRef.current.targetYaw = yaw; dragVelocity = 0; },
          points: () => sceneController!.stations.map(s => { const p = s.group.localToWorld(s.localSamplePoints[0].clone()).project(sceneController!.camera); return { id: s.modeId, x: (p.x + 1) * canvas.clientWidth / 2, y: (1 - p.y) * canvas.clientHeight / 2 }; }),
        });
        probe.wrap(sceneController.scene, 'updateMatrixWorld', 'matrix');
        probe.wrap(rendererHandle, 'render', 'renderSubmission');
        probe.wrap(sceneController, 'updateFrame', 'sceneAnimation');
        probe.wrap(sceneController, 'getProjectedLabels', 'labelsTotal');
        probe.wrap(sceneController, 'pickAt', 'inputHit');
        let lastTime = performance.now();`);
  source = source.replace('const dt = Math.min((now - lastTime)', 'probe?.frameStart(now);\n          const dt = Math.min((now - lastTime)');
  source = source.replace('fpsFrames++;', 'probe?.frameEnd();\n          fpsFrames++;');
  source = source.replace('disposed = true;', 'probe?.dispose();\n      disposed = true;');
  write('src/scene/SnowGlobeCanvas.tsx', source);
  let renderer = read('src/scene/renderer/createRenderer.ts');
  renderer = renderer.replace('await renderer.init();', 'await renderer.init();\n      (window as unknown as { __BENCH_RENDERER__: object }).__BENCH_RENDERER__ = renderer;');
  renderer = renderer.replace('glRenderer.setPixelRatio(dpr);', '(window as unknown as { __BENCH_RENDERER__: object }).__BENCH_RENDERER__ = glRenderer;\n  glRenderer.setPixelRatio(dpr);');
  write('src/scene/renderer/createRenderer.ts', renderer);
  let picking = read('src/scene/interaction/globePicking.ts');
  picking = picking.replace('raycaster.far = targetDist + 0.5;', 'raycaster.far = targetDist + 0.5;\n        const queryStart = performance.now();');
  picking = picking.replace('if (hits.length === 0) {\n          isUnoccluded', "window.__GLOBE_BENCH__?.record('occlusion', performance.now() - queryStart);\n        if (hits.length === 0) {\n          isUnoccluded");
  write('src/scene/interaction/globePicking.ts', picking);
}
