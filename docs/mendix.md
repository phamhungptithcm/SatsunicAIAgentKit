# Mendix in your coding agent

Status: unreleased implementation. Project inspection has been exercised in real
Codex and Claude Code CLI sessions. Automatic model editing is not qualified yet.
The published 2.1.0 package does not include this option.

## Enable the optional integration

After this implementation is released, add `--mendix` to your usual command:

```sh
npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --agents codex --mendix
npx --yes @hunpeolabs/ai-agent-kit@latest bootstrap --agents claude --mendix
npx --yes @hunpeolabs/ai-agent-kit@latest update --latest --apply --mendix
```

Without the flag, installation and update retain their normal behavior. A normal
update preserves an already-enabled Mendix extension without downloading or
refreshing its tools. `--mendix` is a kit option, not an npm install/update option.

Run inside your app's working copy. The kit selects a single `.mpr`, reads its
actual model version, downloads checksum-pinned mxcli, merges the selected host's
MCP configuration, and installs the Mendix skill and rule. It verifies model
access and prints seven Mendix stages with a final report. Existing MCP servers
and local guidance are preserved; contradictory edits stop with the affected
file named. Repeating setup repairs missing owned files and reuses verified tools.

For multiple apps, add `--mendix-project apps/Orders/Orders.mpr`. This selection is
remembered. `--dry-run` inspects the intended setup without downloading tools or
writing configuration. Setup never creates an app or changes its Mendix version.

Reload your agent after setup and accept its own project trust prompt if needed.
Then ask, for example: “Explain the validation in this microflow and find its
callers.” Daily work stays in the chat. The bridge binds all tools to the selected
project and rejects commands disguised as model names or searches.

## What is ready

| Capability | Current implementation and evidence |
| --- | --- |
| Detect app and exact version | Real MPRv1 9.24.30.51827 and MPRv2 11.13.0 reads; filename-derived app name is labeled. |
| Inspect models | Typed status, listing, search, describe and impact tools; bounded subprocess output and requests. |
| Codex and Claude Code | Actual CLI MCP calls against the installed bridge, using a scripted local provider. This does not evaluate model reasoning or prove every host permission is active. |
| Matching validator | Reuses native Studio Pro on macOS/Windows; asks upstream setup to provision matching MxBuild on Linux. A generated clean Linux fixture passes official validation with zero errors. |
| Preview, apply, recover | Real Linux microflow preview/apply and runtime regression exercised; negative recovery paths covered by fixtures. Production writes remain disabled while the exact-target manifest is empty. |
| Native Studio Pro live editing | Not implemented or advertised as available. |

Readiness is explicit in `.ai-agent-kit/mendix/installation.json`. Machine-local
runtime, caches and recovery data are excluded from Git. A successfully installed
bridge reports reading as ready; it does not label unqualified writes as ready.
The next actual MCP request proves that the host has connected.

## Validation and recovery

Missing Studio Pro or a failed model check does not prevent model inspection.
The report retains the exact diagnostic. macOS/Windows setup does not install
Studio Pro automatically. Java/runtime provisioning, native editor integration,
and cross-platform write qualification remain open acceptance work.

The file-change path checks the active kit task and host session, editor process
state, the exact revision, and a validated candidate copy. It records per-file
backups and a transaction journal. Recovery preserves concurrent edits and runs
under task authority. The real Linux calculation regression exercises preview and apply; interruption
and conflict paths also have component tests. The local governance runtime and
native dependency survive npm-cache removal and checkout relocation. A changed
Node ABI or platform requires an explicit `--mendix` refresh. Interrupted setup
is recovered on retry, while concurrent edits are retained for review.

A model consistency check is not a behavior test. A completed fix must also have
a regression for the requested behavior, a semantic diff, and the project's
required review. Never bypass disabled writes by editing SQLite/BSON directly.

## Provenance

The bridge is kit code. It invokes [mxcli v0.35.0](https://github.com/mendixlabs/mxcli/releases/tag/v0.35.0),
an Apache-2.0 upstream tool, from a verified cache. It does not expose `mxcli serve`
as MCP. Download digests and sizes are pinned in `src/mendix/toolchain.json`.
Official validation uses the matching [Mendix mx tool](https://docs.mendix.com/refguide/mx-command-line-tool/).
The upstream sample models are test inputs, not templates the kit copies into a
user's application. Downloaded tools and models are not included in the npm package.

The [qualification harness](mendix-qualification.md) generates its own clean app
and records a failing regression followed by a passing fix. Its Linux evidence
does not enable production writes or certify native Studio Pro.

## Source control

Source-control support belongs to the whole kit, not just this extension.
Use the same install/update commands for Git or SVN working copies;
`--mendix` only adds model tools and guidance. See [kit support](source-control.md).

Mendix 9 can use SVN or Git; Mendix 10+ no longer opens SVN apps.
Setup rejects a detected 10+ model in SVN without migrating it. This follows
[Mendix's version-control policy](https://www.mendix.com/blog/removal-of-svn-version-control-with-mendix-10/).
Local model inspection does not certify an older Mendix version's tool compatibility.
On SVN working copies, model reads use content hashes; model writes and
Git-backed task verification remain unavailable. With the SVN client present,
setup preserves existing `svn:ignore` entries and adds the local runtime exclusion.
Without that client, inspection still works; the report marks exclusion as unconfigured.
