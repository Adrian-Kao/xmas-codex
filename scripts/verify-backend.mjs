import assert from 'node:assert/strict';
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import { Image } from 'imagescript';

const config=JSON.parse(readFileSync('.context/backend/local-config.json','utf8'));
if(new URL(config.url).hostname!=='127.0.0.1'||new URL(config.url).port!=='54321'||new URL(config.db).hostname!=='127.0.0.1')throw new Error('Local test stack only.');
const runId=Date.now().toString(36), results=[], clients=[], sessions=[];
const db=new pg.Client({connectionString:config.db});await db.connect();
const make=key=>createClient(config.url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const anonymous=make(config.key), admin=make(config.serviceKey);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const rpc=async(c,name,args={})=>{const{data,error}=await c.rpc(name,args);if(error)throw Object.assign(new Error(error.message),{code:error.message,sqlCode:error.code});if(data?.error)throw Object.assign(new Error(data.error.code),{code:data.error.code});return data;};
async function denied(c,name,args,code){await assert.rejects(()=>rpc(c,name,args),e=>!code||e.code===code||e.sqlCode===code);}
async function check(name,fn){const start=performance.now();try{await fn();results.push({name,passed:true,ms:Math.round(performance.now()-start)});console.log(`PASS ${name}`);}catch(error){mkdirSync('.context/backend',{recursive:true});writeFileSync('.context/backend/last-error.json',JSON.stringify({name,message:error.message,code:error.code,stack:error.stack},null,2));results.push({name,passed:false,code:error.code||error.name,ms:Math.round(performance.now()-start)});console.log(`FAIL ${name}: ${error.code||error.name}`);}}
async function room(mode,n=3,settings={},options={},guestOffset=0){
 const entry=await rpc(clients[0],'create_room',{p_name:`測試 ${runId} ${mode}`,p_mode:mode,p_max_players:n,p_request_id:crypto.randomUUID(),p_settings:settings,...options});
 for(let i=1;i<n;i++)await rpc(clients[i+guestOffset],'join_room',{p_join_code:entry.join_code,p_nickname:`玩家${i}`});
 return entry;
}
const strokes={version:1,strokes:[{tool:'pen',color:'#345a46',width:7,points:[{x:.1,y:.1},{x:.3,y:.3}]}]};
const pngImage=new Image(800,500).fill(0xffffffff);
for(let i=0;i<160;i++)for(let dx=-3;dx<=3;dx++)for(let dy=-3;dy<=3;dy++){const x=80+i+dx,y=50+Math.round(i*125/160)+dy;const p=(y*800+x)*4;pngImage.bitmap[p]=52;pngImage.bitmap[p+1]=90;pngImage.bitmap[p+2]=70;pngImage.bitmap[p+3]=255;}
const png=await pngImage.encodePNG();
async function reserveUpload(c,roomId,purpose,resource,revision,bytes=png,mime='image/png'){
 const upload=await rpc(c,'reserve_media_upload',{p_room_id:roomId,p_purpose:purpose,p_resource_id:resource,...(revision!==null?{p_source_revision:revision}:{}),p_mime_type:mime});
 const {error}=await c.storage.from(upload.bucket).upload(upload.object_key,bytes,{contentType:mime,upsert:false,cacheControl:'0'});if(error)throw error;return upload;
}
async function commit(c,u){const{data,error}=await c.functions.invoke('media-commit',{body:{upload_id:u.upload_id,expected_revision:u.source_revision}});if(error){const b=await error.context?.json?.().catch(()=>null);throw Object.assign(new Error(b?.error?.code||error.message),{code:b?.error?.code||error.name});}if(data?.error)throw Object.assign(new Error(data.error.code),{code:data.error.code});return data;}
async function drawing(c,r,answer){const saved=await rpc(c,'save_drawing',{p_room_id:r,p_expected_revision:0,p_answer:answer,p_strokes:strokes});const u=await reserveUpload(c,r,'drawing',saved.drawing_id,saved.revision);const done=await commit(c,u);assert.equal(done.wish.status,'submitted');return {saved,u,done};}
let sampleRoom,drawFixture;
try{
 for(let offset=0;offset<54;offset+=6)await Promise.all(Array.from({length:Math.min(6,54-offset)},async(_,i)=>{
  const index=offset+i,c=make(config.key),{data,error}=await c.auth.signInAnonymously();if(error)throw error;
  clients[index]=c;sessions[index]=data.session;await rpc(c,'ensure_profile',{p_display_name:`測試玩家${index}`});
 }));
 await check('AUTH-01 real independent anonymous sessions',async()=>{assert.equal(new Set(sessions.map(s=>s.user.id)).size,54);assert(sessions.every(s=>s.user.is_anonymous));});
 await check('API-01 unauthenticated RPC denied',async()=>{await denied(anonymous,'get_my_rooms',{},'42501');});
 await check('DB-20 concurrent idempotent create, parameter mismatch',async()=>{
  const args={p_name:`冪等 ${runId}`,p_mode:'secret-santa',p_max_players:3,p_request_id:crypto.randomUUID()};
  const all=await Promise.all(Array.from({length:6},()=>rpc(clients[0],'create_room',args)));assert.equal(new Set(all.map(x=>x.room_id)).size,1);sampleRoom=all[0];
  await denied(clients[0],'create_room',{...args,p_name:'改過的名稱'},'VALIDATION_FAILED');
 });
 await check('DB-02/03 last place and duplicate join are atomic',async()=>{
  const r=await room('secret-santa',2); // already full
  await denied(clients[2],'join_room',{p_join_code:r.join_code,p_nickname:'額外玩家'},'ROOM_FULL');
  const a=await rpc(clients[0],'create_room',{p_name:`容量 ${runId}`,p_mode:'secret-santa',p_max_players:2,p_request_id:crypto.randomUUID()});
  const race=await Promise.allSettled([1,2].map(i=>rpc(clients[i],'join_room',{p_join_code:a.join_code,p_nickname:`玩家${i}`})));
  assert.equal(race.filter(x=>x.status==='fulfilled').length,1);assert.equal(race.find(x=>x.status==='rejected').reason.code,'ROOM_FULL');
  const winner=race[0].status==='fulfilled'?1:2,joined=race.find(x=>x.status==='fulfilled').value;
  assert.equal((await rpc(clients[winner],'join_room',{p_join_code:a.join_code,p_nickname:'相同身分'})).my_member_id,joined.my_member_id);
  assert.equal((await rpc(clients[0],'get_room_state',{p_room_id:a.room_id})).members.length,2);
 });
 await check('API-02 outsider and fabricated room have identical denial',async()=>{
  await denied(clients[53],'get_room_state',{p_room_id:sampleRoom.room_id},'ROOM_NOT_FOUND_OR_FORBIDDEN');
  await denied(clients[53],'get_room_state',{p_room_id:crypto.randomUUID()},'ROOM_NOT_FOUND_OR_FORBIDDEN');
 });
 await check('API-03 direct table/schema and privileged RPC denied',async()=>{
  for(const table of ['wishes','assignments','guesses','media_uploads']){const a=await clients[0].schema('app_private').from(table).select('*');assert(a.error);const b=await clients[0].from(table).select('*');assert(b.error);}
  const mutation=await clients[0].from('room_sync').update({revision:999}).eq('room_id',sampleRoom.room_id);assert(mutation.error);
  await denied(clients[0],'backend_cleanup_media',{},'42501');
  const noRows=await clients[53].from('room_sync').select('*').eq('room_id',sampleRoom.room_id);assert.deepEqual(noRows.data,[]);
 });
 await check('DB-05 uniform rejection algorithm invariants, N=2/3/8/50 x 100',async()=>{
  for(const n of [2,3,8,50]){
   const ids=Array.from({length:n},()=>crypto.randomUUID());
   const q=await db.query('select app_private.permutation($1::uuid[],true) p from generate_series(1,100)',[ids]);
   for(const row of q.rows){assert.equal(new Set(row.p).size,n);for(let i=0;i<n;i++){assert(ids.includes(row.p[i]));assert.notEqual(row.p[i],ids[i]);}}
  }
 });
 await check('DB-05 algorithm can generate multiple cycles, not only Sattolo cycles',async()=>{
  const ids=Array.from({length:4},()=>crypto.randomUUID());const q=await db.query('select app_private.permutation($1::uuid[],true) p from generate_series(1,100)',[ids]);
  assert(q.rows.some(({p})=>p[ids.indexOf(p[0])]===ids[0]));
 });
 const modes=['zhuyin','emoji','keyword','secret-santa','anonymous-wishlist','draw-wishlist'];
 for(const mode of modes)await check(`GAME ${mode}: submit, assign, anonymous clue, guess, reveal, archive, restore`,async()=>{
  const r=await room(mode,3,mode==='secret-santa'?{require_preferences:true}:{});const rid=r.room_id;
  await denied(clients[1],'lock_room',{p_room_id:rid},'HOST_ONLY');
  await rpc(clients[0],'lock_room',{p_room_id:rid});
  await denied(clients[0],'get_my_target_clue',{p_room_id:rid},'INVALID_PHASE');
  const secrets=Array.from({length:3},(_,i)=>`不應公開_${runId}_${mode}_${i}`),own=[];
  for(let i=0;i<3;i++){
   const c=clients[i];
   if(mode==='draw-wishlist'){const d=await drawing(c,rid,secrets[i]);own.push(d.done.wish);if(i===0)drawFixture={...d,roomId:rid};continue;}
   const payload=mode==='zhuyin'?{answer:secrets[i],symbols:['ㄅ','ㄧ','ㄩ'],hint:'冬天'}:mode==='emoji'?{answer:secrets[i],emojis:['🎁','👨‍👩‍👧‍👦','👍🏽','🇹🇼']}:mode==='keyword'?{answer:secrets[i],keywords:['溫暖','實用','冬天']}:mode==='secret-santa'?{interests:['閱讀'],preferred_categories:['生活'],avoid_items:['食品'],note:'只給指定送禮者'}:{items:[{product_name:'保溫杯',product_url:`https://example.com/products/${i}`,price:800,currency:'TWD',description:'綠色'}]};
   const saved=await rpc(c,'save_wish',{p_room_id:rid,p_expected_revision:0,p_payload:payload});
   await denied(c,'save_wish',{p_room_id:rid,p_expected_revision:0,p_payload:payload},'REVISION_CONFLICT');
   const submitted=await rpc(c,'submit_wish',{p_room_id:rid,p_expected_revision:saved.revision});own.push(submitted);
  }
  const generated=await Promise.all([rpc(clients[0],'generate_assignments',{p_room_id:rid}),rpc(clients[0],'generate_assignments',{p_room_id:rid})]);assert(generated.every(g=>g.room.status==='assigned'));
  const rows=(await db.query('select * from app_private.assignments where room_id=$1',[rid])).rows;assert.equal(rows.length,3);assert(rows.every(a=>a.giver_id!==a.receiver_id));assert.equal(new Set(rows.map(a=>a.receiver_id)).size,3);
  const state=await rpc(clients[0],'get_room_state',{p_room_id:rid}),stateText=JSON.stringify(state);
  assert(!stateText.includes('user_id'));assert(!stateText.includes('host_id'));for(const s of secrets)assert(!stateText.includes(s));
  const assignment=await rpc(clients[0],'get_my_assignment',{p_room_id:rid});const clue=await rpc(clients[0],'get_my_target_clue',{p_room_id:rid});
  assert.equal(clue.mode,mode);assert(!JSON.stringify(clue).includes('answer'));for(const s of secrets)assert(!JSON.stringify(clue).includes(s));
  if(mode==='anonymous-wishlist'){const pool=await rpc(clients[0],'get_anonymous_wishlist',{p_room_id:rid});assert.equal(pool.items.length,3);for(const item of pool.items)for(const bad of ['wish_id','member_id','user_id','nickname','created_at','updated_at','owner'])assert(!(bad in item));assert.deepEqual(clue,{mode});}
  await denied(clients[0],'save_wish',{p_room_id:rid,p_expected_revision:own[0].revision,p_payload:{}},'INVALID_PHASE');
  await rpc(clients[0],'start_preparing',{p_room_id:rid});
  if(mode!=='secret-santa'){
   if(mode==='anonymous-wishlist')await rpc(clients[0],'submit_guess',{p_room_id:rid,p_expected_revision:0,p_wishlist_item_id:own[1].payload.items[0].id});
   else await rpc(clients[0],'submit_guess',{p_room_id:rid,p_expected_revision:0,p_guess_text:'我的猜測'});
   assert.equal((await rpc(clients[0],'get_my_assignment',{p_room_id:rid})).guess.is_correct,null);
  }
  await denied(clients[1],'reveal_results',{p_room_id:rid,p_confirm_early:true},'HOST_ONLY');
  const member1=(await rpc(clients[1],'get_room_state',{p_room_id:rid})).my_member;
  await rpc(clients[0],'submit_sender_guess',{p_room_id:rid,p_guessed_giver_id:member1.id});
  assert.equal((await rpc(clients[0],'get_room_state',{p_room_id:rid})).my_sender_guess.is_correct,null);
  await rpc(clients[0],'begin_exchange',{p_room_id:rid,p_confirm_incomplete:true});
  const hidden=await rpc(clients[0],'get_room_history',{p_room_id:rid});assert.equal(hidden.summary_only,true);assert(!('assignments' in hidden));
  const revealed=await rpc(clients[0],'reveal_results',{p_room_id:rid,p_confirm_early:true});assert.equal(revealed.assignments.length,3);
  const incoming=revealed.assignments.find(a=>a.receiver.id===state.my_member.id);assert.equal(incoming.sender_guess.is_correct,incoming.giver.id===member1.id);
  const outgoing=revealed.assignments.find(a=>a.assignment_id===assignment.assignment_id);
  if(mode==='anonymous-wishlist')assert.equal(outgoing.guess.is_correct,assignment.receiver.id===member1.id);
  else if(mode!=='secret-santa'){
   assert.equal(outgoing.guess.is_correct,null);
   await denied(clients[0],'confirm_guess_accuracy',{p_room_id:rid,p_assignment_id:assignment.assignment_id,p_is_correct:true},'ROOM_NOT_FOUND_OR_FORBIDDEN');
   let receiver;for(let i=1;i<3;i++){const ownState=await rpc(clients[i],'get_room_state',{p_room_id:rid});if(ownState.my_member.id===assignment.receiver.id)receiver=clients[i];}
   assert(receiver);await rpc(receiver,'confirm_guess_accuracy',{p_room_id:rid,p_assignment_id:assignment.assignment_id,p_is_correct:true});assert.equal((await rpc(clients[0],'get_my_assignment',{p_room_id:rid})).guess.is_correct,true);
  }
  if(mode!=='secret-santa'&&mode!=='anonymous-wishlist')assert(JSON.stringify(revealed).includes(secrets[1]));
  const repeated=await rpc(clients[0],'reveal_results',{p_room_id:rid,p_confirm_early:true});assert.equal(repeated.revealed_at,revealed.revealed_at);
  await rpc(clients[0],'archive_room',{p_room_id:rid});assert.equal((await rpc(clients[1],'get_room_history',{p_room_id:rid})).summary_only,false);
  const restored=make(config.key);await restored.auth.setSession({access_token:sessions[0].access_token,refresh_token:sessions[0].refresh_token});assert.equal((await rpc(restored,'get_room_state',{p_room_id:rid})).room.status,'archived');
  const events=await rpc(clients[0],'get_my_rooms',{p_filter:'history',p_limit:50});assert(events.rooms.some(x=>x.id===rid));
 });
 for(const n of [2,3,8,50])await check(`DB-07/08/09 heaven-hell N=${n}, concurrent draw and immutable retry`,async()=>{
  const r=await room('heaven-hell',n);await rpc(clients[0],'lock_room',{p_room_id:r.room_id});
  assert.equal(await rpc(clients[0],'get_my_draw_results',{p_room_id:r.room_id}),null);
  await denied(clients[0],'begin_exchange',{p_room_id:r.room_id,p_confirm_incomplete:true},'DRAWS_INCOMPLETE');
  const all=await Promise.all(Array.from({length:n},(_,i)=>rpc(clients[i],'draw_heaven_hell',{p_room_id:r.room_id})));
  const again=await Promise.all(Array.from({length:8},()=>rpc(clients[0],'draw_heaven_hell',{p_room_id:r.room_id})));assert(again.every(x=>JSON.stringify(x)===JSON.stringify(all[0])));
  assert.equal(new Set(all.map(x=>x.heaven.gift_number)).size,n);assert.equal(new Set(all.map(x=>x.hell.gift_number)).size,n);assert(!JSON.stringify(all).includes('owner'));
  const stats=await db.query('select count(*)::int total,count(*) filter(where d.member_id=g.owner_id)::int self from app_private.draw_results d join app_private.gifts g on g.id=d.gift_id and g.room_id=d.room_id and g.gift_type=d.gift_type where d.room_id=$1',[r.room_id]);assert.equal(stats.rows[0].total,2*n);assert.equal(stats.rows[0].self,0);
  await rpc(clients[0],'begin_exchange',{p_room_id:r.room_id});await rpc(clients[0],'reveal_results',{p_room_id:r.room_id});assert.deepEqual(await rpc(clients[0],'get_my_draw_results',{p_room_id:r.room_id}),all[0]);
 });
 await check('DB-17 cancelled and archived room never reveals secrets',async()=>{
  const r=await room('secret-santa',3);await rpc(clients[0],'lock_room',{p_room_id:r.room_id});await rpc(clients[0],'cancel_room',{p_room_id:r.room_id,p_confirm:true});await rpc(clients[0],'archive_room',{p_room_id:r.room_id});
  assert.deepEqual(Object.keys(await rpc(clients[0],'get_room_history',{p_room_id:r.room_id})).sort(),['mode','name','revealed_at','room_id','status','summary_only'].sort());
  await denied(clients[0],'reveal_results',{p_room_id:r.room_id,p_confirm_early:true},'INVALID_PHASE');
 });
 await check('DB-13 invalid clue, URL and JSON payload rejection for every mode',async()=>{
  const invalids={zhuyin:{answer:'測試',symbols:['hello']},emoji:{answer:'測試',emojis:['not-an-emoji']},keyword:{answer:'測試',keywords:['相同','相同','相同']},'anonymous-wishlist':{items:[{product_name:'測試',product_url:'javascript:alert(1)'}]},'secret-santa':{interests:Array.from({length:11},()=> '過多')}};
  for(const [mode,payload]of Object.entries(invalids)){
   const r=await room(mode,2,mode==='secret-santa'?{require_preferences:true}:{},{},39);await rpc(clients[0],'lock_room',{p_room_id:r.room_id});
   if(mode==='keyword'){const w=await rpc(clients[0],'save_wish',{p_room_id:r.room_id,p_expected_revision:0,p_payload:payload});await denied(clients[0],'submit_wish',{p_room_id:r.room_id,p_expected_revision:w.revision},'VALIDATION_FAILED');}
   else await denied(clients[0],'save_wish',{p_room_id:r.room_id,p_expected_revision:0,p_payload:payload},'VALIDATION_FAILED');
  }
  const r=await room('draw-wishlist',2,{},{},39);await rpc(clients[0],'lock_room',{p_room_id:r.room_id});
  for(const bad of [{},{version:1,strokes:[{tool:null,color:'#ffffff',width:3,points:[{x:0,y:0}]}]},{version:1,strokes:[{tool:'pen',color:'#ffffff',width:3,points:[{x:2,y:0}]}]}])await denied(clients[0],'save_drawing',{p_room_id:r.room_id,p_expected_revision:0,p_answer:'測試',p_strokes:bad},'VALIDATION_FAILED');
 });
 await check('DB-12 deadlines and settings CAS',async()=>{
  const r=await room('zhuyin',2,{},{},39);await denied(clients[0],'update_room_settings',{p_room_id:r.room_id,p_expected_revision:null,p_patch:{name:'不該覆寫'}},'REVISION_CONFLICT');
  await rpc(clients[0],'lock_room',{p_room_id:r.room_id});await db.query("update app_private.rooms set wish_deadline=now()-interval '1 minute' where id=$1",[r.room_id]);
  await denied(clients[0],'save_wish',{p_room_id:r.room_id,p_expected_revision:0,p_payload:{answer:'杯子',symbols:['ㄅ']}},'DEADLINE_PASSED');
  await rpc(clients[0],'extend_wish_deadline',{p_room_id:r.room_id,p_new_deadline:new Date(Date.now()+3600000).toISOString()});
 });
 await check('ST-01/02 reservation, MIME, fake image, overwrite and self-verification denied',async()=>{
  const c=clients[20],r=await rpc(c,'create_room',{p_name:'檔案攻擊測試',p_mode:'draw-wishlist',p_max_players:2,p_request_id:crypto.randomUUID()});
  await rpc(clients[21],'join_room',{p_join_code:r.join_code,p_nickname:'其他玩家'});await rpc(c,'lock_room',{p_room_id:r.room_id});
  const d=await rpc(c,'save_drawing',{p_room_id:r.room_id,p_expected_revision:0,p_answer:'禮物',p_strokes:strokes});
  assert((await c.storage.from('drawings').upload(`${r.room_id}/unreserved.png`,png,{contentType:'image/png'})).error);
  const bad=await reserveUpload(c,r.room_id,'drawing',d.drawing_id,d.revision,new TextEncoder().encode('<html>fake</html>'));
  await assert.rejects(()=>commit(c,bad),e=>e.code==='MEDIA_INVALID');
  const u=await reserveUpload(c,r.room_id,'drawing',d.drawing_id,d.revision);
  assert((await c.storage.from(u.bucket).upload(u.object_key,png,{contentType:'image/png',upsert:true})).error);
  assert((await clients[21].storage.from(u.bucket).download(u.object_key)).error);
  assert((await c.storage.from(u.bucket).createSignedUrl(u.object_key,60)).error);
  const listed=await c.storage.from(u.bucket).list(r.room_id);assert(!listed.data||listed.data.length===0);
  await denied(c,'finalize_drawing',{p_room_id:r.room_id,p_drawing_id:d.drawing_id,p_expected_revision:d.revision,p_upload_id:u.upload_id},'MEDIA_NOT_READY');
  const done=await commit(c,u);const twice=await commit(c,u);assert.equal(done.asset_id,twice.asset_id);
  assert((await c.storage.from(u.bucket).remove([u.object_key])).error || (await c.storage.from(u.bucket).download(u.object_key)).data);
  drawFixture={roomId:r.room_id,saved:d,u,done,client:c};
 });
 await check('ST-04/06 revision conflict keeps the saved drawing and old PNG',async()=>{
  if(!drawFixture?.client)throw new Error('DRAW_FIXTURE_MISSING');
  const {client:c,roomId:rid,done}=drawFixture;const own=await rpc(c,'get_my_wish',{p_room_id:rid});
  const draft=await rpc(c,'withdraw_wish',{p_room_id:rid,p_expected_revision:own.revision});
  const upload=await reserveUpload(c,rid,'drawing',draft.payload.drawing_id,draft.payload.revision);
  await rpc(c,'save_drawing',{p_room_id:rid,p_expected_revision:draft.payload.revision,p_answer:'新版禮物',p_strokes:strokes});
  await assert.rejects(()=>commit(c,upload),e=>e.code==='REVISION_CONFLICT');
  const after=await rpc(c,'get_my_wish',{p_room_id:rid});assert.equal(after.payload.image_asset_id,done.asset_id);assert.equal(after.answer,'新版禮物');
 });
 await check('ST-07 unauthorized media stays private even with exact key and asset id',async()=>{
  const {roomId:rid,u}=drawFixture;
  await denied(clients[53],'get_media_access',{p_room_id:rid,p_asset_id:u.upload_id},'ROOM_NOT_FOUND_OR_FORBIDDEN');
  assert((await clients[53].storage.from(u.bucket).download(u.object_key)).error);
  assert((await anonymous.storage.from(u.bucket).download(u.object_key)).error);
 });
 await check('RT-01 only room_id/revision reaches members; outsider receives no room changes',async()=>{
  const r=await rpc(clients[48],'create_room',{p_name:`Realtime ${runId}`,p_mode:'secret-santa',p_max_players:3,p_request_id:crypto.randomUUID()}),own=[],outside=[];
  await rpc(clients[49],'join_room',{p_join_code:r.join_code,p_nickname:'即時同步成員'});
  const subscribe=async(c,list)=>{const{data}=await c.auth.getSession();await c.realtime.setAuth(data.session.access_token);return new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('REALTIME_TIMEOUT')),15000);const channel=c.channel(`verify-${runId}-${list===own?'member':'outsider'}`).on('postgres_changes',{event:'UPDATE',schema:'public',table:'room_sync',filter:`room_id=eq.${r.room_id}`},payload=>list.push(payload)).subscribe(status=>{if(status==='SUBSCRIBED'){clearTimeout(timer);resolve(channel);}});});};
  const a=await subscribe(clients[48],own),b=await subscribe(clients[53],outside);
  await rpc(clients[49],'set_member_ready',{p_room_id:r.room_id,p_ready:true});
  for(let i=0;i<30&&own.length===0;i++)await sleep(100);await sleep(800);
  assert(own.length>0);assert.equal(outside.length,0);assert.deepEqual(Object.keys(own[0].new).sort(),['revision','room_id']);
  await clients[48].removeChannel(a);await clients[53].removeChannel(b);
 });
 await check('DB-04 composite scope FKs and constraints exist',async()=>{
  const q=await db.query("select count(*)::int n from pg_constraint where contype='f' and connamespace='app_private'::regnamespace and cardinality(conkey)>1");assert(q.rows[0].n>=19);
  const foreign=(await db.query('select id from app_private.room_members where room_id<>$1 limit 1',[sampleRoom.room_id])).rows[0];
  await assert.rejects(()=>db.query('insert into app_private.assignments(room_id,giver_id,receiver_id) values($1,$2,$3)',[sampleRoom.room_id,foreign.id,sampleRoom.my_member_id]),e=>e.code==='23503');
  const p=await db.query("select count(*)::int n from pg_tables where schemaname='app_private' and not rowsecurity");assert.equal(p.rows[0].n,0);
 });
 await check('RATE-01 failed invitation attempts are persisted and limited',async()=>{
  for(let i=0;i<20;i++)await denied(clients[52],'join_room',{p_join_code:'AAAAAAAA',p_nickname:'測試'},'INVALID_JOIN_CODE');
  await denied(clients[52],'join_room',{p_join_code:'AAAAAAAA',p_nickname:'測試'},'RATE_LIMITED');
 });
}finally{
 for(const c of clients){if(c){c.realtime.disconnect();c.auth.stopAutoRefresh();}}
 anonymous.realtime.disconnect();admin.realtime.disconnect();await db.end();
 mkdirSync('artifacts/backend',{recursive:true});writeFileSync('artifacts/backend/api-results.json',JSON.stringify({runId,completedAt:new Date().toISOString(),realSupabase:true,localUrl:config.url,authenticatedSessions:sessions.length,passed:results.filter(x=>x.passed).length,failed:results.filter(x=>!x.passed).length,results},null,2));
 console.log(JSON.stringify({passed:results.filter(x=>x.passed).length,failed:results.filter(x=>!x.passed).length}));
 if(results.some(x=>!x.passed))process.exitCode=1;
}
