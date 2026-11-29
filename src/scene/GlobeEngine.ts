import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { gameModes, STEP, normalizeYaw, type GameModeId } from '../data/gameModes';
import { createGlobeScene } from './models';

export interface ProjectedLabel { id: GameModeId; x: number; y: number }
export interface EngineCallbacks {
  onReady: () => void;
  onError: (message: string) => void;
  onSelect: (id: GameModeId) => void;
  onExplore: () => void;
}
export class GlobeEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(31, 1, 0.1, 80);
  private world: ReturnType<typeof createGlobeScene>;
  private raycaster = new THREE.Raycaster();
  private resizeObserver: ResizeObserver;
  private reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  private reduced = this.reducedQuery.matches;
  private yaw = 0;
  private targetYaw = 0;
  private velocity = 0;
  private pointer: { id: number; x: number; y: number; lastX: number; time: number; dragging: boolean } | null = null;
  private hovered: GameModeId | null = null;
  private selected: GameModeId | null = null;
  private animation = 0;
  private lastTime = 0;
  private lastLabels = 0;
  private disposed = false;
  private failed = false;
  private envTarget: THREE.WebGLRenderTarget;
  private cleanups: (() => void)[] = [];
  private width = 1;
  private height = 1;
  private frameTimes: number[] = [];
  private dirty = true;
  private framing = { left: 0, right: 0, top: 0, bottom: 0 };
  private labelNodes = new Map<GameModeId, HTMLButtonElement>();

  constructor(private canvas: HTMLCanvasElement, private labelLayer: HTMLDivElement, private callbacks: EngineCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    try {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.innerWidth < 600 ? 1.5 : 1.75));
      this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.shadowMap.autoUpdate = false; this.renderer.shadowMap.needsUpdate = true;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 0.92;
      this.renderer.setClearColor(0x000000, 0);
      const pmrem = new THREE.PMREMGenerator(this.renderer); const room = new RoomEnvironment();
      this.envTarget = pmrem.fromScene(room, 0.06); this.scene.environment = this.envTarget.texture; this.scene.environmentIntensity = 0.5; room.dispose(); pmrem.dispose();
      this.camera.position.set(0, 6, 26); this.camera.lookAt(0, 3.3, 0);
      this.scene.add(new THREE.HemisphereLight('#f0f5ff', '#ac9f8e', 1.3));
      const sun = new THREE.DirectionalLight('#fff0d9', 2.1); sun.position.set(-7, 11, 8); sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = -7; sun.shadow.camera.right = 7; sun.shadow.camera.top = 9; sun.shadow.camera.bottom = -6; sun.shadow.normalBias = 0.035; this.scene.add(sun);
      const fill = new THREE.DirectionalLight('#c9def5', 0.8); fill.position.set(7, 7, -4); this.scene.add(fill);
      const warm = new THREE.PointLight('#ffca79', 4, 8, 2); warm.position.set(0, 3, 2.2); this.scene.add(warm);
      this.world = createGlobeScene(); this.scene.add(this.world.root); this.world.flakes.visible = !this.reduced;
    } catch (error) { this.renderer.dispose(); throw error; }
    for (const mode of gameModes) {
      const button = document.createElement('button'); button.className = 'scene-label'; button.textContent = mode.title; button.dataset.mode = mode.id;
      button.setAttribute('aria-label', `探索${mode.title}`); button.hidden = true;
      button.addEventListener('click', () => { if (!button.hidden && this.visible(mode.id)) this.callbacks.onSelect(mode.id); });
      button.addEventListener('pointerenter', () => this.setHover(mode.id)); button.addEventListener('pointerleave', () => this.setHover(null));
      labelLayer.appendChild(button); this.labelNodes.set(mode.id, button);
    }
    this.resizeObserver = new ResizeObserver(this.resize); this.resizeObserver.observe(canvas);
    this.listen(canvas, 'pointerdown', this.pointerDown); this.listen(canvas, 'pointermove', this.pointerMove); this.listen(canvas, 'pointerup', this.pointerUp);
    this.listen(canvas, 'pointercancel', this.pointerCancel); this.listen(canvas, 'lostpointercapture', this.pointerCancel);
    this.listen(canvas, 'pointerleave', () => { if (!this.pointer) this.setHover(null); });
    this.listen(canvas, 'keydown', this.keyDown); this.listen(canvas, 'webglcontextlost', this.contextLost);
    this.listen(document, 'visibilitychange', this.visibilityChange);
    this.reducedQuery.addEventListener('change', this.motionChange);
    this.resize(); this.animation = requestAnimationFrame(this.frame); callbacks.onReady();
  }
  private listen(target: EventTarget, name: string, handler: EventListenerOrEventListenerObject) { target.addEventListener(name, handler); this.cleanups.push(() => target.removeEventListener(name, handler)); }
  private motionChange = () => { this.reduced = this.reducedQuery.matches; this.velocity = 0; this.world.flakes.visible = !this.reduced; this.dirty = true; };
  private resize = () => {
    const { width, height } = this.canvas.getBoundingClientRect(); if (!width || !height) return;
    this.width = width; this.height = height; this.renderer.setSize(width, height, false); this.camera.aspect = width / height;
    // Frame both vertical and horizontal extents, including the ribbon and the glass crown.
    const distance = Math.max(22.3, 12.2 / (2 * Math.tan(31 * Math.PI / 360)), 12.1 / (2 * Math.tan(31 * Math.PI / 360) * this.camera.aspect));
    this.camera.position.set(0, 3.1 + distance * 0.105, distance); this.camera.lookAt(0, 3.1, 0); this.camera.updateProjectionMatrix(); this.lastLabels = 0; this.dirty = true;
    this.camera.updateMatrixWorld(true);
    const projected: THREE.Vector3[] = [];
    for (let a = 0; a < 64; a++) {
      const az = a / 64 * Math.PI * 2;
      for (let p = 0; p <= 24; p++) { const polar = p / 24 * Math.acos(-2.65 / 5.35); projected.push(new THREE.Vector3(Math.sin(polar) * Math.sin(az) * 5.35, 2.65 + Math.cos(polar) * 5.35, Math.sin(polar) * Math.cos(az) * 5.35).project(this.camera)); }
      projected.push(new THREE.Vector3(Math.sin(az) * 4.98, -1.08, Math.cos(az) * 4.98).project(this.camera));
    }
    this.framing = { left: Math.min(...projected.map(p => (p.x + 1) * width / 2)), right: Math.max(...projected.map(p => (p.x + 1) * width / 2)), top: Math.min(...projected.map(p => (1 - p.y) * height / 2)), bottom: Math.max(...projected.map(p => (1 - p.y) * height / 2)) };
  };
  private contextLost = (event: Event) => { event.preventDefault(); this.fail('3D 畫面連線中斷，請重新載入雪景球，或使用玩法選單。'); };
  private visibilityChange = () => {
    cancelAnimationFrame(this.animation); this.lastTime = 0;
    if (!document.hidden && !this.disposed && !this.failed) this.animation = requestAnimationFrame(this.frame);
  };
  private fail(message: string) { this.failed = true; cancelAnimationFrame(this.animation); this.pointer = null; this.velocity = 0; this.labelNodes.forEach(b => { b.hidden = true; }); this.callbacks.onError(message); }
  private frame = (time: number) => {
    if (this.disposed || this.failed || document.hidden) return;
    try {
      const dt = this.lastTime ? Math.min((time - this.lastTime) / 1000, 0.05) : 1 / 60;
      if (this.lastTime && this.frameTimes.length < 600) this.frameTimes.push(time - this.lastTime);
      this.lastTime = time;
      const moving = Math.abs(this.targetYaw - this.yaw) > 0.00001;
      if (!this.pointer && !this.reduced) { this.targetYaw += this.velocity * dt; this.velocity *= Math.exp(-7 * dt); }
      this.yaw += (this.targetYaw - this.yaw) * (this.reduced ? 1 : 1 - Math.exp(-15 * dt));
      this.world.village.rotation.y = this.yaw; this.scene.updateMatrixWorld(true);
      if (moving) this.renderer.shadowMap.needsUpdate = true;
      if (!this.reduced) this.world.animateSnow(dt, time / 1000, this.velocity);
      if (time - this.lastLabels > 70 && (moving || this.dirty || this.lastLabels === 0)) { this.updateLabels(); this.lastLabels = time; }
      if (!this.reduced || this.dirty || moving) this.renderer.render(this.scene, this.camera);
      this.dirty = false; this.animation = requestAnimationFrame(this.frame);
    } catch { this.fail('雪景球暫時無法繪製。你仍可從玩法選單探索，或重新嘗試。'); }
  };
  private modeFromObject(object: THREE.Object3D): GameModeId | null { return object.userData.modeId ?? null; }
  private hit(x: number, y: number) {
    const rect = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2((x - rect.left) / rect.width * 2 - 1, -(y - rect.top) / rect.height * 2 + 1), this.camera);
    const nearest = this.raycaster.intersectObjects(this.world.pickables, false)[0];
    return nearest ? this.modeFromObject(nearest.object) : null;
  }
  private setHover(id: GameModeId | null) {
    this.dirty = true;
    this.hovered = id; this.canvas.style.cursor = this.pointer?.dragging ? 'grabbing' : id ? 'pointer' : 'grab';
    this.world.rings.forEach((ring, mode) => { ring.visible = mode === id || mode === this.selected; });
  }
  private pointerDown = ((e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.velocity = 0; this.targetYaw = this.yaw; this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, time: e.timeStamp, dragging: false };
    this.canvas.setPointerCapture(e.pointerId);
  }) as EventListener;
  private pointerMove = ((e: PointerEvent) => {
    const p = this.pointer;
    if (!p || e.pointerId !== p.id) { if (e.pointerType === 'mouse') this.setHover(this.hit(e.clientX, e.clientY)); return; }
    const dx = e.clientX - p.x; const dy = e.clientY - p.y;
    if (!p.dragging && Math.hypot(dx, dy) > 8) {
      if (e.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx) * 1.2) { this.pointerCancel(); return; }
      p.dragging = true; this.callbacks.onExplore(); this.setHover(null);
    }
    if (p.dragging) {
      const delta = (e.clientX - p.lastX) * 0.008; this.targetYaw += delta;
      this.velocity = this.reduced ? 0 : THREE.MathUtils.clamp(delta / Math.max((e.timeStamp - p.time) / 1000, 0.016), -3, 3);
    }
    p.lastX = e.clientX; p.time = e.timeStamp;
  }) as EventListener;
  private pointerUp = ((e: PointerEvent) => {
    const p = this.pointer; if (!p || e.pointerId !== p.id) return;
    const wasDrag = p.dragging; this.pointer = null;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (e.timeStamp - p.time > 100) this.velocity = 0;
    if (!wasDrag && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= 8) { const id = this.hit(e.clientX, e.clientY); if (id) { this.velocity = 0; this.callbacks.onSelect(id); } }
    this.setHover(e.pointerType === 'mouse' ? this.hit(e.clientX, e.clientY) : null);
  }) as EventListener;
  private pointerCancel = () => { const p = this.pointer; if (!p) return; this.pointer = null; this.velocity = 0; if (this.canvas.hasPointerCapture(p.id)) this.canvas.releasePointerCapture(p.id); this.setHover(null); };
  private keyDown = ((e: KeyboardEvent) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); this.step(e.key === 'ArrowRight' ? 1 : -1); } }) as EventListener;
  step(direction: number) { this.velocity = 0; this.targetYaw -= direction * STEP; this.callbacks.onExplore(); this.dirty = true; }
  focusMode(id: GameModeId) {
    const mode = gameModes.find(m => m.id === id)!;
    const desired = -mode.angle; const diff = Math.atan2(Math.sin(desired - this.targetYaw), Math.cos(desired - this.targetYaw));
    this.targetYaw += diff; this.velocity = 0; this.selected = id; this.setHover(null);
  }
  select(id: GameModeId | null) { this.selected = id; this.setHover(this.hovered); this.velocity = 0; }
  private visible(id: GameModeId) {
    const station = this.world.stations.get(id)!;
    const center = station.getWorldPosition(new THREE.Vector3());
    if (center.z < 0.35) return false;
    let hits = 0;
    for (const [x, y] of [[0, 0.65], [-0.3, 0.85], [0.3, 0.85], [0, 1.3]]) {
      const world = station.localToWorld(new THREE.Vector3(x, y, 0.2));
      this.raycaster.set(this.camera.position, world.clone().sub(this.camera.position).normalize());
      const nearest = this.raycaster.intersectObjects(this.world.pickables, false)[0];
      if (nearest && this.modeFromObject(nearest.object) === id) hits++;
    }
    return hits >= 1;
  }
  private updateLabels() {
    const occupied: { x: number; y: number }[] = [];
    for (const mode of gameModes) {
      const node = this.labelNodes.get(mode.id)!; let shown = this.visible(mode.id) && !this.pointer?.dragging;
      const station = this.world.stations.get(mode.id)!;
      const anchor = station.localToWorld(new THREE.Vector3(0, -0.08, 0.7)).project(this.camera);
      const x = (anchor.x + 1) * this.width / 2; const y = (1 - anchor.y) * this.height / 2 + 12;
      if (anchor.z > 1 || x < 45 || x > this.width - 45 || y > this.height - 30 || occupied.some(p => Math.abs(p.x - x) < 100 && Math.abs(p.y - y) < 33)) shown = false;
      node.hidden = !shown;
      if (shown) { node.style.transform = `translate(${x}px, ${y}px) translate(-50%, 0)`; occupied.push({ x, y }); }
    }
  }
  // Read-only diagnostics are used by acceptance tests; input always follows production handlers.
  diagnostics() {
    this.scene.updateMatrixWorld(true);
    return {
      yaw: this.yaw, normalizedYaw: normalizeYaw(this.yaw), targetYaw: this.targetYaw,
      visibleModes: gameModes.filter(m => this.visible(m.id)).map(m => m.id),
      renderer: this.renderer.getContext().getParameter(this.renderer.getContext().RENDERER),
      reducedMotion: this.reduced, particles: this.world.flakes.visible,
      drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles,
      frameTimes: [...this.frameTimes],
      objects: gameModes.map(m => {
        const g = this.world.stations.get(m.id)!; const pos = g.getWorldPosition(new THREE.Vector3());
        const projected = g.localToWorld(new THREE.Vector3(0, 0.8, 0.25)).project(this.camera);
        return { id: m.id, position: pos.toArray(), screen: { x: (projected.x + 1) * this.width / 2, y: (1 - projected.y) * this.height / 2 } };
      }),
      bounds: { width: this.width, height: this.height },
      framing: this.framing,
    };
  }
  dispose() {
    this.disposed = true; cancelAnimationFrame(this.animation); this.resizeObserver.disconnect(); this.cleanups.forEach(fn => fn());
    this.reducedQuery.removeEventListener('change', this.motionChange); this.labelLayer.replaceChildren();
    this.world.dispose(); this.envTarget.dispose(); this.renderer.dispose();
  }
}
