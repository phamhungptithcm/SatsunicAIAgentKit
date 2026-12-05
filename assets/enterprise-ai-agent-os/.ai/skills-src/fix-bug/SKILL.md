---
name: fix-bug
description: Perform evidence-driven root cause analysis and implement the smallest safe fix for defects, regressions, runtime failures, failed tests, or unexpected behavior. Focus on eliminating the first incorrect state rather than masking symptoms.
---

# Fix Bug

Reproduce the defect and locate the **first incorrect state**. Trace only the
relevant path, callers and contracts; separate observed behavior from hypotheses.
Use available indexes or bounded native source/test evidence in DEGRADED mode.
A request to review/explain a bug is read-only until the user authorizes a fix.

Implement the smallest authorized correction. Add a regression that fails for
the original behavior and passes for the fix when meaningful. Check adjacent
failure/recovery paths and preserve unrelated work. Inspect protected verification
inputs before adding tests; prepare required migration evidence early.

Use one writer. Delegate only when explicitly authorized and independent work
justifies coordination cost. Do not activate Agent Department merely because it
is installed. Reuse scoped approval; ask only about material changes beyond it.

For a small fix, use a short impact/check note. For unclear distributed failures,
security/data changes, or repeated failed approaches, load
[the detailed investigation guide](references/investigation.md). Preserve failed
attempts and the existing task; after three substantive failures follow RCA.

Run focused checks, then all pinned required checks and independent review.
Freshness is tied to code, requirements and policy. Report the fix, actual checks
and any remaining blocker in the user's conversation.

For resource-sensitive changes, load `.ai/guides/resource-checks.md`. Configure
project measurements and assertions before checking completion; missing resource
contracts are work to resolve, never a reason to claim the change verified.

For production code or configuration changes, follow
`.ai/guides/reuse-configuration.md`: inspect existing functions and callers,
record reuse decisions, test changed settings at their actual consumers, and
include that evidence in authenticated independent review before completion.
