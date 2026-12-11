import { useEffect,useRef,useState } from 'react';
import type { FormEvent } from 'react';
import type { OwnWish,WishlistItem } from '../../types/game.types';
import type { RoomState } from '../../types/room.types';
import { wishService } from '../../services/wish.service';
import { mediaService } from '../../services/media.service';
import { BackendError,normalizeError } from '../../services/api';
import { DrawingCanvas } from '../DrawingCanvas/DrawingCanvas';
import { ErrorMessage } from './Feedback';
import { MediaImage } from './MediaImage';
import { checkZhuyinClue,parseZhuyinInitials } from '../../lib/zhuyin';

function productPayload(items:Partial<WishlistItem>[]){return {items:items.map(item=>{let url:URL;try{url=new URL(item.product_url||'');}catch{throw new BackendError('VALIDATION_FAILED');}if(!['https:','http:'].includes(url.protocol)||url.username||url.password||[...item.product_url||''].some(c=>c.charCodeAt(0)<=32||c==='\\'))throw new BackendError('VALIDATION_FAILED');return{id:item.id,product_name:item.product_name,product_url:url.href,price:item.price??null,currency:item.currency||'TWD',description:item.description||null};})};}
function TextWish({state,initial,onSaved,onReload}:{state:RoomState;initial:OwnWish|null;onSaved:(w:OwnWish)=>void;onReload:()=>void}){
 const[busy,setBusy]=useState(false),[error,setError]=useState<Error|null>(null),[items,setItems]=useState<Partial<WishlistItem>[]>(initial?.mode==='anonymous-wishlist'?initial.payload.items:[{product_name:'',product_url:'',currency:'TWD'}]);
 const currentRevision=useRef(initial?.revision||0);
 const[zhuyinAnswer,setZhuyinAnswer]=useState(initial?.answer||''),[zhuyinInput,setZhuyinInput]=useState(initial?.mode==='zhuyin'?initial.payload.symbols.join(''):'');
 const mode=state.room.game_mode,editable=state.permissions.can_submit_wish&&(!initial||initial.status==='draft');
 const zhuyinCheck=mode==='zhuyin'?checkZhuyinClue(zhuyinAnswer,zhuyinInput):null;
 async function save(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=e.currentTarget,data=new FormData(form),submit=(e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')==='submit';setBusy(true);setError(null);try{
  let payload:unknown;const answer=String(data.get('answer')||'');
  if(mode==='anonymous-wishlist'){
   payload=productPayload(items);
  }else if(mode==='secret-santa'){
   const list=(key:string)=>String(data.get(key)||'').split(/[,，\n]/).map(s=>s.trim()).filter(Boolean);payload={interests:list('interests'),preferred_categories:list('preferred'),avoid_items:list('avoid'),note:String(data.get('note')||'')};
  }else if(mode==='zhuyin'){if(submit&&(!String(data.get('hint')||'').trim()||(zhuyinCheck&&!zhuyinCheck.ok)))throw new BackendError('VALIDATION_FAILED');payload={answer,symbols:parseZhuyinInitials(String(data.get('symbols')||'')).symbols,hint:String(data.get('hint')||'')};}
  else if(mode==='emoji')payload={answer,emojis:[...new Intl.Segmenter('zh-TW',{granularity:'grapheme'}).segment(String(data.get('emojis')||'').replace(/\s/g,''))].map(s=>s.segment),hint:String(data.get('hint')||'')};
  else payload={answer,keywords:[data.get('keyword0'),data.get('keyword1'),data.get('keyword2')]};
  const saved=await wishService.save(state.room.id,currentRevision.current,payload);currentRevision.current=saved.revision;if(saved.mode==='anonymous-wishlist')setItems(saved.payload.items);if(submit)onSaved(await wishService.submit(state.room.id,saved.revision));else onSaved(saved);
 }catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
 async function upload(item:Partial<WishlistItem>,file:File){if(!item.id||!initial)return;setBusy(true);setError(null);try{const draft=await wishService.save(state.room.id,currentRevision.current,productPayload(items));currentRevision.current=draft.revision;if(draft.mode==='anonymous-wishlist')setItems(draft.payload.items);await mediaService.uploadPhoto(state.room.id,'wishlist-image',item.id,currentRevision.current,file);const next=await wishService.get(state.room.id);if(next)onSaved(next);}catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
 const value=(key:string)=>initial&&key in initial.payload?String((initial.payload as unknown as Record<string,unknown>)[key]||''):'';
 return <form onSubmit={save}><fieldset disabled={!editable||busy}>
 {['zhuyin','emoji','keyword'].includes(mode)&&<label>真正想收到的禮物（揭曉前只有你能看）<input name="answer" maxLength={200} defaultValue={initial?.answer||''} onChange={e=>setZhuyinAnswer(e.target.value)}/></label>}
 {mode==='zhuyin'&&<><label>注音線索：每個字的注音開頭<input name="symbols" lang="zh-TW" value={zhuyinInput} onChange={e=>setZhuyinInput(e.target.value)} placeholder="ㄌㄌㄒ" aria-describedby="zhuyin-help"/></label><p id="zhuyin-help" className={zhuyinCheck&&!zhuyinCheck.ok?'be-error':'be-muted'} aria-live="polite">{zhuyinCheck?zhuyinCheck.message:'一個字寫一個注音開頭，例如「拉拉熊」寫 ㄌㄌㄒ、「保溫杯」寫 ㄅㄨㄅ；不需空格或聲調。'}</p></>}
 {mode==='emoji'&&<><label>Emoji 線索<input name="emojis" defaultValue={initial?.mode==='emoji'?initial.payload.emojis.join(''):''} placeholder="☕🎁"/></label><p className="be-muted">最多 {state.room.settings.max_emojis||5} 個 Emoji，支援膚色、旗幟與組合圖示。</p></>}
 {mode==='zhuyin'&&<label>提示（送禮者會和注音開頭一起看到）<input name="hint" maxLength={200} required defaultValue={value('hint')} placeholder="例如：療癒系、可以抱著睡"/></label>}
 {mode==='emoji'&&state.room.settings.allow_hint!==false&&<label>額外提示（選填）<input name="hint" maxLength={200} defaultValue={value('hint')}/></label>}
 {mode==='keyword'&&[0,1,2].map(i=><label key={i}>關鍵字 {i+1}<input name={`keyword${i}`} maxLength={30} defaultValue={initial?.mode==='keyword'?initial.payload.keywords[i]:''}/></label>)}
 {mode==='secret-santa'&&<><p>讓送禮者更了解你的喜好；這些偏好只會提供給負責送你禮物的人。</p>{[['interests','interests','興趣'],['preferred','preferred_categories','喜歡的禮物類別'],['avoid','avoid_items','希望避開的物品']].map(([name,key,label])=><label key={name}>{label}（以逗號分隔）<input name={name} defaultValue={initial?.mode==='secret-santa'?(initial.payload[key as 'interests'|'avoid_items'|'preferred_categories']).join('，'):''}/></label>)}<label>補充說明<textarea name="note" maxLength={500} defaultValue={value('note')}/></label></>}
 {mode==='anonymous-wishlist'&&<><p>你的商品會混入匿名願望池。揭曉前，其他人看不到商品擁有者。</p>{items.map((item,i)=><div className="be-product" key={item.id||i}><label>商品名稱<input maxLength={200} required value={item.product_name||''} onChange={e=>setItems(old=>old.map((v,j)=>i===j?{...v,product_name:e.target.value}:v))}/></label><label>商品 URL<input type="url" required maxLength={2048} placeholder="https://…" value={item.product_url||''} onChange={e=>setItems(old=>old.map((v,j)=>i===j?{...v,product_url:e.target.value}:v))}/></label><label>價格（TWD，選填）<input type="number" min={0} step=".01" value={item.price??''} onChange={e=>setItems(old=>old.map((v,j)=>i===j?{...v,price:e.target.value?Number(e.target.value):null}:v))}/></label><label>說明<textarea maxLength={500} value={item.description||''} onChange={e=>setItems(old=>old.map((v,j)=>i===j?{...v,description:e.target.value}:v))}/></label>{item.image_asset_id&&<MediaImage key={item.image_asset_id} roomId={state.room.id} assetId={item.image_asset_id} alt="自己的願望商品"/>}{item.id?<label>商品圖片（PNG、JPEG、WebP）<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{const file=e.target.files?.[0];if(file)void upload(item,file);}}/></label>:<p className="be-muted">先儲存草稿，再上傳商品圖片。</p>}<button type="button" className="text-button" disabled={items.length<=1} onClick={()=>setItems(items.filter((_,j)=>j!==i))}>移除此商品</button></div>)}<button type="button" className="button" disabled={items.length>=(state.room.settings.max_items_per_member||1)} onClick={()=>setItems([...items,{product_name:'',product_url:'',currency:'TWD'}])}>新增商品</button></>}
 <div className="be-actions"><button className="button" name="action" value="save">儲存草稿</button><button className="button primary" name="action" value="submit">{busy?'處理中…':'儲存並提交願望'}</button></div></fieldset>{error&&<><ErrorMessage error={error}/><button type="button" className="text-button" onClick={()=>{if(confirm('重新載入會捨棄此頁尚未儲存內容，繼續？'))onReload();}}>重新載入伺服器版本</button></>}</form>;
}
export function WishEditor({state,userId,onChange}:{state:RoomState;userId:string;onChange:()=>void}){
 const[wish,setWish]=useState<OwnWish|null>(null),[ready,setReady]=useState(false),[generation,setGeneration]=useState(0),[error,setError]=useState<Error|null>(null),[busy,setBusy]=useState(false);
 const reload=()=>{setReady(false);setGeneration(n=>n+1);};
 useEffect(()=>{let active=true;wishService.get(state.room.id).then(w=>{if(active){setWish(w);setReady(true);setError(null);}}).catch(e=>{if(active){setError(normalizeError(e));setReady(true);}});return()=>{active=false;};},[state.room.id,generation]);
 function saved(w:OwnWish){setWish(w);setGeneration(n=>n+1);onChange();}
 async function withdraw(){if(!wish)return;setBusy(true);try{saved(await wishService.withdraw(state.room.id,wish.revision));}catch(e){setError(normalizeError(e));}finally{setBusy(false);}}
 return <section className="be-card"><h2>我的願望</h2><p className="be-muted">{wish?.status==='locked'?'已鎖定':wish?.status==='submitted'?'已提交，等待房主配對':'私人草稿'}{state.room.wish_deadline&&` · 截止 ${new Date(state.room.wish_deadline).toLocaleString('zh-TW')}`}</p>{error&&<><ErrorMessage error={error}/><button className="button" onClick={reload}>重新載入</button></>}{!ready?<p>讀取中…</p>:state.room.game_mode==='draw-wishlist'?<DrawingCanvas key={generation} roomId={state.room.id} userId={userId} initial={wish?.mode==='draw-wishlist'?wish:null} readOnly={!state.permissions.can_submit_wish||Boolean(wish&&wish.status!=='draft')} onSubmitted={saved} onReload={reload}/>:<TextWish key={generation} state={state} initial={wish} onSaved={saved} onReload={reload}/>}{wish?.status==='submitted'&&state.permissions.can_submit_wish&&<button className="text-button" disabled={busy} onClick={()=>void withdraw()}>撤回提交並繼續編輯</button>}</section>;
}
