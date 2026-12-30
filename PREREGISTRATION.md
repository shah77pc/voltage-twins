# Voltage Twins — internal protocol record

**Status: internal protocol record.** The experiment was executed and this document was not externally registered before outcome inspection. Some wording below describes the intended design rather than the executed implementation. See METHODS_AND_RESULTS.md for the verified method and outcomes. No claim of global novelty or biological validation is made.

## Question and hypothesis

In a deterministic Hodgkin–Huxley conductance model, do different synthetic conditioning histories produce endpoint pairs that match in membrane voltage and a model-computed slope, yet respond differently to an identical subsequent current probe?

The working hypothesis is that some voltage/model-slope-matched pairs retain different full gating states and have discordant spike/no-spike responses. The null for the sampled histories is no observed discordance across the frozen probe conditions, or no robust discordance after accounting for residual matching differences and integration timestep. Neither establishes a universal property of all neurons or all histories. An underpowered match set is an inconclusive feasibility outcome, not evidence for the null.

## Fixed conditioning and endpoint matching

1. Generate exactly 96 seeded synthetic conditioning histories before any probe outcomes are evaluated. Use one common HH model and initial-state convention. Record the seed, history IDs, exact input waveform schedule, parameters, zero-current observation interval, endpoint time and model slope calculation.
2. Ensure the observation endpoint occurs under zero applied current. Record endpoint voltage in mV and compute slope in mV/ms from the HH voltage equation and full endpoint state. This was the executed convention, although the original wording suggested an observed voltage-history estimate. The gating state is retained for later simulation and descriptive analysis but must not enter pair selection.
3. Pair distinct history IDs using only the two matching variables and a predeclared deterministic rule. For the primary match set, require both `|ΔV| ≤ 0.5 mV` and `|Δslope| ≤ 0.1 mV/ms`. Use each history at most once in that set. Gate values, previous or future spike outcomes, visually striking traces and probe results may not affect eligibility, ranking, tie-breaking or exclusions.
4. Freeze the primary pairs before probing; report the eligible pair count, all endpoint mismatches, and actual matching rule including tie-breaking. The primary feasibility criterion is at least 20 unique pairs (at most 48 from 96 histories). If the frozen rule produces fewer than 20, report insufficient matches; do not add histories, loosen tolerances or search new seeds in response.
5. Robustness analyses use the same fixed conditioning histories and predeclared matching rules at two stricter tolerance combinations: `|ΔV| ≤ 0.1 mV` with `|Δslope| ≤ 0.05 mV/ms`; and `|ΔV| ≤ 0.01 mV` with `|Δslope| ≤ 0.01 mV/ms`. Each history may be used at most once within each independent matching set. Report each tighter set's actual size, including zero. Fewer than 20 pairs in a sensitivity set means limited evidence, not permission to relax it. Document how primary and sensitivity pair identities overlap.

## Frozen probe

From each saved endpoint state, independently simulate a 20 ms probe using the same model, parameters and current schedule for both members of a pair. Start every amplitude trial from its original saved endpoint (no carry-over). Use each amplitude in the fixed list `[0, 4, 8, 12, 16]` µA/cm². Applied current is zero before 1 ms and after the pulse ending at 6 ms; the pulse is constant at its assigned amplitude over 1–6 ms. State the exact half-open boundary convention in the implementation and use it identically for both members. The 0-amplitude trial is a zero-current control, not a missing observation.

Primary integration step: 0.05 ms. Numerical sensitivity step: 0.025 ms. Record the actual solver, HH rate equations and voltage-reference convention, treatment of rate singularities, gate bounds, the spike-event detection convention and interpolation policy. Do not change detector thresholds in response to outcomes. Re-evaluate convergence using the same frozen histories and probe definitions; explicitly distinguish re-matching at a new timestep from replay of the same selected history IDs. Report pair eligibility changes across timesteps, not just favorable comparisons.

## Outcomes and analysis

One pair under one amplitude is a paired probe condition. Conditions for the same pair across amplitudes or matching tolerances are repeated observations, not independent replicates.

| Measure | Definition and interpretation |
| --- | --- |
| Primary: spike/no-spike discordance | Indicator that exactly one pair member meets the predeclared spike-event rule in the 20 ms window. By amplitude and matching tolerance, report count of discordant conditions / actual number of pairs, with the concordant both-spike and neither-spike counts. Also report the number of distinct pairs that ever disagree and the descriptive aggregate condition denominator across amplitudes; do not treat them as independent biological trials. |
| First-spike latency difference | When both members spike, report absolute difference between their first spike times in ms, relative to probe start; state the count of jointly spiking pairs. Do not impute latency for a member with no spike or give such cases zero error. |
| Voltage trace RMSE | Root mean squared difference of corresponding membrane-voltage samples during the full probe, in mV. Compare on the same time grid; explicitly record any resampling used between timestep runs. |
| Gate-state distance | Descriptive Euclidean distance between endpoint gate-state vectors (m, h, n), dimensionless; report observed mismatch alongside it. This quantity is not a pair filter or ranking feature, nor evidence of a biological mechanism in a real neuron. |
| Deterministic full-state control | Duplicate an identical complete saved state and apply the identical frozen probe twice using the same integration settings. Require agreement in spike decision and trajectory within a declared numerical tolerance. A failed control blocks interpretation until investigated and reported. |

Report pair IDs, history IDs, endpoint currents, observed differences and gate states, all five amplitude outcomes, finite-state checks, and both integration steps. Show all analyzed pairs, not only examples with divergent responses. Plots must be generated from actual exported data and distinguish voltage units, probe amplitude units, and spike convention. Include counts, denominators, and unsupported inferences. No hypothesis-testing p-value or confidence claim is assumed by this small deterministic synthetic study; any inferential extension must use independent units and its assumptions must be documented.

## Interpretive gates and negative outcomes

- A pair passing an approximate voltage/slope tolerance is not an exact equality proof. Observed-state mismatch could contribute to discordance; report sensitivity under tighter tolerances rather than attributing all differences to gates.
- If the primary match gate fails, the result is insufficient eligible pairing. If no discordance is observed, report a null under this fixed sampled protocol, including latency and RMSE separately.
- If tighter matching removes the apparent effect, pair count is sparse, timestep refinement changes spike decisions, finite/gate checks fail, or the full-state control fails, report the issue and restrict interpretation accordingly. No selective pair removal, seed searching, result-dependent amplitude tuning or unrecorded solver changes.
- Do not describe modeled spikes as recordings, state dependence as biological proof, or finite synthetic results as scientific precedence.

## Before first outcome inspection: implementation freeze checklist

- [ ] Record exact 96-history seed, generation algorithm, waveforms/zero-current observation window, IDs, initial state, units and endpoint slope estimator.
- [ ] Record exact deterministic matching order/tie-breaking, input eligibility handling, and whether timestep sensitivity replays the original pairs, re-matches, or reports both; all decisions must be gate/probe-outcome blind.
- [ ] Record HH equations and parameter values, solver, pulse timing convention, event threshold/crossing interpolation, deterministic-control tolerance, output schemas and machine/runtime environment.
- [ ] Record source hash and protocol version. If changes are needed after seeing outcomes, date and explain deviations and identify results as exploratory; do not retroactively label them preregistered.

## Primary prior work

The HH model has known history-dependent state, and related work studies the geometry of spike thresholds and hidden-state recovery from voltage. These are established mechanisms, not claims of new prior art here.

- Hodgkin & Huxley (1952), [original paper](https://doi.org/10.1113/jphysiol.1952.sp004764).
- Wang et al. (2016), [Spike-Threshold Variability Originated from Separatrix-Crossing in Neuronal Dynamics](https://www.nature.com/articles/srep31719); [accessible abstract](https://pubmed.ncbi.nlm.nih.gov/27546614/).
- Ullah & Schiff (2009), [Tracking and control of neuronal Hodgkin–Huxley dynamics](https://pmc.ncbi.nlm.nih.gov/articles/PMC2713719/).

## Private release-readiness checklist (not completed by this draft)

- [ ] Review actual source, numerical checks, tests, exact outputs and independent replication; record commands and runtime only after measured verification. The planned test command is `node --test *.test.mjs`; the planned experiment command is `node experiment.mjs [output-dir]`. Report generator remains to be specified.
- [ ] Verify all artifact tables, raw denominators, null/insufficient match cases, deterministic control and timestep comparisons against actual files. Record limits in final README and include only genuine measured plots and accessible captions.
- [ ] Verify exact allowlist with full file hashes, source provenance and original/AI-assisted attribution, no external dependencies or private/third-party records, credentials, paths, datasets or unsupported materials. Do not copy or vend third-party source without verified rights and attribution.
- [ ] Confirm owner authority to release this AI-assisted project and obtain explicit final license and release decision. Keep the project private until all gates are resolved; do not claim it is licensed open source or peer-reviewed.
