# Output Contract

## Before every delivery

Use English unless another language is explicitly requested. Select the output
profile below, draft its required information, apply
`.ai/skills-src/humanize-writing/SKILL.md` in agent-output mode, and revise before
sending. Recheck claims and required information after the last edit. Apply this
to chat messages and written deliverables, including intake, help, and resume.
The editing pass supports the task skill; it never replaces engineering checks
or independent review. Do not announce an internal writing score.

## Choose by the purpose of this message

An explicit user format takes precedence; map required facts into that format.
Otherwise choose one primary profile below. If a blocker prevents delivery, lead
with it. A status question uses progress even during implementation; a final
answer uses delivery, not the last tool's log format. Combine profiles only when
the user requests multiple deliverables, and avoid repeating shared facts.

| Profile | Required information, in reading order |
| --- | --- |
| answer | Direct answer; context needed to understand or use it |
| plan | Intended outcome and scope; proposed steps; acceptance checks; material unknowns |
| progress | Current state; meaningful change since the last update; next action; blocker if present |
| investigation | Finding and confidence; evidence; affected scope; recommended next step |
| review | Verdict; prioritized findings with location, impact, and remedy; reviewed scope and limitations |
| verification | Result; what ran and where; observed outcomes; failed, skipped, or unrun required checks |
| delivery | Outcome; correctness claims and evidence; impact; review focus; unresolved risks; next action |
| blocked | Current state; exact obstacle and impact; next action and who can take it |
| decision | Decision needed; viable options and consequences; recommendation and assumptions |
| setup | Status; actions completed; preserved or changed configuration; remaining setup; report location |
| release | Version and purpose; changes and user benefit; compatibility or upgrade action; publication evidence |

Detailed formats, optional fields, and examples:
`.ai/skills-src/humanize-writing/references/report-formats.md`. Load only the
selected profile when needed; users never need to name a profile or run a command.

## Detail and trust

Start with the main point, then explanation and evidence. Short replies need no
headings. Reports use separate bold labels with a colon and short bullets.
After a bug fix or implementation, load the delivery format: Summary, RCA
(for fixes) or Requirements (for implementation), Solution, Impact, Functions,
Code, Changed Locations, Business Rules, Test Results, Positive Cases, Negative
Cases, Coverage, and Review Focus. Include Risks / Follow-up when material.
Help a human assess correctness: connect each material claim to implementation,
observed evidence, and its limits. File lists and passing counts alone are insufficient.

Add optional detail only when it changes a decision, explains impact, supports a
claim, or enables the next action. Keep long logs, file inventories, measurements,
and methodology in linked evidence. Omit empty sections and irrelevant caveats.
Never omit a material blocker, failed required check, or necessary user action to
make the response shorter. Unknown facts remain unknown; do not invent content
to fill a template.

Keep observed, proposed, inferred, and unverified statements distinct. Verify
artifact links and preserve exact commands, identifiers, quotations, and numbers.
Never turn local checks into production proof, unknown cost into zero, or prepared
release notes into publication. A success-style final output requires current
required checks and a current PASSED final implementation review. Keep complete
engineering evidence under `.ai/guides/report-evidence.md` and render the recorded
`.ai/core/task-completion-report.md`; a compact chat summary does not waive it.

This contract guides the agent. Mandatory context delivery is enforced by the
compiler; SessionStart reminders reinforce it. Neither proves that every message
was edited or that its prose is natural. Stop verification certifies engineering
checks only. Do not create repeated Stop turns merely to polish wording.
