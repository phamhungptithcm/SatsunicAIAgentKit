# Required resource checks: research and implementation

Reviewed 4 December 2026. This change makes resource evidence a verification
obligation in new detected/starter policies, rather than a suggestion in the
final report. It adds nine profiles, a structured measurement parser, and missing
coverage checks. Existing pinned policies remain unchanged and explicitly show
`LEGACY_UNENFORCED` until an independently reviewed migration enables version 1.
The implementation is local and unpublished. These are gates in the kit runtime
used by an agent in a consumer project before handoff, not a new CI/CD workflow
for this repository. Repository tests validate that runtime behavior.

## Research decisions

The sources below support the failure modes and measurement methods. Selection
of these nine kit profiles is an engineering design decision, not a claim that
any source prescribes this exact pipeline.

| Area | Finding and decision | Evidence |
| --- | --- | --- |
| Performance | Evaluate latency, achieved work, failures and saturation together. A faster error response is not a successful optimization. Require p95, throughput and error-rate budgets; add CPU, queue and tail metrics when relevant. | [Google SRE monitoring](https://sre.google/sre-book/monitoring-distributed-systems/) and [k6 thresholds](https://grafana.com/docs/k6/latest/using-k6/thresholds/) |
| Connection ownership | Pool count alone is ambiguous. Measure active/idle/pending state, wait/timeout behavior and abandoned leases after success, exception, timeout, cancellation and recovery. | [OpenTelemetry database metrics](https://opentelemetry.io/docs/specs/semconv/db/database-metrics/) |
| Memory retention | Compare retained objects across repeated lifecycle cycles, with heap/allocation evidence. Separate managed heap, external/native memory and RSS; bound conclusions by workload and duration. | [Node.js heap snapshots](https://nodejs.org/learn/diagnostics/memory/using-heap-snapshot) |
| Excessive database access | Count queries per business operation and as collection size grows. Examine statement cost and plans separately from total request volume. | [PostgreSQL statement statistics](https://www.postgresql.org/docs/current/pgstatstatements.html) |
| Database contention | Observe waiting transactions, blockers and transaction duration. Lower query count does not demonstrate less blocking or correct rollback. | [PostgreSQL monitoring](https://www.postgresql.org/docs/current/monitoring-stats.html) and [locking](https://www.postgresql.org/docs/current/explicit-locking.html) |
| Retries and overload | Retries can amplify load; a timed-out operation may already have side effects. Require bounded attempts, in-flight work, cancellation, recovery and idempotency observations. | [AWS retries and backoff](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) and [Node.js backpressure](https://nodejs.org/learn/modules/backpressuring-in-streams) |
| Cache correctness | A high hit rate does not demonstrate correct invalidation, scope isolation, expiry or concurrent population. Add correctness scenarios alongside performance measurements. | [AWS caching strategies](https://aws.amazon.com/builders-library/caching-challenges-and-strategies/) |
| Concurrent-write integrity | A transaction can abort or need a complete retry. Verify invariants, duplicate operations and rollback under conflicting work, not only throughput. | [PostgreSQL isolation](https://www.postgresql.org/docs/current/transaction-iso.html) |
| Migration safety | Schema changes can block other work. Verify upgrade, compatibility, rollback or the project's explicit forward-recovery behavior, invariant preservation and lock budgets on the target database. | [PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html) |

OpenTelemetry pool conventions include development-status metrics. Adapters must
record their instrumentation/schema version instead of assuming all deployments
emit the same names. PostgreSQL examples require equivalent facilities for the
actual target engine; this kit does not certify another engine through mocks.

## What is enforced

- New starter, npm and Maven detection enable `resource_gates.version: 1`.
- Source/dependency impact, explicit pinned profiles and saved task intent select
  obligations. Documentation-only changes avoid irrelevant resource probes.
- Unknown production impact widens coverage. A reviewed, pinned `unknown_scope`
  may bound unsupported-stack uncertainty, but cannot remove detected risks.
- Missing required profiles block handoff. Ordinary green tests, optional checks,
  narrowed triggers, or deferred release-only checks cannot satisfy coverage.
- The trusted runner validates the schema, computes aggregates from finite samples,
  enforces pinned budgets and workload minimums, and compares scenario observations
  against pinned expectations. It does not trust a producer's PASS label.
- Missing baselines, mismatched comparison identities, missing/duplicate metrics,
  invalid units, insufficient samples or malformed observations fail closed.
- Receipts retain samples, computed values, budgets, observations and workload.
  Existing task/candidate/policy/tool identity and freshness checks still apply.
- Required independent review remains separate. The human report shows profile
  status, measurements, expected/observed cases and receipt locations.
- Missing resource checks get an actionable setup state rather than incorrectly
  sending the user straight to independent review.

The first-install harness exposed an existing assumption that Git HEAD always
exists. The impact scanner and repository-state evidence now support valid unborn
branches using staged, unstaged and untracked content without a dummy commit.

## How projects supply evidence

The agent follows the shipped [resource-check guide](../assets/enterprise-ai-agent-os/.ai/guides/resource-checks.md)
to prepare project-specific probes, choose budgets from requirements or reviewed
baselines, pin the contract through existing authority, run the checks, and report
results. Users keep working in their agent chat. No new public CLI is introduced.
A generic kit cannot supply a credible database load test without knowing the
application, workload, database and permissions; missing evidence becomes an
explicit obligation rather than invented measurements.

The required metric IDs, scenario categories, full contract example, output
schema, aggregate definitions and evidence bounds are in that guide. Long soak
checks may be release obligations in addition to meaningful handoff checks.
Routine wording changes do not require rerunning fresh application benchmarks.

## Further checks considered

| Check | Decision |
| --- | --- |
| Queue saturation / backpressure | Included in resilience through bounded in-flight operations and recovery; add queue depth/age metrics for queue-based systems. |
| File/socket/listener/timer leaks | Covered by lifecycle instrumentation and optional handle-count metrics; do not equate heap stability with resource cleanup. |
| Cache stampedes | Add backend-amplification and concurrent population assertions to cache/resilience contracts when applicable. |
| Authorization, tenant isolation, secret handling | Preserve existing security gates; cache isolation is included here because optimizations can change data visibility. |
| Full production chaos campaigns | Not a default handoff check. Require an authorized environment and justified release/operations scope. |
| Universal p99, memory-growth or cost target | Rejected. Workload-specific budgets and adequate statistical evidence are required. |
| Cross-provider cost savings | Not inferred from local timings. Requires measured usage and actual pricing scope. |

## Evidence limits

Tests exercise local parsers, actual subprocess execution and receipt binding,
completion decisions, controlled resource ownership failures and recovery,
policy protections, first-install behavior and report output.
They do not establish production application performance, prove a real database
has no leaks/contention, or show that every host/model follows report guidance.

Source risk matching remains heuristic. Projects with custom wrappers or special
business invariants must pin explicit profiles. Check commands and measurements
can be badly designed; independent review must assess their instrumentation and
coverage. Sample limits constrain reporting cost and do not guarantee statistical
precision. The trusted host must protect installation and control-store integrity.

Validation results and the scenario matrix are recorded in
[resource gate validation](assets/benchmarks/resource-gates-validation-2026-12-04.json).
