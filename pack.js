import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { basename, resolve, dirname, relative } from "node:path";
export function packageSite(root = "client", out = "dist") {
  mkdirSync(out, { recursive: true });
  const files = {};
  const pending = new Set();
  function emit(file) {
    const local = relative(root, file);
    if (local.startsWith("..")) throw Error("页面引用越界");
    if (files[local]) return files[local].url;
    if (pending.has(local)) throw Error("循环引用 " + local);
    pending.add(local);
    execFileSync(process.execPath, ["--check", file]);
    const deps = [];
    const source = readFileSync(file, "utf8").replace(
      /(from\s+|import\(\s*)["'](\.\.?\/[^"']+\.js)["']/g,
      (_, lead, path) => {
        const url = emit(resolve(dirname(file), path));
        deps.push({ url, lazy: lead.startsWith("import") });
        return lead + JSON.stringify(url);
      },
    );
    const digest = createHash("sha256")
      .update(source)
      .digest("hex")
      .slice(0, 16);
    const url = "/" + basename(file, ".js") + "." + digest + ".js";
    const body = gzipSync(source);
    writeFileSync(out + url, source);
    writeFileSync(out + url + ".gz", body);
    files[local] = {
      url,
      bytes: Buffer.byteLength(source),
      compressed: body.length,
      deps,
    };
    pending.delete(local);
    return url;
  }
  const entry = emit(resolve(root, "queue.js"));
  for (const name of ["index.html", "style.css"]) {
    writeFileSync(
      out + "/" + name,
      readFileSync(root + "/" + name, "utf8").replace(
        "ENTRY_JS",
        entry,
      ),
    );
  }
  writeFileSync(out + "/manifest.json", JSON.stringify(files, null, 2));
  return files;
}
if (process.argv[1] === resolve("pack.js"))
  console.table(packageSite());
