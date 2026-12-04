# Update without reinstalling

Tell your coding agent: **“Update AI Agent Kit and keep my custom settings.”**
The agent checks npm, acquires the latest published version, upgrades the existing
installation, and confirms the result. There is no delete-and-reinstall step.
The original Codex and Claude install commands also work on an existing project.

## What happens

1. **Check the version.** Resolve npm's `latest` tag once and pin that exact version.
   A preview does not install anything. Equal or older versions do not trigger a downgrade.
2. **Upgrade in place.** Preserve the selected hosts and npm dependency type. Merge
   independent edits, retain custom host settings and surrounding instructions,
   and restore missing kit-owned files. If npm skips lifecycle scripts, activate
   the downloaded package automatically.
3. **Confirm the result.** Check the recorded version and installation report.
   Bootstrap checks the installed hook commands and runtime. Report DONE only after
   activation succeeds, with the old/new versions and any required host reload.

A normal `npm install @hunpeolabs/ai-agent-kit@latest --foreground-scripts` also
activates the installed package through postinstall. The in-chat updater preserves
whether the existing dependency is development, production, or optional. External
npx installations remain external; the updater does not add an application dependency.

## Updating directly with npm

If the kit is a dependency in your project's `package.json`, run:

```sh
npm update @hunpeolabs/ai-agent-kit --foreground-scripts
```

When npm selects a newer version, postinstall upgrades the existing kit in place.
It retains the selected agents, merges safe changes, checks the installed runtime,
and prints the seven setup steps plus DONE and the report location. Running this
from a source subfolder activates the owning project, too.

Plain `npm update @hunpeolabs/ai-agent-kit` also runs postinstall when scripts are
allowed. npm normally captures its output, so use `--foreground-scripts` when you
want to watch progress. The kit cannot change that parent npm setting after its
installer has started.

| Installation or setting | What happens |
| --- | --- |
| A caret range, such as `^2.1.0` | npm can install compatible newer 2.x versions. |
| A tilde range, such as `~2.1.0` | npm stays within 2.1.x. |
| An exact pin, such as `2.1.0` | npm keeps that version. Ask your agent to update the pin if you want a newer release. |
| `--ignore-scripts`, or a script policy that blocks the kit | npm may download the package without activating repository files. Ask your agent to inspect and finish authorized activation; this is not installation DONE. |
| An external npx installation with no project dependency | npm update does not manage it. Ask your agent to update the kit, or rerun the original Codex/Claude bootstrap command. No deletion is needed. |
| Conflicting local and package edits | The installer preserves the files and records a conflict. The agent reviews the saved inputs and resumes the update. |

The chat updater downloads an exact resolved version while keeping an existing
caret or tilde preference in `package.json`; an intentional exact pin stays exact.
It does not silently turn those ranges into exact pins. If npm leaves the
installed package untouched, it does not rerun postinstall or repair incomplete
activation. Your agent can complete activation using the downloaded package.

These npm behaviors follow the [npm update reference](https://docs.npmjs.com/cli/v11/commands/npm-update/).

## When both sides changed

Independent line insertions, deletions and replacements merge automatically.
JSON/TOML host settings use structured merges. Package baselines remain separate
from customized files, including generated skill copies, so later updates retain
those customizations. Matching historical transaction evidence can repair baselines
written incorrectly by an older updater. Without that provenance, changed historical
files go through the same agent-operated resolution flow; a potentially customized
baseline is never treated as permission to overwrite.

If two edits contradict each other, the update keeps the installed files and version
and saves the base, local and incoming content with a resolution template. The agent
reviews those files, resolves the conflict using your project instructions, and
continues the same version's update. npm can restore the old dependency after a
failed postinstall, so the agent uses the exact incoming runtime for resolution,
then retries the original npm acquisition command. Both the dependency version and
installation version must match before it reports success. Each resolution is tied to the exact input
hashes; a changed file requires a fresh review. You only need to decide when the
conflicting choices express an intent the agent cannot infer.

The agent then reruns bootstrap from that exact package to check the hooks and
finish activation. Task history, verification configuration and protected approval
records stay in place. Updating files does not approve a protected policy migration.

Reports and recovery files live under `.ai-agent-kit/transactions/`,
`.ai-agent-kit/backups/` and `.ai-agent-kit/conflicts/`. They stay local. A failed
npm command can leave the downloaded dependency or lockfile changed even when kit
file activation rolls back; the agent must finish activation before claiming success.
Do not run two installers in the same repository at once.

## Internal operations for agents

These are runtime interfaces, not steps users need to copy:

| Intent | Operation |
| --- | --- |
| Preview a published update | `update --latest --dry-run --target <repo>` |
| Acquire and activate latest | `update --latest --apply --target <repo>` |
| Apply the running package version | `update --apply --target <repo>` |
| Resume reviewed conflicts | `update --apply --resolutions <repo-relative-file> --target <repo>` |
| Validate and complete activation | Same downloaded version's `bootstrap --target <repo>` |

For a runtime that predates `--latest`, the agent acquires the latest package through
npm and invokes that package's bootstrap with the previously selected hosts. It does
not ask the user to remove the old installation.

## Verification coverage

`test/update-journey.test.mjs` exercises eighteen scenarios: range-based merging,
consecutive upgrades, atomic conflict handling, exact-input resolutions, missing
files, dangling links, host settings, version acquisition, dependency modes,
registry/package failure, disabled lifecycle scripts, preview/no downgrade,
bootstrap reruns, nonzero conflict exit, historical baseline recovery, generated
skill customizations, saved conflict evidence, unsupported uninstall flags,
managed sections without a trustworthy baseline, and unsafe baseline paths.

Registry acquisition and failure scenarios use injected responses; they do not
claim a successful download of an unreleased version. `scripts/smoke-packed.mjs`
also installs two real local npm tarballs in a disposable repository and verifies
postinstall upgrade, retained customization/settings/application code, the installed
version and the bound runtime. Its older package is a synthetic fixture. This is
local package evidence, not live Codex/Claude acceptance of an upgrade or publication.


`npm run smoke:npm-update` runs actual npm commands against a loopback registry
serving synthetic package archives. It covers ordinary and foreground updates,
subdirectory activation, exact pins, disabled scripts with subsequent activation,
external npx-only metadata, conflict recovery, and preservation of caret ranges
through the chat updater. This harness is part of `npm run check`.
