---
name: humanize-writing
description: Review agent plans, updates, reports, explanations, and final responses before delivery for clear, natural, evidence-backed English. Also edit supplied prose to preserve meaning and match the requested voice. Apply as a supporting output review without replacing the task's engineering skill.
---

# Humanize Writing

Choose the relevant mode; do not load both by default.

## Agent outputs (required)

Before sending user-facing prose or handing over a written artifact, apply
[Agent output review](references/agent-output-review.md). This includes plans,
progress updates, explanations, reports, and final responses, even when the main
task is coding. Keep the selected engineering skill and all verification gates.
Choose the message profile from `.ai/core/output-contract.md`; use
[Report formats](references/report-formats.md) for the selected format. Load its
delivery section for every post-change bug-fix or implementation report; keep the
separate labels and bullets.
Use the current agent for this brief editing pass; no separate agent is needed.

## Requested prose rewrite

When editing supplied prose or matching a voice for a post, email, or document,
load [Requested prose rewrite](references/rewrite-prose.md). Use its dictionary
and voice references only for that mode. Review the delivered text with the
agent output rubric as well. Preserve technical and contractual meaning; do not
rewrite code, commands, identifiers, quoted evidence, or structured data for style.
