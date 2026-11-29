import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = 'artifacts/rotation-optimization';
const median = a => { const values = a.filter(x => x !== null && x !== undefined && Number.isFinite(x)).sort((a,b)=>a-b); return values.length ? values[Math.floor(values.length/2)] : null; };
const p95 = a => a.length ? [...a].sort((a,b)=>a-b)[Math.floor((a.length-1)*.95)] : null;
function motion(run) {
  const release = [...run.events].reverse().find(e=>e.type==='pointerup');
  const travel = release ? run.state.yaw-release.yaw : 0;
  const after = release ? run.samples.filter(f=>f.time>=release.time) : [];
  const reached = after.find(f=>Math.sign(travel)*(f.yaw-release.yaw)>=Math.abs(travel)*.9);
  const reversals=[]; let held=false, previousX=0, direction=0;
  for(const event of run.events) {
    if(event.type==='pointerdown') { held=true; previousX=event.x; direction=0; }
    if(event.type==='pointerup'||event.type==='pointercancel') held=false;
    if(event.type!=='pointermove'||!held)continue;
    const dx=event.x-previousX; previousX=event.x;
    if(Math.abs(dx)<.02)continue;
    const sign=Math.sign(dx);
    if(direction && sign!==direction && event.dragging) {
      const frame=run.samples.find((f,i)=>i>0 && f.time>=event.time && f.time-event.time<1000 && Math.sign(f.yaw-run.samples[i-1].yaw)===sign);
      reversals.push({inputTime:event.time,direction:sign,responseRafTime:frame?.time??null,estimatedMs:frame?frame.time-event.time:null});
    }
    direction=sign;
  }
  return {timeTo90Ms:release&&reached?reached.time-release.time:null,reversals,reverseP95Ms:p95(reversals.map(r=>r.estimatedMs).filter(x=>x!==null))};
}
const configurations = ['baseline-codex', 'baseline-antigravity', 'baseline-antigravity-webgl', 'after-rotation-antigravity', 'after-rotation', 'ablation-labels', 'ablation-bvh', 'final-codex', 'baseline-codex-dpr2', 'final-codex-dpr2', 'antigravity-dpr2', 'optimized-antigravity-profile', 'final-cpu-detail', 'baseline-cpu-detail'];
const rows = [];
const motionRuns=[];
for (const name of configurations) {
  const path = `${root}/${name}.json`; if (!existsSync(path)) continue;
  const data = JSON.parse(readFileSync(path, 'utf8'));
  if (!data.completedAt) throw new Error(`Incomplete benchmark: ${name}`);
  for (const scenario of [...new Set(data.runs.map(r => r.scenario))]) {
    const runs = data.runs.filter(r => r.scenario === scenario);
    const sum = runs.map(r => r.summary);
    const motions = runs.map(run=>{const result=motion(run);motionRuns.push({configuration:name,scenario,trial:run.trial,...result});return result;});
    const row = { configuration: name, scenario, trials: runs.length,
      fps: median(sum.map(s=>s.fps)), p50Ms:median(sum.map(s=>s.p50)),p95Ms:median(sum.map(s=>s.p95)),p99Ms:median(sum.map(s=>s.p99)), onePercentLowFps:median(sum.map(s=>s.onePercentLowFps)),long33Percent:median(sum.map(s=>s.over33Percent)),long50Percent:median(sum.map(s=>s.over50Percent)),
      inputToFrameP95Ms:median(sum.map(s=>s.inputToRenderMs.p95)),trackingP95Radians:median(sum.map(s=>s.dragTrackingRadians.p95)),releaseRadians:median(sum.map(s=>s.releaseTravel)),stopMs:median(sum.map(s=>s.stopMs)),
      timeTo90Ms:median(motions.map(m=>m.timeTo90Ms)),reverseP95Ms:scenario==='reverse'?median(motions.map(m=>m.reverseP95Ms)):null,
      cpuOcclusionMeanMs:median(sum.map(s=>s.cpu.occlusion?.mean||0)), cpuOcclusionP95Ms:median(sum.map(s=>s.cpu.occlusion?.p95||0)),cpuFrameMeanMs:median(sum.map(s=>s.cpu.frameTotal?.mean||0)),cpuRenderP95Ms:median(sum.map(s=>s.cpu.renderSubmission?.p95||0)),gpuP50Ms:median(sum.map(s=>s.gpuMs.p50)),gpuP95Ms:median(sum.map(s=>s.gpuMs.p95)),
      cpuMatrixMeanMs:median(sum.map(s=>s.cpu.matrix?.mean||0)),cpuRotationMeanMs:median(sum.map(s=>s.cpu.rotation?.mean||0)),cpuSnowMeanMs:median(sum.map(s=>s.cpu.sceneAnimation?.mean||0)),cpuHitMeanMs:median(sum.map(s=>s.cpu.inputHit?.mean||0)),
      calls:median(runs.flatMap(r=>r.samples.map(s=>s.calls))),triangles:median(runs.flatMap(r=>r.samples.map(s=>s.triangles))),
      allTrialFps:sum.map(s=>s.fps),allTrialP95Ms:sum.map(s=>s.p95),
      occlusionWorkDuringDrag: runs.reduce((count,run)=>count+run.samples.filter(s=>s.dragging && (s.cpu.occlusion||0)>0).length,0),
      environment:data.environments.filter(e=>e.mobile===(scenario==='touch')),
    };
    rows.push(row);
  }
}
writeFileSync(`${root}/comparison.json`,JSON.stringify({aggregation:'Median of five separate trial summaries; all individual trials and raw samples remain in their source JSON',rows},null,2));
writeFileSync(`${root}/motion-analysis.json`,JSON.stringify({method:'Derived from unchanged raw samples. Release 90% is 90% of total post-release yaw travel. Reverse response is first subsequent sampled rAF yaw delta matching a pointer direction change while held; an approximate sampled response, not physical display latency. Null means no matching frame within 1 second.',runs:motionRuns},null,2));
const sha = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const hash = value => createHash('sha256').update(value.replace(/\r\n/g,'\n')).digest('hex');
const paths = ['src/scene/models.ts','src/App.tsx','src/styles.css','src/data/gameModes.ts','src/scene/GlobeEngine.ts','src/scene/interaction/ScenePicker.ts','src/scene/interaction/RotationController.ts','src/scene/interaction/rotationConfig.ts'];
const files = paths.map(path=>{
  const current = hash(readFileSync(path,'utf8')); let before=null;
  try {before=hash(execFileSync('git',['show',`${sha}:${path}`],{encoding:'utf8',stdio:['ignore','pipe','ignore']}));} catch { /* new source */ }
  return {path,baseSha256:before,currentSha256:current,unchanged:before===current};
});
writeFileSync(`${root}/source-manifest.json`,JSON.stringify({baseCommit:sha,referenceCommit:'b75ffaaaf34b306c4fb2797c52858009432ded66',workingTreeChanges:true,normalization:'LF before SHA-256',files},null,2));
process.stdout.write('| Configuration | Scenario | FPS | P95 ms | >33 ms % | Tracking p95 rad | Input→frame p95 ms |\n|---|---|---:|---:|---:|---:|---:|\n');
for(const row of rows) process.stdout.write(`| ${row.configuration} | ${row.scenario} | ${row.fps?.toFixed(1)} | ${row.p95Ms?.toFixed(1)} | ${row.long33Percent?.toFixed(2)} | ${row.trackingP95Radians?.toFixed(4)||'—'} | ${row.inputToFrameP95Ms?.toFixed(2)||'—'} |\n`);
