import { useEffect, useRef, useState } from 'react';
import { RotateCcw, Snowflake, TriangleAlert, ZoomOut } from 'lucide-react';
import { GlobeEngine } from './GlobeEngine';
import { installEngineProbe } from './benchmark/installEngineProbe';
import type { GameModeId } from '../data/gameModes';

declare global { interface Window { __globe?: { diagnostics: () => ReturnType<GlobeEngine['diagnostics']>; checkPickingParity: GlobeEngine['checkPickingParity'] } } }
export interface GlobeCommands { step: (direction: number) => void; focusMode: (id: GameModeId) => void; resetView: () => void }
interface Props { commandsRef: React.RefObject<GlobeCommands | null>; onSelect: (id: GameModeId) => void; onExplore: () => void; onFallback: () => void }

export function SnowGlobeCanvas({ commandsRef, onSelect, onExplore, onFallback }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null); const labels = useRef<HTMLDivElement>(null); const engine = useRef<GlobeEngine | null>(null);
  const callbacks = useRef({ onSelect, onExplore });
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading'); const [error, setError] = useState(''); const [attempt, setAttempt] = useState(0);
  const [focusedMode, setFocusedMode] = useState<GameModeId | null>(null);
  useEffect(() => { callbacks.current = { onSelect, onExplore }; }, [onSelect, onExplore]);
  useEffect(() => {
    if (!canvas.current || !labels.current) return;
    let instance: GlobeEngine | undefined;
    let active = true;
    try {
      instance = new GlobeEngine(canvas.current, labels.current, {
        onReady: () => { setFocusedMode(null); setStatus('ready'); }, onError: message => { setFocusedMode(null); setError(message); setStatus('error'); },
        onSelect: id => callbacks.current.onSelect(id), onExplore: () => callbacks.current.onExplore(),
        onFocusChange: id => setFocusedMode(id),
      });
      engine.current = instance;
      if (import.meta.env.MODE === 'benchmark') installEngineProbe(instance, canvas.current);
      commandsRef.current = { step: dir => instance!.step(dir), focusMode: id => instance!.focusMode(id), resetView: () => instance!.resetView() };
      if (import.meta.env.DEV || import.meta.env.MODE === 'test' || import.meta.env.MODE === 'benchmark') window.__globe = { diagnostics: () => instance!.diagnostics(), checkPickingParity: points => instance!.checkPickingParity(points) };
    } catch { queueMicrotask(() => { if (active) { setError('此裝置目前無法開啟 3D 雪景球。你仍能透過文字選單，找到喜歡的玩法。'); setStatus('error'); } }); }
    return () => { active = false; instance?.dispose(); engine.current = null; commandsRef.current = null; delete window.__globe; };
  }, [attempt, commandsRef]);
  return <div className="globe-render" data-status={status} data-focus-mode={focusedMode || 'overview'}>
    <canvas key={attempt} ref={canvas} tabIndex={0} aria-label="互動聖誕雪景球。水平拖曳或左右方向鍵旋轉，點選物件置中放大，拖曳或按 Escape 返回全景。" />
    <div className="scene-labels" ref={labels} aria-label="目前可見的玩法" />
    {status === 'ready' && focusedMode && <button className="view-reset" aria-label="返回雪景球全景" onClick={event => { engine.current?.resetView(); if (event.detail === 0) canvas.current?.focus({ preventScroll: true }); }}><ZoomOut size={16} />返回全景</button>}
    {status === 'loading' && <div className="gpu-message" role="status"><Snowflake className="loading-flake" size={30} /><p>正在點亮聖誕村…</p></div>}
    {status === 'error' && <div className="gpu-message error-message" role="alert"><TriangleAlert size={28} /><h3>驚喜，還有另一個入口</h3><p>{error}</p><button className="button primary" onClick={onFallback}>開啟玩法選單</button><button className="text-button" onClick={() => { setStatus('loading'); setAttempt(a => a + 1); }}><RotateCcw size={16} />重新載入雪景球</button></div>}
  </div>;
}
