import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { gameModes, STEP, normalizeYaw, type GameModeId } from '../data/gameModes';
import { createGlobeScene } from './models';
import { RotationController } from './interaction/RotationController';
import { getRotationProfile } from './interaction/rotationConfig';
import { ScenePicker } from './interaction/ScenePicker';

export interface ProjectedLabel { id: GameModeId; x: number; y: number }
export interface EngineCallbacks {
  onReady: () => void;
  onError: (message: string) => void;
  onSelect: (id: GameModeId) => void;
  onExplore: () => void;
  onFocusChange: (id: GameModeId | null) => void;
}
export class GlobeEngine {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(31, 1, 0.1, 80);
  private world!: ReturnType<typeof createGlobeScene>;
  private picker!: ScenePicker;
  private rotation = new RotationController(getRotationProfile(location.search));
  private optimized = new URLSearchParams(location.search).get('cpu') !== 'legacy';
  private resizeObserver: ResizeObserver;
  private reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  private reduced = this.reducedQuery.matches;
  private get yaw() { return this.rotation.yaw; }
  private set yaw(value: number) { this.rotation.yaw = value; }
  private get targetYaw() { return this.rotation.targetYaw; }
  private set targetYaw(value: number) { this.rotation.targetYaw = value; }
  private get velocity() { return this.rotation.velocity; }
  private set velocity(value: number) { this.rotation.velocity = value; }
  private pointer: { id: number; x: number; y: number; lastX: number; startTime: number; time: number; dragging: boolean } | null = null;
  private hovered: GameModeId | null = null;
  private selected: GameModeId | null = null;
  private homePosition = new THREE.Vector3();
  private homeTarget = new THREE.Vector3(0, 3.1, 0);
  private cameraTarget = new THREE.Vector3(0, 3.1, 0);
  private desiredPosition = new THREE.Vector3();
  private desiredTarget = new THREE.Vector3();
  private focusDirection = new THREE.Vector3(0, .28, 1).normalize();
  private focusFrames = new Map<GameModeId, { target: THREE.Vector3; size: THREE.Vector3; bounds: THREE.Box3 }>();
  private featheredView = false;
  private animation = 0;
  private lastTime = 0;
  private lastLabels = 0;
  private disposed = false;
  private failed = false;
  private envTarget!: THREE.WebGLRenderTarget;
  private cleanups: (() => void)[] = [];
  private width = 1;
  private height = 1;
  private frameTimes = new Float64Array(600);
  private frameIndex = 0;
  private frameCount = 0;
  private dirty = true;
  private matrixYaw = NaN;
  private canvasRect: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'> = { left: 0, top: 0, width: 1, height: 1 };
  private rectDirty = false;
  private pendingHover = false;
  private hoverX = 0;
  private hoverY = 0;
  private lastHover = 0;
  private labelsSuppressed = false;
  private labelAnchor = new THREE.Vector3();
  private labelSlots = new Float64Array(14);
  private framing = { left: 0, right: 0, top: 0, bottom: 0 };
  private labelNodes = new Map<GameModeId, HTMLButtonElement>();
  private labelTransforms = new Map<GameModeId, string>();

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
      this.picker = new ScenePicker(this.world.pickables, this.optimized);
      if (this.optimized) {
        this.world.root.traverse(object => { object.updateMatrix(); object.matrixAutoUpdate = false; });
        this.scene.matrixWorldAutoUpdate = false;
      }
      this.scene.updateMatrixWorld(true); this.matrixYaw = this.yaw;
    } catch (error) { this.picker?.dispose(); this.world?.dispose(); this.envTarget?.dispose(); this.renderer.dispose(); throw error; }
    for (const mode of gameModes) {
      const button = document.createElement('button'); button.className = 'scene-label'; button.textContent = mode.title; button.dataset.mode = mode.id;
      button.setAttribute('aria-label', `探索${mode.title}`); button.hidden = true;
      button.addEventListener('click', event => {
        if (button.hidden || !this.visible(mode.id)) return;
        this.callbacks.onSelect(mode.id);
        if (event.detail === 0) this.canvas.focus({ preventScroll: true });
      });
      button.addEventListener('pointerenter', () => this.setHover(mode.id)); button.addEventListener('pointerleave', () => this.setHover(null));
      labelLayer.appendChild(button); this.labelNodes.set(mode.id, button);
    }
    this.resizeObserver = new ResizeObserver(this.resize); this.resizeObserver.observe(canvas);
    this.listen(canvas, 'pointerdown', this.pointerDown); this.listen(canvas, 'pointermove', this.pointerMove); this.listen(canvas, 'pointerup', this.pointerUp);
    this.listen(canvas, 'pointercancel', this.pointerCancel); this.listen(canvas, 'lostpointercapture', this.pointerCancel);
    this.listen(canvas, 'pointerleave', () => { if (!this.pointer) { this.pendingHover = false; this.setHover(null); } });
    this.listen(canvas, 'keydown', this.keyDown); this.listen(canvas, 'webglcontextlost', this.contextLost);
    this.listen(document, 'visibilitychange', this.visibilityChange);
    this.listen(window, 'blur', this.abortMotion);
    this.listen(window, 'scroll', () => { this.rectDirty = true; });
    this.reducedQuery.addEventListener('change', this.motionChange);
    this.resize(); this.animation = requestAnimationFrame(this.frame); callbacks.onReady();
  }
  private listen(target: EventTarget, name: string, handler: EventListenerOrEventListenerObject) { target.addEventListener(name, handler); this.cleanups.push(() => target.removeEventListener(name, handler)); }
  private motionChange = () => { this.abortMotion(); this.reduced = this.reducedQuery.matches; this.world.flakes.visible = !this.reduced; this.dirty = true; };
  private resize = () => {
    const rect = this.canvas.getBoundingClientRect(); const { width, height } = rect; if (!width || !height) return;
    this.canvasRect = rect; this.rectDirty = false;
    this.width = width; this.height = height; this.renderer.setSize(width, height, false); this.camera.aspect = width / height;
    // Frame both vertical and horizontal extents, including the ribbon and the glass crown.
    const distance = Math.max(22.3, 12.2 / (2 * Math.tan(31 * Math.PI / 360)), 12.1 / (2 * Math.tan(31 * Math.PI / 360) * this.camera.aspect));
    this.homePosition.set(0, 3.1 + distance * 0.105, distance);
    this.camera.updateProjectionMatrix(); this.updateCamera(0, true); this.lastLabels = 0; this.dirty = true;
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
    if (document.hidden) this.abortMotion();
    if (!document.hidden && !this.disposed && !this.failed) this.animation = requestAnimationFrame(this.frame);
  };
  private fail(message: string) { this.failed = true; cancelAnimationFrame(this.animation); this.pointer = null; this.velocity = 0; this.labelNodes.forEach(b => { b.hidden = true; }); this.callbacks.onError(message); }
  private frame = (time: number) => {
    if (this.disposed || this.failed || document.hidden) return;
    try {
      const dt = this.lastTime ? Math.min((time - this.lastTime) / 1000, 0.05) : 1 / 60;
      if (this.lastTime) { this.frameTimes[this.frameIndex] = time - this.lastTime; this.frameIndex = (this.frameIndex + 1) % 600; this.frameCount = Math.min(600, this.frameCount + 1); }
      this.lastTime = time;
      const moving = Math.abs(this.targetYaw - this.yaw) > 0.00001;
      const rotationStart = import.meta.env.MODE === 'benchmark' ? performance.now() : 0;
      this.rotation.update(dt, this.reduced);
      if (import.meta.env.MODE === 'benchmark') window.__GLOBE_BENCH__?.record('rotation', performance.now() - rotationStart);
      this.syncWorldTransforms();
      const cameraMoving = this.updateCamera(dt);
      if (moving) this.renderer.shadowMap.needsUpdate = true;
      if (!this.reduced) this.world.animateSnow(dt, time / 1000, this.velocity);
      const suppressLabels = this.optimized && (cameraMoving || !!this.pointer?.dragging || Math.abs(this.targetYaw - this.yaw) > .002 || Math.abs(this.velocity) > .02);
      if (suppressLabels) this.hideLabels();
      else {
        if (this.labelsSuppressed) { this.labelsSuppressed = false; this.lastLabels = 0; }
        if (time - this.lastLabels > 70 && (moving || this.dirty || this.lastLabels === 0)) { this.updateLabels(); this.lastLabels = time; }
        if (this.optimized && this.pendingHover && time - this.lastHover >= 1000 / 30 && !this.pointer) {
          this.pendingHover = false; this.lastHover = time; this.setHover(this.hit(this.hoverX, this.hoverY));
        }
      }
      if (!this.reduced || this.dirty || moving || cameraMoving) this.renderer.render(this.scene, this.camera);
      this.dirty = false; this.animation = requestAnimationFrame(this.frame);
    } catch { this.fail('雪景球暫時無法繪製。你仍可從玩法選單探索，或重新嘗試。'); }
  };
  private cacheFocusFrame(id: GameModeId) {
    if (this.focusFrames.has(id)) return;
    this.syncWorldTransforms();
    const station = this.world.stations.get(id)!;
    const inverse = station.matrixWorld.clone().invert();
    const bounds = new THREE.Box3(), part = new THREE.Box3(), relative = new THREE.Matrix4();
    station.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.computeBoundingBox();
      relative.multiplyMatrices(inverse, object.matrixWorld);
      bounds.union(part.copy(object.geometry.boundingBox!).applyMatrix4(relative));
    });
    const mode = gameModes.find(m => m.id === id)!;
    const front = new THREE.Matrix4().makeRotationY(-mode.angle).multiply(station.matrix);
    front.premultiply(this.world.root.matrixWorld);
    this.focusFrames.set(id, { target: bounds.getCenter(new THREE.Vector3()).applyMatrix4(front), size: bounds.getSize(new THREE.Vector3()), bounds });
  }
  private updateCamera(dt: number, immediate = this.reduced) {
    const focus = this.selected ? this.focusFrames.get(this.selected) : null;
    if (focus) {
      const tangent = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
      // Fit both portrait and landscape viewports without entering the glass shell.
      const distance = Math.max(6.8, focus.size.y / (2 * tangent * .5), focus.size.x / (2 * tangent * this.camera.aspect * .64)) + focus.size.z / 2;
      this.desiredTarget.copy(focus.target);
      this.desiredPosition.copy(focus.target).addScaledVector(this.focusDirection, distance);
    } else {
      this.desiredTarget.copy(this.homeTarget); this.desiredPosition.copy(this.homePosition);
    }
    const error = this.camera.position.distanceToSquared(this.desiredPosition) + this.cameraTarget.distanceToSquared(this.desiredTarget);
    if (error === 0) { this.updateViewEdges(); return false; }
    const alpha = immediate || error < .000001 ? 1 : -Math.expm1(-7 * Math.min(dt, .05));
    this.camera.position.lerp(this.desiredPosition, alpha); this.cameraTarget.lerp(this.desiredTarget, alpha);
    this.camera.lookAt(this.cameraTarget); this.camera.updateMatrixWorld(true);
    this.updateViewEdges();
    this.dirty = true;
    return true;
  }
  private updateViewEdges() {
    const feather = this.selected !== null || this.camera.position.distanceToSquared(this.homePosition) + this.cameraTarget.distanceToSquared(this.homeTarget) > .000001;
    if (feather === this.featheredView) return;
    this.featheredView = feather;
    this.canvas.classList.toggle('is-closeup', feather);
  }
  private clearFocus() {
    if (this.selected === null) return;
    this.selected = null; this.pendingHover = false; this.setHover(null); this.lastLabels = 0; this.dirty = true;
    this.world.rings.forEach(ring => { ring.visible = false; });
    this.updateCamera(0);
    this.callbacks.onFocusChange(null);
  }
  resetView() { this.rotation.cancel(); this.clearFocus(); this.dirty = true; }
  private syncWorldTransforms() {
    if (!this.optimized) { this.world.village.rotation.y = this.yaw; this.scene.updateMatrixWorld(true); return; }
    if (this.matrixYaw !== this.yaw) {
      this.world.village.rotation.y = this.yaw;
      this.world.village.updateMatrix(); this.world.village.updateMatrixWorld(true);
      this.matrixYaw = this.yaw;
    }
  }
  private hideLabels() {
    if (this.labelsSuppressed) return;
    this.labelsSuppressed = true;
    this.labelNodes.forEach(node => { if (!node.hidden) node.hidden = true; });
  }
  private hit(x: number, y: number) {
    if (this.optimized) this.syncWorldTransforms();
    if (!this.optimized || this.rectDirty) { this.canvasRect = this.canvas.getBoundingClientRect(); this.rectDirty = false; }
    return this.picker.hit(x, y, this.canvasRect, this.camera);
  }
  private setHover(id: GameModeId | null) {
    const cursor = this.pointer?.dragging ? 'grabbing' : id ? 'pointer' : 'grab';
    if (this.optimized && this.hovered === id && this.canvas.style.cursor === cursor) return;
    this.dirty = true;
    this.hovered = id; this.canvas.style.cursor = cursor;
    this.world.rings.forEach((ring, mode) => { ring.visible = mode === id || mode === this.selected; });
  }
  private pointerDown = ((e: PointerEvent) => {
    if (!e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this.rotation.grab(); this.pendingHover = false;
    this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, startTime: e.timeStamp, time: e.timeStamp, dragging: false };
    this.canvas.setPointerCapture(e.pointerId);
  }) as EventListener;
  private pointerMove = ((e: PointerEvent) => {
    const p = this.pointer;
    if (!p || e.pointerId !== p.id) {
      if (e.pointerType === 'mouse') {
        if (this.optimized) { this.hoverX = e.clientX; this.hoverY = e.clientY; this.pendingHover = true; }
        else this.setHover(this.hit(e.clientX, e.clientY));
      }
      return;
    }
    const dx = e.clientX - p.x; const dy = e.clientY - p.y;
    let firstDrag = false;
    if (!p.dragging && Math.hypot(dx, dy) > 8) {
      if (e.pointerType === 'touch' && Math.abs(dy) > Math.abs(dx) * 1.2) { this.pointerCancel(); return; }
      p.dragging = true; this.clearFocus(); this.callbacks.onExplore(); this.setHover(null);
      firstDrag = true;
      if (this.optimized) this.hideLabels();
    }
    if (p.dragging) {
      this.rotation.drag(firstDrag ? dx : e.clientX - p.lastX, (e.timeStamp - (firstDrag ? p.startTime : p.time)) / 1000, e.timeStamp, this.reduced);
    }
    p.lastX = e.clientX; p.time = e.timeStamp;
  }) as EventListener;
  private pointerUp = ((e: PointerEvent) => {
    const p = this.pointer; if (!p || e.pointerId !== p.id) return;
    const wasDrag = p.dragging; this.pointer = null;
    this.rotation.release(e.timeStamp, wasDrag, this.reduced);
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (!wasDrag && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= 8) { const id = this.hit(e.clientX, e.clientY); if (id) { this.velocity = 0; this.callbacks.onSelect(id); } else if (this.selected) this.resetView(); this.setHover(id); }
    else if (this.optimized) { this.setHover(null); this.hoverX = e.clientX; this.hoverY = e.clientY; this.pendingHover = e.pointerType === 'mouse'; }
    else this.setHover(e.pointerType === 'mouse' ? this.hit(e.clientX, e.clientY) : null);
    this.dirty = true; this.lastLabels = 0;
  }) as EventListener;
  private resumeFocusYaw() {
    if (!this.selected) return;
    const desired = -gameModes.find(m => m.id === this.selected)!.angle;
    this.targetYaw = this.yaw + Math.atan2(Math.sin(desired - this.yaw), Math.cos(desired - this.yaw));
  }
  private pointerCancel = () => { const p = this.pointer; if (!p) return; this.pointer = null; this.rotation.cancel(); this.resumeFocusYaw(); if (this.canvas.hasPointerCapture(p.id)) this.canvas.releasePointerCapture(p.id); this.pendingHover = false; this.setHover(null); this.dirty = true; this.lastLabels = 0; };
  private abortMotion = () => { this.pointerCancel(); this.rotation.cancel(); this.resumeFocusYaw(); this.pendingHover = false; this.setHover(null); this.dirty = true; this.lastLabels = 0; };
  private keyDown = ((e: KeyboardEvent) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); this.step(e.key === 'ArrowRight' ? 1 : -1); } else if (e.key === 'Escape') this.resetView(); }) as EventListener;
  step(direction: number) { if (this.selected) this.resetView(); this.velocity = 0; this.targetYaw -= direction * STEP; this.callbacks.onExplore(); this.dirty = true; }
  focusMode(id: GameModeId) {
    this.cacheFocusFrame(id); this.rotation.cancel();
    const changed = this.selected !== id;
    this.selected = id; this.resumeFocusYaw(); this.pendingHover = false; this.setHover(null); this.lastLabels = 0; this.dirty = true;
    this.world.rings.forEach((ring, mode) => { ring.visible = mode === id; });
    this.updateCamera(0);
    if (changed) this.callbacks.onFocusChange(id);
  }
  private visible(id: GameModeId) {
    if (this.optimized) this.syncWorldTransforms();
    return this.picker.visible(id, this.world.stations.get(id)!, this.camera);
  }
  private updateLabels() {
    if (this.optimized && this.pointer?.dragging) { this.hideLabels(); return; }
    let occupied = 0;
    for (const mode of gameModes) {
      const node = this.labelNodes.get(mode.id)!; let shown = this.visible(mode.id) && !this.pointer?.dragging;
      const station = this.world.stations.get(mode.id)!;
      const anchor = this.labelAnchor.set(0, -0.08, 0.7).applyMatrix4(station.matrixWorld).project(this.camera);
      const x = (anchor.x + 1) * this.width / 2; const y = (1 - anchor.y) * this.height / 2 + 12;
      if (anchor.z > 1 || x < 45 || x > this.width - 45 || y > this.height - 30) shown = false;
      for (let i = 0; i < occupied; i++) if (Math.abs(this.labelSlots[i * 2] - x) < 100 && Math.abs(this.labelSlots[i * 2 + 1] - y) < 33) shown = false;
      if (node.hidden === shown) node.hidden = !shown;
      if (shown) { const transform = `translate(${x}px, ${y}px) translate(-50%, 0)`; if (this.labelTransforms.get(mode.id) !== transform) { node.style.transform = transform; this.labelTransforms.set(mode.id, transform); } this.labelSlots[occupied * 2] = x; this.labelSlots[occupied * 2 + 1] = y; occupied++; }
    }
  }
  // Read-only diagnostics are used by acceptance tests; input always follows production handlers.
  private focusedScreenBounds() {
    if (!this.selected) return null;
    const bounds = this.focusFrames.get(this.selected)!.bounds;
    const station = this.world.stations.get(this.selected)!;
    const point = new THREE.Vector3();
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let corner = 0; corner < 8; corner++) {
      point.set(corner & 1 ? bounds.max.x : bounds.min.x, corner & 2 ? bounds.max.y : bounds.min.y, corner & 4 ? bounds.max.z : bounds.min.z).applyMatrix4(station.matrixWorld).project(this.camera);
      const x = (point.x + 1) * this.width / 2, y = (1 - point.y) * this.height / 2;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    return { left, right, top, bottom, width: right - left, height: bottom - top };
  }
  diagnostics() {
    this.syncWorldTransforms();
    return {
      yaw: this.yaw, normalizedYaw: normalizeYaw(this.yaw), targetYaw: this.targetYaw,
      visibleModes: gameModes.filter(m => this.visible(m.id)).map(m => m.id),
      renderer: this.renderer.getContext().getParameter(this.renderer.getContext().RENDERER),
      reducedMotion: this.reduced, particles: this.world.flakes.visible,
      drawCalls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles,
      frameTimes: Array.from({ length: this.frameCount }, (_, i) => this.frameTimes[(this.frameIndex - this.frameCount + i + 600) % 600]),
      rotation: { ...this.rotation.profile, dragging: this.rotation.dragging },
      picking: this.picker.stats,
      focus: { mode: this.selected, position: this.camera.position.toArray(), target: this.cameraTarget.toArray(), homePosition: this.homePosition.toArray(), transitioning: this.camera.position.distanceToSquared(this.desiredPosition) + this.cameraTarget.distanceToSquared(this.desiredTarget) > .000001, screenBounds: this.focusedScreenBounds() },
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
    this.canvas.classList.remove('is-closeup');
    this.reducedQuery.removeEventListener('change', this.motionChange); this.labelLayer.replaceChildren();
    this.picker.dispose(); this.world.dispose(); this.envTarget.dispose(); this.renderer.dispose();
  }

  checkPickingParity(points: [number, number][]) {
    this.syncWorldTransforms();
    return points.map(([x, y]) => this.picker.parity(new THREE.Vector2(x, y), this.camera));
  }
}
