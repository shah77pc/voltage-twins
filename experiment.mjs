import { simulateHH } from './hh.mjs';
import { buildCandidates, matchPairs } from './histories.mjs';
import { mkdir, lstat, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const TOLERANCES = Object.freeze([
  Object.freeze({ id: 'primary', dvMax: 0.5, dslopeMax: 0.1, minPairs: 20 }),
  Object.freeze({ id: 'tight', dvMax: 0.1, dslopeMax: 0.05, minPairs: 20 }),
  Object.freeze({ id: 'ultra_tight', dvMax: 0.01, dslopeMax: 0.01, minPairs: 20 }),
]);
const PROBE = Object.freeze({
  durationMs: 20,
  onsetMs: 1,
  endMs: 6,
  amplitudesUaCm2: Object.freeze([0, 4, 8, 12, 16]),
  dtMs: 0.05,
  fineDtMs: 0.025,
  responseWindow: Object.freeze({ startMs: 1, endMs: 20, endInclusive: true }),
  currentConvention: 'Positive imposed current; amplitude on [1,6) ms and zero otherwise.',
});
const ROBUSTNESS = Object.freeze({
  maxFirstLatencyDeltaMs: 0.1,
  maxRmseDeltaMv: 0.25,
  note: 'Require exact response spike counts and discordance agreement; compare latency only when both events exist. Fine probe starts from the same histories, not re-settled histories.',
});
const MAX_CANDIDATES = 192;
const MAX_PAIRS_PER_SET = 96;
const MAX_SAMPLES_PER_HISTORY = 6;

function message(error) {
  return String(error instanceof Error ? error.message : error);
}

function finite(value, label) {
  if (!Number.isFinite(value)) throw new Error(label + ' is not finite');
  return value;
}
function id(value, label) {
  if (!(typeof value === 'string' && value.length > 0) && !Number.isFinite(value)) {
    throw new Error(label + ' must be a nonempty string or finite number');
  }
  return String(value);
}
function copyState(source) {
  if (source === null || typeof source !== 'object') throw new Error('Missing candidate state');
  const state = {};
  for (const key of ['v', 'm', 'h', 'n']) state[key] = finite(source[key], 'state.' + key);
  for (const key of ['m', 'h', 'n']) {
    if (state[key] < 0 || state[key] > 1) throw new Error('Initial gate out of range: ' + key);
  }
  return Object.freeze(state);
}
function member(candidate) {
  const history = candidate?.voltageHistoryMv;
  if (!Array.isArray(history) || history.length !== 21) throw new Error('Missing 21-sample voltage history');
  for (const v of history) finite(v, 'voltageHistoryMv');
  return Object.freeze({ historyId: id(candidate?.historyId, 'historyId'), sampleTimeMs: finite(candidate.sampleTimeMs, 'sampleTimeMs'), slopeMvPerMs: finite(candidate.slopeMvPerMs, 'slopeMvPerMs'), voltageHistoryMv: Object.freeze([...history]), state: copyState(candidate?.state) });
}
function copyPair(pair) {
  const a = member(pair.a);
  const b = member(pair.b);
  if (a.historyId === b.historyId) throw new Error('Matched pair repeats one history');
  const dv = finite(pair.dv, 'pair.dv');
  const dslope = finite(pair.dslope, 'pair.dslope');
  const gateDistance = finite(pair.gateDistance, 'pair.gateDistance');
  if (dv < 0 || dslope < 0 || gateDistance < 0) throw new Error('Negative pair distance');
  return Object.freeze({ id: id(pair.id, 'pair.id'), a, b, dv, dslope, gateDistance });
}
function validateOptions(options) {
  if (options === null || typeof options !== 'object' || Array.isArray(options)) {
    throw new TypeError('options must be an object');
  }
  for (const key of Object.keys(options)) {
    if (!['seed', 'count', 'dtMs'].includes(key)) throw new Error('Unknown experiment option: ' + key);
  }
  const seed = options.seed ?? 42;
  const count = options.count ?? 96;
  const dtMs = options.dtMs ?? 0.05;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('seed must be a uint32 integer');
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_CANDIDATES) {
    throw new RangeError('count must be between 1 and ' + MAX_CANDIDATES);
  }
  if (dtMs !== 0.05) throw new RangeError('The preregistered history dtMs is fixed at 0.05');
  return { seed, count, dtMs };
}
function unavailableMember() {
  return { spikeCount: null, firstSpikeLatencyMs: null, preProbeSpikeCount: null, trialSpikeCount: null };
}
function freshState(state) {
  return { v: state.v, m: state.m, h: state.h, n: state.n };
}
function currentFor(amplitude) {
  return t => (t >= PROBE.onsetMs && t < PROBE.endMs ? amplitude : 0);
}
function finiteArray(values, n, label) {
  if (!values || typeof values.length !== 'number' || values.length !== n) {
    throw new Error(label + ' length mismatch');
  }
  for (const value of values) finite(value, label);
}
function checkTrace(result, dtMs) {
  const n = Math.round(PROBE.durationMs / dtMs) + 1;
  finiteArray(result.timeMs, n, 'timeMs');
  finiteArray(result.voltageMv, n, 'voltageMv');
  finiteArray(result.currentUaCm2, n, 'currentUaCm2');
  if (!result.states || result.states.length !== n) throw new Error('states length mismatch');
  for (let i = 0; i < n; i++) {
    if (Math.abs(result.timeMs[i] - i * dtMs) > 1e-7) throw new Error('Unaligned simulation time grid');
    const s = result.states[i];
    if (!s) throw new Error('Missing state');
    for (const key of ['v', 'm', 'h', 'n']) finite(s[key], 'trace state.' + key);
    for (const key of ['m', 'h', 'n']) {
      if (s[key] < -1e-9 || s[key] > 1 + 1e-9) throw new Error('Trace gate out of range: ' + key);
    }
  }
  if (!result.spikeTimesMs || typeof result.spikeTimesMs.length !== 'number') {
    throw new Error('Missing spikeTimesMs');
  }
  let previous = -Infinity;
  for (const t of result.spikeTimesMs) {
    finite(t, 'spike time');
    if (t < -1e-9 || t > PROBE.durationMs + 1e-9 || t <= previous) {
      throw new Error('Spike times outside trial or not strictly increasing');
    }
    previous = t;
  }
  return result;
}
function probe(state, amplitude, dtMs) {
  return checkTrace(simulateHH({
    initialState: freshState(state),
    dtMs,
    durationMs: PROBE.durationMs,
    currentAt: currentFor(amplitude),
  }), dtMs);
}
function eventMetrics(trace) {
  const all = Array.from(trace.spikeTimesMs);
  const response = all.filter(t => t >= PROBE.onsetMs - 1e-9 && t <= PROBE.durationMs + 1e-9);
  return {
    spikeCount: response.length,
    firstSpikeLatencyMs: response.length ? Math.max(0, response[0] - PROBE.onsetMs) : null,
    preProbeSpikeCount: all.length - response.length,
    trialSpikeCount: all.length,
  };
}
function rmse(a, b) {
  let sum = 0;
  for (let i = 0; i < a.voltageMv.length; i++) {
    if (Math.abs(a.timeMs[i] - b.timeMs[i]) > 1e-7) throw new Error('Pair time grids differ');
    const delta = a.voltageMv[i] - b.voltageMv[i];
    sum += delta * delta;
  }
  return finite(Math.sqrt(sum / a.voltageMv.length), 'voltage RMSE');
}
function makeRow(toleranceId, pair, amplitude, dtMs, onTrace = null) {
  const metadata = {
    toleranceId,
    pairId: pair.id,
    aHistoryId: pair.a.historyId,
    bHistoryId: pair.b.historyId,
    aSampleTimeMs: pair.a.sampleTimeMs,
    bSampleTimeMs: pair.b.sampleTimeMs,
    dv: pair.dv,
    dslope: pair.dslope,
    gateDistance: pair.gateDistance,
    amplitudeUaCm2: amplitude,
    dtMs,
  };
  let a = unavailableMember(), b = unavailableMember(), traceA, traceB;
  const errors = [];
  try {
    traceA = probe(pair.a.state, amplitude, dtMs);
    a = eventMetrics(traceA);
  } catch (e) { errors.push('A: ' + message(e)); }
  try {
    traceB = probe(pair.b.state, amplitude, dtMs);
    b = eventMetrics(traceB);
  } catch (e) { errors.push('B: ' + message(e)); }
  if (errors.length) {
    return {
      ...metadata, status: 'unresolved', a, b, voltageRmseMv: null,
      spikeDiscordance: null, deltaSpikeCountBMinusA: null, deltaFirstLatencyMsBMinusA: null,
      error: errors.join('; '),
    };
  }
  try {
    const voltageRmseMv = rmse(traceA, traceB);
    if (onTrace) onTrace({
      toleranceId, pairId: pair.id, amplitudeUaCm2: amplitude, dtMs, status: 'ok',
      aHistoryId: pair.a.historyId, bHistoryId: pair.b.historyId,
      aSampleTimeMs: pair.a.sampleTimeMs, bSampleTimeMs: pair.b.sampleTimeMs,
      timeMs: Array.from(traceA.timeMs), aVoltageMv: Array.from(traceA.voltageMv),
      bVoltageMv: Array.from(traceB.voltageMv), currentUaCm2: Array.from(traceA.currentUaCm2),
      aSpikeTimesMs: Array.from(traceA.spikeTimesMs), bSpikeTimesMs: Array.from(traceB.spikeTimesMs),
    });
    return {
      ...metadata, status: 'ok', a, b,
      voltageRmseMv,
      spikeDiscordance: (a.spikeCount > 0) !== (b.spikeCount > 0),
      deltaSpikeCountBMinusA: b.spikeCount - a.spikeCount,
      deltaFirstLatencyMsBMinusA: a.firstSpikeLatencyMs === null || b.firstSpikeLatencyMs === null
        ? null : b.firstSpikeLatencyMs - a.firstSpikeLatencyMs,
      error: null,
    };
  } catch (e) {
    return {
      ...metadata, status: 'unresolved', a, b, voltageRmseMv: null,
      spikeDiscordance: null, deltaSpikeCountBMinusA: null, deltaFirstLatencyMsBMinusA: null,
      error: message(e),
    };
  }
}
function frozenMatching(candidates, warnings) {
  const sets = [];
  for (const tolerance of TOLERANCES) {
    try {
      const match = matchPairs(structuredClone(candidates), {
        dvMax: tolerance.dvMax, dslopeMax: tolerance.dslopeMax, minPairs: tolerance.minPairs,
      });
      if (!Array.isArray(match?.pairs)) throw new Error('Matcher did not return a pairs array');
      if (!Number.isSafeInteger(match.eligibleCount) || match.eligibleCount < 0) throw new Error('Invalid eligibleCount');
      if (typeof match.meetsMinimum !== 'boolean') throw new Error('Missing matcher minimum flag');
      if (match.pairs.length > MAX_PAIRS_PER_SET) {
        // Decline the entire set rather than selecting a favorable subset.
        warnings.push(tolerance.id + ': more than ' + MAX_PAIRS_PER_SET + ' returned pairs; no probes for this set');
        sets.push({
          ...tolerance, eligibleCount: match.eligibleCount, pairCount: match.pairs.length,
          meetsMinimum: match.meetsMinimum, status: 'too-many-pairs', pairs: [],
          error: 'Exceeded bounded experiment pair budget; set not subsampled.',
        });
        continue;
      }
      const pairs = Object.freeze(match.pairs.map(copyPair));
      if (new Set(pairs.map(p => p.id)).size !== pairs.length) throw new Error('Pair IDs not unique within tolerance');
      for (const pair of pairs) {
        if (pair.dv > tolerance.dvMax + 1e-8 || pair.dslope > tolerance.dslopeMax + 1e-8) {
          throw new Error('Matcher returned pair beyond the preregistered tolerance: ' + pair.id);
        }
      }
      const meetsMinimum = match.meetsMinimum && pairs.length >= tolerance.minPairs;
      const status = meetsMinimum ? 'eligible' : 'insufficient';
      if (!meetsMinimum) warnings.push(tolerance.id + ': only ' + pairs.length + ' frozen pairs; minimum ' + tolerance.minPairs + ' not met');
      sets.push({ ...tolerance, eligibleCount: match.eligibleCount, pairCount: pairs.length, meetsMinimum, status, pairs, error: null });
    } catch (e) {
      warnings.push(tolerance.id + ': matching unresolved: ' + message(e));
      sets.push({ ...tolerance, eligibleCount: null, pairCount: 0, meetsMinimum: false, status: 'invalid', pairs: [], error: message(e) });
    }
  }
  return Object.freeze(sets.map(Object.freeze));
}
function compareRobustness(coarse, fine) {
  const metadata = { toleranceId: coarse.toleranceId, pairId: coarse.pairId, amplitudeUaCm2: coarse.amplitudeUaCm2 };
  if (coarse.status !== 'ok' || fine.status !== 'ok') {
    return {
      ...metadata, status: 'unresolved', countsAgree: null, discordanceAgrees: null,
      maxFirstLatencyDeltaMs: null, rmseDeltaMv: null, error: 'One or both probe runs unresolved',
    };
  }
  const countsAgree = coarse.a.spikeCount === fine.a.spikeCount && coarse.b.spikeCount === fine.b.spikeCount;
  const discordanceAgrees = coarse.spikeDiscordance === fine.spikeDiscordance;
  const deltas = [];
  let latencyComparable = true;
  for (const key of ['a', 'b']) {
    const a = coarse[key].firstSpikeLatencyMs, b = fine[key].firstSpikeLatencyMs;
    if (a === null && b === null) continue;
    if (a === null || b === null) latencyComparable = false;
    else deltas.push(Math.abs(a - b));
  }
  const maxFirstLatencyDeltaMs = deltas.length ? Math.max(...deltas) : null;
  const rmseDeltaMv = Math.abs(coarse.voltageRmseMv - fine.voltageRmseMv);
  const robust = countsAgree && discordanceAgrees && latencyComparable &&
    (maxFirstLatencyDeltaMs === null || maxFirstLatencyDeltaMs <= ROBUSTNESS.maxFirstLatencyDeltaMs) &&
    rmseDeltaMv <= ROBUSTNESS.maxRmseDeltaMv;
  return {
    ...metadata, status: robust ? 'robust' : 'sensitive',
    countsAgree, discordanceAgrees, maxFirstLatencyDeltaMs, rmseDeltaMv, error: null,
  };
}
function aggregate(matching, rows) {
  const out = [];
  for (const set of matching) {
    for (const amplitudeUaCm2 of PROBE.amplitudesUaCm2) {
      for (const dtMs of [PROBE.dtMs, PROBE.fineDtMs]) {
        const group = rows.filter(r => r.toleranceId === set.id && r.amplitudeUaCm2 === amplitudeUaCm2 && r.dtMs === dtMs);
        const valid = group.filter(r => r.status === 'ok');
        const discordantCount = valid.filter(r => r.spikeDiscordance).length;
        const rmses = valid.map(r => r.voltageRmseMv);
        out.push({
          toleranceId: set.id, amplitudeUaCm2, dtMs,
          matchingStatus: set.status,
          attemptedRows: group.length, validRows: valid.length, unresolvedRows: group.length - valid.length,
          discordantCount,
          discordantFraction: valid.length ? discordantCount / valid.length : null,
          meanVoltageRmseMv: valid.length ? rmses.reduce((a, b) => a + b, 0) / valid.length : null,
          maxVoltageRmseMv: valid.length ? Math.max(...rmses) : null,
        });
      }
    }
  }
  return out;
}
function sameTrace(a, b) {
  for (const field of ['timeMs', 'voltageMv', 'currentUaCm2', 'spikeTimesMs']) {
    if (a[field].length !== b[field].length) return false;
    for (let i = 0; i < a[field].length; i++) if (!Object.is(a[field][i], b[field][i])) return false;
  }
  if (a.states.length !== b.states.length) return false;
  for (let i = 0; i < a.states.length; i++) {
    for (const key of ['v', 'm', 'h', 'n']) if (!Object.is(a.states[i][key], b.states[i][key])) return false;
  }
  return true;
}
function controlFor(matching) {
  // This state is selected only from the already-frozen match sets, before any probe outcomes.
  const set = matching.find(s => s.pairs.length > 0);
  return set ? { toleranceId: set.id, pairId: set.pairs[0].id, historyId: set.pairs[0].a.historyId, state: set.pairs[0].a.state } : null;
}
function runControl(selected) {
  if (!selected) return { status: 'not-run', selected: null, rows: [], error: 'No frozen matched pair' };
  const rows = [];
  for (const amplitudeUaCm2 of PROBE.amplitudesUaCm2) {
    for (const dtMs of [PROBE.dtMs, PROBE.fineDtMs]) {
      try {
        const a = probe(selected.state, amplitudeUaCm2, dtMs);
        const b = probe(selected.state, amplitudeUaCm2, dtMs);
        const equal = sameTrace(a, b);
        rows.push({ amplitudeUaCm2, dtMs, equal, error: equal ? null : 'Identical-state repeated trace differs' });
      } catch (e) { rows.push({ amplitudeUaCm2, dtMs, equal: null, error: message(e) }); }
    }
  }
  return {
    status: rows.every(r => r.equal === true) ? 'pass' : 'unresolved',
    selected, rows, error: null,
  };
}

export function runExperiment(options = {}) {
  const { seed, count, dtMs } = validateOptions(options);
  const warnings = [];
  let candidates = [], candidateError = null, historyCount = 0;
  try {
    const generated = buildCandidates({ seed, count, dtMs });
    candidates = Array.isArray(generated) ? generated : generated?.candidates;
    if (!Array.isArray(candidates)) throw new Error('Candidate builder did not return an array');
    const seen = new Map();
    for (const candidate of candidates) {
      const key = id(candidate.historyId, 'candidate historyId');
      const n = (seen.get(key) ?? 0) + 1;
      if (n > MAX_SAMPLES_PER_HISTORY) throw new Error('Candidate builder exceeds six samples per history');
      seen.set(key, n);
    }
    historyCount = seen.size;
    if (historyCount > count || candidates.length > count * MAX_SAMPLES_PER_HISTORY) throw new Error('Candidate builder exceeded requested histories/samples');
    if (historyCount < count) warnings.push('Candidate builder retained only ' + historyCount + ' of ' + count + ' requested histories');
  } catch (e) {
    candidateError = message(e);
    candidates = [];
    historyCount = 0;
    warnings.push('Candidate generation unresolved: ' + candidateError);
  }
  // Freeze all three sets, and the control state, before evaluating any probe.
  const matching = frozenMatching(candidates, warnings);
  const selectedControl = controlFor(matching);
  const rows = [];
  const robustness = [];
  const examplePair = matching.find(set => set.id === 'primary')?.pairs[0] ?? null;
  let exampleTrace = null;
  for (const set of matching) {
    for (const pair of set.pairs) {
      for (const amplitude of PROBE.amplitudesUaCm2) {
        const recordTrace = set.id === 'primary' && pair.id === examplePair?.id && amplitude === 8
          ? trace => { exampleTrace = trace; } : null;
        const coarse = makeRow(set.id, pair, amplitude, PROBE.dtMs, recordTrace);
        const fine = makeRow(set.id, pair, amplitude, PROBE.fineDtMs);
        rows.push(coarse, fine);
        robustness.push(compareRobustness(coarse, fine));
      }
    }
  }
  const control = runControl(selectedControl);
  if (control.status !== 'pass') warnings.push('Identical-state deterministic control: ' + control.status);
  const unresolvedRows = rows.filter(r => r.status !== 'ok').length;
  const sensitive = robustness.filter(r => r.status === 'sensitive').length;
  const unresolvedRobustness = robustness.filter(r => r.status === 'unresolved').length;
  if (unresolvedRows) warnings.push(unresolvedRows + ' probe rows unresolved; excluded from valid-row fractions');
  if (sensitive) warnings.push(sensitive + ' pair/probe comparisons sensitive to timestep refinement');
  if (unresolvedRobustness) warnings.push(unresolvedRobustness + ' pair/probe timestep comparisons unresolved');
  return {
    schemaVersion: 1,
    config: {
      seed, count, historyDtMs: dtMs,
      candidateCount: candidates.length, historyCount, candidateError,
      primaryToleranceId: 'primary',
      exampleTraceSelection: 'First frozen primary pair, fixed 8 μA/cm², dt 0.05 ms; regardless of outcome; null if unresolved',
      probe: PROBE, tolerances: TOLERANCES, robustness: ROBUSTNESS,
      deterministicControl: {
        selection: 'First pair A-state in first nonempty frozen tolerance set, before probes',
        comparison: 'Two fresh identical-state simulations per amplitude and timestep; exact arrays and spikes',
      },
      units: { time: 'ms', voltage: 'mV', voltageSlope: 'mV/ms', currentDensity: 'μA/cm²', gateDistance: 'dimensionless' },
      rmseWindow: 'All aligned samples in [0,20] ms, inclusive',
      eventWindow: 'Response spike counts and first latency calculated in [1,20] ms, with latency relative to 1 ms; pre-onset spikes recorded separately.',
      limits: { maxHistories: MAX_CANDIDATES, maxSamplesPerHistory: MAX_SAMPLES_PER_HISTORY, maxPairsPerSet: MAX_PAIRS_PER_SET },
      interpretation: 'Synthetic model comparison only. Different hidden states or histories may produce differences; no guarantee of an effect or physiological validity. No threshold search.',
    },
    matching, rows, robustness, summary: aggregate(matching, rows), control, exampleTrace, warnings,
    status: warnings.length ? 'limited' : 'complete',
  };
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\n\r]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
}
function csv(headers, rows) {
  return headers.join(',') + '\n' + rows.map(row => headers.map(h => csvCell(row[h])).join(',')).join('\n') + (rows.length ? '\n' : '');
}
function flattenMember(row) {
  const { a, b, ...rest } = row;
  return {
    ...rest,
    aSpikeCount: a.spikeCount, aFirstSpikeLatencyMs: a.firstSpikeLatencyMs, aPreProbeSpikeCount: a.preProbeSpikeCount, aTrialSpikeCount: a.trialSpikeCount,
    bSpikeCount: b.spikeCount, bFirstSpikeLatencyMs: b.firstSpikeLatencyMs, bPreProbeSpikeCount: b.preProbeSpikeCount, bTrialSpikeCount: b.trialSpikeCount,
  };
}
async function writeArtifacts(directory, result) {
  const dest = resolve(directory);
  await mkdir(dest, { recursive: true });
  const files = {
    'experiment.json': JSON.stringify(result, null, 2) + '\n',
    'rows.csv': csv([
      'toleranceId','pairId','aHistoryId','bHistoryId','aSampleTimeMs','bSampleTimeMs','dv','dslope','gateDistance','amplitudeUaCm2','dtMs','status',
      'aSpikeCount','aFirstSpikeLatencyMs','aPreProbeSpikeCount','aTrialSpikeCount','bSpikeCount','bFirstSpikeLatencyMs','bPreProbeSpikeCount','bTrialSpikeCount',
      'voltageRmseMv','spikeDiscordance','deltaSpikeCountBMinusA','deltaFirstLatencyMsBMinusA','error',
    ], result.rows.map(flattenMember)),
    'summary.csv': csv([
      'toleranceId','amplitudeUaCm2','dtMs','matchingStatus','attemptedRows','validRows','unresolvedRows','discordantCount','discordantFraction','meanVoltageRmseMv','maxVoltageRmseMv',
    ], result.summary),
    'robustness.csv': csv([
      'toleranceId','pairId','amplitudeUaCm2','status','countsAgree','discordanceAgrees','maxFirstLatencyDeltaMs','rmseDeltaMv','error',
    ], result.robustness),
    'control.csv': csv(['amplitudeUaCm2','dtMs','equal','error'], result.control.rows),
    'matched-pairs.csv': csv(['toleranceId','pairId','aHistoryId','bHistoryId','aSampleTimeMs','bSampleTimeMs','dv','dslope','gateDistance','aState','bState'],
      result.matching.flatMap(set => set.pairs.map(p => ({
        toleranceId:set.id,pairId:p.id,aHistoryId:p.a.historyId,bHistoryId:p.b.historyId,aSampleTimeMs:p.a.sampleTimeMs,bSampleTimeMs:p.b.sampleTimeMs,dv:p.dv,dslope:p.dslope,gateDistance:p.gateDistance,aState:p.a.state,bState:p.b.state,
      })))),
  };
  // No unrelated file is overwritten. Preflight all fixed names, then exclusive writes.
  for (const name of Object.keys(files)) {
    try {
      await lstat(join(dest, name));
      throw new Error('Refusing to overwrite existing artifact: ' + name + '; use a new output directory');
    } catch (e) {
      if (e?.code !== 'ENOENT') throw e;
    }
  }
  for (const [name, contents] of Object.entries(files)) {
    await writeFile(join(dest, name), contents, { encoding: 'utf8', flag: 'wx' });
  }
  return dest;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 3 || !process.argv[2].trim()) {
      throw new Error('Usage: node experiment.mjs <new-local-output-directory>');
    }
    const result = runExperiment();
    const dest = await writeArtifacts(process.argv[2], result);
    console.log(JSON.stringify({
      status: result.status, outputDirectory: dest, rows: result.rows.length,
      matching: result.matching.map(s => ({ id:s.id, pairCount:s.pairCount, eligibleCount:s.eligibleCount, status:s.status })),
      warnings: result.warnings,
    }, null, 2));
  } catch (error) {
    console.error(message(error));
    process.exitCode = 1;
  }
}

