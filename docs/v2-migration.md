# Migrating to 2.0

Package version 2.0.0 is independent from the existing task/store/policy schema
versions. Existing task history, approvals and legacy evidence remain inspectable;
no migration converts declared or stale evidence into authenticated passing evidence.

For current in-place upgrades, including acquiring the newest published version,
see [Update without reinstalling](upgrade-journey.md).

To apply a package already downloaded, preview with `update --dry-run`, then `update --apply`. The existing three-way
ownership transaction preserves user changes, backs up overwritten content and
reports conflicts instead of overwriting them. `.ai/verification.json` remains
operator-owned. Pinned policy or protected check-source changes require the existing
independently authorized migration; updating the kit does not waive that gate.

Tested upgrade sources include the published 1.4.1 and 1.7.1 archives and the full
post-Prompt-1 snapshot, including its uncommitted work. `scripts/verify-upgrades.mjs
<extracted-historical-packages> <post-prompt1-snapshot>` repeats installation, updates,
source/config/history preservation and idempotency checks in disposable repositories.
Historical version sources are provided explicitly; the script does not fetch them.

Intentional changes:

- Ordinary requests use `work`; generic app/service/website language no longer enters
  Product Genesis. `discover` is explicit. Existing `start` and `delivery start`
  remain explicit product aliases; existing advanced `product` APIs are preserved.
- `runtime task create/run/complete`, signed review, managed commit and scoped
  decisions remain available. New tasks with saved unresolved routes cannot bypass
  routing through a legacy completion entry point.
- `syntax` replaces the misleading development-stage name. `typecheck` remains an
  alias for compatibility. React reference semantic checking uses actual `tsc`.
- Required absent tools/providers stay unavailable. A fast tier is not a handoff.
- Project hooks must be trusted/activated in the host; no global configuration is
  silently modified. The default worker is a supervised foreground process.

Uninstall is previewable with `uninstall --dry-run`; `uninstall --apply` removes only
unchanged owned content, retaining surrounding human text, modified/hardlinked files,
policy, task history, approvals and evidence. Transaction backups remain local.
`uninstall --recover <transaction-id>` restores those files only if intervening user
edits are absent. All destinations are checked before recovery writes. Injected
interruption tests exercise rollback; repeated recovery is idempotent. A legacy
installation without ownership metadata is blocked until a reviewed migration.
Uninstall does not remove npm dependencies or repository history automatically.

Troubleshooting:

- Unknown target: provide readable `--target`/`--workspace`, scope and subsystem; do
  not classify an unreadable directory as empty.
- Policy drift after upgrading: inspect `runtime policy propose`, obtain the required
  independent operator authorization, then migrate; do not replace protected state.
- Waiting review: obtain a repository-trusted independent signature for this exact
  candidate and requirements. Fixture identities are not a real release approval.
- Interrupted/three failed fixes: inspect status and RCA history, preserve pending
  validation and supply the revised approach before resuming. Renaming the same issue
  cannot reset its fingerprinted recovery history.
- Missing browser/JDK/PostgreSQL/advisory access: configure the isolated reference
  environment or record the specific unavailable obligation. Do not call it N/A.
