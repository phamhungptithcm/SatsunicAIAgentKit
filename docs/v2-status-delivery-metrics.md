# Runtime status, delivery and measurement contract

The 2.0 operator view is a projection of existing Git-common SQLite events, task files and the canonical verifier. It does not create a dashboard database or require a web service. `buildTaskStatus`, `formatTaskStatus` and `watchTaskStatus` provide the same projection for machine JSON, concise terminal progress, and the existing generated local operator HTML. The persisted workflow routing decision is exposed without rerunning onboarding.

## Status and resumption

`verification.started`, `verification.check`, `verification.finished`, `verification.run`, `runner.*`, recovery and authenticated completion events are facts emitted at actual execution boundaries. The selected check IDs determine completed/remaining counts; elapsed time never determines a percentage. Failed/skipped/stale finished checks are attempts completed, not passes. Receipt links point to the existing bounded redacted execution records; stdout/stderr bodies are not exported in the operator view.

Status distinguishes queued, active, waiting for independent review/decision/RCA, failed, blocked, cancelled, interrupted, stale and complete. A missing live runner/check owner marks interrupted execution; lack of activity beyond the configurable threshold marks a potentially stale live process. Stale is a warning, not permission to kill an owner. A successful check with an unauthenticated reviewer remains waiting. A completion receipt applies only while the canonical current candidate and policy still match. The watch API emits changes and supports AbortSignal; it never invokes an agent or runs verification merely to display status.

Resume remains `runtime task run`; the existing runner owns pending validation, retry history, limits and RCA. Status does not reset them. Unknown role/skill remains null rather than inventing a specialist assignment.

## Coherent delivery units

`planDeliveryUnits` stores bounded units in `delivery.unit` events in the existing store. A unit specifies stable ID, linked issue, purpose, scope, expected file/directory boundaries, contracts, dependencies, acceptance, verification plan, risk and recovery. Review-size budgets produce signals and permit documented exceptions. They are not an automatic line-count slicing algorithm.

`provisionDeliveryUnit` reuses the existing team workspace plan/path validation and the SQLite write transaction for ownership. It creates a separate branch/worktree from the declared full base commit. It never copies unrelated dirty changes, stages the parent workspace, or commits. Independent overlapping scopes are rejected. One-parent stacks are supported; multi-parent work uses a sequential integration unit instead of implicit octopus delivery. A dependent unit starts only from a clean canonically verified parent. Each worktree has an acceptance-bound child task (`verification_task_id`). The operator must implement and verify there; the API does not infer how to split an already dirty patch.

A changed declared base, parent head, task requirement, dirty unit, wrong branch, or committed out-of-scope file blocks delivery. `verifyDeliveryIntegration` requires a clean worktree of the same repository containing every declared unit head and current verification for both units and the integrated candidate. It records `delivery.integration`. Per-unit tests alone never become combined validation. Later drift invalidates that record.

## Remote authority and idempotency

`authorizeDelivery` is an **operator command**, not a permission request inferred from code or a generated plan. Explicit confirmation scopes authority to the repository, task, known unit IDs, push/draft-PR operations and bounded expiry. This stores `delivery.authorization` in the existing host-controlled store; no credentials are stored. The host must protect the trusted installation/control store and must require its normal permission checks before invoking this operator command on an agent's behalf. A process with arbitrary same-user access to those trusted surfaces is outside the isolation guarantee.

`deliverUnit` has an actual `git push` / `gh pr create --draft` provider and an injected provider interface for offline tests. It checks origin fetch and push URLs against the authorized GitHub repository, uses argument arrays, never forces a push, and never merges, publishes or deploys. PR descriptions are passed in a temporary body file. Existing GitHub authentication is used; the kit does not install credentials or widen account authority.

The stable marker `aak-unit:TASK/UNIT` plus head branch identifies a PR. Every retry reconciles the provider first. A timeout after draft creation is not failure evidence that permits a duplicate. An unconfirmed earlier creation stays actionable `REMOTE_UNCERTAIN` until provider reconciliation confirms it. A SQLite-backed lease prevents concurrent writers; a dead process may be reclaimed, with reconciliation still mandatory. Push confirmation requires the provider's remote head. A PR URL is reported only after provider confirmation matches repository, stable marker, head and base. CI pending, PR open, draft checks ready, merge-ready and merged observations are distinct. A draft remains PR_OPEN even if checks are green; only a provider-observed non-draft with current local verification and passing current-head CI becomes MERGE_READY. That status grants no merge authority.

Without authority, delivery returns local branch/candidate/PR metadata and the exact pending authorization. It invokes no remote provider. Local implementation and required verification can continue.

## Metrics and honest unknowns

`summarizeRuntimeMetrics` extends the existing outcome and usage modules. Its cohort is every task created in the inclusive specified window, including queued, failed, blocked, interrupted and cancelled work. Definitions provide numerator, denominator and exclusions. Current evidence is checked against the current worktree; the command does not claim to reconstruct old worktree contents for a historical timestamp.

Observed setup metadata supplies the setup command count and first-verified-task latency when available. Closed actual agent intervals, pipeline/check events and waiting intervals provide separate durations; interrupted/open intervals remain unknown. The first-pass metric requires a finished pipeline with required checks. Recovery/runner events provide repair/RCA/cancellation rates. Default host instruction bytes are measured from local files. Pipeline overhead is measured only when every selected check interval has a matching finish.

Existing manually entered outcomes are labeled `MANUAL_ANNOTATION`. Provider usage retains its existing source labels and estimated price accounting. Missing tokens, actual billing, post-merge acceptance, false-positive adjudication, or follow-up observation is null/unavailable, never zero. Estimates are separate from actual billing. Unnecessary interruptions require independent annotation that the original task was sufficiently specified; a clarification event alone cannot establish that it was unnecessary. Rework and rollback definitions use a 30-day post-merge observation window and exclude incomplete windows rather than silently asserting success. Telemetry stays local; export requires an explicit caller action.

## Evaluation protocol and evidence limits

The deterministic tests exercise real local Git branches/worktrees, actual verification subprocesses, canonical status, preserved dirty work, state reuse, combined validation and injected provider timeouts. Injected providers are labeled offline test fixtures; they do not prove live GitHub behavior or model quality.

A model-quality comparison must use the same repository snapshot, model configuration, task prompts and budgets for the post-Prompt-1 baseline and 2.0. The representative cohort is: existing-code bug, small feature, behavior-preserving refactor, UI change, database change, performance investigation, and multi-unit delivery. Use at least three repetitions per scenario per version, maximum nine implementation turns and four hours per task; set an explicit aggregate cost budget before invoking providers. Retain failures, cancellations, unnecessary interruption annotations and 30-day follow-up separately. Report sample counts, variance, missing usage and uncertainty. No model-dependent trials or remote publication were performed by this implementation; the report therefore sets `model_trials: 0` and `claims_allowed: false`.
