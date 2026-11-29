<p align="center">
  <img src="https://raw.githubusercontent.com/phamhungptithcm/SatsunicAIAgentKit/refs/heads/hunpeolabs/kit-2-0/docs/assets/readme/hero.png" alt="AI Agent Kit — From a coding request to a verified change." width="960">
</p>

<p align="center">
  A workflow, memory, and verification layer for your coding agent.
</p>

<p align="center">
  <a href="https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/v2-release-checklist.md"><img src="https://img.shields.io/badge/2.0-preview-1d4ed8?style=flat-square" alt="Version 2.0 preview"></a>
  <a href="https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/package.json"><img src="https://img.shields.io/badge/Node.js-20%2B-334155?style=flat-square" alt="Requires Node.js 20 or newer"></a>
  <a href="https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/LICENSE"><img src="https://img.shields.io/badge/license-MIT-334155?style=flat-square" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#get-started">Get started</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#measured-results">Measured results</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="https://www.npmjs.com/package/@hunpeolabs/ai-agent-kit">npm</a>
</p>

---

AI Agent Kit gives your coding agent a repeatable way to take a task from request
to verified handoff. It finds the relevant code, remembers decisions across
sessions, and runs your project's checks before accepting a change as complete.
You keep your editor, agent, model, and test tools.

- **Repository-aware.** Fix bugs, extend features, or add modules within the existing architecture.
- **Verified handoffs.** Required checks and review are tied to the code being delivered.
- **Resumable tasks.** Keep scope, decisions, and unfinished work across sessions.

> **Release status:** this README describes the **2.0 preview**, which is not yet
> published to npm. Use the source installation below to try it. The published npm
> version may have a different workflow. [Track release readiness →](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/v2-release-checklist.md)

## Get started

Run one command from your Git repository (`git init` first for a new project).
Choose your agent:

**Codex**

```sh
npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --agents codex
```

**Claude Code**

```sh
npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --agents claude
```

You'll need Node.js 20+, npm, Git, and your chosen agent installed and configured.
The kit uses your existing model access; it does not include a subscription.
Use `--target /path/to/repository` to select a different project directory.

These commands use the **published npm version**. The `work` and supervised
verification workflow described below belong to the **2.0 preview**.

## Try the 2.0 preview

<details>
<summary><strong>Build and install from source</strong></summary>

Building the preview requires Python 3. Native dependencies may also need your
platform's C/C++ build tools. The examples use Bash, Zsh, or Git Bash on Windows.

### 1. Build the preview

Clone the 2.0 branch and create a local package:

```sh
git clone --branch hunpeolabs/kit-2-0 --single-branch \
  https://github.com/phamhungptithcm/SatsunicAIAgentKit.git
cd SatsunicAIAgentKit
npm ci
npm pack
```

This creates `hunpeolabs-ai-agent-kit-2.0.0.tgz` in the kit directory.

### 2. Add it to your project

Open the repository you want your agent to work on. Replace the example paths
with your project and the archive you just built:

```sh
cd /path/to/your-project
npm install --save-dev /path/to/SatsunicAIAgentKit/hunpeolabs-ai-agent-kit-2.0.0.tgz
npx --no-install ai-agent-kit doctor --format json
```

Installation sets up repository-local agent configuration and reports readiness.
It preserves application source and waits for you to start a task. If your package
manager skips install scripts, run `npx --no-install ai-agent-kit bootstrap`.

</details>

### Connect your checks

```sh
npx --no-install ai-agent-kit runtime policy install --id SETUP --detect
```

The kit detects supported npm and Maven checks and preserves an existing policy.
Review the selected commands: a script named `test` must actually test something.
If checks are missing, [configure verification](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/verification.md) before running a task.

### Give your agent a task

```sh
npx --no-install ai-agent-kit work --id ACCOUNT-1 \
  --goal "Fix the missing-account response" \
  --acceptance "Missing accounts return 404; existing accounts behave as before"
```

This creates a saved task and a handoff for your current agent. It does not launch
a model by itself. Once you have [configured a worker](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/verification.md#policy-and-evidence),
start the supervised run:

```sh
npx --no-install ai-agent-kit work --id ACCOUNT-1 --run
```

The foreground supervisor runs the worker, executes the required checks, and
reports the result or next blocker. It uses your existing host and model setup;
a model subscription is not included. The default policy also requires
independent review, which a trusted local reviewer can provide.

**Follow progress** from another terminal, or **resume** after an interruption:

```sh
npx --no-install ai-agent-kit status --id ACCOUNT-1 --watch
npx --no-install ai-agent-kit work --id ACCOUNT-1 --hint "resume" --run
```

## How it works

**Skills** guide how the agent works. **Rules** describe repository constraints.
The **harness** runs the worker, executes configured checks, records evidence,
and decides whether the task can finish.

[![AI Agent Kit harness: request, repository routing, guided work, executable checks, bounded repair loop, independent review, and verified handoff. Saved task state supports resume.](https://raw.githubusercontent.com/phamhungptithcm/SatsunicAIAgentKit/refs/heads/hunpeolabs/kit-2-0/docs/assets/readme/harness-workflow.png)](https://raw.githubusercontent.com/phamhungptithcm/SatsunicAIAgentKit/refs/heads/hunpeolabs/kit-2-0/docs/assets/readme/harness-workflow.svg)

[Open the full-size diagram](https://raw.githubusercontent.com/phamhungptithcm/SatsunicAIAgentKit/refs/heads/hunpeolabs/kit-2-0/docs/assets/readme/harness-workflow.svg) ·
[Walk through the decisions and source code](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/harness-overview.md)

A clear request proceeds directly. Material target ambiguity is clarified once
and saved. After the worker exits, the supervisor runs real checks against the
current code. Deterministic failures feed a bounded repair loop; three changed
fixes that leave the same issue unresolved require root-cause analysis before
resume. Missing tools, permissions, or review remain blockers.

The pipeline is executable: [verification policy](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/.ai/verification.json) →
[managed runner](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/src/managed-runner.mjs) →
[CI workflow](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/.github/workflows/verification.yml). Supported Stop hooks and
task-completion commands consult the same verification engine.

Enforcement depends on the host activating its hooks and protecting the verifier
and control store from the writing agent. Unmanaged chats and arbitrary shell
commands remain outside that boundary. Passing checks also does not grant
permission to commit, push, or release. [Read the enforcement model →](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/verification.md)

## Fits the way you work

**Existing projects.** Bug fixes, features, refactors, investigations, and reviews
start with the relevant code. A new monorepo module keeps the surrounding contracts.
A clear task requires no repository-type questionnaire.

**New projects.** A defined request can proceed from an empty target or starter
scaffold. Product discovery is available explicitly with
`ai-agent-kit discover "Your product idea"`.

**Different targets.** Add `--target /path/to/repository` to choose a repository.
Status shows the detected target, evidence, selected workflow, and confirmation
state. [See routing examples and corrections →](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/v2-workflows.md)

Configuration adapters are included for **Claude Code, Codex, GitHub Copilot,
Cursor, Windsurf, Gemini CLI, Amazon Q, Junie, Cline, Devin, Aider, and Continue**.
Hook support varies by host. Adapter availability is not live integration
certification; the [host matrix](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/harness-test-matrix.md) records that distinction.

## Measured results

The local snapshot below was recorded on **November 29, 2026**. Full data,
environment details, and reproduction commands are in the
[benchmark notes](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/benchmarks.md).

| Routing | Regression detection | Local verification |
| :---: | :---: | :---: |
| **7 / 7** expected workflows | **11 / 11** seeded defects caught | **19 / 19** handoff stages passed |
| Zero repository-type questions in the fixture | Node, React, Spring, and local security references | Includes build and packed-install smoke |

### Fast local routing

Seven requests, 30 samples each, against one existing-source fixture. These are
local routing timings with warm filesystem caches and **no model call**.

![Local routing p95 latency across seven engineering requests.](https://raw.githubusercontent.com/phamhungptithcm/SatsunicAIAgentKit/refs/heads/hunpeolabs/kit-2-0/docs/assets/benchmarks/routing-latency.svg)

### Checks that catch known failures

The reference harness introduces specific defects and verifies that its checks
reject them. All 11 seeded regressions were detected; this is not exhaustive
coverage or a clean dependency-advisory audit.

![Seeded regressions detected: Node 5/5, React 1/1, Spring 3/3, local security 2/2.](https://raw.githubusercontent.com/phamhungptithcm/SatsunicAIAgentKit/refs/heads/hunpeolabs/kit-2-0/docs/assets/benchmarks/regression-detection.svg)

The same recorded audit passed three upgrade paths and two additional packed-runtime
smokes on macOS. Its full 45-row matrix had **16 passed, 1 unavailable, and 28 not
run**. These dated results are not release approval. Model quality, token cost,
and productivity gains have not yet been measured.

## Need a hand?

| If you see… | Try this |
| --- | --- |
| No agent configuration after installation | Run `npx --no-install ai-agent-kit bootstrap` if install scripts were skipped. |
| No usable verification commands | Add real project checks, then follow the [verification guide](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/verification.md). |
| A task waiting for a worker or review | Configure the worker or trusted reviewer shown by status. Checks and review are separate requirements. |
| The wrong target | Pass `--target /path/to/repository`; inspect the saved route with `status --id YOUR-TASK`. |

To inspect installation changes first, run the following from the kit checkout:

```sh
node bin/ai-agent-kit.mjs bootstrap --dry-run --agents codex --target /path/to/your-project
```

## Documentation

| Guide | What it covers |
| --- | --- |
| [Developer workflow](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/v2-workflows.md) | Task routing, targets, corrections, and everyday use |
| [Verification](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/verification.md) | Checks, worker setup, signed review, and enforcement limits |
| [Status and delivery](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/v2-status-delivery-metrics.md) | Progress, delivery units, and metrics |
| [Upgrade to 2.0](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/v2-migration.md) | Migration and preservation of existing installations |
| [Advanced workflows](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/advanced-kit.md) | Product, team, and specialist workflows |
| [Harness matrix](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/harness-test-matrix.md) | Coverage, host support, and outstanding validation |
| [Release checklist](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/v2-release-checklist.md) | Requirements before publication |

## Contributing

From a checkout, run `npm ci` and `npm run check`. The suite includes real Node
workload checks, a build, and a clean packed-install smoke. For the broader audit,
run `npm run harness:matrix -- --run --references` after preparing the
[reference prerequisites](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/docs/quality-coverage.md).

See the [contribution guide](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/CONTRIBUTING.md),
[security policy](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/SECURITY.md), and [changelog](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/CHANGELOG.md).
AI Agent Kit is released under the [MIT license](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/hunpeolabs/kit-2-0/LICENSE).
