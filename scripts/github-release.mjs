import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnCommandSync } from "../src/command.mjs";
import { inspectReleasePackage } from "./publish-package.mjs";

export function finalizeGithubRelease({ root = process.cwd(), env = process.env, candidate = inspectReleasePackage({ root, env }) } = {}, execute = (command, args) => spawnCommandSync(command, args, { cwd: root, encoding: "utf8", timeout: 60000, maxBuffer: 4 * 1024 * 1024 })) {
  const repo = env.GITHUB_REPOSITORY, commit = env.GITHUB_SHA, tag = `v${candidate.version}`;
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo ?? "") || !/^[a-f0-9]{40}$/.test(commit ?? "")) throw new Error("GitHub release requires an exact workflow repository and commit.");
  const receipt = JSON.parse(fs.readFileSync(path.join(root, ".ai-agent-kit/release-candidate/post-publish-sanity.json"), "utf8"));
  if (receipt.status !== "PASSED" || receipt.package_name !== candidate.name || receipt.version !== candidate.version || receipt.artifact_sha256 !== candidate.sha256) throw new Error("Registry readback must pass for this exact archive before GitHub release.");
  const run = (command, args) => { const result = execute(command, args); if (result.status !== 0 || result.error) throw new Error(`${command} failed: ${result.stderr || result.error?.message || "unknown error"}`); return String(result.stdout ?? ""); };
  const lookup = execute("gh", ["release", "view", tag, "--repo", repo, "--json", "body,isDraft"]);
  if (lookup.status !== 0 && !/release not found/i.test(lookup.stderr ?? "")) throw new Error("Cannot establish GitHub release state; no tag changed.");
  const existing = lookup.status === 0 ? JSON.parse(lookup.stdout) : null;
  const refs = run("git", ["ls-remote", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`]).trim().split("\n").filter(Boolean).map(line => line.split(/\s+/));
  const object = refs.find(([, ref]) => ref === `refs/tags/${tag}`)?.[0];
  const target = refs.find(([, ref]) => ref === `refs/tags/${tag}^{}`)?.[0] ?? object;
  if (object && target !== commit) throw new Error("Existing tag identifies another commit; no tag changed.");
  // Even a previously published release must resolve to this exact source.
  if (existing && !existing.isDraft) {
    if (target !== commit) throw new Error("Published release is missing its exact source tag.");
    return { status: "ALREADY_RELEASED", tag, commit };
  }
  if (!object) {
    run("git", ["config", "user.name", "github-actions[bot]"]);
    run("git", ["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
    run("git", ["tag", "-a", tag, commit, "-m", `${tag} — AI Agent Kit`]);
    run("git", ["push", `--force-with-lease=refs/tags/${tag}:${object ?? ""}`, "origin", `refs/tags/${tag}`]);
  }
  const directory = path.join(root, "docs/releases");
  const noteFile = fs.existsSync(directory) ? fs.readdirSync(directory).find(file => file === `${tag}.md` || file.startsWith(`${tag}-`) && file.endsWith(".md")) : null;
  let body = existing?.body ?? (noteFile ? fs.readFileSync(path.join(directory, noteFile), "utf8") : `# ${tag}\n\nAI Agent Kit ${candidate.version}.`);
  body = body.replace(/^> \*\*Release status:\*\*.*$/m, `> **Release status:** published to npm after package validation and registry readback.`);
  body = body.replace(/\n<!-- aak-publication -->[\s\S]*?<!-- \/aak-publication -->/g, "");
  body += `\n\n<!-- aak-publication -->\n## Publication verification\n\n- Package: [${candidate.name}@${candidate.version}](https://www.npmjs.com/package/${candidate.name}/v/${candidate.version})\n- Source: [${commit.slice(0, 7)}](https://github.com/${repo}/commit/${commit})\n- Archive SHA-256: \`${candidate.sha256}\`\n- Registry bytes and clean-install CLI checks: passed.\n- [Build and publication workflow](https://github.com/${repo}/actions/runs/${env.GITHUB_RUN_ID})\n\nPackage publication does not certify unexecuted live-host, provider, soak or independent-review obligations.\n<!-- /aak-publication -->\n`;
  const notes = path.join(root, ".ai-agent-kit/release-candidate/github-release-notes.md"); fs.writeFileSync(notes, body);
  if (existing) run("gh", ["release", "edit", tag, "--repo", repo, "--target", commit, "--notes-file", notes, "--draft=false"]);
  else run("gh", ["release", "create", tag, "--repo", repo, "--verify-tag", "--title", tag, "--notes-file", notes]);
  return { status: "RELEASED", tag, commit };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(finalizeGithubRelease(), null, 2)); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
