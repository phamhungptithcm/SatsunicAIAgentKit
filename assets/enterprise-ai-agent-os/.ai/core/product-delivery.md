# Product Delivery Contract

Ordinary engineering uses the active host and task workflow. Product Genesis is
opt-in for explicit discovery; a request to build an app does not activate it.
Use the smallest existing authoritative document set; templates are aids, not
proof, and must not create duplicate specifications or unnecessary questionnaires.

Bind acceptance to the actual goal, requirements revision and candidate. For
production product, discovery, release or demo work, load
`.ai/guides/product-delivery-detail.md` and `.ai/docs/production-harness.md`
before the relevant transition; contract v2 and AAK-PRODUCTION-1 apply.

Maintain one delivery index: business rules → specification/AC → design decision
→ task/code → executed evidence → release → demo claim. Each record identifies
revision, scope, owner, source and candidate. Unknown launch-critical decisions
block dependent work. Never invent authority, owners, environment or results.
A trivial fix may reference an existing design pattern with a concrete rationale.

APPROVED means a decision was accepted; IMPLEMENTED means behavior exists;
VERIFIED requires executed acceptance evidence. Rule/spec/design changes stale
related approval and verification even when the code hash stays unchanged.
Reconcile docs with behavior in the same change and rerun affected checks.

Review success and failure paths, permissions, retries/idempotency, data and
operational recovery as applicable. Required independent review must pass on the
current candidate. Missing live credentials or evidence cannot be replaced by
fixtures. Declare meaningful measurable targets from approved product needs;
NOT_APPLICABLE needs a specific rationale, not an automatic skip.

Demo readiness, release readiness and live verification are different stages.
Release needs explicit authority, frozen artifact, target-environment checks,
rollout/rollback and required review. Publishing alone is not live verification:
read back the released artifact, run target sanity checks and observe the agreed
operational window. Never promote local tests, placeholders or a synthetic demo
to proof of production readiness.
