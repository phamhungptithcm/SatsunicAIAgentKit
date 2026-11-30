# Whole-harness pre-release matrix

The source of truth for coverage obligations is
[`scripts/harness/matrix.json`](../scripts/harness/matrix.json). It currently maps
all 38 JavaScript test files into 13 behavioral groups and defines 45 rows overall.
It is a coverage inventory, not a claim of exhaustive correctness or an approval
store. New test files, missing files, duplicate ownership, omitted registered hosts
and omitted declared platform cells fail `harness:inventory`, a required CI stage.

Delivery-write tests inject transient Windows replacement errors and permanent
failures. Retries preserve the old JSON file and use the same temporary file,
with at most 20 waits of 50 ms. Exhausted retries propagate the original error
and remove the temporary file. The concurrent product-contract test also checks
that the task, flow and contract mirror agree after competing writes. These
injected cases complement the native Windows CI jobs; they do not replace them.

| Group | Execution | What it establishes | What remains separate |
| --- | --- | --- | --- |
| Setup and lifecycle | Bootstrap/lifecycle suites, packed smoke | Readiness, idempotency, rollback, user-content preservation | Actual historical archive upgrades |
| Repository and intent | Routing/intent/skill suites | Spring, React, monorepo modules, docs, infrastructure, kit-only, scaffold, unknown target, corrections, EN/VI, one-time clarification/resume | Real-model routing quality |
| Verification and review | Verification/final-review suites | Actual execution, tampered/stale receipts, independent signatures, staged-only checks, decisions | Trusted independent review of this candidate |
| Supervisor and recovery | Managed runner suite | Agent claims cannot complete a task; red/green, Stop, bounded retries, RCA, cancellation, durable restart and locking | Live enforcement in each actual host |
| Selection and integration | Quality/integration/report suites | Fast cannot complete; risk widening, freshness, route/target binding, missing-tool failure | Consumer-specific assertion quality |
| Status, units and metrics | Delivery/metrics suite | Real event projection, dependency/worktree isolation, failed-task denominator, fake-provider idempotency | Authorized live GitHub and Slack sessions |
| Team and memory | Team/control/proof/memory suites | Durable control, permissions, replay, context and evidence contracts | Production workload scale |
| Architecture and product | Pulse/design/product suites | Boundary/duplication ratchets and explicit discovery compatibility | Human design/business acceptance |
| Adapter and release gate | Adapter/package/harness suites | Contracts, inventory drift, required release checks, archive substitution rejection | Host runtime/protection/publish proof |
| Node reference | `quality:node` | Actual HTTP/resource measurements and five seeded regressions | Sustained soak and production capacity |
| React reference | `quality:react` | Actual TS/build, Chromium states, focus, responsive layouts, axe and seeded regression | Approved visual-diff baseline |
| Spring reference | `quality:spring` | Actual JVM/PostgreSQL, migrations, SQL plans, pool/thread cleanup and three seeds | Native Java/Maven security analysis |
| Security reference | `quality:security` | Four local JS rules and recognizable-secret seeds; advisory result recorded separately | Authorized live npm advisory query; Java/container/IaC scanners |

The platform axis is Linux/macOS/Windows × Node 20/22/24 (nine cells). The host
axis includes all twelve registry adapters: Claude, Codex, Copilot, Cursor,
Windsurf, Gemini, Amazon Q, Junie, Cline, Devin, Aider and Continue. Registry
conformance alone proves neither live integration nor enforced Stop support.
The [real-model pilot](live-model-benchmark.md) adds actual Codex foreground-worker
runs and a native skill-loader check. It does not certify Codex Stop hooks or turn
the broader host row green; those enforcement obligations remain separate.
For advisory-only hosts, record the limitation and independently review narrower
support claims before release. Newer Node versions accepted by `engines` are not
implicitly validated by the declared matrix.

## Run and inspect

```sh
npm run harness:inventory
npm run harness:matrix
npm run harness:matrix -- --run
npm run harness:matrix -- --run --references
npm run release:readiness
```

The first command checks inventory only. The second produces a NOT_RUN plan.
`--run` delegates to the existing candidate-bound CI executor for all handoff
stages. `--references` additionally runs each heavier reference independently so
one unavailable tool does not hide results from other stacks. It installs no
tools and grants no network authority. Prepare the prerequisites documented in
[quality coverage](quality-coverage.md) first.

The report is `.ai-agent-kit/harness/matrix-report.json`; each invocation retains
logs under `.ai-agent-kit/harness/runs/`. It records candidate, environment,
receipt references, expected coverage, actual row status and release blockers.
A changing candidate invalidates passed rows. Unknown/unexecuted platform and
host cells remain NOT_RUN. Suite-level success is not per-line coverage; skipped
cases must be reviewed in the underlying suite output. Standalone reference
results are diagnostic and cannot substitute for release-scope trusted receipts.

Use a clean isolated candidate checkout for a new policy baseline. Do not delete
an existing trusted store or repin changed policy to suppress a migration blocker.
Changes to canonical commands require independent policy review. The CI policy
checker permits additional unconditional required release checks while preserving
every canonical stage, threshold and review obligation.

## Publication gate

The `Release reference workloads` CI job runs `check:release` on pull requests,
main and tags, so missing browser or database prerequisites fail before tagging.
A shared setup action installs the locked React/security fixture dependencies,
their exact Playwright Chromium build, Temurin 17, Maven and local PostgreSQL
tools. Both browser-running jobs use Ubuntu 24.04, which the pinned Playwright
1.58.2 supports; moving `ubuntu-latest` to 26.04 must not change that environment.
The Spring adapter still creates a disposable loopback-only database as
the runner user. The publish job prepares the same environment and executes the
release checks again to obtain its own current-candidate receipts. Both jobs
upload reference diagnostics even when a workload fails; no failure is ignored.

The publish job now executes release scope, calls `release-readiness.mjs`, freezes
the archive, and calls readiness again with `--archive` before `npm publish`.
Readiness uses the existing pinned policy, observed execution ledger and signed
review, never a hand-authored matrix report. Every EXTERNAL_REQUIRED row names an
unconditional required release check that an operator must configure and execute.
A missing adapter/check is a blocker, not a green placeholder. Writing a command
that merely echoes success is not a valid implementation of that contract and
must be rejected during independent policy review.

The archive check requires the exact candidate identity and bytes, then repacks
verified source with lifecycle scripts disabled and compares hashes. Rewriting a
manifest hash cannot validate a substituted package. This operates within the
existing trusted-runner boundary; it does not protect a repository whose owner
allows an unrestricted writer to replace the verifier itself.

This candidate intentionally has unconfigured external release obligations. The
publish path therefore fails closed until those integrations, authority, evidence
and independent review exist. GitHub branch protection, environment approval and
trusted CI configuration must be configured remotely by the operator. No local
file enables them automatically.

## Reproducible CI builds

The Windows cells use `windows-2022` so the Node 20 native build fallback can find
Visual Studio 2022. Newer `windows-latest` images can ship a Visual Studio version
that the node-gyp bundled with Node 20 does not recognize. All three declared Node
versions remain in the Windows matrix.

SBOM generation uses `package.json` → `config.source_date_epoch` as its default
source timestamp. This value is reviewed release metadata, not the time of a CI
run. `SOURCE_DATE_EPOCH` can override it for a separately reviewed build; absent
both values, source-only fixtures use epoch zero. Git HEAD timestamps are not used:
a PR merge commit, a shallow checkout, or an archive must not change build bytes.
Invalid timestamps fail the build.
