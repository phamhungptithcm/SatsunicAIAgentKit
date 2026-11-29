import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { generatedSkillContent } from "../src/skill-resource.mjs";

test("skill mirroring preserves frontmatter, YAML syntax and Python execution", () => {
  const skill = generatedSkillContent("example/SKILL.md", "---\nname: example\ndescription: Example skill\n---\n\n# Example\n");
  assert.match(skill, /^---\nname: example\ndescription: Example skill\n---\n/);
  const yaml = generatedSkillContent("example/agents/openai.yaml", "interface:\n  display_name: Example\n");
  assert.match(yaml, /^# GENERATED[^\n]*\n\ninterface:/);
  assert.ok(!yaml.includes("<!--"));
  const python = generatedSkillContent("example/tool.py", "#!/usr/bin/env python3\nfrom __future__ import annotations\nprint('ready')\n");
  assert.ok(python.startsWith("#!/usr/bin/env python3\n"));
  const result = spawnSync("python3", ["-B", "-c", python], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "ready");
});

test("Python and JavaScript sync produce identical host-loadable resources", () => {
  const cases = [
    ["example/SKILL.md", "---\nname: example\ndescription: Example\n---\n# Example\n"],
    ["example/agents/openai.yaml", "interface:\n  display_name: Example\n"],
    ["example/tool.py", "#!/usr/bin/env python3\nprint('ready')\n"],
    ["example/references/guide.md", "# Guide\n"]
  ];
  const program = `import sys,json; sys.path.insert(0,sys.argv[1]); from sync_agent_assets import generated_content,is_generated; cases=json.load(sys.stdin); print(json.dumps([[generated_content(p,t),is_generated(generated_content(p,t))] for p,t in cases]))`;
  const result = spawnSync("python3", ["-B", "-c", program, path.resolve("assets/enterprise-ai-agent-os/.ai/scripts")], { input: JSON.stringify(cases), encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), cases.map(([file, text]) => [generatedSkillContent(file, text), true]));
});
