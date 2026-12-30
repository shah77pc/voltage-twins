# Independent integration validation

Run after the team assembles the same-directory modules:

```sh
node --test integration.test.mjs
```

These tests check the complete-state deterministic control, sample alignment and crossing convention, half-grid convergence for one noncritical mild constant-current case, seeded history determinism, observed pairing tolerances, nonreuse, gate-independent pairing on a controlled fixture, and explicit empty-matching outcomes. The gate-independence fixture uses a third alternative so a hidden-gate selection preference is exposed rather than concealed by disjoint obvious pairs.

Neither an observed-history pair count nor divergence in a measured experiment is forced to be positive. A null/negative result must remain reportable. The checks are bounded implementation and numerical consistency tests, not proof of biological realism or a general proof of integration accuracy. The generator can legitimately produce no sufficiently matched pairs. No external dependencies are used.

Execution status: 24 integrated tests passed in the prior writable environment. A later run under the read-only review sandbox passed 23 tests; the CLI test could not create its temporary directory (`EROFS`).

