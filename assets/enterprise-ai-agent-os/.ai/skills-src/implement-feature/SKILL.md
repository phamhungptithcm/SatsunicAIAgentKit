---
name: implement-feature
description: Implement an approved feature using the smallest safe change while preserving system integrity, architectural consistency, and production readiness. Applies to existing systems and new capabilities after design and impact approval.
---

# Implement Feature

Translate the authorized outcome into observable acceptance and identify the
existing code patterns, affected contracts and regression surface. Use available
indexes or bounded native evidence; missing optional tools alone do not block work.
Review-only or explain-first requests do not authorize implementation.

Keep the plan proportional: a bounded change needs a concise scope/check note;
architecture, public API, authorization, schema or production changes need the
relevant design and recovery decisions. For those cases load
[the detailed implementation guide](references/implementation.md).

Implement incrementally with one writer. Use relevant specialist skills on demand.
Delegate only when explicitly authorized and the independent work repays its
coordination cost. Tool availability alone does not activate Agent Department.
Preserve user conventions, WIP and existing contracts; reuse current scoped approval.

Check success, failure, empty/loading, permission and recovery behavior where
applicable. Changed user-facing text requires the Product Language Gate. Keep
canonical docs aligned with actual behavior. Identify protected test/script changes
before coding and prepare any required signed policy migration with the operator.

Run focused checks during edits, then every pinned required check and current
independent review. Resolve authorized findings and recheck affected evidence.
Hand off the result and evidence in chat; missing prerequisites remain explicit.

For resource-sensitive changes, load `.ai/guides/resource-checks.md`. Configure
project measurements and assertions before checking completion; missing resource
contracts are work to resolve, never a reason to claim the change verified.

For production code or configuration changes, follow
`.ai/guides/reuse-configuration.md`: inspect existing functions and callers,
record reuse decisions, test changed settings at their actual consumers, and
include that evidence in authenticated independent review before completion.
