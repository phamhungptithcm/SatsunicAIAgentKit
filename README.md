<p align="center">
  <img src="docs/assets/readme/hero-v210.png" alt="AI Agent Kit — Your agent. Context that stays. Work you can verify." width="960">
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@hunpeolabs/ai-agent-kit"><img src="https://img.shields.io/npm/v/@hunpeolabs/ai-agent-kit?style=flat-square&amp;color=bf4520" alt="Published npm version"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/Node.js-20%2B-4f5d75?style=flat-square" alt="Node.js 20 or newer"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-4f5d75?style=flat-square" alt="MIT license"></a>
  <a href="https://www.npmjs.com/package/@hunpeolabs/ai-agent-kit"><img src="https://img.shields.io/npm/dm/@hunpeolabs/ai-agent-kit?style=flat-square&amp;color=4f5d75&amp;label=downloads%2Fmonth" alt="npm downloads in the last month"></a>
</p>

Turn a coding request into a scoped task, a tested change, and a clear handoff—inside
**Codex, Claude Code, or your preferred coding agent**. Keep your editor, model,
and conversation. The kit adds repository guidance, task memory, and verification.

[Get started](#start-in-your-agent) · [See the workflow](#from-request-to-handoff) · [Evidence](#built-to-be-checked) · [npm](https://www.npmjs.com/package/@hunpeolabs/ai-agent-kit)

## More control over the work. Less work managing the agent.

| What you need | What the kit adds |
| --- | --- |
| **Changes that fit your codebase** | Relevant skills and repository rules guide fixes, features, and refactors within existing patterns. |
| **Continuity across sessions** | Saved scope, decisions, and unfinished work support resume without rebuilding the task from scratch. |
| **Clear plans and reports** | A writing review guides the agent to explain the result, supporting evidence, and next steps in plain English. |
| **A trustworthy “done”** | Configured checks and required review are tied to the change being handed over. |
| **Less avoidable overhead** | Load relevant guidance, reuse current verification evidence, and bound repair loops. Help-only chats do not launch project checks. |

## From request to handoff

[![AI Agent Kit inside your coding agent: understand the repository, make the change, run checks and required review, then hand over the result. Failed checks enter a bounded repair loop; missing review or setup pauses completion.](docs/assets/readme/embedded-workflow.png)](docs/assets/readme/embedded-workflow.svg)

**Skills guide. Rules constrain. The harness checks.** Your active agent does the
work; the kit connects its conversation to the correct task and verification
evidence. After coding, the configured verification pipeline checks the task
before completion. A separate coding worker is optional.

Native completion checks require active, trusted host hooks and a protected
verifier. Passing checks does not authorize a commit, push, or release.
[How verification works →](docs/verification.md)

## Less repeated work, measured

[![Six Stop events with a code change at event four: the direct verifier runs six checks; the session-aware handler runs two. Both host adapter fixtures match.](docs/assets/benchmarks/chat-efficiency-v210.png)](docs/assets/benchmarks/chat-efficiency-v210.svg)

**Four duplicate check runs avoided; changed code still reverified.** This local
fixture compares two entry paths to the same current verifier. It measures check
executions, not model time, token savings, or a previous-version speedup.
[Protocol, data and broader evidence →](docs/efficiency-evidence.md)

## Start in your agent

Run one command from your project folder. Choose your agent:

**Codex**

```sh
npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --agents codex
```

**Claude Code**

```sh
npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --agents claude
```

**For Mendix**

**Optional Mendix support:** add `--mendix` to install or refresh project-bound model tools, MCP, skills and rules. Normal installation stays unchanged. Model inspection is tested; model writes remain gated pending qualification. [Mendix setup and status →](docs/mendix.md)

Run from your Mendix Repository:

```sh
# Install — choose Codex or Claude Code
npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --agents codex --mendix
npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --agents claude --mendix

# Update an existing installation
npx --yes @hunpeolabs/ai-agent-kit@latest update --latest --apply --mendix
```

Reload your agent, then ask: “Explain this microflow and find its callers.”

Requires Node.js 20+, npm, your configured coding host, and a Git or SVN working copy. The governed runtime requires Git. The kit uses your
existing model access. Preserve existing configuration and approve host trust
when prompted. [Setup details →](docs/installation-reference.md)

Git and SVN working copies use the same install/update commands. SVN projects get native status/diff, reviewed text-conflict resolution, scoped checkpoints and recovery through the agent. Git-backed verification hooks stay inactive. [Source-control support →](docs/source-control.md)

Installation shows **7 clear steps**, checks the local hooks, and ends with **DONE**, a summary and a saved report. Missing optional indexes use native search; host trust and required review remain visible next steps.

After setup, **just describe the work**. Ask your agent to check that the kit is
active, then give it a task—no kit commands, task IDs, or skill names for daily work.

| Say this | Put the kit to work |
| --- | --- |
| “Fix this bug and check related behavior.” | Find the relevant code, repair it, and verify the change. |
| “Add CSV export using this app's patterns.” | Extend the existing project with its constraints in view. |
| “Review this change for bugs. Don't edit yet.” | Investigate and report findings within a read-only scope. |
| “Continue where we left off.” | Recover the saved task and check what still needs doing. |

**Already installed?** Tell your agent: “Update AI Agent Kit and keep my custom settings.”
It checks the latest published version, upgrades in place, and resolves safe merges.
Your agent handles any remaining conflict using saved versions of the affected files;
you do not need to delete the kit. Project dependencies also support ordinary
`npm update`; add `--foreground-scripts` to see installation progress. [How upgrades work →](docs/upgrade-journey.md)

[Everyday chat guide →](docs/efficient-workflow.md) · [New projects and advanced workflows →](docs/advanced-kit.md)

## Built to be checked

Recorded local validation of the embedded-chat runtime:

| Package tests | Chat scenario tests | Native bridge scenarios |
| :---: | :---: | :---: |
| **455 / 455** passed | **23 / 23** passed | **8 / 8** passed |

Native scenarios ran on **Codex CLI 0.155.0** and **Claude Code 2.1.81** with a
scripted local provider. They verify hook behavior, not model quality or desktop
coverage. [Scenario matrix and validation scope →](docs/chat-runtime-scenarios.md)

**Efficiency is measured, not promised.** An earlier eight-trial real-model pilot
passed all task evaluations on both kit versions; the 2.0 candidate used more
time and tokens. It does not establish a general speed or cost advantage.
[Benchmark and raw results →](docs/live-model-benchmark.md)

## Bring your agent

Configuration adapters cover **Codex · Claude Code · Cursor · GitHub Copilot ·
Windsurf · Gemini CLI · Amazon Q · Junie · Cline · Devin · Aider · Continue**.
Runtime support varies by host. [Host coverage →](docs/harness-test-matrix.md)

For version availability and integration requirements, see [rollout scope →](docs/chat-runtime-scenarios.md#review-evidence-and-rollout) · [Published releases →](https://github.com/phamhungptithcm/SatsunicAIAgentKit/releases)

---

[Setup](docs/installation-reference.md) · [Workflow](docs/v2-workflows.md) · [Verification](docs/verification.md) · [Upgrade](docs/v2-migration.md) · [Contribute](CONTRIBUTING.md) · [Security](SECURITY.md) · [MIT license](LICENSE)
