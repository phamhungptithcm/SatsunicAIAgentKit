# Efficiency and quality: what is measured

The README shows the workflow first, then the completion-event line chart.
The workflow explains capability; the chart measures one specific source of
avoidable work. Neither is a claim that the kit is universally faster or cheaper.

## Repeated completion events

![Measured completion checks](assets/benchmarks/chat-efficiency-v210.png)

The [recorded data](assets/benchmarks/chat-efficiency-2.1.0.json) comes from
[`chat-efficiency.mjs`](../scripts/benchmarks/chat-efficiency.mjs). Each arm uses
a fresh disposable Git repository, one real passing regression command, and the
same current verification engine. Both Codex and Claude session identities are
exercised through runtime functions; this is separate from native-host dispatch.

| Completion event | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Candidate | Initial | Same | Same | Changed | Same | Same |
| Direct verifier: cumulative check runs | 1 | 2 | 3 | 4 | 5 | 6 |
| Session-aware Stop: cumulative check runs | 1 | 1 | 1 | 2 | 2 | 2 |

The session-aware path avoids four repeated check executions while still running
fresh checks after the source change. The direct arm calls the current verifier
on every event; it is **not** a measurement of v2.0 or another agent product.
Review is disabled only in these disposable fixtures to isolate check reuse.
No model is called; no elapsed-time, token, billing or productivity benefit is
inferred from the counts. There are two adapter fixtures per arm, not a population
study. Source hashes and the environment are retained in the data file.

Reproduce with Node and the repository dependencies installed:

```sh
node scripts/benchmarks/chat-efficiency.mjs > docs/assets/benchmarks/chat-efficiency-2.1.0.json
python scripts/docs/render-v210.py
```

Rendering uses optional Matplotlib 3.11.2, separate from runtime dependencies.
The renderer checks that both adapters have identical counts before drawing one
shared series. PNG and accessible SVG are exported from the same figure.

## The rest of the evidence

| Question | Evidence | What it establishes |
| --- | --- | --- |
| Does chat state stay isolated and resumable? | [23 scenario tests](chat-runtime-scenarios.md) | Session ownership, interruption, freshness and bounded recovery behavior |
| Do installed hosts invoke the bridge? | [8 native scenarios](chat-runtime-scenarios.md#native-host-protocol-qualification) | Codex CLI 0.155.0 and Claude Code 2.1.81 hook dispatch with scripted providers |
| Do reference checks catch known bugs? | [Seeded regression workloads](benchmarks.md#seeded-regression-detection) | Detection of the explicitly seeded defects, not exhaustive code quality |
| How much work does routing add? | [Routing measurements](benchmarks.md#routing-latency) | Local routing latency, not model time |
| Does a real model solve tasks with the kit? | [Eight real-model trials](live-model-benchmark.md) | Both historical kit variants passed 4/4 task evaluations; the 2.0 candidate used more time and tokens |

The historical pilot is not a v2.1 measurement. A general cost or speed comparison
would need repeated matched real-model trials, failure/rework accounting, the
same acceptance criteria and measured provider usage. USD cost is unavailable in
the existing pilot; it must not be rendered as zero.

The [monthly-download badge](https://shields.io/badges/npm-downloads) uses npm's
rolling-month count. Downloads indicate package activity, not unique users,
successful outcomes or product quality.

## Outcome comparison for the hardening work

The repeatable protocol compares `bare-host`, `v2.1.0` and `candidate` on the same
tasks, host/model versions, permission setup and budgets. Rotate arm order and
repeat each task; predeclare acceptance and use a different grader identity.
Record setup, work, review and rework time separately; include rejected and blocked
attempts and human interventions. Keep provider usage/billing unavailable when
not observed. Never convert the scripted native-host usage fields into money.

`scripts/benchmarks/outcomes.mjs` aggregates recorded trials, includes all attempts
in the denominator, and reports cost per accepted result only when all contributing
costs are known. It makes no model calls. The identity/evidence fields are required
traceability, not cryptographic proof of independent grading. This hardening run
provides local context/check-count and host-protocol evidence; it does not claim a
new measured model-cost advantage.
