import test from 'node:test';
import assert from 'node:assert/strict';
import {REST_STATE,HH_PARAMETERS,hhRates,settleRest,voltageSlope,stepHH,simulateHH} from './hh.mjs';
const close=(a,b,tol)=>assert.ok(Math.abs(a-b)<=tol,`${a} vs ${b} (tol ${tol})`);
const pulse=t=>t>=5&&t<15?10:0;

test('classical removable rate limits are finite and continuous',()=>{
  close(hhRates(-40).alphaM,1,1e-15);
  close(hhRates(-55).alphaN,0.1,1e-15);
  for(const epsilon of [-1e-8,1e-8]) {
    close(hhRates(-40+epsilon).alphaM,1,1e-8);
    close(hhRates(-55+epsilon).alphaN,0.1,1e-9);
  }
  assert.ok(Object.values(hhRates(-65)).every(x=>Number.isFinite(x)&&x>0));
});

test('rest gates are steady at -65 mV; settled state remains quiet',()=>{
  const r=hhRates(REST_STATE.v);
  close(r.alphaM*(1-REST_STATE.m)-r.betaM*REST_STATE.m,0,1e-15);
  close(r.alphaH*(1-REST_STATE.h)-r.betaH*REST_STATE.h,0,1e-15);
  close(r.alphaN*(1-REST_STATE.n)-r.betaN*REST_STATE.n,0,1e-15);
  const settled=settleRest();
  assert.ok(Math.abs(voltageSlope(settled))<1e-5);
  const trace=simulateHH({initialState:settled,durationMs:20});
  assert.equal(trace.spikeTimesMs.length,0);
  assert.ok(Math.max(...trace.voltageMv)-Math.min(...trace.voltageMv)<1e-4);
});

test('explicit slope responds linearly to injected current; step does not mutate',()=>{
  const state={...REST_STATE};
  const original={...state};
  close(voltageSlope(state,12)-voltageSlope(state,2),10/HH_PARAMETERS.capacitanceUfCm2,1e-12);
  const next=stepHH(state,10,.05);
  assert.deepEqual(state,original);
  assert.notEqual(next,state);
  assert.ok(next.v>state.v);
  assert.ok(Object.isFrozen(REST_STATE));
});

test('inclusive grid, waveform samples, states and spikes are deterministic',()=>{
  const st=settleRest();
  const options={initialState:st,dtMs:.05,durationMs:20,currentAt:pulse};
  const a=simulateHH(options),b=simulateHH(options);
  assert.deepEqual(a,b);
  assert.equal(a.timeMs.length,401);assert.equal(a.voltageMv.length,401);
  assert.equal(a.states.length,401);assert.equal(a.currentUaCm2.length,401);
  assert.equal(a.timeMs[0],0);assert.equal(a.timeMs.at(-1),20);
  assert.deepEqual(a.states[0],st);assert.notEqual(a.states[0],st);
  assert.equal(a.currentUaCm2[99],0);assert.equal(a.currentUaCm2[100],10);
  assert.equal(a.currentUaCm2[299],10);assert.equal(a.currentUaCm2[300],0);
  assert.ok(a.states.every((s,i)=>Number.isFinite(s.v)&&s.v===a.voltageMv[i]&&[s.m,s.h,s.n].every(x=>Number.isFinite(x)&&x>=0&&x<=1)));
  assert.equal(a.spikeTimesMs.length,1);
  const spikeIndex=a.timeMs.indexOf(a.spikeTimesMs[0]);
  assert.ok(a.voltageMv[spikeIndex-1]<0&&a.voltageMv[spikeIndex]>=0);
});

test('selected ordinary pulse agrees with half-step reference within declared tolerances',()=>{
  const initialState=settleRest();
  const options={initialState,durationMs:20,currentAt:pulse};
  const coarse=simulateHH({...options,dtMs:.05});
  const fine=simulateHH({...options,dtMs:.025});
  assert.equal(coarse.spikeTimesMs.length,1);assert.equal(fine.spikeTimesMs.length,1);
  close(coarse.spikeTimesMs[0],fine.spikeTimesMs[0],.05);
  const maxVoltage=Math.max(...coarse.voltageMv.map((v,i)=>Math.abs(v-fine.voltageMv[2*i])));
  assert.ok(maxVoltage<.25,`max aligned voltage difference ${maxVoltage} mV`);
  for(const gate of ['m','h','n']) {
    const error=Math.max(...coarse.states.map((s,i)=>Math.abs(s[gate]-fine.states[2*i][gate])));
    assert.ok(error<.002,`${gate} difference ${error}`);
  }
});

test('zero-duration trace returns one sample; invalid domains fail clearly',()=>{
  const r=simulateHH({durationMs:0});
  assert.deepEqual(r.timeMs,[0]);assert.deepEqual(r.states,[REST_STATE]);assert.deepEqual(r.spikeTimesMs,[]);
  assert.throws(()=>stepHH({...REST_STATE,m:1.1},0,.05),RangeError);
  assert.throws(()=>stepHH({...REST_STATE,v:NaN},0,.05),RangeError);
  assert.throws(()=>stepHH(REST_STATE,Infinity,.05),RangeError);
  assert.throws(()=>stepHH(REST_STATE,0,0),RangeError);
  assert.throws(()=>simulateHH({dtMs:.05,durationMs:20.01}),RangeError);
  assert.throws(()=>simulateHH({dtMs:.001,durationMs:100}),RangeError);
  assert.throws(()=>simulateHH({currentAt:3}),TypeError);
  assert.throws(()=>simulateHH({currentAt:()=>NaN}),RangeError);
});
