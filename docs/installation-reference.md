# Installation and operator reference

This reference is for the agent or operator performing one-time setup.
Daily work stays in the current agent conversation; users need no kit commands.

## Installation commands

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
Bootstrap binds the hooks to the exact package runtime used for installation,
including an `npx` cache installation. It does not add a dependency to your app.
Keep that runtime available. After clearing the npm cache, moving machines, or
cloning the configured repository, rerun the installation command and reload
your agent. Hook imports are local file URLs; no package download happens per turn.
Use `--target /path/to/repository` to select a different project directory.

The workflow below requires version 2.0 or newer. Use the source installation
below when the version you need is not yet available on npm.

## Install from source

<details>
<summary><strong>Build and install from source</strong></summary>

Building from source requires Python 3. Native dependencies may also need your
platform's C/C++ build tools. The examples use Bash, Zsh, or Git Bash on Windows.

### 1. Build the package

Clone the main branch and create a local package:

```sh
git clone --branch main --single-branch \
  https://github.com/phamhungptithcm/SatsunicAIAgentKit.git
cd SatsunicAIAgentKit
npm ci
npm pack
```

This creates `hunpeolabs-ai-agent-kit-2.1.0.tgz` in the kit directory.

### 2. Add it to your project

Open the repository you want your agent to work on. Replace the example paths
with your project and the archive you just built:

```sh
cd /path/to/your-project
npm install --save-dev /path/to/SatsunicAIAgentKit/hunpeolabs-ai-agent-kit-2.1.0.tgz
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
If checks are missing, [configure verification](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/main/docs/verification.md) before running a task.

### Give your agent a task

```sh
npx --no-install ai-agent-kit work --id ACCOUNT-1 \
  --goal "Fix the missing-account response" \
  --acceptance "Missing accounts return 404; existing accounts behave as before"
```

This creates a saved task and a handoff for your current agent. It does not launch
a model by itself. Once you have [configured a worker](https://github.com/phamhungptithcm/SatsunicAIAgentKit/blob/main/docs/verification.md#policy-and-evidence),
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

