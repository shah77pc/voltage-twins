# Voltage Twins

Voltage Twins runs a deterministic Hodgkin–Huxley simulation to compare responses from synthetic conditioning histories. It generates 96 histories per seed, matches endpoints by voltage and a computed voltage slope, then applies the same five current probes to each matched pair. The project uses Node.js standard libraries and has no package dependencies.

## Run

```sh
node --test *.test.mjs
node experiment.mjs ./new-results
node report.mjs ./new-results/experiment.json ./new-results/report.html
node robustness-study.mjs ./new-followup-results
```

Use new output paths: the generators protect existing output files. The checked-in `measured/` directory is the seed 42 run; `followup-seeds/` contains seeds 7, 17, 27, 37 and 47. See [methods and results](METHODS_AND_RESULTS.md) for the actual findings, numerical limits and six-seed chart ([SVG](six-seed-discordance.svg), [PNG](six-seed-discordance.png)).

The endpoint slope is calculated by the model from voltage **and gating variables**. It is not estimated from the saved voltage samples, so matching on slope uses hidden model state. The histories and probes are simulated; the results do not establish a finding about biological recordings.

The protocol document is an internal design record; it was not externally registered before outcome inspection. See [provenance](PROVENANCE.md) for source and citation details. The project is licensed under [MIT](LICENSE).
