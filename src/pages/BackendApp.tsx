import { useEffect,useState } from 'react';
import type { FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Gift,ArrowLeft,LogOut } from 'lucide-react';
import { gameModes,type GameModeId } from '../data/gameModes';
import { backendConfigured } from '../lib/supabase';
import { navigate } from '../lib/navigation';
import { useAuth } from '../hooks/useAuth';
import { authService } from '../services/auth.service';
import { roomService,type CreateRoomInput } from '../services/room.service';
import { json,normalizeError } from '../services/api';
import type { RoomSummary } from '../types/room.types';
import { phaseNames } from '../types/room.types';
import { RoomPage } from './RoomPage';
import { ErrorMessage } from '../components/backend/Feedback';
import './backend.css';

function LoginGate(){return <section className="be-card"><h1>回到你的活動</h1><p>請登入原本的 Email 帳號。訪客請使用當初加入活動的瀏覽器與未清除的登入狀態。</p><button className="button primary" onClick={()=>navigate('/account')}>登入／恢復身分</button><p>邀請碼不是身分復原密碼，新的訪客身分無法讀取其他人的進度。</p></section>;}
function Account({session}:{session:Session|null}){
  const[email,setEmail]=useState(session?.user.email||''),[token,setToken]=useState(''),[kind,setKind]=useState<'email'|'email_change'|null>(null),[error,setError]=useState<Error|null>(null),[busy,setBusy]=useState(false),[done,setDone]=useState(false);
  async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError(null);try{if(kind){await authService.verifyEmail(email.trim(),token.trim(),kind);setDone(true);navigate('/events');}else setKind(await authService.sendEmail(email.trim()));}catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
  return <section className="be-card be-narrow"><h1>{session?.user.is_anonymous?'綁定 Email，保留你的活動':session?'帳號與登入':'登入 GiftExchange'}</h1>
    {session?.user.is_anonymous&&<p className="be-notice">目前為訪客。清除瀏覽器資料或登出可能無法找回身分；綁定同一個 Email 後可從其他裝置登入。</p>}
    {done?<><p role="status">Email 已驗證，活動與原本身分已保留。</p><button className="button primary" onClick={()=>navigate('/events')}>查看我的活動</button></>:<form onSubmit={submit}>
      <label>Email<input type="email" required autoComplete="email" value={email} disabled={busy||Boolean(kind)} onChange={e=>setEmail(e.target.value)}/></label>
      {kind&&<><p>驗證碼已寄出，請查看信箱。本機開發可開啟 <a href="http://127.0.0.1:54324" target="_blank" rel="noreferrer">Mailpit</a>。</p><label>六位驗證碼<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={token} onChange={e=>setToken(e.target.value)}/></label></>}
      {error&&<ErrorMessage error={error}/>}<button className="button primary" disabled={busy}>{busy?'處理中…':kind?'驗證並繼續':session?.user.is_anonymous?'寄送綁定驗證碼':'寄送登入驗證碼'}</button>
      {kind&&<button type="button" className="text-button" disabled={busy} onClick={()=>{setKind(null);setToken('');}}>更換信箱／重新寄送</button>}
    </form>}
    <p>若信箱已綁定另一個帳號，本期不會自動合併身分或轉移房間。</p>
  </section>;
}
function CreateRoom(){
  const initial=new URLSearchParams(location.search).get('mode');
  const[mode,setMode]=useState<GameModeId>(gameModes.find(m=>m.id===initial)?.id||'heaven-hell'),[busy,setBusy]=useState(false),[error,setError]=useState<Error|null>(null);
  async function create(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError(null);try{
    const data=new FormData(e.currentTarget),nickname=String(data.get('nickname')).trim();const session=await authService.ensureGuest(nickname);
    const settings=mode==='heaven-hell'?{exclude_own_gifts:data.get('excludeOwn')==='on'}:mode==='anonymous-wishlist'?{max_items_per_member:Number(data.get('maxItems')),allow_sender_guess:true}:mode==='secret-santa'?{require_preferences:data.get('requirePreferences')==='on',allow_sender_guess:true}:mode==='emoji'?{max_emojis:5,allow_hint:true,allow_sender_guess:true}:{};
    const date=(key:string)=>data.get(key)?new Date(String(data.get(key))).toISOString():undefined;
    const values={p_nickname:nickname,p_name:String(data.get('name')).trim(),p_mode:mode,p_max_players:Number(data.get('maxPlayers')),p_currency:'TWD',p_settings:json(settings),...(data.get('budgetMin')?{p_budget_min:Number(data.get('budgetMin'))}:{}),...(data.get('budgetMax')?{p_budget_max:Number(data.get('budgetMax'))}:{}),...(date('joinDeadline')?{p_join_deadline:date('joinDeadline')}:{}),...(date('wishDeadline')?{p_wish_deadline:date('wishDeadline')}:{}),...(date('exchangeAt')?{p_exchange_at:date('exchangeAt')}: {})};
    const fingerprint=JSON.stringify(values),key=`giftexchange:create:${session.user.id}`;let request={fingerprint,id:crypto.randomUUID()};
    try{const previous=JSON.parse(localStorage.getItem(key)||'null');if(previous?.fingerprint===fingerprint&&typeof previous.id==='string')request=previous;}catch{/* invalid local draft */}
    localStorage.setItem(key,JSON.stringify(request));const room=await roomService.create({...values,p_request_id:request.id} as CreateRoomInput);localStorage.removeItem(key);navigate(`/room/${room.room_id}`);
  }catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
  return <section className="be-card"><p className="be-eyebrow">A LITTLE CHRISTMAS GATHERING</p><h1>建立交換禮物房間</h1><form onSubmit={create}><fieldset disabled={busy}>
    <div className="be-grid"><label>你的暱稱<input name="nickname" required maxLength={50} autoComplete="nickname" placeholder="朋友認得的名字"/></label><label>活動名稱<input name="name" required maxLength={100} defaultValue="聖誕交換禮物"/></label></div>
    <label>交換方式<select aria-label="交換方式" value={mode} onChange={e=>setMode(e.target.value as GameModeId)}>{gameModes.map(m=><option key={m.id} value={m.id}>{m.title}</option>)}</select></label>
    <div className="be-grid"><label>人數上限<input name="maxPlayers" type="number" min={2} max={50} defaultValue={8} required/></label><label>最低預算（TWD）<input name="budgetMin" type="number" min={0} step=".01"/></label><label>最高預算（TWD）<input name="budgetMax" type="number" min={0} step=".01"/></label></div>
    <div className="be-grid"><label>加入截止（選填）<input name="joinDeadline" type="datetime-local"/></label><label>願望截止（選填）<input name="wishDeadline" type="datetime-local"/></label><label>交換時間（選填）<input name="exchangeAt" type="datetime-local"/></label></div>
    {mode==='heaven-hell'&&<label className="be-check"><input name="excludeOwn" type="checkbox" defaultChecked/>不抽到自己提供的禮物</label>}
    {mode==='anonymous-wishlist'&&<label>每人商品數量上限<select name="maxItems" defaultValue="1"><option>1</option><option>2</option><option>3</option></select></label>}
    {mode==='secret-santa'&&<label className="be-check"><input name="requirePreferences" type="checkbox"/>配對前先收集偏好</label>}
    <label className="be-check"><input type="checkbox" required/>我了解房主揭曉後，同房成員可查看配對、願望答案與猜測結果。</label>
    <p className="be-muted">2 人活動可運作，但彼此的送禮身分在邏輯上可推知。訪客房主建議在分享前綁定 Email。</p>
    {error&&<ErrorMessage error={error}/>}<button className="button primary" type="submit">{busy?'正在建立…':'建立房間'}</button>
  </fieldset></form></section>;
}
function JoinRoom({code}:{code:string}){
 const[busy,setBusy]=useState(false),[error,setError]=useState<Error|null>(null);
 async function join(e:FormEvent<HTMLFormElement>){e.preventDefault();const data=new FormData(e.currentTarget);setBusy(true);setError(null);try{const nickname=String(data.get('nickname')).trim();await authService.ensureGuest(nickname);const room=await roomService.join(String(data.get('code')),nickname);navigate(`/room/${room.room_id}`);}catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
 return <section className="be-card be-narrow"><h1>加入朋友的房間</h1><form onSubmit={join}><fieldset disabled={busy}><label>8 位邀請碼<input name="code" defaultValue={code} required minLength={8} maxLength={8} autoCapitalize="characters" pattern="[A-HJ-NP-Za-hj-np-z2-9]{8}"/></label><label>你的暱稱<input name="nickname" required maxLength={50} autoComplete="nickname"/></label><p className="be-notice">揭曉前收禮者不知道送禮者。房主揭曉後，同房成員可查看配對、願望答案及猜測結果。</p><p>以訪客加入後，請保留這個瀏覽器的登入狀態；綁定 Email 後可跨裝置恢復。</p>{error&&<ErrorMessage error={error}/>}<button className="button primary">{busy?'正在加入…':'加入房間'}</button></fieldset></form><button className="text-button" onClick={()=>navigate('/account')}>已有活動？先登入原本帳號</button></section>;
}
function MyEvents(){
 const[rooms,setRooms]=useState<RoomSummary[]>([]),[cursor,setCursor]=useState<string|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState<Error|null>(null);
 useEffect(()=>{let active=true;roomService.list().then(data=>{if(active){setRooms(data.rooms);setCursor(data.next_cursor);setLoading(false);}}).catch(e=>{if(active){setError(normalizeError(e));setLoading(false);}});return()=>{active=false;};},[]);
 async function more(){setLoading(true);try{const data=await roomService.list('all',cursor||undefined);setRooms(old=>[...old,...data.rooms]);setCursor(data.next_cursor);}catch(e){setError(normalizeError(e));}finally{setLoading(false);}}
 return <section className="be-card"><h1>我的活動</h1>{error&&<ErrorMessage error={error}/>}<p>房間與進度由伺服器保存，重新開啟同一個連結即可繼續。</p>{['active','completed','archived','cancelled'].map(group=><div key={group}><h2>{({active:'進行中的活動',completed:'已揭曉',archived:'已封存',cancelled:'已取消'}[group])}</h2><div className="be-events">{rooms.filter(r=>group==='active'?!['completed','archived','cancelled'].includes(r.status):r.status===group).map(r=><button key={r.id} className="be-event" onClick={()=>navigate(`/room/${r.id}`)}><strong>{r.name}</strong><span>{gameModes.find(m=>m.id===r.game_mode)?.title} · {phaseNames[r.status]}</span><small>{r.role==='host'?'房主':'成員'} · {new Date(r.created_at).toLocaleDateString('zh-TW')}</small></button>)}</div></div>)}{!rooms.length&&!loading&&<p>還沒有活動，建立房間或輸入朋友的邀請碼開始。</p>}{loading&&<p role="status">讀取中…</p>}{cursor&&<button className="button" disabled={loading} onClick={()=>void more()}>載入更多</button>}</section>;
}
export default function BackendApp({path}:{path:string}){
 const{session,ready}=useAuth(),[signOutError,setSignOutError]=useState<Error|null>(null);const pathname=path.split(/[?#]/)[0];
 async function signOut(){if(session?.user.is_anonymous&&!confirm('訪客登出後可能無法找回身分。建議先綁定 Email，仍要登出嗎？'))return;try{await authService.signOut();navigate('/account');}catch(e){setSignOutError(normalizeError(e));}}
 return <div className="backend-shell"><header className="be-header"><button className="brand" onClick={()=>navigate('/')}><Gift size={24}/>GiftExchange<span className="brand-dot">.</span></button><nav><button onClick={()=>navigate('/events')}>我的活動</button><button onClick={()=>navigate('/account')}>{session?.user.is_anonymous?'綁定 Email':session?'帳號':'登入'}</button>{session&&<button aria-label="登出" onClick={()=>void signOut()}><LogOut size={17}/></button>}</nav></header>
  <main className="be-main"><button className="be-back" onClick={()=>navigate('/')}><ArrowLeft size={16}/>回到小村落</button>{signOutError&&<ErrorMessage error={signOutError}/>}
  {!backendConfigured?<section className="be-card"><h1>尚未設定後端</h1><p>水晶球首頁仍可正常探索。請依 BACKEND_SETUP.md 啟動本機 Supabase，設定 .env.local 後重新啟動前端。</p></section>:!ready?<p role="status">正在恢復登入身分…</p>:pathname==='/create'?<CreateRoom/>:pathname==='/join'||pathname.startsWith('/join/')?<JoinRoom code={decodeURIComponent(pathname.split('/')[2]||'')}/>:pathname==='/account'||pathname==='/auth/callback'?<Account key={session?.user.id||'signed-out'} session={session}/>:!session?<LoginGate/>:pathname==='/events'?<MyEvents key={session.user.id}/>: /^\/room\/[0-9a-f-]{36}$/i.test(pathname)?<RoomPage key={`${session.user.id}:${pathname}`} roomId={pathname.split('/')[2]} userId={session.user.id} guest={Boolean(session.user.is_anonymous)}/>:<section className="be-card"><h1>找不到這個頁面</h1><button className="button primary" onClick={()=>navigate('/')}>返回首頁</button></section>}
  </main></div>;
}
