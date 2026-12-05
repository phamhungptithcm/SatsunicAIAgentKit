import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { inside, hash } from "./project.mjs";

const require = createRequire(import.meta.url);
// Keep a local copy of the exact installing runtime and its runtime-only native
// dependency. Neither npm-cache retention nor a network fetch is needed in chat.
export function collectRuntimeBundle() {
  const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const packageRoot = [path.resolve(source, ".."), path.resolve(source, "../..")].find(root => fs.existsSync(path.join(root, "package.json")));
  if (!packageRoot) throw new Error("Cannot locate the installing kit package.");
  const files = new Map(); let bytes = 0;
  function collect(from, prefix, accept = () => true) {
    const stat = fs.lstatSync(from);
    if (stat.isSymbolicLink()) throw new Error(`Runtime bundle contains a symbolic link: ${prefix}`);
    if (stat.isDirectory()) {
      for (const item of fs.readdirSync(from).sort()) if (!["__pycache__", ".DS_Store"].includes(item)) collect(path.join(from, item), `${prefix}/${item}`, accept);
    } else if (stat.isFile() && accept(prefix)) {
      const data = fs.readFileSync(from); bytes += data.length;
      if (bytes > 64 * 1024 * 1024) throw new Error("Mendix governance runtime exceeds its size limit.");
      files.set(prefix, data);
    }
  }
  collect(source, "src");
  collect(path.join(packageRoot, "assets"), "assets");
  files.set("package.json", fs.readFileSync(path.join(packageRoot, "package.json")));
  for (const name of ["better-sqlite3", "bindings", "file-uri-to-path"]) {
    const directory = path.dirname(require.resolve(`${name}/package.json`));
    collect(directory, `node_modules/${name}`, rel => name !== "better-sqlite3" || /\/(?:lib\/.*|build\/Release\/better_sqlite3\.node|package\.json|LICENSE)$/.test(rel));
  }
  const manifest = { schema: 1, nodeAbi: process.versions.modules, platform: process.platform, arch: process.arch, files: [...files].map(([file, data]) => ({ file, sha256: hash(data) })) };
  const text = JSON.stringify(manifest), id = hash(text);
  return { files, manifest, text, id };
}
export function persistRuntimeBundle(root, bundle = collectRuntimeBundle()) {
  const relativePath = `.ai-agent-kit/mendix/runtimes/${bundle.id}`, destination = inside(root, relativePath);
  if (fs.existsSync(destination)) {
    for (const item of bundle.manifest.files) {
      const file = inside(root, `${relativePath}/${item.file}`);
      if (!fs.existsSync(file) || hash(fs.readFileSync(file)) !== item.sha256) throw new Error("Installed Mendix governance runtime changed; existing files were preserved.");
    }
  } else {
    const stage = inside(root, `.ai-agent-kit/mendix/runtimes/.stage-${crypto.randomUUID()}`);
    fs.mkdirSync(stage, { recursive: true });
    try {
      for (const [rel, data] of bundle.files) { const file = inside(stage, rel); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); }
      fs.writeFileSync(path.join(stage, "bundle.json"), bundle.text);
      fs.renameSync(stage, destination);
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  }
  return { id: bundle.id, relativePath, nodeAbi: bundle.manifest.nodeAbi, platform: bundle.manifest.platform, arch: bundle.manifest.arch };
}

export function verifyRuntimeBundle(root, metadata) {
  if (!metadata || !/^[a-f0-9]{64}$/.test(metadata.id) || metadata.relativePath !== `.ai-agent-kit/mendix/runtimes/${metadata.id}`) throw new Error("Invalid Mendix governance runtime binding; rerun setup with --mendix.");
  const directory = inside(root, metadata.relativePath), text = fs.readFileSync(inside(directory, "bundle.json"), "utf8");
  if (hash(text) !== metadata.id) throw new Error("Mendix governance runtime manifest changed; files were preserved.");
  const manifest = JSON.parse(text);
  if (manifest.schema !== 1 || manifest.nodeAbi !== process.versions.modules || manifest.platform !== process.platform || manifest.arch !== process.arch) throw new Error("Mendix runtime belongs to a different Node version or platform; rerun setup with --mendix to rebuild the local binding.");
  for (const item of manifest.files) {
    if (hash(fs.readFileSync(inside(directory, item.file))) !== item.sha256) throw new Error(`Mendix governance runtime changed: ${item.file}. Files were preserved.`);
  }
  return directory;
}
