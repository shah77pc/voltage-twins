import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';

const safe = x => String(x ?? 'Not available').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = (x,n=3) => Number.isFinite(x) ? (x===0?'0':Math.abs(x)<0.001?x.toExponential(2):Number(x.toFixed(n)).toString()) : '—';
const pct = x => Number.isFinite(x) ? num(x*100,1)+'%' : '—';
const yn = x => x===true?'Yes':x===false?'No':'—';
const table = (caption,heads,rows) => '<div class="scroll" tabindex="0" role="region" aria-label="'+safe(caption)+'"><table><caption>'+safe(caption)+'</caption><thead><tr>'+heads.map(h=>'<th scope="col">'+safe(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+safe(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const empty = text => '<p class="empty">'+safe(text)+'</p>';
const finite = Number.isFinite;
const rowsOK = r => r && r.status==='ok' && typeof r.spikeDiscordance==='boolean' && finite(r.voltageRmseMv) && finite(r.a?.spikeCount) && finite(r.b?.spikeCount);
const asArray = x => Array.isArray(x)?x:[];
const ndata = x => finite(x)?x:NaN;

function validate(d) {
  if(!d || typeof d!=='object' || !('schemaVersion' in d) || !d.config ||
      !Array.isArray(d.matching) || !Array.isArray(d.rows) || !Array.isArray(d.summary) ||
      !Array.isArray(d.robustness) || !d.control || !Array.isArray(d.control.rows)) {
    throw new Error('Expected Voltage Twins experiment JSON (config, matching, rows, robustness, summary, control); no report created.');
  }
  for(const k of ['rows','summary','matching','robustness']){
    if(d[k].some(r=>!r || typeof r!=='object'))throw new Error('Invalid '+k+' row; no report created.');
  }
  for(const s of d.summary){
    if(Number.isFinite(s.validRows) && Number.isFinite(s.discordantCount)){
      if(s.validRows<0||s.discordantCount<0||s.discordantCount>s.validRows)throw new Error('Inconsistent discordance counts; no report created.');
      if(s.validRows>0 && (!Number.isFinite(s.discordantFraction) || Math.abs(s.discordantFraction-s.discordantCount/s.validRows)>1e-9))throw new Error('Inconsistent discordance fraction; no report created.');
    }
  }
  return d;
}

const svg = (title,desc,body,w=800,h=345) => '<svg role="img" aria-label="'+safe(title)+'" viewBox="0 0 '+w+' '+h+'" xmlns="http://www.w3.org/2000/svg"><title>'+safe(title)+'</title><desc>'+safe(desc)+'</desc>'+body+'</svg>';
const text = (x,y,t,a='middle',cls='axis')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+a+'" class="'+cls+'">'+safe(t)+'</text>';
const line = (x1,y1,x2,y2,cls='grid')=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" class="'+cls+'"/>';
const section = (id,title,content) => '<section aria-labelledby="'+id+'"><h2 id="'+id+'">'+safe(title)+'</h2>'+content+'</section>';

function groupChart(groups){
  const xs=groups.filter(g=>finite(g.discordantFraction)&&g.validRows>0);
  if(!xs.length)return empty('No evaluated, valid group has a discordance fraction; no bars are drawn.');
  const W=800, left=214,right=54, top=22, step=28,H=top+step*xs.length+48, pw=W-left-right;
  let body='';
  for(let i=0;i<=4;i++){
    const x=left+pw*i/4;
    body+=line(x,top-6,x,H-30)+text(x,H-10,25*i+'%');
  }
  xs.forEach((g,i)=>{
    const y=top+i*step;
    const label=g.toleranceId+' · '+num(g.amplitudeUaCm2)+' · '+num(g.dtMs)+'ms';
    body+=text(left-8,y+13,label,'end')+'<rect x="'+left+'" y="'+y+'" width="'+(g.discordantFraction*pw)+'" height="18" rx="3" class="bar"/>';
    body+=text(left+g.discordantFraction*pw+6,y+13,g.discordantCount+'/'+g.validRows,'start','annotation');
  });
  return '<figure>'+svg('Spike versus no-spike disagreement by group','Bars show observed fraction among valid rows only; each row is labeled by tolerance, probe amplitude and integration step. Exact data are in the accompanying table.',body,W,H)+'<figcaption>Group labels: tolerance · probe amplitude (µA/cm²) · integration step (ms). Numbers are disagreement count / valid rows. Failed or unresolved rows are not counted as zero.</figcaption></figure>';
}
function scatter(rows,key,xLabel,yKey,yLabel,title){
  const points=rows.filter(rowsOK).filter(r=>finite(r[key])&&finite(r[yKey]));
  if(!points.length)return empty('No finite observed points for '+title+'.');
  const W=800,H=335,l=90,r=32,t=23,b=60,w=W-l-r,h=H-t-b;
  const xa=points.map(q=>q[key]),ya=points.map(q=>q[yKey]);
  const x0=Math.min(0,...xa),x1=Math.max(0,...xa),y0=Math.min(0,...ya),y1=Math.max(0,...ya);
  const X=x=>l+(x-x0)/(x1===x0?1:x1-x0)*w,Y=y=>t+h-(y-y0)/(y1===y0?1:y1-y0)*h;
  let body='';
  for(let i=0;i<=4;i++){
    const xx=x0+(x1-x0)*i/4, yy=y0+(y1-y0)*i/4, xp=l+w*i/4,yp=t+h-h*i/4;
    body+=line(xp,t,xp,t+h)+line(l,yp,l+w,yp)+text(xp,t+h+21,num(xx,4))+text(l-10,yp+4,num(yy,4),'end');
  }
  body+=text(l+w/2,H-7,xLabel)+ '<text class="axis" transform="translate(16 '+(t+h/2)+') rotate(-90)" text-anchor="middle">'+safe(yLabel)+'</text>';
  for(const p of points){const x=X(p[key]),y=Y(p[yKey]);
    const label=safe(p.toleranceId+' / '+p.pairId+' / '+p.amplitudeUaCm2+' µA/cm²; '+xLabel+' '+num(p[key],6)+', '+yLabel+' '+num(p[yKey],6)+', disagreement '+yn(p.spikeDiscordance));
    body+=p.spikeDiscordance?'<path class="disagree" d="M'+x+' '+(y-5)+' L'+(x+5)+' '+(y+4)+' L'+(x-5)+' '+(y+4)+' Z"><title>'+label+'</title></path>':'<circle class="agree" cx="'+x+'" cy="'+y+'" r="3.5"><title>'+label+'</title></circle>';
  }
  return '<figure>'+svg(title,'Each circle represents a valid row with agreement; each triangle represents a valid row with disagreement. Multiple repeated pairs and amplitudes may overlap. This is descriptive, not independent statistical inference.',body)+'<figcaption>Circle = agreement; triangle = disagreement. Repeated pair/amplitude observations are descriptive, not independent replicates. Exact values are in the pair-result table.</figcaption></figure>';
}

function traces(d){
 const t=d.exampleTrace;
 if(!t)return empty('The experiment output does not supply a sampled voltage/time trace. No trace curves have been reconstructed from summary values.');
 const ts=asArray(t.timeMs), a=asArray(t.aVoltageMv),b=asArray(t.bVoltageMv),u=asArray(t.currentUaCm2);
 if(t.status!=='ok' || ts.length<2 || ![a,b,u].every(v=>v.length===ts.length && v.every(finite)) || !ts.every(finite) || !ts.slice(1).every((v,i)=>v>ts[i])){
  return empty('No valid sampled trace (status: '+String(t.status??'not supplied')+'). No curve was drawn; this is not a zero response.');
 }
 const W=800,H=390,l=90,r=30,w=W-l-r,top=26,vH=195,lower=258,uH=75, x0=ts[0],x1=ts.at(-1), minV=Math.min(...a,...b),maxV=Math.max(...a,...b),minU=Math.min(...u),maxU=Math.max(...u);
 const X=x=>l+(x-x0)/(x1-x0)*w,valY=(v,lo,hi,y,h)=>y+h-(v-lo)/(hi===lo?1:hi-lo)*h,V=v=>valY(v,minV,maxV,top,vH),U=v=>valY(v,minU,maxU,lower,uH);
 let body='';
 for(let i=0;i<=4;i++){
   const x=l+w*i/4;
   body+=line(x,top,x,top+vH)+line(x,lower,x,lower+uH)+text(x,lower+uH+20,num(x0+(x1-x0)*i/4,3));
   const vv=minV+(maxV-minV)*i/4,vy=top+vH-vH*i/4;
   body+=line(l,vy,l+w,vy)+text(l-9,vy+4,num(vv,2),'end');
 }
 for(let i=0;i<=2;i++){
   const uv=minU+(maxU-minU)*i/2,uy=lower+uH-uH*i/2;
   body+=line(l,uy,l+w,uy)+text(l-9,uy+4,num(uv,2),'end');
 }
 const points=(v,Y)=>ts.map((x,i)=>X(x).toFixed(2)+','+Y(v[i]).toFixed(2)).join(' ');
 body+='<polyline class="trace-a" points="'+points(a,V)+'"/><polyline class="trace-b" points="'+points(b,V)+'"/><polyline class="trace-u" points="'+points(u,U)+'"/>';
 for(const [src,dy,klass] of [[t.aSpikeTimesMs,top+5,'mark-a'],[t.bSpikeTimesMs,top+15,'mark-b']]){
  for(const x of asArray(src).filter(v=>finite(v)&&v>=x0&&v<=x1)){body+='<line class="'+klass+'" x1="'+X(x)+'" y1="'+dy+'" x2="'+X(x)+'" y2="'+(dy+8)+'"><title>Recorded spike at '+num(x,3)+' ms</title></line>';}
 }
 body+='<text class="axis" transform="translate(16 '+(top+vH/2)+') rotate(-90)" text-anchor="middle">Membrane V (mV)</text><text class="axis" transform="translate(16 '+(lower+uH/2)+') rotate(-90)" text-anchor="middle">Current (µA/cm²)</text>'+text(l+w/2,H-7,'Recorded time (ms)');
 const traceLabel='Illustrative sampled trace: '+String(t.pairId??'preselected pair')+' · histories '+String(t.aHistoryId??'—')+' vs '+String(t.bHistoryId??'—')+' · '+num(t.amplitudeUaCm2)+' µA/cm² · integration step '+num(t.dtMs)+' ms';
 return '<p><strong>'+safe(traceLabel)+'</strong> · status '+safe(t.status)+'</p><p class="muted">Preselected illustration, not chosen for an effect. Solid mint is A; dashed amber is B; vertical marks are supplied spikes. Current is the supplied input trace. No interpolation beyond connecting recorded samples.</p><figure>'+svg('Recorded pair voltage and input trace','Both observed voltage traces share the same time and voltage axes. The supplied synthetic current is plotted directly below them. All values come from the supplied JSON.',body,W,H)+'<figcaption>Voltage A/B (mV), model current (µA/cm²), time (ms). Exact recorded samples follow.</figcaption></figure><details><summary>Recorded trace data ('+ts.length+' samples)</summary>'+table('Recorded time, voltage and current samples',['Time ms','A voltage mV','B voltage mV','Input µA/cm²'],ts.map((x,i)=>[num(x,6),num(a[i],6),num(b[i],6),num(u[i],6)]))+'</details>';
}

export function renderReport(input,{fixture=false}={}){
 const d=validate(input), cfg=d.config, pr=cfg.probe??{}, primary=cfg.primaryToleranceId??cfg.tolerances?.[0]?.id, amp=cfg.primaryAmplitudeUaCm2??null;
 const groups=d.summary.filter(s=>s.toleranceId===primary && (amp===null || s.amplitudeUaCm2===amp));
 const mainGroup=groups.filter(s=>s.dtMs===pr.dtMs || !finite(pr.dtMs));
 const primaryRows=d.rows.filter(s=>s.toleranceId===primary && (amp===null||s.amplitudeUaCm2===amp) && (s.dtMs===pr.dtMs || !finite(pr.dtMs)));
 const rows=primaryRows.filter(rowsOK);
 const primaryMatch=d.matching.find(m=>m.id===primary);
 const primaryRobust=d.robustness.filter(r=>r.toleranceId===primary && (amp===null||r.amplitudeUaCm2===amp));
 const sensitive=primaryRobust.filter(r=>r.status==='sensitive').length, unresolved=primaryRobust.filter(r=>r.status==='unresolved').length;
 const enough=primaryMatch?.meetsMinimum===true;
 const allPrimaryRowsResolved=primaryRows.length>0 && primaryRows.every(rowsOK);
 const primaryUnqualified=!enough || !allPrimaryRowsResolved || !primaryRobust.length || sensitive>0 || unresolved>0 || d.control.status!=='pass';
 const groupText=mainGroup.length?mainGroup.map(s=>num(s.amplitudeUaCm2)+' µA/cm²: '+(finite(s.validRows)&&s.validRows>0?s.discordantCount+'/'+s.validRows+' ('+pct(s.discordantFraction)+')':'no valid result')).join('; '):'No primary summary rows were supplied.';
 const baseline='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'"><title>Voltage Twins | experiment report</title><style>';
 const css=`
 :root{color-scheme:dark;--bg:#101a25;--surface:#172536;--line:#31465d;--text:#edf3f5;--muted:#b5c8d6;--mint:#7be2cb;--amber:#ffce79;--alert:#ffd08a;font-family:system-ui,sans-serif}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);line-height:1.55}main{max-width:1150px;margin:auto;padding:clamp(16px,4vw,48px);min-width:0}header{border-bottom:1px solid var(--line);padding-bottom:20px;margin-bottom:22px}.eyebrow{font-size:.82rem;letter-spacing:.13em;color:var(--mint);font-weight:700;text-transform:uppercase}h1{font-size:clamp(2.4rem,7vw,4.7rem);line-height:1.08;margin:8px 0}h2{font-size:1.35rem;margin:.1em 0 .7em}h3{margin:1.2em 0 .2em}p{margin:.55em 0;max-width:80ch}section{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:clamp(14px,3vw,26px);margin:18px 0;min-width:0}figure{margin:18px 0;min-width:0}svg{max-width:100%;height:auto;display:block;background:#132131;border:1px solid var(--line);border-radius:9px}figcaption,.muted{color:var(--muted);font-size:.9rem}.empty,.notice{border-left:4px solid var(--amber);padding:6px 12px;color:var(--alert);background:#243448}.grid{stroke:#40566b;stroke-width:1}.axis{fill:var(--muted);font-size:12px}.annotation{fill:var(--text);font-size:11px}.bar{fill:var(--mint)}.trace-a,.trace-b,.trace-u{fill:none;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}.trace-a,.mark-a{stroke:var(--mint)}.trace-b,.mark-b{stroke:var(--amber)}.trace-b{stroke-dasharray:6 4}.trace-u{stroke:#c9d8e7}.mark-a,.mark-b{stroke-width:2}.agree{fill:var(--mint);stroke:#102230;stroke-width:1}.disagree{fill:var(--amber);stroke:#102230;stroke-width:1}.scroll{overflow:auto;max-width:100%;min-width:0;border:1px solid var(--line);border-radius:8px;margin:12px 0 18px}.scroll:focus-visible{outline:3px solid var(--amber);outline-offset:3px}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums;font-size:.86rem;text-align:left}caption{text-align:left;padding:10px;color:var(--mint);font-weight:700}th,td{padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap}th{color:var(--muted);background:#112131}td:last-child{max-width:35ch;white-space:normal;overflow-wrap:anywhere}details{border-top:1px solid var(--line);margin-top:12px;padding-top:10px}summary{cursor:pointer;color:var(--mint)}summary:focus-visible{outline:3px solid var(--amber)}code{overflow-wrap:anywhere}footer{color:var(--muted);font-size:.87rem}a{color:var(--mint)}@media(max-width:520px){main{padding:14px}section{padding:13px}table{font-size:.78rem}}
 `;
 let html=baseline+css+'</style></head><body><main><header><div class="eyebrow">Synthetic experimental report · schema '+safe(d.schemaVersion)+'</div><h1>Voltage Twins</h1><p>Matched voltage and model-computed slope, then identical probe current: compare divergence in the responses of simulated Hodgkin–Huxley states with different hidden gates.</p><p class="notice">Numerical model only. No biological recordings, medical claims, classification claims or discovery-priority claims.</p>'+(fixture?'<p class="notice"><strong>TEST FIXTURE ONLY — fabricated input for renderer validation. Not a research result.</strong></p>':'')+'</header>';
 html+=section('primary','Primary simulated result','<p><strong>Experiment status:</strong> '+safe(d.status)+'</p><p><strong>Primary tolerance:</strong> '+safe(primary)+'; primary integration step '+num(pr.dtMs)+' ms'+(amp!==null?', primary probe '+num(amp)+' µA/cm²':'')+'.</p><p>'+safe(groupText)+'</p><p><strong>Frozen primary pairs:</strong> '+safe(primaryMatch?.pairCount)+' / minimum '+safe(primaryMatch?.minPairs)+'; refinement sensitivity '+sensitive+'; unresolved refinement '+unresolved+'.</p>'+(primaryUnqualified?'<p class="notice">Primary evidence has an unmet minimum, unresolved probe or refinement, unavailable refinement, or failed deterministic control. Interpret observed rows descriptively, not as a successful primary conclusion.</p>':'')+(rows.length?'':'<p class="notice">No evaluable pair result in the selected primary slice. This is not evidence of agreement or disagreement.</p>')+'<p class="muted">A disagreement is one state producing a spike in the response window while the other produces none; group counts reflect the supplied experiment summary. No population inference is made.</p>');
 html+=section('setting','Experiment settings','<p>Seed '+safe(cfg.seed)+'; requested history count '+safe(cfg.count)+'; history integration step '+num(cfg.historyDtMs)+' ms. Probe step '+num(pr.dtMs)+' ms, refinement step '+num(pr.fineDtMs)+' ms; probe onset '+num(pr.onsetMs)+' ms, probe end '+num(pr.endMs)+' ms, configured duration '+num(pr.durationMs)+' ms.</p><p>Applied probe amplitudes: '+safe(asArray(pr.amplitudesUaCm2).map(x=>num(x)).join(', '))+' µA/cm².</p><p>Response window: '+safe(cfg.eventWindow??'Not separately specified')+'. RMSE window: '+safe(cfg.rmseWindow??'Not separately specified')+'.</p>'+table('Matching tolerances and outcomes',['Tolerance','Max |ΔV| (mV)','Max |ΔdV/dt| (mV/ms)','Minimum pairs','Eligible','Pairs','Minimum met','Status'],d.matching.map(m=>[m.id,num(m.dvMax),num(m.dslopeMax),m.minPairs,m.eligibleCount,m.pairCount,yn(m.meetsMinimum),m.status])));
 html+=section('comparison','Disagreement across tolerance groups',groupChart(d.summary)+table('All supplied group summaries',['Tolerance','Probe µA/cm²','Step ms','Attempted','Valid','Unresolved','Disagree','Fraction','Mean V RMSE (mV)','Max V RMSE (mV)'],d.summary.map(r=>[r.toleranceId,num(r.amplitudeUaCm2),num(r.dtMs),r.attemptedRows,r.validRows,r.unresolvedRows,r.discordantCount,pct(r.discordantFraction),num(r.meanVoltageRmseMv),num(r.maxVoltageRmseMv)])));
 html+=section('distance','Matched-state diagnostics', '<p>Primary-slice observations across the declared probe amplitudes. Compare residual differences in voltage/model-slope match and remaining gate differences with voltage-response divergence; correlation does not establish causation.</p>'+scatter(rows,'dv','|ΔV| (mV)','voltageRmseMv','Voltage RMSE (mV)','Initial voltage difference vs response divergence')+scatter(rows,'dslope','|ΔdV/dt| (mV/ms)','voltageRmseMv','Voltage RMSE (mV)','Initial slope difference vs response divergence')+scatter(rows,'gateDistance','Hidden-gate distance (dimensionless)','voltageRmseMv','Voltage RMSE (mV)','Hidden-gate distance vs response divergence')+scatter(rows,'gateDistance','Hidden-gate distance (dimensionless)','deltaFirstLatencyMsBMinusA','Latency B − A (ms)','Hidden-gate distance vs paired spike latency difference')+'<p class="muted">The latency-difference chart includes only rows with a finite difference supplied by the experiment. Missing latency is not zero.</p>');
 html+=section('trace','Sampled pair traces',traces(d));
 html+=section('pairdata','Pair-level outcomes','<p>All rows below are as supplied by the experiment, including unresolved rows. First-spike latency is relative to probe onset; absent latency is marked —. Δ counts and latencies are B minus A.</p>'+table('Pair-level outcomes',['Tolerance','Pair','A history','B history','|ΔV| mV','|Δslope| mV/ms','Gate distance','Probe µA/cm²','Step ms','Status','A count','B count','A latency ms','B latency ms','A pre-probe count','B pre-probe count','Δ count','Δ latency ms','V RMSE mV','Disagree','Error'],d.rows.map(r=>[r.toleranceId,r.pairId,r.aHistoryId,r.bHistoryId,num(r.dv,6),num(r.dslope,6),num(r.gateDistance,6),num(r.amplitudeUaCm2),num(r.dtMs),r.status,num(r.a?.spikeCount),num(r.b?.spikeCount),num(r.a?.firstSpikeLatencyMs),num(r.b?.firstSpikeLatencyMs),num(r.a?.preProbeSpikeCount),num(r.b?.preProbeSpikeCount),num(r.deltaSpikeCountBMinusA),num(r.deltaFirstLatencyMsBMinusA),num(r.voltageRmseMv),yn(r.spikeDiscordance),r.error??'—'])));
 html+=section('robustness','Refinement and deterministic control','<p><strong>Same-state deterministic control:</strong> '+safe(d.control.status)+'.</p>'+table('Same-state control rows',['Probe µA/cm²','Step ms','Equal','Error'],d.control.rows.map(r=>[num(r.amplitudeUaCm2),num(r.dtMs),yn(r.equal),r.error??'—']))+table('Integration refinement comparisons',['Tolerance','Pair','Probe µA/cm²','Status','Counts agree','Disagreement agrees','Max latency change ms','RMSE change mV'],d.robustness.map(r=>[r.toleranceId,r.pairId,num(r.amplitudeUaCm2),r.status,yn(r.countsAgree),yn(r.discordanceAgrees),num(r.maxFirstLatencyDeltaMs),num(r.rmseDeltaMv)])));
 html+=section('limits','Interpretation and limitations','<ul><li>Potential response divergence is conditional on the numerical model, stimulus histories, tolerance filters, probe and integration settings.</li><li>Matched observations are not mathematically identical full states. Remaining voltage and slope differences are reported, not hidden; matching is not proof that gate differences alone caused the outcome.</li><li>Rows can reuse histories or pairs across tolerance/probe groups. Group fractions are descriptive, not independent trials or population estimates.</li><li>Agreement, null results, insufficient matches, integration failures and robustness failures must be kept distinct. No unresolved result is treated as a zero spike count or zero effect.</li><li>No novelty priority, biological realism, clinical utility, or model performance claim is made.</li></ul>'+(asArray(d.warnings).length?'<h3>Experiment warnings</h3><ul>'+d.warnings.map(w=>'<li>'+safe(typeof w==='string'?w:JSON.stringify(w))+'</li>').join('')+'</ul>':'<p class="muted">No warnings were supplied by the experiment JSON.</p>'));
 return html+'<footer>Standalone offline report generated only from the supplied experiment JSON. No external resources or scripts.</footer></main></body></html>';
}

export async function main(args=process.argv.slice(2)){
 if(args.length!==2)throw new Error('Usage: node report.mjs experiment.json report.html');
 if(path.resolve(args[0])===path.resolve(args[1]))throw new Error('Input and output must differ.');
 const d=JSON.parse(await readFile(args[0],'utf8'));
 const html=renderReport(d);
 await writeFile(args[1],html,{encoding:'utf8',flag:'wx'});
 console.log('Wrote '+args[1]);
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){main().catch(e=>{console.error(e.message);process.exitCode=1;});}
