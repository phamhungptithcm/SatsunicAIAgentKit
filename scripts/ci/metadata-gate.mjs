import assert from "node:assert/strict";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export function sameCandidate(run, event, repository, runId) {
  const pr = event.pull_request;
  return run.id < runId && run.event === "pull_request" && run.path === ".github/workflows/ci.yml"
    && run.repository?.full_name === repository && run.head_sha === pr.head.sha
    && run.pull_requests?.some(item => item.number === pr.number
      && item.head.sha === pr.head.sha && item.head.repo.id === pr.head.repo.id
      && item.base.sha === pr.base.sha && item.base.ref === pr.base.ref
      && item.base.repo.id === pr.base.repo.id);
}

export async function verifyMetadata(event, { repository, runId, api, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), attempts = 120 }) {
  assert.equal(event.action, "edited");
  assert.ok(!event.changes?.base, "Retargets must run fresh verification");
  assert.ok(["dev", "main"].includes(event.pull_request.base.ref));
  const pr = event.pull_request;
  const assertCurrent = async () => {
    const current = await api(`/pulls/${pr.number}`);
    assert.equal(current.head.sha, pr.head.sha, "PR source changed");
    assert.equal(current.base.sha, pr.base.sha, "PR base commit changed");
    assert.equal(current.base.ref, pr.base.ref, "PR target changed");
  };
  await assertCurrent();
  for (let attempt = 0; attempt < attempts; attempt++) {
    const { workflow_runs: runs } = await api(`/actions/workflows/ci.yml/runs?head_sha=${encodeURIComponent(pr.head.sha)}&event=pull_request&per_page=100`);
    let selected;
    for (const run of runs.filter(item => sameCandidate(item, event, repository, runId)).sort((a, b) => b.id - a.id)) {
      const { jobs, total_count: count } = await api(`/actions/runs/${run.id}/jobs?per_page=100`);
      assert.ok(count <= 100, "Job listing is incomplete");
      // Metadata runs have a skipped `verify` job, never `verify / plan`.
      if (!jobs.some(job => job.name === "verify / plan")) {
        if (run.status !== "completed") { selected = { run, jobs }; break; }
        continue;
      }
      selected = { run, jobs }; break;
    }
    assert.ok(selected, "No matching verification run; reopen the PR to verify it");
    const { run, jobs } = selected;
    if (run.status === "completed") {
      assert.equal(run.conclusion, "success", `Verification run ${run.id} did not pass`);
      for (const name of ["verify / plan", "verify / gate", "required-suite"]) {
        const matching = jobs.filter(job => job.name === name);
        assert.equal(matching.length, 1, `Missing or ambiguous ${name}`);
        assert.equal(matching[0].conclusion, "success", `${name} did not pass`);
      }
      await assertCurrent();
      return { status: "PASSED", reused_run: run.id, head: pr.head.sha, base: pr.base.sha, target: pr.base.ref };
    }
    if (attempt + 1 < attempts) await sleep(30000);
  }
  throw Error("Verification is still pending; rerun this metadata gate after it completes");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const repository = process.env.GITHUB_REPOSITORY;
  assert.match(repository ?? "", /^[\w.-]+\/[\w.-]+$/);
  assert.ok(process.env.GH_TOKEN, "Read-only Actions token required");
  const api = async route => {
    const response = await fetch(`https://api.github.com/repos/${repository}${route}`, {
      headers: { Authorization: `Bearer ${process.env.GH_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
      signal: AbortSignal.timeout(30000), redirect: "error"
    });
    assert.ok(response.ok, `GitHub API returned ${response.status}`);
    return response.json();
  };
  const result = await verifyMetadata(JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")), { repository, runId: Number(process.env.GITHUB_RUN_ID), api });
  console.log(JSON.stringify(result));
}
