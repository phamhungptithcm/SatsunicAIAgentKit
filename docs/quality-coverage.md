# Executable quality coverage in 2.0

The full harness inventory and platform/host obligations are in [harness-test-matrix.md](harness-test-matrix.md).

The existing verification policy, receipt store, final decision and Architecture Pulse remain authoritative. This work adds selection and real reference execution; it does not install a second test runner or approval engine. A successful local reference run is evidence about that app/workload, not a security certification, deployment approval, model-quality trial or universal stack guarantee.

## Tiers and authority

`runtime check run --id TASK --tier fast|handoff|runtime|release` executes the selected pinned commands. `runtime task verify --id TASK` inspects final handoff readiness. Fast returns `PARTIAL`; it cannot complete a task, satisfy final review or make a PR ready. The default handoff includes all legacy unconditional obligations and applicable risk-triggered runtime checks. Runtime also includes handoff prerequisites. Release additionally runs release/soak checks. `release_required: true` makes release obligations mandatory even at handoff; otherwise they remain explicitly `DEFERRED` and cannot be represented as release success.

Selection reports every selected/excluded check and its reason. Inputs are actual Git changes against the pinned `impact_base` commit (HEAD by default), untracked files, and reverse dependency impact from existing Architecture Pulse. Bounded content/path signals identify SQL/migrations, async work, pools, caches, allocations, hot paths, UI, security and infrastructure. Missing or incomplete impact evidence widens applicable risk obligations; a clean checkout without an explicit comparison also widens rather than inferring no risk. Caller-provided file lists cannot narrow policy. Pending recovery obligations are conservatively added back when scope changes; they finish only through an actual matching receipt, never by relabeling an unexecuted check. Optional `triggers.paths` / `triggers.risks` are permitted only for pinned runtime/release checks. This heuristic is conservative; project owners should configure paths for domain hot paths and native integrations that static signals cannot understand.

`NOT_APPLICABLE` records unmatched trusted triggers and inspected impact; `DEFERRED` records a different execution scope. Neither means a missing executable. Required `UNAVAILABLE`, `SKIPPED`, `FAILED`, `TOOL_ERROR`, `STALE` and malformed results block the applicable gate. JSON adapters may return these explicit statuses with nonzero exit codes. A nonzero exit claiming `PASSED` is rejected. Optional absence never changes a separate required obligation.

Receipts retain candidate/requirements/policy/command/executable identity binding. `max_age_ms` optionally bounds cache freshness to at most seven days. New tiered policies additionally require a successfully finished current non-fast run covering all selected checks before completion. Once any policy starts a pipeline, a later fast, expired or interrupted run cannot inherit an older run's readiness. Explicit release assertions preserve release scope. No independent reviewer is fabricated by the runner. Unresolved saved routing and a task bound to another target remain blocking even through direct completion/Stop APIs.

Ordinary checks are bounded to ten minutes; a pinned release check can run up to one hour. Caller deadlines still apply. Managed agent execution keeps its separate four-hour/turn/recovery limits. Start/check/finish events use the existing control store, so operator status and watch observe actual selected work. Logs and screenshots belong in ignored `.ai-agent-kit` state; avoid exporting diagnostic artifacts containing private data.

## Checks of the kit itself

| Capability / trigger | Actual execution and stack | Obligation / budget / parser | Artifact and regression evidence | Support |
| --- | --- | --- | --- | --- |
| Every candidate: syntax and behavior | Node `npm run syntax`, `npm test` | Required fast; ten minutes/check; exit status | Existing tests plus `test/v200-quality.test.mjs`; fast cannot complete, stale/unknown/unavailable cases | Executable; syntax is **not semantic type checking** |
| Handoff: package, adapters, governance | Existing check chain, packed installation, Prompt-1 gate/recovery/commit tests | Required handoff; ten minutes/check; exit | Normal test and CI receipts; 34 focused Prompt-1 tests passed during development | Executable; independent authenticated review is still separate |
| Architecture/duplication | Existing `pulse` scanner/baseline/policy with optional `duplication.min_lines` and `new-duplication` rule | Project-pinned handoff policy; Pulse bounded scan; explicit rules | New clone and boundary regression tests; 31 preexisting Pulse tests passed | Executable, normalized exact-line signals; not semantic deduplication |
| Node runtime changes | `node scripts/reference/node.mjs --regressions` | Root required handoff stage; subprocess 30s/seed; JSON report + exit | Actual HTTP baseline and five seeded regressions; source hashes and measured latencies/resources | Executed locally on Node 25/macOS; wider declared support matrix is a separate release check |
| React reference release check | `node scripts/reference/react.mjs` | Required release; type/build commands 120s; browser harness bounded by outer check | `react-reference.json`, two hashed screenshots; unlabeled-button seed caught by axe | Actual browser execution passed; no approved visual-diff baseline |
| Spring/PostgreSQL reference release check | `node scripts/reference/spring.mjs` | Required release; Maven 180s/run, disposable local DB | Surefire XML/logs, JFR, JSON measurements; three real SQL/query/index seeds | Actual JDK17/Spring3.5.6/PostgreSQL18 execution passed |
| Scoped security release check | `node scripts/reference/security.mjs` | Required release; local rules plus separately authorized live audit; exit + JSON | ESLint four rules, recognizable-secret patterns, two synthetic scanner seeds | Local rules passed; dependency audit **UNAVAILABLE**, no full-security pass |
| Longer sustained soak | Project `check:release` / explicit release checks | Bounded up to one hour/check | Reference workloads are short and named accurately | Generic execution supported; sustained release-soak evidence not supplied |

The standalone reference evidence paths are `.ai-agent-kit/reference/{react,spring,security}/`. Node emits its report to stdout and additionally writes `node-reference.json` when `AAK_REFERENCE_OUTPUT` is set. The canonical executor hashes command output and binds it to the candidate; standalone reference reports also identify actual input files, tools, workload parameters and artifact hashes. A copied screenshot or a hand-authored number cannot substitute for an execution receipt.

## Checks an installed kit can execute for a consumer

| Capability / trigger | Supported adapter and command contract | Required/optional policy, budget, parser | Reference evidence / test coverage | Current limit |
| --- | --- | --- | --- | --- |
| npm project with a lockfile | Detect actual `check` constituent scripts or lint/syntax/typecheck/test/build; execute `npm run SCRIPT` | Detected checks required; fast vs handoff; exit; ten minutes | Detection regression, real package tests | Detection establishes command availability in the manifest, not assertion quality |
| Maven project with test sources | `mvn -B -ntp test`, `mvn -B -ntp package -DskipTests`; executable local `mvnw` preferred | Required fast test and handoff package; pinned pom/test/wrapper; exit | Detection tests plus actual Spring service | Services/credentials needed by consumer tests remain actionable blockers; Gradle/Python need explicit policy commands |
| JavaScript static security and recognizable secrets | Isolated reference ESLint9/security-plugin3; consumer can pin native ESLint/Semgrep/etc. commands | A configured required scanner cannot be omitted; JSON or exit | Actual scoped kit scan + eval/secret seeds | Four named JS rules, not interprocedural SAST; Java SAST unsupported by this reference |
| Dependency vulnerabilities | Native npm advisory adapter, `security.mjs --audit` **only after scoped disclosure authority** | Required when configured; 120s registry query; records advisory snapshot/hash, versions, no exceptions | Adapter implemented; local execution blocked by approval review | No live vulnerability conclusion; Maven/container advisory analysis not demonstrated |
| Authorization / input boundaries | Actual Node HTTP and Spring HTTP contract tests | Required relevant integration test; exit/JSON | Denied unauthenticated calls, malformed IDs, injected SQL expression | Reference invariants only; consumer must encode its own authorization model |
| Latency / throughput / resources | Node loopback workload, three measured windows after warmup; JVM JDBC workload and JFR | Runtime trigger; pinned bounds/tolerances; JSON measurements | Node 300 measured requests at concurrency4; latency seed before/after; JVM100 queries after10 warmups | Host resources recorded, no container quota; no production capacity extrapolation |
| Heap/cache ownership | Actual Node bounded-cache workload, explicit GC context, retained entries/bytes, RSS/heap/CPU/event-loop observations | Runtime allocation/cache trigger | Retention seed caught; cache returns to specified32-entry bound | Heap growth alone is a signal, not a confirmed leak; no universal heap profiler |
| Threads/async/cancellation | Node pool/queue cancellation; Spring bounded executor, rejection, interrupt and shutdown tests | Runtime async/pool trigger | Actual saturation, cancellation cleanup seed and lost-update seed | No production process attachment; observed invariants rather than universal deadlock absence |
| Connections / locking | Actual Hikari2connection pool,300ms acquisition timeout, PostgreSQL100ms lock timeout, rollback/release | Runtime pool/SQL trigger | Active/pending return0, idle observed; real error path | One local database configuration; consumer pool settings differ |
| SQL / migrations | PostgreSQL10000rows, parameterized query, application query counter, EXPLAIN ANALYZE/BUFFERS, selective index, additive migration, old-reader contract, rollback/data constraints | Required runtime when relevant; actual dialect; isolated environment only | SQL injection, N+1 and dropped-index variants fail the intended assertions | Application query instrumentation is scoped, not complete database statement auditing; no claim of reversible destructive migration |
| UI semantics / render / accessibility | Real React19/TypeScript5, `tsc --noEmit`, Vite production build, Chromium + axe | Required runtime for web changes when configured; missing tools block | Empty/loading/error/readonly/success, keyboard/focus,375px/1280px, screenshot hashes, axe seeded failure | No subjective-design certification or approved visual regression baseline; Figma/image providers optional |
| Container/IaC changes | Consumer-supplied native scanner command via same pinned executor | Required if policy selects that obligation; missing scanner UNAVAILABLE | No executed Trivy/Checkov adapter in this reference | **Unavailable**, never inferred covered by npm metadata checks |

Reference applications and their isolated tool dependencies are not shipped in the default package. They demonstrate executable consumer paths; installing the kit does not inject demo application code or install these tools globally. A consumer policy invokes its own repository's commands through the same executor and must include native tests, services and appropriate scanners.

## Reproducing reference evidence

From the source checkout:

```sh
node scripts/reference/node.mjs --regressions
npm ci --prefix test/reference-react
node scripts/reference/react.mjs
node scripts/reference/spring.mjs
npm ci --prefix test/reference-security
node scripts/reference/security.mjs
```

The React adapter uses its installed Playwright Chromium, an explicit `AAK_CHROMIUM_EXECUTABLE`, or an existing local Chrome executable. When none exists it reports `UNAVAILABLE` with installation guidance. The Spring adapter requires JDK17+, Maven and PostgreSQL server binaries (`AAK_POSTGRES_BIN` can select a local bin directory). It creates a fresh temporary database, binds loopback, overrides the test URL, performs mutating/locking workloads only there, stops the server and removes the directory. It never accepts a production database URL. The security adapter performs local scanning but intentionally remains `UNAVAILABLE` without authorized advisory lookup. It does not infer zero vulnerabilities.

## Reviewed baselines and compatibility

Enable clone signals in a reviewed Pulse config, for example `"duplication":{"min_lines":12}`, with a named `new-duplication` blocking rule. The existing Pulse baseline includes fingerprints; unchanged historical debt is preserved while new clones are flagged. Generated/vendor/build and historical migration files are excluded from clone suggestions. Normalized-line matches require human ownership/semantics review, not automatic refactoring. Baseline/config files used by pinned commands must be protected inputs; changing them requires independent operator policy migration. Existing Pulse rules and baseline refusal/foreign-repository/CI restrictions remain intact.

Protected test/source commands, policy obligations and independent-review authority cannot be weakened through tier flags. Installed dependency directories are excluded from authored protected-file inventories; their checked-in lockfiles remain protected. No reference test manufactures a trusted reviewer, approves its own baseline migration, or changes remote permissions.
