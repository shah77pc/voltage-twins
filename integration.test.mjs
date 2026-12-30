import test from 'node:test';
import assert from 'node:assert/strict';
import { REST_STATE, settleRest, voltageSlope, simulateHH } from './hh.mjs';
import { buildCandidates, matchPairs } from './histories.mjs';

// Independent integration checks for the model, history generator and matcher.
// These test code invariants and numerical consistency, not physiology or a
// guaranteed scientific outcome.
const close = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance,
    `${label}: ${actual} vs ${expected} (tolerance ${tolerance})`);

function checkState(s) {
  for (const key of ['v', 'm', 'h', 'n']) assert.ok(Number.isFinite(s[key]), key);
  for (const key of ['m', 'h', 'n']) assert.ok(s[key] >= 0 && s[key] <= 1, key);
}

function checkAligned(trace, durationMs, dtMs) {
  const expectedLength = Math.round(durationMs / dtMs) + 1;
  for (const key of ['timeMs', 'voltageMv', 'states', 'currentUaCm2']) {
    assert.equal(trace[key].length, expectedLength, key);
  }
  for (let i = 0; i < expectedLength; i++) {
    close(trace.timeMs[i], i * dtMs, 1e-10, 'sample time');
    checkState(trace.states[i]);
    assert.ok(Number.isFinite(trace.voltageMv[i]));
    assert.ok(Number.isFinite(trace.currentUaCm2[i]));
    close(trace.voltageMv[i], trace.states[i].v, 1e-10, 'aligned state voltage');
  }
  const crossings = [];
  for (let i = 1; i < trace.voltageMv.length; i++) {
    if (trace.voltageMv[i - 1] < 0 && trace.voltageMv[i] >= 0) {
      crossings.push(trace.timeMs[i]);
    }
  }
  assert.deepEqual(trace.spikeTimesMs, crossings, 'sampled upward 0 mV crossings');
}

test('settled zero-input state and identical-full-state paired control', () => {
  assert.equal(REST_STATE.v, -65);
  checkState(REST_STATE);
  const initial = settleRest({dtMs: 0.05, durationMs: 50});
  close(initial.v, -65, 0.15, 'educational classical HH resting voltage');
  close(voltageSlope(initial, 0), 0, 0.01, 'settled resting derivative');
  const before = structuredClone(initial);
  const currentAt = t => t >= 5 && t < 10 ? 2 : 0;
  const options = {dtMs: 0.05, durationMs: 20, currentAt};
  const first = simulateHH({...options, initialState: initial});
  const second = simulateHH({...options, initialState: structuredClone(initial)});
  checkAligned(first, options.durationMs, options.dtMs);
  assert.deepEqual(first, second, 'identical complete state must give identical future');
  assert.deepEqual(initial, before, 'simulation must not mutate supplied state');
});

test('common-grid half-step check under mild constant input', () => {
  const initialState = settleRest();
  const durationMs = 12;
  const coarse = simulateHH({initialState, dtMs: 0.05, durationMs, currentAt: () => 1});
  const fine = simulateHH({initialState, dtMs: 0.025, durationMs, currentAt: () => 1});
  checkAligned(coarse, durationMs, 0.05);
  checkAligned(fine, durationMs, 0.025);
  for (let i = 0; i < coarse.timeMs.length; i++) {
    close(coarse.timeMs[i], fine.timeMs[2 * i], 1e-10, 'shared grid');
    close(coarse.voltageMv[i], fine.voltageMv[2 * i], 0.05, 'mild-input grid agreement (mV)');
    for (const gate of ['m', 'h', 'n']) {
      close(coarse.states[i][gate], fine.states[2 * i][gate], 0.001, 'mild-input gate agreement');
    }
  }
  assert.deepEqual(coarse.spikeTimesMs, [], 'mild chosen input is not a firing threshold test');
  assert.deepEqual(fine.spikeTimesMs, []);
});

function asCandidates(result) {
  // The generator returns its candidate array directly or exposes it as
  // .candidates for callers that also record run metadata.
  const candidates = Array.isArray(result) ? result : result.candidates;
  assert.ok(Array.isArray(candidates));
  return candidates;
}

function checkPairBounds(result, {dvMax, dslopeMax, minPairs}) {
  assert.ok(Array.isArray(result.pairs));
  assert.ok(Number.isInteger(result.eligibleCount) && result.eligibleCount >= 0);
  assert.equal(result.meetsMinimum, result.pairs.length >= minPairs);
  const histories = new Set();
  const pairIds = new Set();
  for (const p of result.pairs) {
    assert.ok(!pairIds.has(p.id), 'duplicate pair ID');
    pairIds.add(p.id);
    assert.notEqual(p.a.historyId, p.b.historyId, 'one history cannot pair with itself');
    for (const c of [p.a, p.b]) {
      assert.ok(!histories.has(c.historyId), 'history reused in matched set');
      histories.add(c.historyId);
    }
    const dv = Math.abs(p.a.state.v - p.b.state.v);
    const dslope = Math.abs(p.a.slopeMvPerMs - p.b.slopeMvPerMs);
    close(p.dv, dv, 1e-10, 'reported |ΔV|');
    close(p.dslope, dslope, 1e-10, 'reported |ΔdV/dt|');
    assert.ok(dv <= dvMax + 1e-10, 'voltage tolerance violated');
    assert.ok(dslope <= dslopeMax + 1e-10, 'slope tolerance violated');
    assert.ok(Number.isFinite(p.gateDistance) && p.gateDistance >= 0);
  }
}

test('seeded histories are finite, reproducible and yield only valid nonreused matches', () => {
  const opts = {seed: 17, count: 12, dtMs: 0.05};
  const first = asCandidates(buildCandidates(opts));
  const again = asCandidates(buildCandidates(opts));
  assert.equal(first.length, opts.count * 6, 'six pre-registered offsets per history');
  assert.deepEqual(first, again, 'fixed seed must reproduce histories');
  for (const c of first) {
    assert.ok(c.historyId !== undefined && c.historyId !== null);
    checkState(c.state);
    assert.ok(Number.isFinite(c.slopeMvPerMs));
    assert.ok(Number.isFinite(c.sampleTimeMs));
    assert.equal(c.voltageHistoryMv.length, 21, '5 ms trailing window at 0.25 ms intervals');
    assert.ok(Array.from(c.voltageHistoryMv).every(Number.isFinite));
    close(c.voltageHistoryMv.at(-1), c.state.v, 1e-10, 'window ends at candidate voltage');
    close(c.slopeMvPerMs, voltageSlope(c.state, 0), 1e-10, 'zero-drive instantaneous slope');
  }
  const limits = {dvMax: 0.5, dslopeMax: 0.25, minPairs: 2};
  const result = matchPairs(first, limits);
  checkPairBounds(result, limits);
  assert.deepEqual(matchPairs(again, limits), result, 'same histories and limits must reproduce pairs');
  // A nonzero generated matching set or downstream divergence is NOT required.
});

function fake(historyId, v, slope, gate) {
  return {historyId, state: {v, m: gate, h: 1 - gate, n: gate / 2},
    slopeMvPerMs: slope, voltageHistoryMv: [v - 0.02, v - 0.01, v], sampleTimeMs: 20};
}
function pairKeys(result) {
  return result.pairs.map(p => [p.a.historyId, p.b.historyId].sort().join('|')).sort();
}

test('matching uses observable voltage and slope, never hidden gates', () => {
  const histories = [
    fake('A', -64, 0.10, 0.10),
    fake('B', -64.01, 0.101, 0.20),
    fake('C', -60, 0.25, 0.30),
    fake('D', -60.02, 0.252, 0.40),
    // An alternative admissible match for A. It is measurably farther
    // in both observables than B, so changing hidden gates must not
    // create a preference for the alternative.
    fake('E', -64.035, 0.108, 0.99),
  ];
  const limits = {dvMax: 0.05, dslopeMax: 0.01, minPairs: 2};
  const start = matchPairs(histories, limits);
  checkPairBounds(start, limits);
  assert.ok(start.meetsMinimum, 'constructed fixture should yield two disjoint pairs');
  assert.equal(start.eligibleCount, 4, 'four observed eligible cross-history edges');
  assert.deepEqual(pairKeys(start), ['A|B', 'C|D'], 'closest observed edges win');
  const altered = structuredClone(histories);
  // Change every hidden gate, preserving all matching observables and IDs.
  const gates = [0.01, 0.99, 0.90, 0.91, 0.02];
  altered.forEach((c, i) => {
    c.state.m = gates[i];
    c.state.h = 1 - gates[i];
    c.state.n = gates[i] / 2;
  });
  const after = matchPairs(altered, limits);
  checkPairBounds(after, limits);
  assert.deepEqual(pairKeys(after), pairKeys(start), 'hidden-gate alteration changed pair identities');
  assert.equal(after.eligibleCount, start.eligibleCount, 'hidden gates changed eligible count');
});

test('empty and strictly nonmatching fixtures are explicit no-data outcomes', () => {
  const limits = {dvMax: 0.05, dslopeMax: 0.01, minPairs: 1};
  assert.deepEqual(asCandidates(buildCandidates({seed: 17, count: 0, dtMs: 0.05})), []);
  for (const candidates of [
    [], [fake('A', -64, 0.10, 0.1), fake('B', -60, 0.30, 0.8)],
  ]) {
    const result = matchPairs(candidates, limits);
    assert.deepEqual(result.pairs, []);
    assert.equal(result.eligibleCount, 0);
    assert.equal(result.meetsMinimum, false);
  }
});

