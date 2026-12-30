# Voltage Twins

**Question.** If two synthetic Hodgkin–Huxley histories end at nearly the same voltage and model-computed voltage slope, will identical current probes produce the same response?

```text
conditioning history A ─┐
                        ├─ match endpoint V and model slope ─ identical probe ─ compare response
conditioning history B ─┘
```

The endpoint slope uses voltage **and hidden gating variables**. It is not estimated from the saved voltage samples. The experiment therefore tests matched model states, not what voltage-only recordings can reveal. The implementation computes the endpoint slope at zero applied current as:

$$
\left.\frac{dV}{dt}\right|_{I=0}
=\frac{-120m^{3}h(V-50)-36n^{4}(V+77)-0.3(V+54.387)}{1}.
$$

Here \(V\) is in mV and the slope is in mV/ms; the conductance and capacitance constants come from [`hh.mjs`](hh.mjs).

## Six seeds, five probes each

![Simulated spike/no-spike discordance by seed, match tolerance and probe amplitude; the figure includes zero counts and per-seed pair denominators](six-seed-discordance.svg)

*Simulated data at the 0.05 ms probe step. Probe amplitudes are 0, 4, 8, 12 and 16 µA/cm². Each seed contributes its own matched pairs; amplitudes repeat on those pairs, and tolerance sets overlap. Strict sets have only 10–17 pairs per seed, below the stated 20-pair feasibility threshold.*

The primary sets alone give this compact comparison at the 0.05 ms probe step:

| Seed | Matched pairs | Discordant conditions | Amplitude(s) with discordance |
| --- | ---: | ---: | --- |
| 42 | 44 | 1 / 220 | 16 µA/cm² |
| 7 | 43 | 0 / 215 | — |
| 17 | 43 | 2 / 215 | 0, 16 µA/cm² |
| 27 | 45 | 0 / 225 | — |
| 37 | 45 | 1 / 225 | 0 µA/cm² |
| 47 | 44 | 1 / 220 | 0 µA/cm² |
| **Total** | **264** | **5 / 1,320** | |

Counts come from [seed 42](measured/summary.csv) and the [five follow-up seeds](followup-seeds/summary.csv). Each denominator is matched pairs × five probe amplitudes.

Across the six **primary** sets, 264 matched pairs yielded five discordant spike/no-spike pair conditions among 1,320 probe conditions. These are deterministic counts for chosen seeds, not a population rate. The 0.025 ms probes have the same discordance counts, but reuse endpoints generated at 0.05 ms; conditioning histories and matches were not refined.

## Read the experiment

Each seed generates 96 conditioning histories. Endpoints are matched without reuse within each tolerance group. Both members of a pair receive the same 1–6 ms current pulse within a 20 ms probe. The complete tolerances, per-seed counts, controls and numerical limits are in [methods and results](METHODS_AND_RESULTS.md). Seed 42's outputs are in [measured/](measured/); seeds 7, 17, 27, 37 and 47 are in [followup-seeds/](followup-seeds/). The [PNG chart](six-seed-discordance.png) is available alongside the SVG.

## Run locally

```sh
node --test *.test.mjs
node experiment.mjs ./new-results
node report.mjs ./new-results/experiment.json ./new-results/report.html
node robustness-study.mjs ./new-followup-results
```

Use new output directories; the generators protect existing files. The implementation uses Node.js standard libraries and has no package dependencies. The [protocol](PREREGISTRATION.md) is an internal design record and was not externally registered before outcome inspection. [Provenance and citations](PROVENANCE.md) · [MIT license](LICENSE).
