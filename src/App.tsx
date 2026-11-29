import { useEffect, useRef, useState } from 'react';
import { Gift, Snowflake, ChevronLeft, ChevronRight, MoveHorizontal, X, Check, Sparkles, List, CircleHelp, MousePointer2, Heart, Paintbrush, Mail, Search, Smile, Blocks, HeartHandshake } from 'lucide-react';
import { gameModes, getMode, type GameModeId } from './data/gameModes';
import { SnowGlobeCanvas, type GlobeCommands } from './scene/SnowGlobeCanvas';

const modeIcons = [Gift, Blocks, Smile, Search, HeartHandshake, Mail, Paintbrush];
export function App() {
  const commands = useRef<GlobeCommands | null>(null);
  const [preview, setPreview] = useState<GameModeId | null>(null);
  const [selected, setSelected] = useState<GameModeId | null>(null);
  const [explored, setExplored] = useState<Set<GameModeId>>(new Set());
  const [interacted, setInteracted] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const help = useRef<HTMLDialogElement>(null);
  const closePanel = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const listButton = useRef<HTMLButtonElement>(null);
  const mode = preview ? getMode(preview) : null;
  const activeIndex = mode ? gameModes.indexOf(mode) : 0;
  const ModeIcon = modeIcons[activeIndex];

  function openMode(id: GameModeId, rotate = false) {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (rotate) commands.current?.focusMode(id);
    setPreview(id); setInteracted(true); setListOpen(false); setNotice('');
    setExplored(previous => new Set([...previous, id]));
  }
  function dismissPanel() { setPreview(null); setNotice(''); requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true })); }
  useEffect(() => { if (preview) { closePanel.current?.focus({ preventScroll: true }); if (window.matchMedia('(max-width: 700px)').matches) panel.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); } }, [preview]);
  useEffect(() => { if (helpOpen && !help.current?.open) help.current?.showModal(); else if (!helpOpen && help.current?.open) help.current?.close(); }, [helpOpen]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !help.current?.open) { setPreview(null); setListOpen(false); setNotice(''); requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true })); } };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);

  return <div className="site-shell">
    <header className="site-header">
      <a className="brand" href="#home" aria-label="GiftExchange 首頁"><span className="brand-symbol"><Gift size={23} strokeWidth={1.5} /></span><span>GiftExchange<span className="brand-dot">.</span></span></a>
      <nav aria-label="主要導覽">
        <button className={`nav-link ${listOpen ? 'active' : ''}`} ref={listButton} aria-label="玩法一覽" aria-expanded={listOpen} aria-controls="mode-menu" onClick={() => setListOpen(!listOpen)}><List size={16} /><span>玩法一覽</span></button>
        <button className="nav-link" aria-label="如何開始" onClick={() => setHelpOpen(true)}><CircleHelp size={16} /><span>如何開始</span></button>
        <span className="nav-divider" />
        <span className="season-note"><Snowflake size={15} /> A season of giving</span>
      </nav>
    </header>

    {listOpen && <><button className="menu-backdrop" tabIndex={-1} aria-label="關閉玩法選單" onClick={() => setListOpen(false)} /><div className="mode-menu" id="mode-menu" aria-label="無障礙玩法選單">
      <div className="menu-heading"><span>找到你的交換方式</span><button className="icon-button" aria-label="關閉玩法選單" onClick={() => { setListOpen(false); listButton.current?.focus(); }}><X size={18} /></button></div>
      <p>也可以用鍵盤直接選擇，雪景球會轉向對應物件。</p>
      {gameModes.map((m, i) => { const Icon = modeIcons[i]; return <button className="mode-menu-item" key={m.id} onClick={() => openMode(m.id, true)}><Icon size={19} /><span>{m.title}<small>{m.object}</small></span>{selected === m.id && <Check size={17} aria-label="已選擇" />}</button>; })}
    </div></>}

    <main id="home" className={`hero ${preview ? 'has-preview' : ''}`}>
      <div className="ambient ambient-one" /><div className="ambient ambient-two" />
      <section className="hero-copy" aria-label="歡迎來到交換禮物小村落">
        {!mode ? <div className="intro-copy">
          <div className="eyebrow"><span className="eyebrow-line" /> A LITTLE CHRISTMAS MAGIC</div>
          <h1>把心意，<br />藏進一場<span className="serif-accent">驚喜</span><span className="title-period">。</span></h1>
          <p className="hero-description">今年，換一種方式交換禮物。<br />轉動雪景球，在小小的聖誕村裡，<br />找到屬於你們的那份快樂。</p>
          <button className="button primary explore-button" onClick={() => { commands.current?.step(1); setInteracted(true); document.querySelector<HTMLCanvasElement>('canvas')?.focus({ preventScroll: true }); }}><Sparkles size={18} />轉動，發現驚喜</button>
          <button className="secondary-action" onClick={() => setHelpOpen(true)}>第一次交換禮物？從這裡開始</button>
          <div className="tiny-promise"><Heart size={14} /><span>禮物有大小，心意沒有。</span></div>
        </div> : <section ref={panel} className="mode-panel" aria-labelledby="mode-title" data-mode-id={mode.id}>
          <div className="panel-top"><span className="eyebrow">VILLAGE DISCOVERY · {String(activeIndex + 1).padStart(2, '0')}</span><button ref={closePanel} className="icon-button" onClick={dismissPanel} aria-label="關閉玩法介紹"><X size={20} /></button></div>
          <div className="mode-emblem"><ModeIcon size={30} strokeWidth={1.5} /></div>
          <p className="mode-mood">{mode.mood}</p><h2 id="mode-title">{mode.title}</h2><p className="mode-subtitle">{mode.subtitle}</p>
          <p className="mode-description">{mode.description}</p>
          <ol className="mode-rules">{mode.rules.map(rule => <li key={rule}>{rule}</li>)}</ol>
          <button className={`button ${selected === mode.id ? 'chosen' : 'primary'}`} onClick={() => { setSelected(mode.id); setNotice('活動建立功能尚未開放。已在本頁記住你選擇的玩法。'); }}>
            {selected === mode.id ? <><Check size={18} />已選擇此玩法</> : <><Gift size={18} />選擇此玩法</>}
          </button>
          <p className="selection-notice" role="status">{notice || '先找到喜歡的玩法，活動建立功能即將到來。'}</p>
          <button className="text-button" onClick={dismissPanel}>繼續探索小村落</button>
        </section>}
      </section>

      <section className="globe-section" aria-label="旋轉雪景球，探索七種玩法">
        <div className="globe-top-note"><span className="sparkle-mark">✧</span> SHAKE UP THE WAY YOU GIVE <span className="sparkle-mark">✧</span></div>
        <div className="globe-stage">
          <div className="globe-shadow" />
          <SnowGlobeCanvas commandsRef={commands} onSelect={id => openMode(id)} onExplore={() => setInteracted(true)} onFallback={() => setListOpen(true)} selected={preview || selected} />
          <div className={`first-hint ${interacted ? 'hint-used' : ''}`} aria-hidden="true"><MoveHorizontal size={21} /><span>輕輕拖曳，轉出驚喜</span></div>
        </div>
        <div className="globe-controls">
          <button className="rotation-button" aria-label="向左旋轉雪景球" onClick={() => commands.current?.step(-1)}><ChevronLeft size={21} /></button>
          <div className="control-caption"><span>一個小村落，七種小驚喜</span><small><MoveHorizontal size={13} />拖曳旋轉・點選物件探索</small></div>
          <button className="rotation-button" aria-label="向右旋轉雪景球" onClick={() => commands.current?.step(1)}><ChevronRight size={21} /></button>
        </div>
        <div className="discovery-count" aria-live="polite"><span className="discovery-dots" aria-hidden="true">{gameModes.map(m => <i key={m.id} className={explored.has(m.id) ? 'discovered' : ''} />)}</span>已探索 {explored.size} / 7 種玩法</div>
      </section>
    </main>
    <footer className="site-footer"><span>SMALL GIFTS. WARM CONNECTIONS.</span><span className="footer-center"><Snowflake size={14} /> 讓每一次交換，都多一點溫度。</span><span>2026 CHRISTMAS EDITION</span></footer>

    <dialog className="help-dialog" ref={help} aria-labelledby="help-title" onClose={() => setHelpOpen(false)} onClick={e => { if (e.target === e.currentTarget) { const rect = e.currentTarget.getBoundingClientRect(); if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) setHelpOpen(false); } }}>
      <button className="icon-button dialog-close" onClick={() => setHelpOpen(false)} aria-label="關閉操作說明"><X size={20} /></button>
      <div className="mode-emblem"><Snowflake size={30} strokeWidth={1.5} /></div><p className="eyebrow">A SMALL GUIDE TO BIG SURPRISES</p><h2 id="help-title">驚喜，從轉動開始。</h2>
      <div className="help-step"><MoveHorizontal /><div><h3>轉一轉，逛逛村落</h3><p>滑鼠或手指水平拖曳雪景球，探索藏在另一面的物件。也可用左右按鈕或方向鍵旋轉。</p></div></div>
      <div className="help-step"><MousePointer2 /><div><h3>點一點，認識玩法</h3><p>點選看得見的物件或名稱，閱讀規則。關閉介紹後，可以從原本的角度繼續逛。</p></div></div>
      <div className="help-step"><Gift /><div><h3>挑一種，留下心意</h3><p>按下「選擇此玩法」記住你的選擇。目前開放玩法探索，活動建立、登入及多人房間尚未開放。</p></div></div>
      <button className="button primary" onClick={() => { setHelpOpen(false); document.querySelector<HTMLCanvasElement>('canvas')?.focus({ preventScroll: true }); }}>準備好探索了</button>
    </dialog>
  </div>;
}
