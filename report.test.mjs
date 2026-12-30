import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {renderReport,main} from './report.mjs';

// Renderer-only fixture. These are arbitrary values for exercising markup, not numerical research.
function fixture() {
 const a={spikeCount:0,firstSpikeLatencyMs:null,preProbeSpikeCount:0,trialSpikeCount:0};
 const b={spikeCount:1,firstSpikeLatencyMs:3,preProbeSpikeCount:0,trialSpikeCount:1};
 return {schemaVersion:1,config:{seed:1,count:2,historyDtMs:.02,primaryToleranceId:'strict',probe:{durationMs:20,onsetMs:1,endMs:20,amplitudesUaCm2:[10],dtMs:.02,fineDtMs:.01},tolerances:[{id:'strict',dvMax:.1,dslopeMax:.1,minPairs:1}]},matching:[{id:'strict',dvMax:.1,dslopeMax:.1,minPairs:1,eligibleCount:2,pairCount:1,meetsMinimum:true,status:'ok',pairs:[]}],rows:[{toleranceId:'strict',pairId:'fixture-1',aHistoryId:'A',bHistoryId:'B',dv:.01,dslope:.02,gateDistance:.1,amplitudeUaCm2:10,dtMs:.02,status:'ok',a,b,voltageRmseMv:.5,spikeDiscordance:true,deltaSpikeCountBMinusA:1,deltaFirstLatencyMsBMinusA:null,error:null}],summary:[{toleranceId:'strict',amplitudeUaCm2:10,dtMs:.02,attemptedRows:1,validRows:1,unresolvedRows:0,discordantCount:1,discordantFraction:1,meanVoltageRmseMv:.5,maxVoltageRmseMv:.5}],robustness:[{toleranceId:'strict',pairId:'fixture-1',amplitudeUaCm2:10,status:'ok',countsAgree:true,discordanceAgrees:true,maxFirstLatencyDeltaMs:.02,rmseDeltaMv:.005}],control:{status:'pass',rows:[{amplitudeUaCm2:10,dtMs:.02,equal:true,error:null}]},warnings:[],status:'complete'};
}
test('renderer-only fixture presents observations, units, table and offline SVG',()=>{
 const html=renderReport(fixture(),{fixture:true});
 assert.match(html,/TEST FIXTURE ONLY/);assert.match(html,/1\/1 \(100%\)/);assert.match(html,/μA|µA/);assert.match(html,/Hidden-gate distance/);assert.match(html,/class="disagree"/);assert.match(html,/Pair-level outcomes/);assert.match(html,/Same-state deterministic control/);
 assert.match(html,/No trace curves have been reconstructed/);assert.match(html,/No finite observed points for Hidden-gate distance vs paired spike latency difference/);
 assert.match(html,/Content-Security-Policy/);assert.doesNotMatch(html,/<script|src="https?:/i);
});
test('no valid rows never become a null fraction of zero',()=>{
 const d=fixture();d.rows[0]={...d.rows[0],a:null,b:null,spikeDiscordance:null,voltageRmseMv:null,status:'unresolved',error:'numerical failure'};d.summary[0]={...d.summary[0],validRows:0,unresolvedRows:1,discordantCount:0,discordantFraction:null,meanVoltageRmseMv:null,maxVoltageRmseMv:null};d.status='unresolved';
 const html=renderReport(d,{fixture:true});assert.match(html,/No evaluable pair result/);assert.match(html,/Primary evidence has an unmet minimum/);assert.match(html,/no valid result/);assert.match(html,/numerical failure/);assert.doesNotMatch(html,/0\/0/);assert.doesNotMatch(html,/class="disagree"/);
});
test('valid agreement uses circle and zero fraction; latency remains unavailable',()=>{
 const d=fixture();d.rows[0].spikeDiscordance=false;d.rows[0].b=d.rows[0].a;d.rows[0].deltaSpikeCountBMinusA=0;d.summary[0].discordantCount=0;d.summary[0].discordantFraction=0;
 const html=renderReport(d,{fixture:true});assert.match(html,/0\/1 \(0%\)/);assert.match(html,/class="agree"/);assert.doesNotMatch(html,/class="disagree"/);
});
test('rejects an inconsistent summary and malformed structure',()=>{
 const d=fixture();d.summary[0].discordantFraction=.75;
 assert.throws(()=>renderReport(d),/Inconsistent discordance fraction/);assert.throws(()=>renderReport({}),/Expected Voltage Twins/);
});
test('escapes untrusted text and SVG titles',()=>{
 const d=fixture();d.rows[0].pairId='<script>alert(1)</script>';d.warnings=['<img src=x onerror=alert(1)>'];d.rows[0].error='<b>not markup</b>';
 const html=renderReport(d);assert.doesNotMatch(html,/<script|<img|<b>not markup/);assert.match(html,/&lt;script&gt;/);assert.match(html,/&lt;img src=x/);
});
test('CLI consumes supplied JSON, writes new output, rejects overwrite',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'voltage-twins-report-test-'));
 try{const input=path.join(dir,'renderer-fixture.json'),out=path.join(dir,'renderer-fixture.html');await writeFile(input,JSON.stringify(fixture()));await main([input,out]);assert.match(await readFile(out,'utf8'),/1\/1 \(100%\)/);await assert.rejects(main([input,out]),/EEXIST/);await assert.rejects(main([input,input]),/must differ/);}
 finally{await rm(dir,{recursive:true,force:true});}
});
test('only actual supplied sampled trace is rendered; unresolved or missing trace remains absent',()=>{
const d=fixture();d.exampleTrace={status:'ok',pairId:'renderer-fixture-only',amplitudeUaCm2:8,dtMs:.05,timeMs:[0,.05,.10],aVoltageMv:[-65,-64,-63],bVoltageMv:[-65,-64,-62],currentUaCm2:[0,8,0],aSpikeTimesMs:[],bSpikeTimesMs:[]};
let html=renderReport(d,{fixture:true});assert.match(html,/class="trace-a"/);assert.match(html,/class="trace-b"/);assert.match(html,/Recorded trace data \(3 samples\)/);assert.match(html,/TEST FIXTURE ONLY/);
d.exampleTrace.status='unresolved';html=renderReport(d,{fixture:true});assert.match(html,/No valid sampled trace/);assert.doesNotMatch(html,/class="trace-a"/);
});
