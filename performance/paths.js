import { readFileSync } from "node:fs";
export function inventory(out) {
  const entries = JSON.parse(
    readFileSync(out + "/manifest.json", "utf8"),
  );
  const byURL = new Map();
  for (const [name, file] of Object.entries(entries)) {
    const raw = readFileSync(out + file.url);
    const zip = readFileSync(out + file.url + ".gz");
    if (raw.length !== file.bytes || zip.length !== file.compressed)
      throw Error("构建清单与资源不一致 " + name);
    byURL.set(file.url, { ...file, name });
  }
  function dependencies(name) {
    const reached = new Set();
    function visit(url) {
      if (reached.has(url)) return;
      const item = byURL.get(url);
      if (!item) throw Error("清单缺失 " + url);
      reached.add(url);
      for (const dep of item.deps) if (!dep.lazy) visit(dep.url);
    }
    visit(entries[name].url);
    return reached;
  }
  return { byURL, dependencies };
}
export class RouteBudget {
  constructor(out) {
    this.catalog = inventory(out);
    this.loaded = new Set();
    this.previous = 0;
    this.stages = [];
  }
  record(name, entry, sample, limit) {
    const expected = this.catalog.dependencies(entry);
    const additions = [...expected].filter(
      (url) => !this.loaded.has(url),
    );
    const seen = new Set();
    const downloaded = [];
    let bytes = 0,
      decoded = 0;
    for (const item of sample.scripts.slice(this.previous)) {
      const file = this.catalog.byURL.get(item.path);
      if (!file) throw Error("未登记脚本 " + item.path);
      if (
        !expected.has(item.path) ||
        seen.has(item.path) ||
        this.loaded.has(item.path)
      )
        throw Error("非预期加载 " + item.path);
      if (
        item.encoded !== file.compressed ||
        item.decoded !== file.bytes
      )
        throw Error("浏览器脚本大小与构建不符 " + file.name);
      bytes += item.encoded;
      decoded += item.decoded;
      seen.add(item.path);
      downloaded.push({
        module: file.name,
        bytes: item.encoded,
        duration: item.duration,
      });
    }
    for (const url of additions)
      if (!seen.has(url)) throw Error("缺少网络证据 " + url);
    if (bytes > limit)
      throw Error(name + " 超出脚本预算 " + bytes + " / " + limit);
    for (const url of seen) this.loaded.add(url);
    this.previous = sample.scripts.length;
    const result = {
      name,
      downloaded,
      bytes,
      decoded,
      limit,
      visibleMs: sample.elapsed,
      blockingMs: sample.blocking,
      heading: sample.heading,
    };
    this.stages.push(result);
    return result;
  }
}
export function summarize(runs) {
  if (!runs.length) throw Error("缺少采样");
  return runs[0].map(({ name }, i) => {
    const items = runs.map((run) => run[i]);
    if (
      items.some(
        (item) => item.name !== name || item.bytes !== items[0].bytes,
      )
    )
      throw Error("页面路径或构建发生变化");
    const times = items
      .map((item) => item.visibleMs)
      .sort((a, b) => a - b);
    return {
      name,
      bytes: items[0].bytes,
      median: times[Math.floor(times.length / 2)],
      worst: times.at(-1),
      blocking: Math.max(...items.map((item) => item.blockingMs)),
    };
  });
}
