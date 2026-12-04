# Clear writing throughout the task

Plans, progress updates, explanations, reports, final responses, and written
handoffs now use the same short writing review. English is the default; a user's
explicit language request takes precedence. The review helps readers understand
what is proposed or delivered, why it matters, and what the evidence supports.

## How it fits the workflow

The active agent applies `humanize-writing` in agent-output mode before delivery.
It checks the main point, paragraph flow, terminology, tone, evidence, and format,
then revises the draft. Short replies stay short. Longer reports move from an
overview to supporting detail, with useful headings and evidence links.

The coding skill remains selected. The context compiler includes the writing
skill entry and its compact output rubric as mandatory context, once each. It
blocks a context pack if either file is missing, unsafe, or excluded by the
budget. The social-writing dictionary and voice guide remain optional. No extra
agent, model call, approval request, or writing score is introduced.

Host entry instructions cover messages before a task context pack exists,
including intake and help. Canonical resources are mirrored into the host skill
directories by the existing build and installation process. Locally customized
files remain subject to the installer's preservation rules.

## Scenario review

| Scenario | Required result | Failure to catch |
| --- | --- | --- |
| Plan | Explain the goal, proposed steps, and observable checks | Future work described as completed |
| Progress update | State what changed, why it matters, and the next step | A disconnected list of commands |
| Final report | Lead with the result and link supporting evidence | A confident conclusion unsupported by checks |
| Pending review | Surface the pending review near the opening | “Done” when required review is missing |
| Failed installation | Name the failing step and actionable recovery | “Something went wrong” or unnecessary reinstall |
| Technical explanation | Explain necessary terms while preserving exact identifiers | Jargon chains or altered commands |
| Long report | Organize the overview, reasoning, evidence, and next actions | Repeated headings with no useful content |
| Brief answer | Answer directly in a sentence when sufficient | A full report template for a simple fact |
| Cost or speed claim | State measured scope; keep missing cost unknown | Invented savings or generalized fixture results |
| Mixed-language input | Respond in English unless another language is requested | Automatically switching language based on input |
| Requested prose rewrite | Preserve voice, facts, attribution, and uncertainty | A polished rewrite that changes the promise |
| Missing review resource | Block the compiled pack with the missing path | Silently dropping the review to fit a budget |

These are editorial acceptance cases, not recorded model benchmark passes.
Automated regression tests cover context delivery, installation, and failure
handling. Naturalness and coherence still require the agent to assess the text.
A keyword scan cannot establish either quality.

## Worked examples

The following are illustrative drafts with stated facts, not claims about this
repository or customer results.

### Plan

Known facts: sign-in sometimes fails; the cause has not been identified.

Weak draft: “We will leverage a comprehensive approach to seamlessly optimize the
authentication experience and ensure robust outcomes.”

Reviewed draft: “I'll trace the failed sign-in request to find where it breaks.
Once the cause is clear, I'll fix it and test both successful sign-in and the
failure path. The cause is still unconfirmed.”

The revision connects investigation, change, and validation without pretending
the diagnosis is complete.

### Final report with a blocker

Known facts: the retry fix is implemented; 12 local tests passed; required
independent review is pending; there has been no production deployment.

Weak draft: “The solution is fully validated and production-ready. All checks
passed, delivering a seamless and reliable experience.”

Reviewed draft: “The retry fix is implemented and all 12 local tests passed.
Required independent review is still pending, so the task is not complete.
The change has not been deployed to production.”

The revision keeps the useful result visible without overstating completion.

### Progress update

Known facts: a permission error prevented the configuration file from being
written; the recovery step is to check directory permissions.

Weak draft: “Configuration. Permission issue encountered. Recovery workflow.
Further investigation is being conducted to facilitate successful execution.”

Reviewed draft: “Setup stopped because it could not write the configuration
file. I'll check the directory permissions to identify the required fix.”

The revision explains the connection between the failure and the next action.

## Executed validation

All **476 tests passed**, with no failures or skips. Lint, syntax checks,
evaluations, adapter conformance, evidence checks, supply-chain checks, and the
build passed. The packed-install check initially hit sandbox DNS restrictions;
it passed when rerun with network access. Skill validation, generated-copy checks,
and the harness inventory also passed.

The review entry and rubric add 1,014 estimated context units to the 5,830-unit
mandatory core. This is a character-based estimate, not billed tokens or a claim
about runtime cost.

## Verification boundary

This is a required agent editing step, not a signed implementation review or a
runtime classifier of prose. Context tests prove that the instructions are
available and mandatory in compiled packs; they do not prove that every host or
model follows them. Required code checks and independent review remain unchanged.

See the [validation record](assets/benchmarks/writing-review-validation-2026-12-04.json)
for executed checks. This candidate has
not been published; the public 2.1.0 package is not updated by these local edits.

See [output formats and review coverage](output-formats.md) for message profiles, required facts, optional detail, and enforcement limits.
