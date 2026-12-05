// Never register an optional executable that the installer could not find.
// Both fresh installation and update use the same incoming configuration.
export function filterOptionalIntegrations(files, toolStatus) {
  const mcp = JSON.parse(files.get(".mcp.json") ?? '{"mcpServers":{}}');
  for (const [id, server] of [["codegraph", "codegraph"], ["cocoindex", "cocoindex-code"]]) if (toolStatus[id].status === "MISSING") {
    delete mcp.mcpServers[server];
    if (files.has(".codex/config.toml")) {
      const table = `[mcp_servers.${server}]`;
      const lines = files.get(".codex/config.toml").split("\n"); let skip = false;
      files.set(".codex/config.toml", lines.filter(line => { if (line.startsWith("[")) skip = line.trim() === table; return !skip; }).join("\n"));
    }
  }
  if (files.has(".mcp.json")) files.set(".mcp.json", `${JSON.stringify(mcp, null, 2)}\n`);
  return files;
}
