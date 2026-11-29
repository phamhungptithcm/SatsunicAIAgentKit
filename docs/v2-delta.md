# 2.0 implementation delta

Baseline: post-Prompt-1 working tree on `c2d4a2c`, preserved as
`/private/tmp/aak-post-prompt1-baseline` and `/private/tmp/aak-implementation.patch`.
The commit alone is not the baseline: it excludes the completed verification work.

| Requirement | Implementation and verification | Remaining boundary |
| --- | --- | --- |
| Exact candidate, staged commit, independent review | Preserved Prompt-1 verifier, signed authority and managed-commit tests | Real candidate still needs independent repository-trusted signed review |
| Automatic checks/repair, retries, RCA, cancellation | Existing supervisor extended with target/intent guards and current selected-run barrier | Active host mode does not pretend a background worker is running |
| Durable scoped decisions and Slack | Preserved signature, scope, expiry and replay behavior | Live Slack credentials/transport not exercised |
| Repository/task-aware developer entry | Independent state/intent, bounded target evidence, corrections and saved clarification; public CLI regressions | Unresolved or unreadable target blocks; no automatic clone |
| Installation and recovery | Readiness, concise output, transactional uninstall/recovery; actual historical upgrade tests | Native host setup is reported, not certified by adapter fixtures |
| Six capabilities and profiles | Canonical core catalog over existing specialist skills; UI/database routes and examples | Providers remain optional; guidance is distinct from executable checks |
| Live status and metrics | Existing control events drive watch/JSON/HTML; current-tier counts and stale run detection | Unknown usage and human outcomes remain unknown |
| Delivery units and draft PRs | Dependency plans, isolated worktrees, scope/baseline checks, authorized idempotent provider operations | Fake-provider coverage; no live push/PR executed |
| Architecture/legacy protection | Pulse clone ratchet, characterization/contract regressions and original suites | Text similarity is a review signal, not semantic equivalence |
| Four verification tiers | Conservative impact selection, exclusions, required unavailable/stale/partial barriers | Native tools and project policies still required for consumer stacks |
| Actual reference execution | Node workload/seeds, React types/build/browser/axe, Spring/PostgreSQL/JFR/seeds | Security advisory query, broader scanners, approved visual baseline and sustained soak incomplete |
| Migration/release candidate | 2.0 metadata, regenerated assets, actual 1.4.1/1.7.1/post-Prompt-1 upgrades; frozen packed smoke | Linux/Windows and live agent-host matrix remain external validations |
| Model usefulness benchmark | Seven deterministic scenarios and context inventory comparison | No configured/budgeted model trials; no model-quality improvement claim |


Reuse decisions: extend existing detector/router, Git-common control events, task JSON,
operator/outcome views, pinned verifier, transactional ownership, and release machinery.
No second scheduler, evidence database, approval authority, or mandatory hosted service.
Pstack's public entry/situational workflow pattern was inspected as a UX reference;
no source, catalog, permissions or model defaults were copied. The referenced blog
could not be retrieved through the browsing tool during initial inspection.

Release readiness must remain false until every declared mandatory criterion has
actual evidence. Fixture and provider simulations are labeled separately from live
execution. Version metadata is not an approval or publication receipt.
