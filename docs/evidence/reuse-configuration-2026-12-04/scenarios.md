# Reuse/configuration scenario results

All 38 rows passed their bounded fixture assertions. Read the scope column before treating a result as support for a project or host. These are local acceptance results, not exhaustive quality guarantees.

| ID | Scenario | Result | Evidence scope |
| --- | --- | --- | --- |
| R01 | Existing equivalent helper reused | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| R02 | New helper when no suitable implementation exists | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| R03 | Exact cross-file duplicate introduced | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| R04 | Same-file duplicate introduced | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| R05 | Clone with renamed identifiers | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| R06 | Similar code with different domain semantics | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| R07 | Generated/fixture repetition | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| R08 | Untouched legacy duplication; new copy added later | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| R09 | Shared helper changed incompatibly | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| R10 | Search/parser unavailable or unsupported syntax | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| C01 | Same code uses two isolated deployment configurations | PASSED | Executed local synthetic consumers and Chromium, plus contract-negative fixtures; no production services. |
| C02 | Hardcoded deployment endpoint/resource/path at supported sink | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| C03 | Stable protocol/domain constant | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| C04 | Required setting absent versus empty | PASSED | Executed local synthetic consumers and Chromium, plus contract-negative fixtures; no production services. |
| C05 | Wrong type, unit, range or timeout/pool boundary | PASSED | Executed local synthetic consumers and Chromium, plus contract-negative fixtures; no production services. |
| C06 | Defaults and overlapping configuration sources | PASSED | Executed local synthetic consumers and Chromium, plus contract-negative fixtures; no production services. |
| C07 | Missing environment selects production fallback | PASSED | Executed local synthetic consumers and Chromium, plus contract-negative fixtures; no production services. |
| C08 | Secret in source, public bundle or error output | PASSED | Executed local synthetic consumers and Chromium, plus contract-negative fixtures; no production services. |
| C09 | Custom settings wrapper, alias or indirect consumer | PASSED | Common consumers and configuration wrappers create inventory/review obligations; unsupported alias flows need source review. |
| C10 | Deployment override/schema key renamed or removed | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| C11 | Build-time versus runtime configuration | PASSED | Build/runtime phase mismatch is rejected; this does not qualify an arbitrary frontend build pipeline. |
| C12 | Failed/cancelled browser/configuration run | PASSED | Executed local synthetic consumers and Chromium, plus contract-negative fixtures; no production services. |
| G01 | Candidate changed after checks or review | PASSED | Code, source-reference and record freshness; immutable baseline identity. Mutable policy refs were already rejected by the existing validator. |
| G02 | Fake PASS, malformed result, wrong task/policy/tool | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| G03 | Missing required node or narrowed trigger | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| G04 | Fast-only or deferred release result used for handoff | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| G05 | Baseline reset, weakened threshold or blanket exclusion | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| G06 | Expired, wrong-scope or author-created exception | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| G07 | Documentation-only change | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| G08 | Concurrent runs, interrupted execution, replayed evidence | PASSED | Existing runner isolation/cancellation plus staged drift and record-replacement regressions. |
| P01 | Existing Python project with environment/package manager | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| P02 | Python with optional JS frontend/package.json | PASSED | Runtime contract and adversarial fixture assertions; not a universal semantic-quality guarantee. |
| P03 | Actual pytest-playwright browser run | PASSED | Executed local synthetic consumers and Chromium, plus contract-negative fixtures; no production services. |
| P04 | Missing browser, zero tests, all required cases skipped | PASSED | Executed local synthetic consumers and Chromium, plus contract-negative fixtures; no production services. |
| P05 | Fresh packed install, repeat install and upgrade | PASSED | Cold package install, packaged runtime, repeated setup, customization-preserving upgrade, seven npm update/recovery cases. |
| H01 | Codex and Claude installed hooks receive done attempt | PASSED | Actual installed native binaries and hooks with isolated scripted provider; fresh session/task binding, one blocked turn, no completed event. No model behavior evaluated. |
| H02 | Native host session/task binding and Stop behavior | PASSED | Actual installed native binaries and hooks with isolated scripted provider; fresh session/task binding, one blocked turn, no completed event. No model behavior evaluated. |
| H03 | Legacy pinned policy | PASSED | Existing policy remains legacy; signed enable/rollback and self-approval rejection use isolated test identities. |
