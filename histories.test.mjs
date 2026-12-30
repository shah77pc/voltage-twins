import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCandidates, matchPairs, HISTORY_OFFSETS_MS, MATCH_TOLERANCES } from './histories.mjs';

function candidate(historyId, v, slopeMvPerMs, g = 0.2, sampleTimeMs = 12) {
  return { historyId, sampleTimeMs, state: { v, m: g, h: g, n: g },
    slopeMvPerMs, voltageHistoryMv: Array(21).fill(v) };
}
function identity(result) {
  return result.pairs.map(({ a, b }) =>
    [a.historyId, a.sampleTimeMs, b.historyId, b.sampleTimeMs]);
}

test('matchPairs uses cross-history pairs only and never reuses a history', () => {
  const candidates = [
    candidate('A', -65, 0),
    candidate('A', -65.01, 0, 0.2, 14),
    candidate('B', -65.02, 0.01),
    candidate('C', -65.05, 0.02),
    candidate('D', -65.06, 0.021),
    candidate('E', -60, 0.02),
  ];
  const result = matchPairs(candidates, { minPairs: 2 });
  assert.equal(result.pairs.length, 2);
  assert.equal(result.meetsMinimum, true);
  const used = result.pairs.flatMap(({ a, b }) => [a.historyId, b.historyId]);
  assert.equal(new Set(used).size, used.length);
  for (const pair of result.pairs) {
    assert.notEqual(pair.a.historyId, pair.b.historyId);
    assert.ok(pair.dv <= 0.5);
    assert.ok(pair.dslope <= 0.1);
  }
  assert.deepEqual(result, matchPairs(candidates, { minPairs: 2 }));
});

test('changing gates and future-outcome metadata never changes selected identities', () => {
  const candidates = [
    candidate('A', -65, 0), candidate('B', -65.01, 0.001),
    candidate('C', -65.02, 0.002), candidate('D', -65.04, 0.003),
  ];
  const original = matchPairs(candidates, { minPairs: 2 });
  const perturbed = candidates.map((c, i) => ({
    ...c, state: { ...c.state, m: 0.1 + 0.2 * i, h: 0.9 - 0.2 * i, n: i / 4 },
    futureSpike: i % 2 === 0, futureVoltage: [i * 1000],
  }));
  const changed = matchPairs(perturbed, { minPairs: 2 });
  assert.deepEqual(identity(original), identity(changed));
  assert.equal(original.eligibleCount, changed.eligibleCount);
  assert.ok(changed.pairs.some(({ gateDistance }) => gateDistance > 0));
  assert.ok(original.pairs.every(({ gateDistance }) => gateDistance === 0));
});

test('equal-distance ties use stable input order rather than gate distance', () => {
  const c = [
    candidate('A', -65, 0, 0), candidate('B', -65, 0, 0),
    candidate('C', -65, 0, 1), candidate('D', -65, 0, 1),
  ];
  assert.deepEqual(identity(matchPairs(c)), [['A',12,'B',12],['C',12,'D',12]]);
});

test('empty, same-history-only, and strict unmatched cases fail closed', () => {
  assert.deepEqual(matchPairs([]), { pairs: [], eligibleCount: 0, meetsMinimum: false });
  assert.equal(matchPairs([candidate('A', -65, 0), candidate('A', -65, 0)]).eligibleCount, 0);
  const c = [candidate('A', -65, 0), candidate('B', -65.04, 0.02)];
  assert.equal(matchPairs(c, MATCH_TOLERANCES.primary).pairs.length, 1);
  assert.deepEqual(matchPairs(c, MATCH_TOLERANCES.strict), { pairs: [], eligibleCount: 0, meetsMinimum: false });
  assert.throws(() => matchPairs(c, { dvMax: 0 }), RangeError);
});

test('observed distance boundaries are inclusive and eligibility counts edges', () => {
  const c = [candidate('A', -65, 0), candidate('B', -64.5, 0.1), candidate('C', -64.49, 0)];
  const result = matchPairs(c, { minPairs: 1 });
  // AB and BC are eligible; AC fails voltage tolerance.
  assert.equal(result.eligibleCount, 2);
  assert.equal(result.pairs.length, 1);
  assert.equal(result.meetsMinimum, true);
});

test('synthetic histories are deterministic and hold 21 chronological voltage samples', () => {
  const first = buildCandidates({ seed: 42, count: 3, dtMs: 0.05 });
  const repeat = buildCandidates({ seed: 42, count: 3, dtMs: 0.05 });
  assert.deepEqual(first, repeat);
  assert.equal(first.length, 3 * HISTORY_OFFSETS_MS.length);
  assert.equal(new Set(first.map(c => c.historyId)).size, 3);
  for (const c of first) {
    assert.equal(c.voltageHistoryMv.length, 21);
    assert.equal(c.voltageHistoryMv.at(-1), c.state.v);
    assert.ok(c.voltageHistoryMv.every(Number.isFinite));
    assert.ok(Number.isFinite(c.slopeMvPerMs));
  }
  assert.deepEqual(buildCandidates({ count: 0 }), []);
  assert.throws(() => buildCandidates({ count: -1 }), RangeError);
});
