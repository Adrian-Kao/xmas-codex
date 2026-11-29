import { chromium } from '@playwright/test';
import { writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const args = Object.fromEntries(process.argv.slice(2).map(arg => { const [key, ...value] = arg.replace(/^--/, '').split('='); return [key, value.join('=') || true]; }));
const url = String(args.url || 'http://127.0.0.1:4177/');
const out = resolve(String(args.out || 'artifacts/rotation-optimization/final-codex.json'));
const trials = Number(args.trials || 5), dpr = Number(args.dpr || 1);
const names = String(args.scenarios || 'idle,drag,swipe,reverse,hover,touch').split(',');
const percentile = (values, p) => values.length ? [...values].sort((a,b) => a-b)[Math.min(values.length-1, Math.floor((values.length-1)*p))] : null;
const mean = a => a.length ? a.reduce((x,y) => x+y, 0)/a.length : null;
function summarize(run) {
  const frames = run.samples.filter(s => s.interval > 0); const intervals = frames.map(s => s.interval);
  const worst = [...intervals].sort((a,b)=>b-a).slice(0, Math.max(1, Math.ceil(intervals.length*.01)));
  const cpuKeys = [...new Set(frames.flatMap(s => Object.keys(s.cpu)))];
  const release = [...run.events].reverse().find(e => e.type === 'pointerup');
  const releaseFrames = release ? frames.filter(f => f.time >= release.time) : [];
  const stopped = releaseFrames.find(f => Math.abs(f.targetYaw - f.yaw) < .001);
  const travel = release ? run.state.yaw - release.yaw : 0;
  const reached90 = releaseFrames.find(f => Math.sign(travel) * (f.yaw - release.yaw) >= Math.abs(travel) * .9);
  return { samples: intervals.length, fps: 1000/mean(intervals), p50: percentile(intervals,.5), p95: percentile(intervals,.95), p99: percentile(intervals,.99), onePercentLowFps:1000/mean(worst), max:Math.max(...intervals), over33Percent:100*intervals.filter(x=>x>33.3).length/intervals.length, over50Percent:100*intervals.filter(x=>x>50).length/intervals.length,
    cpu: Object.fromEntries(cpuKeys.map(k=>[k,{ mean:mean(frames.map(s=>s.cpu[k]||0)), p95:percentile(frames.map(s=>s.cpu[k]||0),.95), max:Math.max(...frames.map(s=>s.cpu[k]||0)) }])),
    inputToRenderMs: {p50:percentile(frames.map(s=>s.inputToRenderMs).filter(x=>x!==null),.5),p95:percentile(frames.map(s=>s.inputToRenderMs).filter(x=>x!==null),.95)},
    dragTrackingRadians: {p50:percentile(frames.filter(f=>f.dragging).map(f=>Math.abs(f.targetYaw-f.yaw)),.5),p95:percentile(frames.filter(f=>f.dragging).map(f=>Math.abs(f.targetYaw-f.yaw)),.95)},
    releaseTravel: release ? run.state.yaw-release.yaw : null, timeTo90Ms: reached90 ? reached90.time-release.time : null, stopMs: stopped ? stopped.time-release.time : null, gpuMs:{ samples:run.gpuMs.length,p50:percentile(run.gpuMs,.5),p95:percentile(run.gpuMs,.95) } };
}
const browser = await chromium.launch({ args: process.platform === 'win32' ? ['--enable-gpu','--use-angle=d3d11'] : ['--enable-gpu'] });
const result = { version:1,label:args.label||'codex',repoCommit:String(args.sha || execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()),url,dpr,trials, platform:process.platform,node:process.version, startedAt:new Date().toISOString(), methodology:{onePercentLow:'1000 / mean(slowest ceil(1% * N) frame intervals)',latency:'pointer capture time to CPU render completion; estimate, not display end-to-end',cpu:'inclusive sections; labelsTotal includes occlusion, renderSubmission may include matrix work',gpu:'asynchronous WebGL timer queries when available; disjoint samples discarded',input:'CDP/Playwright trusted mouse/touch events with planned and actual send times'},runs:[],cold:[],environments:[] };
mkdirSync(dirname(out),{recursive:true});
async function save() {
  result.medians = Object.fromEntries(names.map(name => { const runs = result.runs.filter(r=>r.scenario===name); const keys=['fps','p50','p95','p99','onePercentLowFps','max','over33Percent','over50Percent']; return [name,Object.fromEntries(keys.map(k=>[k,percentile(runs.map(r=>r.summary[k]),.5)]))]; }));
  // Atomic replacement with bounded retry avoids losing a run to Windows viewer/AV file locks.
  const pending = `${out}.pending`;
  writeFileSync(pending,JSON.stringify(result,null,2));
  for(let attempt=0;;attempt++) {
    try { renameSync(pending,out); break; }
    catch(error) { if(attempt>=20)throw error; await delay(150); }
  }
}
async function trajectory(page, points, duration, pointer = 'mouse', buttons = 1) {
  const start = performance.now(); const trace = []; const pending=[];
  for (let i=0;i<points.length;i++) {
    const planned = i/(points.length-1)*duration; const remaining = start+planned-performance.now(); if(remaining>0) await delay(remaining);
    const [x,y]=points[i];
    const entry={plannedMs:planned,sentMs:performance.now()-start,x,y,ackMs:null}; trace.push(entry); page._benchmarkPosition={x,y};
    const request=pointer==='mouse' ? page._benchmarkCdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,buttons,timestamp:Date.now()/1000}) : page._benchmarkCdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y}],timestamp:Date.now()/1000});
    pending.push(request.then(()=>{entry.ackMs=performance.now()-start;}));
  }
  await Promise.all(pending);
  return trace;
}
async function down(page,x,y) { page._benchmarkPosition={x,y}; await page._benchmarkCdp.send('Input.dispatchMouseEvent',{type:'mouseMoved',x,y,buttons:0}); await page._benchmarkCdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1}); }
async function up(page) { await page._benchmarkCdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',...page._benchmarkPosition,button:'left',buttons:0,clickCount:1}); }
async function getPoint(page) { const rect=await page.locator('canvas').first().boundingBox(); const points=await page.evaluate(()=>window.__GLOBE_BENCH__.points()); const p=points.find(p=>p.id==='heaven-hell')||points[0]; return {x:rect.x+p.x,y:rect.y+p.y}; }
async function run(page, scenario) {
  await page.evaluate(()=>{ window.__GIFT_GLOBE__?.closePanel(); document.querySelector('.mode-panel button[aria-label="關閉玩法介紹"]')?.click(); window.__GLOBE_BENCH__.setYaw(0); scrollTo(0,0); });
  await delay(250);
  const rect=await page.locator('canvas').first().boundingBox(); const x=rect.x+rect.width*.85,y=rect.y+rect.height*.45;
  const points=(dx,dy=0,n=90)=>Array.from({length:n},(_,i)=>[x+dx*i/(n-1),y+dy*i/(n-1)]);
  await page.evaluate(name=>window.__GLOBE_BENCH__.begin(name),scenario);
  const start=performance.now(); let input=[];
  if(scenario==='idle') await delay(5000);
  if(scenario==='drag') {
    // Two identical in-canvas strokes: 880 CSS px total (> 2π), with a regrip at 2.5s.
    // Keeping releases inside both differently sized canvases avoids CDP out-of-window delivery artifacts.
    for(let stroke=0;stroke<2;stroke++) { await down(page,x,y); input.push(...await trajectory(page,points(-440,0,120),2500)); await up(page); }
  }
  if(scenario==='swipe') { await down(page,x,y); input=await trajectory(page,points(-210,0,25),180); await up(page); await delay(Math.max(0,5000-(performance.now()-start))); }
  if(scenario==='reverse') {
    await down(page,x-180,y);
    input=await trajectory(page,Array.from({length:180},(_,i)=>[x-180+150*Math.sin(i/179*Math.PI*3),y]),3500);
    await up(page); await delay(150); await down(page,page._benchmarkPosition.x,page._benchmarkPosition.y);
    input.push(...await trajectory(page,Array.from({length:30},(_,i)=>[x-180-i*4,y]),500)); await up(page); await delay(Math.max(0,5000-(performance.now()-start)));
  }
  if(scenario==='hover') { input=await trajectory(page,Array.from({length:180},(_,i)=>[rect.x+rect.width*(.2+.6*(i%60)/59),rect.y+rect.height*(.6+.2*Math.sin(i/20))]),4500,'mouse',0); const p=await getPoint(page); await page.mouse.click(p.x,p.y); await delay(Math.max(0,5000-(performance.now()-start))); }
  if(scenario==='touch') {
    const sy=Math.min(y,innerHeightFallback(rect)); const sx=300;
    await page._benchmarkCdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:sx,y:sy}]});
    input=await trajectory(page,Array.from({length:60},(_,i)=>[sx-i*180/59,sy]),1000,'touch');
    await page._benchmarkCdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); await delay(400);
    await page._benchmarkCdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:195,y:sy}]});
    input.push(...await trajectory(page,Array.from({length:20},(_,i)=>[195,sy-i*160/19]),400,'touch'));
    await page._benchmarkCdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]}); await delay(200);
    const scrolled=await page.evaluate(()=>scrollY); await page.evaluate(()=>{scrollTo(0,0);window.__GLOBE_BENCH__.setYaw(0);}); await delay(200); const p=await getPoint(page); await page.touchscreen.tap(p.x,p.y);
    input.push({verticalScrollY:scrolled}); await delay(Math.max(0,5000-(performance.now()-start)));
  }
  const data=await page.evaluate(()=>window.__GLOBE_BENCH__.end());
  return {...data,inputTrajectory:input,durationMs:performance.now()-start,summary:summarize(data)};
}
function innerHeightFallback(rect) { return Math.min(730,rect.y+rect.height*.45); }
try {
  for(const mobile of [false,true]) {
    const scenarios=names.filter(n=>mobile?n==='touch':n!=='touch'); if(!scenarios.length)continue;
    const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},deviceScaleFactor:dpr,hasTouch:mobile,isMobile:mobile});
    const page=await context.newPage(); const errors=[]; page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url); await page.waitForFunction(()=>!!window.__GLOBE_BENCH__,undefined,{timeout:45000});
    page._benchmarkCdp=await context.newCDPSession(page);
    const adapter=await page.evaluate(async()=>{try {const a=await navigator.gpu?.requestAdapter();return a?{...a.info.toJSON?.(),vendor:a.info.vendor,architecture:a.info.architecture,device:a.info.device,description:a.info.description}:null;}catch{return null;}});
    result.cold.push({mobile,...await run(page,mobile?'touch':'swipe')});
    await page.evaluate(()=>document.fonts.ready); await delay(1500);
    result.environments.push({mobile,webgpuAdapter:adapter,...await page.evaluate(()=>window.__GLOBE_BENCH__.environment())});
    for(let trial=0;trial<trials;trial++) for(const scenario of scenarios) {
      const data=await run(page,scenario); result.runs.push({trial,scenario,mobile,...data});await save();
      process.stdout.write(`${args.label||'codex'} ${scenario} ${trial+1}/${trials}: ${data.summary.fps.toFixed(1)} fps p95=${data.summary.p95?.toFixed(1)}ms\n`);
    }
    if(!mobile && args.screenshots) {
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.evaluate(()=>{document.querySelector('.mode-panel button[aria-label="關閉玩法介紹"]')?.click();});
      await page.mouse.move(20,20);
      for(const angle of [0,90,180,270]) {
        await page.evaluate(yaw=>window.__GLOBE_BENCH__.setYaw(yaw),-angle*Math.PI/180);await delay(350);
        const file=resolve('artifacts/rotation-optimization/screenshots',`${args.label||'codex'}-${angle}.png`);
        await page.screenshot({path:file,fullPage:true});
      }
    }
    result.errors=errors; await context.close();
  }
  result.completedAt=new Date().toISOString();await save();
} finally {await browser.close();}
