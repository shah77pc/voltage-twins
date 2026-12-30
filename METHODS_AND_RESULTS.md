# Methods and six-seed results

This is a deterministic synthetic Hodgkin–Huxley experiment. Each of six seeds generates 96 conditioning histories and 576 candidate endpoints. Histories are integrated at 0.05 ms. Endpoints are paired without reuse within each tolerance group. Five probe amplitudes (0, 4, 8, 12, 16 µA/cm²) are applied to each pair, with a 1–6 ms pulse in a 20 ms probe. Each probe is run at 0.05 and 0.025 ms from the **same saved endpoint state**. The finer run does not regenerate histories at 0.025 ms or re-match endpoints. The current is zero at the observation endpoint.

The match variables are voltage and `slopeMvPerMs`. The latter is `voltageSlope(state, 0)`, the model voltage derivative calculated from voltage and gates m, h and n. The saved trailing voltage history is not used to estimate it. Thus matching is partly dependent on the model's hidden state. These results do not isolate an effect of hidden gates under voltage-history-only observation. A separate voltage-only finite-difference protocol would be needed for that question.

## Outcomes

The table gives unique matched pairs and spike/no-spike discordant **pair conditions by amplitude**, at the 0.05 ms probe step. Amplitudes appear in order 0 / 4 / 8 / 12 / 16 µA/cm². The saved summary files also contain the 0.025 ms outcomes, which have the same discordance counts. Repeated amplitudes and overlapping tolerance groups are not independent trials.

| Seed | Primary pairs; discordance | Tight pairs; discordance | Strict pairs; discordance |
| --- | --- | --- | --- |
| 42 | 44; 0/0/0/0/1 | 37; 0/0/0/0/1 | 17; 0/0/0/0/1 |
| 7 | 43; 0/0/0/0/0 | 37; 0/0/0/1/0 | 10; 0/0/0/0/0 |
| 17 | 43; 1/0/0/0/1 | 33; 0/0/0/0/1 | 13; 0/0/0/0/0 |
| 27 | 45; 0/0/0/0/0 | 27; 0/0/0/0/0 | 10; 0/0/0/0/0 |
| 37 | 45; 1/0/0/0/0 | 37; 0/0/0/0/0 | 10; 0/0/0/0/0 |
| 47 | 44; 1/0/0/0/0 | 29; 0/0/0/0/0 | 10; 0/0/0/0/0 |

Primary tolerances are |ΔV| ≤ 0.5 mV and |Δslope| ≤ 0.1 mV/ms; tight tolerances are 0.1 and 0.05; strict tolerances are 0.01 and 0.01. Every strict set is below the stated 20-pair feasibility threshold, so strict discordance is underpowered and descriptive only. Across the six primary sets, there are 264 matched pairs and 1,320 paired probe conditions per integration step, with five discordant conditions. This is a deterministic count across chosen seeds, not a population rate or biological replicate count.

The duplicate full-state controls passed in the saved runs. The recorded 0.025 ms probes agreed on discordance with the 0.05 ms probes, but this only checks probe refinement from common 0.05 ms histories. The internal protocol was not externally registered. Results and chart are calculated from `measured/summary.csv` and `followup-seeds/summary.csv`; full row-level outputs and controls remain in the corresponding directories.
