/** Original educational single-compartment classical Hodgkin–Huxley implementation.
 * Absolute voltage mV; time ms; current density µA/cm²; conductance mS/cm²;
 * capacitance µF/cm². Fixed classical parameter convention, not a biological fit.
 * Background: Hodgkin and Huxley (1952), https://doi.org/10.1113/jphysiol.1952.sp004764
 * https://neuronaldynamics.epfl.ch/online/Ch2.S2.html
 */
export const HH_PARAMETERS = Object.freeze({
  capacitanceUfCm2: 1, sodiumMsCm2: 120, potassiumMsCm2: 36, leakMsCm2: 0.3,
  sodiumReversalMv: 50, potassiumReversalMv: -77, leakReversalMv: -54.387,
  spikeThresholdMv: 0,
});
const LIMITS=Object.freeze({minDtMs:0.001,maxDtMs:0.1,maxDurationMs:500,
  maxSteps:50000,maxAbsCurrent:200,maxAbsVoltage:300});
function finiteVoltage(v) {
  if(!Number.isFinite(v)||Math.abs(v)>LIMITS.maxAbsVoltage) {
    throw new RangeError('Voltage must be finite and within ±300 mV');
  }
}
function validateCurrent(current) {
  if(!Number.isFinite(current)||Math.abs(current)>LIMITS.maxAbsCurrent) {
    throw new RangeError('Current must be finite and within ±200 µA/cm²');
  }
}
function validateDt(dt) {
  if(!Number.isFinite(dt)||dt<LIMITS.minDtMs||dt>LIMITS.maxDtMs) {
    throw new RangeError('dtMs must be between 0.001 and 0.1 ms');
  }
}
function validateState(s) {
  if(!s||typeof s!=='object'||Array.isArray(s)) throw new TypeError('Expected state {v,m,h,n}');
  finiteVoltage(s.v);
  for(const key of ['m','h','n']) {
    if(!Number.isFinite(s[key])||s[key]<0||s[key]>1) {
      throw new RangeError(`Gate ${key} must be finite in [0,1]`);
    }
  }
}
function copy(s){return {v:s.v,m:s.m,h:s.h,n:s.n};}
function expRatio(x) {
  // Removable x=0 limit is one; series avoids cancellation close to zero.
  if(Math.abs(x)<1e-6) return 1+x/2+x*x/12;
  return x/(-Math.expm1(-x));
}
/** Classical voltage-dependent gating transition rates (ms⁻¹). */
export function hhRates(v) {
  finiteVoltage(v);
  return {alphaM:expRatio((v+40)/10), betaM:4*Math.exp(-(v+65)/18),
    alphaH:0.07*Math.exp(-(v+65)/20), betaH:1/(1+Math.exp(-(v+35)/10)),
    alphaN:0.1*expRatio((v+55)/10), betaN:0.125*Math.exp(-(v+65)/80)};
}
const restRates=hhRates(-65);
/** Gating steady state evaluated at -65 mV, not exactly a voltage fixed point. */
export const REST_STATE=Object.freeze({v:-65,
  m:restRates.alphaM/(restRates.alphaM+restRates.betaM),
  h:restRates.alphaH/(restRates.alphaH+restRates.betaH),
  n:restRates.alphaN/(restRates.alphaN+restRates.betaN)});
function rawVoltageSlope({v,m,h,n},current) {
  const p=HH_PARAMETERS;
  const sodium=p.sodiumMsCm2*m**3*h*(v-p.sodiumReversalMv);
  const potassium=p.potassiumMsCm2*n**4*(v-p.potassiumReversalMv);
  const leak=p.leakMsCm2*(v-p.leakReversalMv);
  return (current-sodium-potassium-leak)/p.capacitanceUfCm2;
}
/** Instantaneous derivative dV/dt in mV/ms for the specified current density. */
export function voltageSlope(state,currentUaCm2=0) {
  validateState(state); validateCurrent(currentUaCm2);
  const slope=rawVoltageSlope(state,currentUaCm2);
  if(!Number.isFinite(slope)) throw new RangeError('Non-finite voltage slope');
  return slope;
}
function differential(s,current) {
  // Intermediate RK stages can leave the supported numerical domain; reject
  // rather than clipping gates or silently replacing failed trajectories.
  validateState(s);
  const {v,m,h,n}=s, r=hhRates(v);
  return {v:rawVoltageSlope(s,current),m:r.alphaM*(1-m)-r.betaM*m,
    h:r.alphaH*(1-h)-r.betaH*h,n:r.alphaN*(1-n)-r.betaN*n};
}
function offset(s,k,f){return {v:s.v+f*k.v,m:s.m+f*k.m,h:s.h+f*k.h,n:s.n+f*k.n};}
/** One classical RK4 step, with constant input current across all four stages. */
export function stepHH(state,currentUaCm2,dtMs) {
  validateState(state); validateCurrent(currentUaCm2); validateDt(dtMs);
  const a=differential(state,currentUaCm2);
  const b=differential(offset(state,a,dtMs/2),currentUaCm2);
  const c=differential(offset(state,b,dtMs/2),currentUaCm2);
  const d=differential(offset(state,c,dtMs),currentUaCm2);
  const result={};
  for(const key of ['v','m','h','n']) result[key]=state[key]+dtMs*(a[key]+2*b[key]+2*c[key]+d[key])/6;
  validateState(result);
  return result;
}
function gridSteps(dt,duration){
  validateDt(dt);
  if(!Number.isFinite(duration)||duration<0||duration>LIMITS.maxDurationMs) {
    throw new RangeError('durationMs must be between 0 and 500 ms');
  }
  const raw=duration/dt, steps=Math.round(raw);
  if(Math.abs(raw-steps)>1e-8||steps>LIMITS.maxSteps) {
    throw new RangeError('Duration must align to dtMs and not exceed 50,000 steps');
  }
  return steps;
}
/** Settle steady gates at -65 mV under zero input before recording. */
export function settleRest({dtMs=0.05,durationMs=50}={}) {
  const steps=gridSteps(dtMs,durationMs);
  let state=copy(REST_STATE);
  for(let i=0;i<steps;i++) state=stepHH(state,0,dtMs);
  return state;
}
/** Inclusive samples at t=0, dtMs, …, durationMs. currentAt(t) is evaluated
 * once at each sample, including the final reported waveform point; each
 * preceding current sample is held constant across its RK4 interval.
 * Spike event = sampled voltage crossing upward from <0 to >=0 mV, at the
 * grid endpoint. Re-arm after returning below 0; no interpolation or artificial
 * refractory gate. The model does not establish biological validity.
 */
export function simulateHH({initialState=REST_STATE,dtMs=0.05,durationMs=20,currentAt=(t)=>0}={}) {
  validateState(initialState);
  if(typeof currentAt!=='function') throw new TypeError('currentAt must be a function');
  const steps=gridSteps(dtMs,durationMs);
  const timeMs=[],voltageMv=[],states=[],currentUaCm2=[],spikeTimesMs=[];
  let state=copy(initialState),previousV=state.v;
  for(let i=0;i<=steps;i++) {
    const time=i*dtMs, current=currentAt(time);
    validateCurrent(current);
    timeMs.push(time);voltageMv.push(state.v);states.push(copy(state));currentUaCm2.push(current);
    if(i>0&&previousV<HH_PARAMETERS.spikeThresholdMv&&state.v>=HH_PARAMETERS.spikeThresholdMv) spikeTimesMs.push(time);
    if(i<steps){previousV=state.v;state=stepHH(state,current,dtMs);}
  }
  return {timeMs,voltageMv,states,currentUaCm2,spikeTimesMs};
}
