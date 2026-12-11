// 試玩展示：不用登入、不用建房間、不連伺服器，用範例玩家走一遍每種玩法的畫面。
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, PointerEvent as ReactPointerEvent } from 'react';
import { gameModes, getMode, type GameModeId } from '../data/gameModes';
import { checkZhuyinClue, parseZhuyinInitials } from '../lib/zhuyin';
import { navigate } from '../lib/navigation';

const PLAYERS = ['你', '小明', '阿花', '小美'];
const RECEIVER = '阿花', GIVER = '小美';

interface Sample { clue: React.ReactNode; answer: string }
const POOL = [
  { id: 'a', name: '手沖咖啡濾杯組', price: 'NT$ 680' },
  { id: 'b', name: '毛絨拉拉熊抱枕', price: 'NT$ 520' },
  { id: 'c', name: '香氛蠟燭禮盒', price: 'NT$ 750' },
  { id: 'd', name: '無線藍牙耳機', price: 'NT$ 990' },
];
const SAMPLES: Record<Exclude<GameModeId, 'heaven-hell'>, Sample> = {
  zhuyin: { answer: '保溫杯', clue: <><p className="be-clue" lang="zh-TW">ㄅ ㄨ ㄅ</p><p>提示：冬天喝熱茶用</p></> },
  emoji: { answer: '無線耳機', clue: <><p className="be-clue">🎧 🎵 🚇</p><p>通勤時用</p></> },
  keyword: { answer: '羊毛圍巾', clue: <p className="be-clue">溫暖 · 隨身 · 每天用</p> },
  'secret-santa': { answer: '', clue: <dl><div><dt>興趣</dt><dd>露營、拍照</dd></div><div><dt>喜歡</dt><dd>實用小物、植物</dd></div><div><dt>避開</dt><dd>香水</dd></div><div><dt>備註</dt><dd>最近在學手沖咖啡</dd></div></dl> },
  'anonymous-wishlist': { answer: '香氛蠟燭禮盒', clue: <p>請從匿名願望池推理 {RECEIVER} 的願望，系統不會標示哪件商品屬於誰。</p> },
  'draw-wishlist': {
    answer: '馬克杯', clue: <svg viewBox="0 0 800 500" className="be-canvas" role="img" aria-label="範例願望畫作：一個冒著熱氣的杯子">
      <rect width="800" height="500" fill="#fff" />
      <path d="M290 180 h200 v170 a40 40 0 0 1 -40 40 h-120 a40 40 0 0 1 -40 -40 z" fill="none" stroke="#b3542f" strokeWidth="10" strokeLinejoin="round" />
      <path d="M490 220 a50 50 0 0 1 0 100" fill="none" stroke="#b3542f" strokeWidth="10" />
      <path d="M340 150 q-20 -30 0 -60 M390 150 q-20 -30 0 -60 M440 150 q-20 -30 0 -60" fill="none" stroke="#8aa0a8" strokeWidth="7" strokeLinecap="round" />
    </svg>,
  },
};

function Steps({ names, at }: { names: string[]; at: number }) {
  return <ol className="demo-steps">{names.map((n, i) => <li key={n} className={i === at ? 'current' : i < at ? 'done' : ''}>{n}</li>)}</ol>;
}

function Lobby({ onStart }: { onStart: () => void }) {
  return <section className="be-card"><h2>房間大廳</h2><p>真實活動會在這裡分享邀請碼，等朋友加入。試玩中已經幫你準備好 3 位範例玩家。</p>
    <ul className="be-members">{PLAYERS.map((p, i) => <li key={p}><span>{p}{i === 0 ? ' · 房主' : ''}</span><span>已準備</span></li>)}</ul>
    <button className="button primary" onClick={onStart}>鎖定名單並開始</button></section>;
}

function MiniCanvas({ onInk }: { onInk: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null), last = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { const c = ref.current!.getContext('2d')!; c.fillStyle = '#fff'; c.fillRect(0, 0, 800, 500); }, []);
  const pos = (e: ReactPointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return { x: (e.clientX - r.left) * 800 / r.width, y: (e.clientY - r.top) * 500 / r.height }; };
  function move(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!last.current) return;
    const c = ref.current!.getContext('2d')!, p = pos(e);
    c.strokeStyle = '#294438'; c.lineWidth = 8; c.lineCap = 'round';
    c.beginPath(); c.moveTo(last.current.x, last.current.y); c.lineTo(p.x, p.y); c.stroke();
    last.current = p; onInk();
  }
  return <canvas ref={ref} width={800} height={500} className="be-canvas" aria-label="畫下你想要的禮物"
    onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); last.current = pos(e); }} onPointerMove={move} onPointerUp={() => { last.current = null; }} />;
}

function WishForm({ mode, onDone }: { mode: GameModeId; onDone: (summary: string) => void }) {
  const [answer, setAnswer] = useState('拉拉熊'), [symbols, setSymbols] = useState('ㄌㄌㄒ'), [inked, setInked] = useState(false), [error, setError] = useState('');
  const check = mode === 'zhuyin' ? checkZhuyinClue(answer, symbols) : null;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget), get = (k: string) => String(d.get(k) || '').trim();
    if (mode === 'zhuyin') { if (!check?.ok) return setError(check?.message || '請輸入注音開頭。'); return onDone(`${answer}（${parseZhuyinInitials(symbols).symbols.join('')}，提示：${get('hint')}）`); }
    if (mode === 'emoji') return onDone(`${get('answer')}（${get('emoji')}）`);
    if (mode === 'keyword') return onDone(`${get('answer')}（${[get('k1'), get('k2'), get('k3')].join('、')}）`);
    if (mode === 'secret-santa') return onDone(`興趣：${get('interests')}`);
    if (mode === 'anonymous-wishlist') return onDone(get('product'));
    if (!inked) return setError('請先在畫布上畫一點東西。');
    onDone(`一張畫作（答案：${get('answer')}）`);
  }
  return <section className="be-card"><h2>寫下你的願望</h2><p className="be-muted">只有你自己看得到答案；送禮者只會看到線索。</p>
    <form onSubmit={submit}>
      {mode === 'zhuyin' && <><label>想要的禮物（答案）<input value={answer} onChange={e => setAnswer(e.target.value)} required maxLength={50} /></label>
        <label>注音線索：每個字的注音開頭<input value={symbols} onChange={e => setSymbols(e.target.value)} required lang="zh-TW" /></label>
        {check && <p className={check.ok ? 'be-muted' : 'be-error'}>{check.message}</p>}
        <label>提示（送禮者會和注音開頭一起看到）<input name="hint" required maxLength={100} defaultValue="軟軟的、日本來的" /></label></>}
      {mode === 'emoji' && <><label>想要的禮物（答案）<input name="answer" required defaultValue="拉拉熊" /></label><label>Emoji 線索<input name="emoji" required defaultValue="🧸🟤😴" /></label></>}
      {mode === 'keyword' && <><label>想要的禮物（答案）<input name="answer" required defaultValue="拉拉熊" /></label><div className="be-grid">{['軟綿綿', '可以抱', '懶洋洋'].map((k, i) => <label key={k}>關鍵字 {i + 1}<input name={`k${i + 1}`} required defaultValue={k} /></label>)}</div></>}
      {mode === 'secret-santa' && <><label>興趣<input name="interests" defaultValue="動漫、睡覺" /></label><label>喜歡的禮物類型<input name="likes" defaultValue="絨毛玩偶、文具" /></label><label>請避開<input name="avoid" defaultValue="零食" /></label></>}
      {mode === 'anonymous-wishlist' && <><label>商品名稱<input name="product" required defaultValue="毛絨拉拉熊抱枕" /></label><label>商品連結<input name="url" type="url" defaultValue="https://example.com/rilakkuma" /></label></>}
      {mode === 'draw-wishlist' && <><MiniCanvas onInk={() => setInked(true)} /><label>這是什麼（答案）<input name="answer" required defaultValue="拉拉熊" /></label></>}
      {error && <p className="be-error">{error}</p>}
      <button className="button primary">提交願望</button>
    </form></section>;
}

function Task({ mode, onDone }: { mode: Exclude<GameModeId, 'heaven-hell'>; onDone: (guess: string) => void }) {
  const sample = SAMPLES[mode];
  function submit(e: FormEvent<HTMLFormElement>) { e.preventDefault(); const d = new FormData(e.currentTarget); onDone(mode === 'anonymous-wishlist' ? POOL.find(p => p.id === d.get('item'))!.name : String(d.get('guess') || '')); }
  return <section className="be-card"><h2>我的送禮任務</h2><p>請為 <strong className="be-recipient">{RECEIVER}</strong> 準備禮物。</p>{sample.clue}
    {mode === 'secret-santa' ? <button className="button primary" onClick={() => onDone('')}>我的禮物準備好了</button>
      : <form onSubmit={submit}>{mode === 'anonymous-wishlist'
        ? <div className="be-pool">{POOL.map(p => <label className="be-product" key={p.id}><input type="radio" name="item" value={p.id} required /><strong>{p.name}</strong><span>{p.price}</span></label>)}</div>
        : <label>我猜對方想要的禮物<input name="guess" required maxLength={200} /></label>}
        <button className="button primary">提交猜測，進入交換</button></form>}</section>;
}

function Reveal({ mode, wish, guess }: { mode: Exclude<GameModeId, 'heaven-hell'>; wish: string; guess: string }) {
  const { answer } = SAMPLES[mode], correct = answer && guess.replace(/\s/g, '') === answer;
  return <section className="be-card"><h2>正式揭曉 🎉</h2>
    <article className="be-product"><h3>你 → {RECEIVER}</h3>{answer ? <><p>{RECEIVER} 的願望答案：<strong>{answer}</strong></p><p>你的猜測：{guess} · {correct ? '✅ 猜中了！' : '❌ 差一點'}</p></> : <p>你是 {RECEIVER} 的小天使，禮物已送達。</p>}</article>
    <article className="be-product"><h3>{GIVER} → 你</h3><p>你的願望：{wish}</p><p>原來你的{mode === 'secret-santa' ? '小天使' : '送禮者'}是 <strong>{GIVER}</strong>！</p></article></section>;
}

function HeavenHellDemo({ step, setStep }: { step: number; setStep: (n: number) => void }) {
  const [rolling, setRolling] = useState<string[] | null>(null), [result, setResult] = useState<string[] | null>(null);
  const labels = ['H1', 'H2', 'H3', 'H4'], hells = ['X1', 'X2', 'X3', 'X4'];
  function draw() {
    let n = 0;
    const pick = () => [labels[1 + Math.floor(Math.random() * 3)], hells[1 + Math.floor(Math.random() * 3)]];
    const t = setInterval(() => { setRolling(pick()); if (++n > 12) { clearInterval(t); setRolling(null); setResult(pick()); } }, 90);
  }
  if (step === 1) return <section className="be-card"><h2>準備兩份禮物</h2><p>每人準備一份好禮物（天堂）和一份搞怪禮物（地獄），並在實體禮物貼上編號。</p>
    <div className="be-grid"><div className="be-product"><h3>天堂禮物 · H1</h3><label>私人備註<textarea defaultValue="質感保溫瓶" /></label></div><div className="be-product"><h3>地獄禮物 · X1</h3><label>私人備註<textarea defaultValue="一整箱的蒟蒻" /></label></div></div>
    <button className="button primary" onClick={() => setStep(2)}>開始抽籤</button></section>;
  if (step === 2) { const shown = result || rolling; return <section className="be-card"><h2>天堂與地獄</h2><div className="be-draw-stage be-drop" aria-live="polite">{shown ? <><div className="be-gift be-heaven"><span>天堂</span><strong>{shown[0]}</strong></div><div className="be-gift be-hell"><span>地獄</span><strong>{shown[1]}</strong></div></> : <p>搖出你的兩份驚喜</p>}</div>
    {result ? <button className="button primary" onClick={() => setStep(3)}>看看是誰的禮物</button> : <button className="button primary" disabled={!!rolling} onClick={draw}>{rolling ? '抽籤中…' : '搖一搖／抽禮物'}</button>}</section>; }
  const owner = (l: string) => PLAYERS[Number(l[1]) - 1];
  return <section className="be-card"><h2>正式揭曉 🎉</h2>{result && <><article className="be-product"><h3>天堂 {result[0]}</h3><p>來自 {owner(result[0])} 的好禮物</p></article><article className="be-product"><h3>地獄 {result[1]}</h3><p>來自 {owner(result[1])} 的搞怪禮物 😈</p></article></>}</section>;
}

export function DemoPage({ initialMode }: { initialMode: string }) {
  const [mode, setMode] = useState<GameModeId>(gameModes.some(m => m.id === initialMode) ? initialMode as GameModeId : 'zhuyin');
  const [step, setStep] = useState(0), [wish, setWish] = useState(''), [guess, setGuess] = useState('');
  const info = getMode(mode), hh = mode === 'heaven-hell';
  function choose(id: GameModeId) { setMode(id); setStep(0); setWish(''); setGuess(''); history.replaceState(null, '', `/demo?mode=${id}`); }
  return <div className="be-room">
    <section className="be-card"><p className="be-eyebrow">試玩模式 · 不會儲存任何資料</p><h1>{info.title}</h1><p>{info.description}</p>
      <label>換一種玩法<select value={mode} onChange={e => choose(e.target.value as GameModeId)}>{gameModes.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
      <Steps names={hh ? ['大廳', '準備禮物', '抽籤', '揭曉'] : ['大廳', '寫願望', '送禮任務', '揭曉']} at={step} />
      <div className="be-actions">{step > 0 && <button className="text-button" onClick={() => choose(mode)}>重新試玩</button>}<button className="button" onClick={() => navigate(`/create?mode=${mode}`)}>用這個玩法建立真的房間</button></div></section>
    {step === 0 && <Lobby onStart={() => setStep(1)} />}
    {hh && step > 0 && <HeavenHellDemo step={step} setStep={setStep} />}
    {!hh && step === 1 && <WishForm key={mode} mode={mode} onDone={w => { setWish(w); setStep(2); }} />}
    {!hh && step === 2 && <Task mode={mode} onDone={g => { setGuess(g); setStep(3); }} />}
    {!hh && step === 3 && <Reveal mode={mode} wish={wish} guess={guess} />}
  </div>;
}
