const object = value => value && typeof value === "object" && !Array.isArray(value);
const stable = value => Array.isArray(value) ? value.map(stable) : object(value) ? Object.fromEntries(Object.keys(value).sort().map(name => [name, stable(value[name])])) : value;
const key = value => JSON.stringify(stable(value));

// Only exact commands shipped by earlier kit versions are migrated. User
// hooks, permission rules and MCP settings retain their values and order.
function kitHook(item) {
  const command = item?.command;
  if (typeof command !== "string") return false;
  return /^(?:AI_AGENT_KIT_ADAPTER=(?:claude|codex) node \.ai\/scripts\/(?:chat_session|final_task_report|governed_action_gateway)\.mjs|python \.ai\/scripts\/(?:validate_implementation_approval|enforce_command_policy)\.py --hook|python \.ai\/scripts\/validate_agent_config\.py --quick|\.ai\/scripts\/bootstrap-repository-intelligence\.sh --hook|node \.ai\/scripts\/host_hook\.mjs (?:claude|codex) (?:session|gateway|stop|approval|command))$/.test(command);
}

export function mergeHostJson(existing, incoming, baseline) {
  const local = JSON.parse(existing), next = JSON.parse(incoming);
  if (!object(local) || !object(next)) throw new Error("Host configuration must be a JSON object");
  // Retire only unchanged, previously owned default integrations when the
  // installer no longer detects their executable. User wrappers stay intact.
  let prior = null; try { prior = baseline ? JSON.parse(baseline) : null; } catch { /* no ownership proof */ }
  for (const [name, command, args] of [["codegraph", "codegraph", ["serve", "--mcp"]], ["cocoindex-code", "ccc", ["mcp"]]]) {
    const canonical = { command, args };
    if (!next.mcpServers?.[name] && key(local.mcpServers?.[name]) === key(canonical) && key(prior?.mcpServers?.[name]) === key(canonical)) delete local.mcpServers[name];
  }
  // Remove only known kit hooks before adding this version, not user entries
  // sharing a matcher. Preserve entry metadata and unknown hooks.
  if (object(local.hooks)) for (const [event, entries] of Object.entries(local.hooks)) {
    if (!Array.isArray(entries)) throw new Error(`Invalid hooks.${event}`);
    local.hooks[event] = entries.map(entry => {
      if (!Array.isArray(entry.hooks)) throw new Error(`Invalid hook entry: ${event}`);
      return { ...entry, hooks: entry.hooks.filter(item => !kitHook(item)) };
    }).filter(entry => entry.hooks.length);
  }
  function merge(a, b) {
    if (a === undefined) return b;
    if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b.filter(item => !a.some(old => key(old) === key(item)))];
    if (object(a) && object(b)) {
      const result = { ...a };
      for (const [name, value] of Object.entries(b)) {
        if (["__proto__", "constructor", "prototype"].includes(name)) throw new Error("Unsafe configuration key");
        result[name] = merge(a[name], value);
      }
      return result;
    }
    return a;
  }
  return `${JSON.stringify(merge(local, next), null, 2)}\n`;
}

// Parse only TOML key paths, not values. Keep user values/comments byte-for-byte.
function tomlKey(value) {
  const parts = []; let remaining = value.trim();
  while (remaining) {
    const token = remaining.match(/^(?:[A-Za-z0-9_-]+|"(?:[^"\\]|\\.)*"|'[^']*')/);
    if (!token) throw new Error("Unsupported TOML key; merge the kit tables explicitly");
    const raw = token[0];
    parts.push(raw.startsWith('"') ? JSON.parse(raw) : raw.startsWith("'") ? raw.slice(1, -1) : raw);
    remaining = remaining.slice(raw.length).trim();
    if (!remaining) break;
    if (!remaining.startsWith(".")) throw new Error("Invalid TOML key path");
    remaining = remaining.slice(1).trim();
  }
  return parts;
}
function assignmentKey(line) {
  const match = line.match(/^\s*((?:[A-Za-z0-9_. -]+|"(?:[^"\\]|\\.)*"|'[^']*')+)\s*=/);
  return match ? tomlKey(match[1]) : null;
}

export function mergeHostToml(existing, incoming, baseline) {
  for (const [name, command, args] of [["codegraph", "codegraph", '["serve", "--mcp"]'], ["cocoindex-code", "ccc", '["mcp"]']]) {
    const header = `[mcp_servers.${name}]`;
    const block = text => {
      const lines = (text ?? "").split("\n"), start = lines.findIndex(line => line.trim() === header);
      if (start < 0) return null;
      let end = start + 1; while (end < lines.length && !lines[end].trim().startsWith("[")) end++;
      return { lines, start, end, body: lines.slice(start + 1, end).join("\n").replace(/\s/g, "") };
    };
    const current = block(existing), prior = block(baseline);
    const canonical = `enabled=true\ncommand="${command}"\nargs=${args}\nstartup_timeout_sec=20\ntool_timeout_sec=120`.replace(/\s/g, "");
    if (!block(incoming) && current?.body === canonical && prior?.body === canonical) {
      current.lines.splice(current.start, current.end - current.start); existing = current.lines.join("\n");
    }
  }
  // Multiline values require a full TOML parser; do not misread their contents
  // as tables or modify an unsupported document. Ordinary quoted tables work.
  if (existing.includes('"""') || existing.includes("'".repeat(3))) throw new Error("Codex config uses multiline TOML; preserve it and merge the kit tables explicitly before retrying");
  const lines = existing.split("\n");
  const sections = new Map([["", { start: 0, keys: new Set() }]]);
  let section = "";
  const inlineTables = new Set();
  for (const [index, line] of lines.entries()) {
    const table = line.match(/^\s*\[([^\[\]]+)\]\s*(?:#.*)?$/);
    if (table) { section = JSON.stringify(tomlKey(table[1])); sections.set(section, { start: index + 1, keys: new Set() }); }
    else if (/^\s*\[\[/.test(line)) { section = `array:${index}`; sections.set(section, { start: index + 1, keys: new Set() }); }
    const parts = assignmentKey(line);
    if (parts) {
      sections.get(section)?.keys.add(parts[0]);
      if (!section) inlineTables.add(parts[0]);
    }
  }
  const additions = new Map(), names = new Map(); section = "";
  for (const line of incoming.split("\n")) {
    const table = line.match(/^\s*\[([^\[\]]+)\]\s*(?:#.*)?$/);
    if (table) { section = JSON.stringify(tomlKey(table[1])); names.set(section, table[1]); continue; }
    const parts = assignmentKey(line);
    if (!parts || sections.get(section)?.keys.has(parts[0]) || (section && inlineTables.has(JSON.parse(section)[0]))) continue;
    if (!additions.has(section)) additions.set(section, []);
    additions.get(section).push(line);
  }
  for (const [name, added] of [...additions].filter(([name]) => sections.has(name)).sort((a, b) => sections.get(b[0]).start - sections.get(a[0]).start)) lines.splice(sections.get(name).start, 0, ...added);
  for (const [name, added] of additions) if (!sections.has(name)) lines.push("", `[${names.get(name)}]`, ...added);
  return lines.join("\n");
}
