import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRunner } from "../runner.mjs";

export { findNonGitWorkingCopy } from "../repository.mjs";

export function assertMendixRepositoryVersion(repository, identity) {
  if (repository?.type === "svn" && Number(identity.version.split(".")[0]) >= 10) throw new Error("Mendix 10+ requires Git. This app is in SVN; migrate with Mendix's supported workflow before setup. The kit does not migrate repositories.");
}

export function ignoreSvnRuntime(root, runner = createRunner()) {
  const run = args => runner.run("svn", args, { cwd: root, timeout: 10000 });
  // Refuse to put recovery copies in a versioned runtime directory.
  const status = run(["status", "--xml", "--verbose", "--depth", "infinity", "--", ".ai-agent-kit"]);
  if (status.code !== 0 || !status.stdout.includes("<status") || [...status.stdout.matchAll(/\bitem="([^"]+)"/g)].some(m => !["unversioned", "ignored", "none"].includes(m[1]))) throw new Error("Cannot protect the Mendix runtime: .ai-agent-kit must be unversioned in SVN.");
  const props = run(["proplist", "--xml", "."]);
  if (props.code !== 0 || !props.stdout.includes("<properties")) throw new Error("Cannot read SVN ignore properties; setup stopped before creating runtime files.");
  const exists = /name="svn:ignore"/.test(props.stdout);
  const prior = exists ? run(["propget", "--strict", "svn:ignore", "."]) : { code: 0, stdout: "" };
  if (prior.code !== 0) throw new Error("Cannot read existing svn:ignore; existing properties were preserved.");
  if (prior.stdout.split(/\r?\n/).includes(".ai-agent-kit")) return;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "aak-svn-ignore-"));
  try {
    const file = path.join(directory, "ignore.txt");
    fs.writeFileSync(file, `${prior.stdout}${prior.stdout && !prior.stdout.endsWith("\n") ? "\n" : ""}.ai-agent-kit\n`, { mode: 0o600 });
    const result = run(["propset", "svn:ignore", "--file", file, "."]);
    if (result.code !== 0) throw new Error("Cannot exclude the local runtime from SVN; setup stopped. Existing project files were preserved.");
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}
