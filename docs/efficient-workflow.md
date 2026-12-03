# Work with AI Agent Kit inside your coding agent

Use the conversation you already have in Codex, Claude Code, or another supported
agent host. Describe the result you want in your own language. The kit supplies
repository guidance, continuity and verification behind that conversation.
You do not need kit commands, task IDs, skill names or a separate dashboard.

## Start in the same conversation

After the kit has been installed for your chosen host, open the repository in
that host. Start or reload the session when the host requires it to load project
instructions. You can say:

> Check that AI Agent Kit is ready in this project, then help me fix this issue.

The agent inspects readiness and uses its available tools for authorized setup.
If it needs a host trust setting, a policy decision or access it does not have,
it explains that exact missing action. It should not hand you a terminal
checklist when it can perform the authorized work itself.

One-time installation and policy setup remain real prerequisites. Agent
instructions cannot grant host trust, supply a model subscription, or create
review authority. The [operator reference](installation-reference.md) contains
setup details for whoever performs that work.

## Talk normally

| Your request | Expected agent behavior |
| --- | --- |
| “Fix this failing test.” | Inspect the failure and relevant source, make the scoped fix, verify |
| “Add CSV export using this app's existing patterns.” | Resolve behavior, reuse architecture and UI conventions, implement and check states |
| “Review this change. Don't edit anything.” | Stay read-only, report findings with evidence |
| “Only change the billing module.” | Apply the correction to scope and revalidate affected evidence |
| “Continue where we left off.” | Recover the task associated with this conversation/workspace, inspect drift, continue |
| “Where are we now?” | Give a brief status and continue already-authorized work |
| “What can you help me with here?” | Explain relevant capabilities with a few examples, without starting a coding task |
| “Explore this product idea before building.” | Enter product discovery explicitly |

These are examples, not magic phrases. Vietnamese or another language is fine.
A useful request includes desired behavior, constraints and a reproduction when
available. You do not need to prepare a formal specification for a small fix.

For example:

> Sửa API tài khoản: tài khoản không tồn tại phải trả 404 thay vì 500.
> Giữ nguyên hành vi tài khoản có thật và trường hợp không có quyền truy cập.

The agent derives observable acceptance from this request and current contracts.
It asks only when missing information materially changes the outcome, target,
data, security or authority. Answered questions and valid approvals are reused.

## How much process a task needs

| Task | Appropriate effort | Quality boundary |
| --- | --- | --- |
| Small fix / docs change | Brief outcome, relevant source, one scoped change | Relevant checks and every policy-required check/review |
| Feature / refactor | Short impact plan, acceptance, incremental slices | Behavior, compatibility and affected failure paths |
| Auth / payment / data / public API | Risk and authority assessment, recovery decisions | Negative cases and applicable independent review/environment proof |
| Investigation / review | Read-only evidence gathering | Findings and uncertainty; no silent implementation |
| Discovery | Explicit exploration and product decisions | Discovery output is not completed software |

A small diff can be high risk. These are working practices, not exemptions from
required verification. One active writer is the default. Specialist skills do
not require a separate agent for every role. Parallel agents need authorization,
independent deliverables and enough benefit to justify coordination and cost.

## Stay in the chosen host

The agent in this conversation does the work. It should not start another Codex,
Claude or managed worker merely because the kit offers an execution command.
That can duplicate context, spend and control loops. Supervised worker mode is
an explicit operator/host choice, not a prerequisite for everyday chat.

The agent retrieves relevant source, callers and tests first, then loads skills
and extra context only to answer concrete questions. Context estimates are not
provider token counts or billing limits. Missing mandatory context cannot be
silently removed to fit a smaller budget.

Instructions being installed is different from instructions being loaded,
hooks being active, the session being bound to a task, and verification passing.
Codex and Claude SessionStart hooks register the conversation in the Git control
store. The internal work router binds a task using Codex's thread environment or
Claude's session environment. Stop resolves the host event's session ID rather
than relying on a child shell export. Keep the trusted runtime package installed.
An unknown session or conflicting task ID stops verified completion.

Help without engineering changes does not create a task or run checks. A second
chat can read the same repository, while a second writer needs an isolated
worktree or an interruption of the first writer. Resuming retains task history.
When checks fail, Stop can request one repair continuation. Missing review,
credentials, or unchanged repeated failures end the turn with blocked status
instead of starting an unlimited model loop. Ending a turn does not certify the
engineering task as complete.

## Verification and interruptions

The agent runs focused checks while editing and every required policy check
before a verified handoff. A missing independent reviewer is not permission for
the writer to sign its own review. Local checks, CI, live-provider behavior and
production readiness remain distinct.

| What happened | What the agent should do next |
| --- | --- |
| Reproducible behavior failure | Use diagnostics for a different bounded fix |
| Missing tool/authentication/permission | Resolve the prerequisite instead of spending more coding turns |
| Checks pass; review or CI is pending | Preserve the patch and obtain the required evidence |
| Repeated failed fixes or exhausted budget | Preserve attempts; use RCA and the required operator decision |
| Conversation interrupted | Keep task association, scope, authorization, evidence and next action |
| Resume after code/requirements changed | Refresh invalid evidence; do not restart onboarding |
| Several tasks could be meant by “continue” | Ask which task; never guess another conversation's latest task |

The agent keeps technical task IDs internally. It must not create a new task to
escape recovery limits. A stop request stops work and preserves your edits.

## What you should see

Progress updates explain useful findings and the next step, without narrating
every tool call. The final reply leads with the result, checks actually executed
and any remaining limitation. Detailed evidence can be linked instead of
printing a long template after every edit.

For example: “Đã sửa lỗi trả 500 thành 404. Regression và checks bắt buộc đã qua.
Đang chờ review độc lập nên chưa xác nhận hoàn tất.” This is an illustrative
message, not a claim that those checks ran in your project.

Cost control combines small scope, selective context, bounded repair and
avoiding duplicate workers. The kit's turn/time limits do not guarantee a dollar
ceiling. Hard spend limits need support from the chosen host/provider. Missing
usage data stays unavailable, never zero. The kit does not switch your chosen
model automatically or promise universal savings.

## Measure accepted outcomes

Track all attempts, including failed, cancelled, blocked and unavailable runs.
Report accepted/attempted counts alongside cost per accepted change. If no
change is accepted, that ratio is undefined; do not show zero. Separate:

- End-to-end elapsed time, setup time, worker time, CI wait and review time.
- Human active time and rework; concurrent elapsed times cannot be summed as
  human effort.
- Input/output tokens, cached-input subset, provider/model/version and pricing
  date. Do not add cached input a second time to total input tokens.
- Actual billable cost versus API-equivalent estimate versus unavailable cost.
- Regression escapes, out-of-scope changes and reviewer acceptance.

For an improvement trial, fix task definitions, candidate hashes, model/host,
budgets and acceptance graders before seeing results. Compare a bare-host arm,
the current kit and the changed kit on representative tasks; counterbalance
order and report repeated observations, failures and missing measurements.
Use an independent grader and include review/rework. Choose an evaluation
sample size and acceptable quality floor before the experiment; a small pilot
only guides the next experiment. Do not spend on live trials without an
authorized model/provider budget.

The [recorded live pilot](live-model-benchmark.md) does **not** establish a
general speed or cost advantage. The revised help and guidance also need live
consumer validation before any savings claim.

## Why these practices

Context should be curated and retrieved as needed rather than accumulated
indiscriminately ([Anthropic, context engineering](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents)).
Durable progress records and incremental work support continuation across
sessions ([long-running harnesses](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents)).
Task-appropriate evaluators and structured handoffs matter; sophisticated
orchestration also brings overhead ([harness design, March 2026](https://www.anthropic.com/research/harness-design-long-running-apps)).
Multiple trials and grading the actual outcome make evaluation more credible
([agent evals](https://www.anthropic.com/research/demystifying-evals-for-ai-agents)).

Research-agent multi-agent gains do not establish coding-task savings
([Anthropic's research system](https://www.anthropic.com/research/multi-agent-research-system)).
METR's early-2025 slowdown result was setting-specific; its February 2026 update
describes selection and time-measurement problems that prevent a reliable
current speedup estimate ([METR update](https://metr.org/blog/2026-02-24-uplift-update/)).
Treat these as design evidence, not a universal performance ranking. Sources
were checked on 2026-12-02.
