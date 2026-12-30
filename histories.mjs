import { settleRest, simulateHH, voltageSlope } from './hh.mjs';

/** Pre-registered sampling, not an adaptive search over future probe outcomes. */
export const HISTORY_OFFSETS_MS = Object.freeze([0.5, 1, 2, 4, 6, 8]);
export const VOLTAGE_WINDOW_MS = 5;
export const VOLTAGE_WINDOW_STEP_MS = 0.25;
export const MATCH_TOLERANCES = Object.freeze({
  primary: Object.freeze({ dvMax: 0.5, dslopeMax: 0.1, minPairs: 20 }),
  tighter: Object.freeze({ dvMax: 0.1, dslopeMax: 0.05, minPairs: 20 }),
  strict: Object.freeze({ dvMax: 0.01, dslopeMax: 0.01, minPairs: 20 }),
});

function seededUniform(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawInteger(random, a, b) {
  return a + Math.floor(random() * (b - a + 1));
}

function schedule(random) {
  // Three square conditioning pulses, varying sign, order, width, and gap.
  // No probe response or gate state is used to construct these schedules.
  let t = 8;
  const pulses = [];
  const amplitudes = [-8, -4, -2, 2, 4, 6, 8, 10, 12, 16];
  for (let i = 0; i < 3; i++) {
    const start = t;
    const end = start + drawInteger(random, 2, 8);
    const amplitude = amplitudes[drawInteger(random, 0, amplitudes.length - 1)];
    pulses.push({ start, end, amplitude });
    t = end + (i < 2 ? drawInteger(random, 1, 5) : 0);
  }
  return { pulses, end: t };
}

function finiteState(state) {
  return state && ['v', 'm', 'h', 'n'].every((key) => Number.isFinite(state[key]));
}

function indexedSample(trace, t, dtMs) {
  const index = Math.round(t / dtMs);
  if (
    index < 0 || index >= trace.timeMs.length ||
    Math.abs(trace.timeMs[index] - t) > 1e-6
  ) throw new Error('Trace did not provide the requested fixed-grid sample.');
  return index;
}

/**
 * Deterministic reachable HH candidates after synthetic conditioning.
 * Each trajectory starts from the same settled state and ends with zero drive.
 * State, slope, and a fixed-length trailing voltage window are measured before
 * any probe. Windows are chronological, ending at the candidate sample.
 */
export function buildCandidates({ seed = 42, count = 96, dtMs = 0.05 } = {}) {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError('Seed must be an unsigned 32-bit integer.');
  }
  if (!Number.isInteger(count) || count < 0 || count > 512) {
    throw new RangeError('History count must be an integer from 0 to 512.');
  }
  const stride = VOLTAGE_WINDOW_STEP_MS / dtMs;
  if (!Number.isFinite(dtMs) || dtMs < 0.0125 || dtMs > 0.25 ||
      Math.abs(stride - Math.round(stride)) > 1e-8) {
    throw new RangeError('dtMs must divide the 0.25 ms observation grid (e.g. 0.05, 0.025).');
  }
  if (count === 0) return [];

  const settled = settleRest({ dtMs, durationMs: 50 });
  if (!finiteState(settled)) throw new Error('Expected settled HH state {v,m,h,n}.');
  const random = seededUniform(seed);
  const candidates = [];

  for (let h = 0; h < count; h++) {
    const { pulses, end } = schedule(random);
    const historyId = `h${String(h).padStart(4, '0')}`;
    const currentAt = (t) => {
      for (const pulse of pulses) {
        if (t >= pulse.start && t < pulse.end) return pulse.amplitude;
      }
      return 0;
    };
    const durationMs = end + HISTORY_OFFSETS_MS.at(-1) + 1;
    const trace = simulateHH({
      initialState: { ...settled }, dtMs, durationMs, currentAt,
    });

    for (const offset of HISTORY_OFFSETS_MS) {
      const target = end + offset;
      const i = indexedSample(trace, target, dtMs);
      const sampleTimeMs = trace.timeMs[i];
      if (currentAt(sampleTimeMs) !== 0 || trace.currentUaCm2[i] !== 0) {
        throw new Error('Candidate sample is not a zero-drive interval.');
      }
      const source = trace.states[i];
      if (!finiteState(source)) throw new Error('Candidate state is non-finite.');
      const state = { v: source.v, m: source.m, h: source.h, n: source.n };
      const slopeMvPerMs = voltageSlope(state, 0);
      if (!Number.isFinite(slopeMvPerMs)) throw new Error('Candidate slope is non-finite.');
      const voltageHistoryMv = [];
      for (let k = 0; k <= VOLTAGE_WINDOW_MS / VOLTAGE_WINDOW_STEP_MS; k++) {
        const windowTime = target - VOLTAGE_WINDOW_MS + k * VOLTAGE_WINDOW_STEP_MS;
        const j = indexedSample(trace, windowTime, dtMs);
        const voltage = trace.voltageMv[j];
        if (!Number.isFinite(voltage)) throw new Error('Non-finite pre-probe voltage.');
        voltageHistoryMv.push(voltage);
      }
      candidates.push({ historyId, sampleTimeMs, state, slopeMvPerMs, voltageHistoryMv });
    }
  }
  return candidates;
}

function observed(candidate) {
  if (!candidate || (typeof candidate.historyId !== 'string' && typeof candidate.historyId !== 'number') ||
      !Number.isFinite(candidate.sampleTimeMs) || !Number.isFinite(candidate.state?.v) ||
      !Number.isFinite(candidate.slopeMvPerMs)) {
    throw new TypeError('Every candidate needs a history ID, time, voltage, and slope.');
  }
  return { historyId: candidate.historyId, v: candidate.state.v, slope: candidate.slopeMvPerMs };
}

function gateDistance(a, b) {
  if (![a?.m, a?.h, a?.n, b?.m, b?.h, b?.n].every(Number.isFinite)) {
    throw new TypeError('Matched states must contain finite m, h, n gate values.');
  }
  return Math.hypot(a.m - b.m, a.h - b.h, a.n - b.n);
}

/**
 * Match by observed voltage and slope alone. Rank eligible cross-history
 * candidate edges by squared normalized observed distance, then input order;
 * greedily select disjoint histories. Gates are inspected only after all pair
 * identities are fixed. eligibleCount counts pre-greedy cross-history edges,
 * not independent samples. No outcome or future traces enter the algorithm.
 */
export function matchPairs(candidates, { dvMax = 0.5, dslopeMax = 0.1, minPairs = 20 } = {}) {
  if (!Array.isArray(candidates)) throw new TypeError('Candidates must be an array.');
  if (!Number.isFinite(dvMax) || dvMax <= 0 || !Number.isFinite(dslopeMax) || dslopeMax <= 0 ||
      !Number.isInteger(minPairs) || minPairs < 1) {
    throw new RangeError('Positive tolerances and a positive integer minPairs are required.');
  }

  const observations = candidates.map(observed);
  const eligible = [];
  for (let i = 0; i < observations.length; i++) {
    const a = observations[i];
    for (let j = i + 1; j < observations.length; j++) {
      const b = observations[j];
      if (a.historyId === b.historyId) continue;
      const dv = Math.abs(a.v - b.v);
      const dslope = Math.abs(a.slope - b.slope);
      if (dv <= dvMax && dslope <= dslopeMax) {
        const score = (dv / dvMax) ** 2 + (dslope / dslopeMax) ** 2;
        eligible.push({ i, j, dv, dslope, score });
      }
    }
  }
  eligible.sort((x, y) => x.score - y.score || x.i - y.i || x.j - y.j);

  const usedHistories = new Set();
  const selected = [];
  for (const edge of eligible) {
    const a = observations[edge.i];
    const b = observations[edge.j];
    if (usedHistories.has(a.historyId) || usedHistories.has(b.historyId)) continue;
    usedHistories.add(a.historyId);
    usedHistories.add(b.historyId);
    selected.push(edge);
  }
  // No gate inspection before this phase; all chosen indices are now fixed.
  const pairs = selected.map(({ i, j, dv, dslope }, k) => {
    const a = candidates[i];
    const b = candidates[j];
    return {
      id: `p${String(k).padStart(4, '0')}`,
      a, b, dv, dslope, gateDistance: gateDistance(a.state, b.state),
    };
  });
  return { pairs, eligibleCount: eligible.length, meetsMinimum: pairs.length >= minPairs };
}
