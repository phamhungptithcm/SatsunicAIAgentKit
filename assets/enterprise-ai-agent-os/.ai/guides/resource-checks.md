# Required resource checks

Use this guide for performance, lifecycle, database, concurrency, cache, or
migration work. The agent prepares and runs project checks internally; users do
not need a separate command workflow. Do not label an application safe based on
kit self-tests or illustrative numbers in this guide.

## Execution contract

New starter and automatically detected verification policies enable
`resource_gates: {"version": 1}`. At handoff, detected production risks and explicit
`require_profiles` select mandatory profiles. Missing coverage blocks completion,
even when ordinary unit tests pass. A check must be required, use `parser:
"resource"`, and supply a `resource_contract` with the matching profile. A
release-only check does not cover a handoff obligation. Unknown production impact
widens obligations instead of claiming that no resource risk exists.

Existing pinned policies are preserved and report `LEGACY_UNENFORCED`. Prepare
an exact policy migration through the existing independent operator mechanism;
do not change trusted state, remove protected tests, or silently repin. A legacy
pipeline pass is not proof that resource gates are enabled. New detection pins
an immutable impact base where Git HEAD exists. Rebase the reviewed impact scope
through policy migration when appropriate; never let a candidate hide changes by
moving its own comparison base.

Source matching is bounded and heuristic. Extend coverage with pinned
`resource_gates.require_profiles` for domain knowledge, external integrations,
unsupported languages, or custom wrappers. Saved task intent can widen selected
profiles for explicit performance/leak work. It cannot reduce obligations.
For an unsupported stack, an independently reviewed `unknown_scope` with
`profiles` and `rationale` can bound uncertainty to the actual project. Detected
risks still add obligations outside that scope. Empty scopes are rejected. This
is a pinned applicability decision, not an agent-owned waiver.
Documentation and test-only changes avoid automatic runtime checks when impact
is known; explicitly required profiles still apply.

## Agent workflow

1. Inspect the selected risks and affected production consumers early. Confirm
   the task's business invariants and supported workload. Reuse existing probes
   whose assertions actually cover the change.
2. Prepare the smallest project-specific executable probes for missing profiles.
   Instrument the real changed component or target-engine integration. A mock
   pool cannot certify a production database driver or lock behavior.
3. Set budgets from project requirements or a reviewed baseline before judging
   the candidate. Pin the executable, scenario expectations and budgets with the
   policy. Do not invent a default p95 target or relax a budget after a failure.
4. Execute within the existing native permission, environment and cost limits.
   Missing services or authority produce explicit blockers; do not silently run
   a production load test. Continue useful authorized local work.
5. The runner parses observations, computes aggregates, compares budgets and
   scenario values, and binds the result to the current task/candidate/policy.
   Reuse fresh receipts; changes invalidate them. A JSON `status: "PASSED"` does
   not bypass the resource parser.
6. Have the required independent review assess instrumentation, workload realism,
   budget rationale, assertions and uncovered paths. Report measured values,
   limits and receipt links in the user's conversation. No CLI ceremony is needed.

## Profiles

| Profile | Required metric IDs | Required scenario categories |
| --- | --- | --- |
| performance | latency_p95_ms, throughput_per_s, error_rate | positive, overload, recovery |
| connections | unreleased_checkouts, acquisition_timeouts, pending_after_settle | positive, exception, timeout, cancellation, recovery |
| memory | retained_growth_bytes_per_cycle, heap_after_settle_bytes | positive, repeated-lifecycle, failure, recovery |
| database-access | queries_per_operation, db_time_ms_per_operation | positive, scale, negative |
| database-contention | lock_wait_p95_ms, deadlocks, transaction_p95_ms | concurrent, rollback, recovery |
| resilience | max_attempts, max_inflight_operations, pending_after_recovery, duplicate_side_effects | timeout, retry, cancellation, recovery, idempotency |
| cache-correctness | stale_reads_after_invalidation, cross_scope_hits | invalidation, expiry, isolation, concurrent |
| concurrency-integrity | lost_updates, duplicate_side_effects | concurrent, duplicate, rollback |
| migration-safety | invariant_violations, lock_wait_p95_ms | upgrade, compatibility, rollback |

Add metrics for CPU, RSS/native memory, handles/listeners, p99, GC pauses, queue
age/depth, pool utilization, rows examined, cache misses/stampedes, and recovery
time where relevant. These profile minimums are coverage prompts, not a proof of
exhaustive testing. Use the target engine's real behavior for contention and
migration claims. A repeated connection checkout that returns to an expected
idle pool is not a leak; RSS alone does not prove retained heap growth.

## Policy and probe schema

Each required runtime/release check keeps the usual command, args, timeout,
version identity and policy protections. It adds `parser: "resource"` and:

```json
{
  "version": 1,
  "profile": "connections",
  "rationale": "Isolated pool regression: completed/cancelled operations must return every owned lease; normal load must not exhaust acquisition.",
  "workload": {"min_duration_ms": 1000, "min_operations": 100, "min_repetitions": 10},
  "metrics": [
    {"id": "unreleased_checkouts", "unit": "connections", "aggregate": "max", "min_samples": 10, "min": 0, "max": 0},
    {"id": "acquisition_timeouts", "unit": "timeouts", "aggregate": "max", "min_samples": 10, "min": 0, "max": 0},
    {"id": "pending_after_settle", "unit": "requests", "aggregate": "max", "min_samples": 10, "min": 0, "max": 0}
  ],
  "scenarios": [
    {"id": "normal", "category": "positive", "description": "Normal operation returns its lease", "expect": {"unreleased": 0, "result_correct": true}},
    {"id": "failure", "category": "exception", "description": "Thrown operation returns its lease", "expect": {"unreleased": 0, "error_observed": true}},
    {"id": "timeout", "category": "timeout", "description": "Timed-out operation settles without a lease", "expect": {"unreleased": 0, "timeout_observed": true}},
    {"id": "cancel", "category": "cancellation", "description": "Cancelled operation returns its lease", "expect": {"unreleased": 0, "cancelled": true}},
    {"id": "recovery", "category": "recovery", "description": "A subsequent operation succeeds", "expect": {"unreleased": 0, "result_correct": true}}
  ]
}
```

This is an example contract, not a universal workload budget. The timeout scenario
and normal-load acquisition metric use separate windows. Define background
ownership and settling before using zero as a budget.

The executable emits one JSON object to stdout with:

- `schema_version: 1`, `profile`: exactly the pinned profile.
- `workload`: environment, dataset, description, duration_ms, operations,
  repetitions and concurrency; values describe the observed run, not the target.
- `metrics`: one `{id, unit, samples}` for each pinned metric, containing measured
  finite numbers. Optional `baseline_samples` supports before/after comparison.
- `baseline_workload`: required when a metric has `baseline_required: true`;
  environment, dataset, description, concurrency, operations and repetitions must
  match. Independent review must still assess whether conditions were equivalent.
- `scenarios`: one `{id, observed}` per pinned case. `observed` contains actual
  scalar observations compared against pinned `expect` values. Never populate
  observations by copying expectations.

Supported aggregates: mean, min, max, last, sum, p50, p95 and p99. Percentiles use
nearest rank. A metric needs an absolute min/max budget; optional
`max_regression_pct`, `better: "lower" | "higher"` and `baseline_required: true`
add a relative budget with a positive baseline. Baseline absence is not zero.
Sample minimums are pinned by the project; sufficient statistical precision is
still a review responsibility. Evidence is bounded to 20,000 raw samples total,
10,000 per series, 30 metrics and 50 scenarios. Representative downsampling or
per-run aggregates must be disclosed; do not relabel them full-population tails.

Raw samples, computed measurements, budgets, observed/expected scenario values,
workload and limitations are retained in the trusted execution receipt. Missing,
malformed or insufficient evidence fails; nonzero exits cannot produce a pass.
A fresh receipt proves execution of the pinned producer, not truthfulness of
arbitrary instrumentation. Keep the probe implementation and its dependencies
under the existing protected verification-source policy.

## Reporting and cost

Show baseline, candidate, delta, unit, budget, result and evidence. Keep the
critical failure and scope limit near the opening. State the specific workload
and window for a leak conclusion; never promise absence of all leaks.
Run relevant bounded checks at handoff. Add longer soak/chaos tests to release
when justified, keeping a meaningful handoff check for the same required profile.
Do not repeat expensive tests for prose-only edits or use fixture results as
production evidence. Aggregate metrics without moving secrets or customer data
into reports. The host must still protect the trusted runner and control store.
