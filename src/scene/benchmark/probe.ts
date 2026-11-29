import type * as THREE from 'three';

export interface ProbeState { yaw: number; targetYaw: number; dragging: boolean; velocity: number }
export interface BenchmarkProbe {
  begin: (name: string) => void;
  end: () => unknown;
  state: () => ProbeState;
  environment: () => Record<string, unknown>;
  points: () => { id: string; x: number; y: number }[];
  setYaw: (yaw: number) => void;
  frameStart: (time: number) => void;
  frameEnd: () => void;
  wrap: (object: object, key: string, section: string) => void;
  dispose: () => void;
  record: (section: string, ms: number) => void;
}
declare global { interface Window { __GLOBE_BENCH__?: BenchmarkProbe } }

// Only installed in an explicit benchmark build. No readbacks or logging in the render loop.
export function createBenchmarkProbe(options: {
  canvas: HTMLCanvasElement;
  state: () => ProbeState;
  setYaw: (yaw: number) => void;
  scene: THREE.Scene;
  renderer: object;
  backend: string;
  points: () => { id: string; x: number; y: number }[];
  extra?: () => Record<string, unknown>;
}): BenchmarkProbe {
  type Sample = { time: number; interval: number; yaw: number; targetYaw: number; dragging: boolean; cpu: Record<string, number>; inputToRenderMs: number | null; calls: number | null; triangles: number | null };
  let active = false, name = '', lastFrame = 0, frameTime = 0, latestInput = 0, frameCpuStart = 0;
  let cpu: Record<string, number> = {};
  let samples: Sample[] = [];
  let events: Record<string, unknown>[] = [];
  const undo: (() => void)[] = [];
  const renderer = options.renderer as THREE.WebGLRenderer;
  const context = 'getContext' in renderer ? renderer.getContext() : null;
  const gl = context && typeof context.getExtension === 'function' ? context as WebGL2RenderingContext : null;
  const ext = gl?.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  const pending: WebGLQuery[] = [];
  let gpuSamples: number[] = [], query: WebGLQuery | null = null;
  let frameCount = 0;
  const input = (e: Event) => {
    const event = e as PointerEvent; const now = performance.now();
    if (event.type === 'pointermove' && options.state().dragging) latestInput = now;
    if (!active) return;
    const entry = { type: event.type, time: now, eventTime: event.timeStamp, pointerId: event.pointerId, primary: event.isPrimary, buttons: event.buttons, captured: options.canvas.hasPointerCapture(event.pointerId), x: event.clientX, y: event.clientY, ...options.state(), captureCheckpointMs: 0 };
    events.push(entry);
    queueMicrotask(() => { entry.captureCheckpointMs = performance.now() - now; });
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture']) {
    options.canvas.addEventListener(type, input, true);
    undo.push(() => options.canvas.removeEventListener(type, input, true));
  }
  const api: BenchmarkProbe = {
    state: options.state, setYaw: options.setYaw, points: options.points,
    record(section, ms) { if (active) cpu[section] = (cpu[section] || 0) + ms; },
    begin(label) { name = label; samples = []; events = []; gpuSamples = []; cpu = {}; latestInput = 0; lastFrame = 0; active = true; },
    end() { active = false; return { name, samples, events, gpuMs: gpuSamples, gpuTiming: ext ? 'EXT_disjoint_timer_query_webgl2; asynchronous, disjoint results discarded' : 'unavailable', state: options.state() }; },
    frameStart(time) { frameTime = time; frameCpuStart = performance.now(); frameCount++; },
    frameEnd() {
      if (!active) return;
      cpu.frameTotal ??= performance.now() - frameCpuStart;
      const state = options.state();
      const info = renderer.info?.render as { calls?: number; drawCalls?: number; triangles?: number } | undefined;
      samples.push({ time: frameTime, interval: lastFrame ? frameTime - lastFrame : 0, ...state, cpu, calls: info?.calls ?? info?.drawCalls ?? null, triangles: info?.triangles ?? null, inputToRenderMs: latestInput ? Math.max(0, performance.now() - latestInput) : null });
      latestInput = 0; lastFrame = frameTime;
      cpu = {};
    },
    wrap(object, key, section) {
      const target = object as Record<string, unknown>;
      const original = target[key] as (...args: unknown[]) => unknown;
      if (typeof original !== 'function') return;
      target[key] = function(this: unknown, ...args: unknown[]) {
        const start = performance.now();
        if (section === 'renderSubmission' && active && gl && ext && frameCount % 8 === 0 && pending.length < 8) { query = gl.createQuery(); if (query) gl.beginQuery(ext.TIME_ELAPSED_EXT, query); }
        try { return original.apply(this, args); }
        finally {
          if (section === 'renderSubmission' && gl && ext) {
            if (query) { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push(query); query = null; }
            while (pending[0] && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
              const completed = pending.shift()!;
              if (active && !gl.getParameter(ext.GPU_DISJOINT_EXT)) gpuSamples.push(gl.getQueryParameter(completed, gl.QUERY_RESULT) / 1e6);
              gl.deleteQuery(completed);
            }
          }
          if (active) { cpu[section] = (cpu[section] || 0) + performance.now() - start; cpu[`${section}Calls`] = (cpu[`${section}Calls`] || 0) + 1; }
        }
      };
      undo.push(() => { target[key] = original; });
    },
    environment() {
      let meshes = 0; const materials = new Set();
      options.scene.traverse(o => { const mesh = o as THREE.Mesh; if (mesh.isMesh) { meshes++; (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach(m => materials.add(m.uuid)); } });
      const rect = options.canvas.getBoundingClientRect();
      const debug = gl?.getExtension('WEBGL_debug_renderer_info');
      const gpu = debug && gl ? { vendor: gl.getParameter(debug.UNMASKED_VENDOR_WEBGL), renderer: gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) } : { renderer: 'WebGPU adapter info recorded separately when available' };
      return { backend: options.backend, browser: navigator.userAgent, deviceDpr: devicePixelRatio, actualDpr: options.canvas.width / rect.width, canvasCss: { width: rect.width, height: rect.height }, drawingBuffer: { width: options.canvas.width, height: options.canvas.height }, meshes, materials: materials.size, calls: renderer.info?.render?.calls, triangles: renderer.info?.render?.triangles, gpu, gpuTimingAvailable: !!ext, secureContext: isSecureContext, ...options.extra?.() };
    },
    dispose() { active = false; undo.reverse().forEach(fn => fn()); pending.forEach(q => gl?.deleteQuery(q)); if (window.__GLOBE_BENCH__ === api) delete window.__GLOBE_BENCH__; },
  };
  window.__GLOBE_BENCH__ = api;
  return api;
}
