# SVN changes and recovery

Applies when the project uses SVN. Follow `.ai/guides/svn-workflow.md` through the
installed agent runtime. Inspect native status/diff, checkpoint task files before
edits, preserve existing user changes, and run project checks after recovery or
conflict resolution. Keep checkpoint IDs and restore previews in task context.

Never substitute Git commands or synthesize a Git revision. Do not auto-select
mine/theirs, recursively revert the working copy, modify `.svn` databases, or
commit/update/switch without task authorization. Resolve reviewed text only;
property/tree/binary conflicts need explicit native review. Stop stale restores
and retain current work and backups. Checkpoint hashes are local integrity checks,
not signed review evidence or proof that tests passed.
