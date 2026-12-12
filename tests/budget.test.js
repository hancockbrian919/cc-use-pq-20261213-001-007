import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
import { packageSite } from "../pack.js";
import {
  inventory,
  RouteBudget,
  summarize,
} from "../performance/paths.js";
import { browser, tour } from "../performance/walk.js";
let out, files;
before(() => {
  out = mkdtempSync(join(tmpdir(), "measure-"));
  files = packageSite("client", out);
});
after(() => rmSync(out, { recursive: true }));
test("首屏只传公共视图与队列，试排再取时间轴", () => {
  const catalog = inventory(out);
  const initial = catalog.dependencies("queue.js");
  assert.equal(initial.size, 2);
  assert.ok(initial.has(files["ui.js"].url));
  assert.ok(!initial.has(files["timeline.js"].url));
  const quote = catalog.dependencies("estimate.js");
  assert.equal(quote.size, 3);
  assert.ok(quote.has(files["timeline.js"].url));
  assert.ok(!quote.has(files["register.js"].url));
  for (const file of Object.values(files)) {
    assert.deepEqual(
      gunzipSync(readFileSync(out + file.url + ".gz")),
      readFileSync(out + file.url),
    );
  }
});
test("浏览器证据不能少报、混用解码大小或提前加载", () => {
  const sample = (name) => {
    const file = files[name + ".js"];
    return {
      path: file.url,
      encoded: file.compressed,
      decoded: file.bytes,
      duration: 9,
    };
  };
  const scripts = [sample("queue"), sample("ui")];
  const run = (items, cap = 2400) =>
    new RouteBudget(out).record(
      "首次",
      "queue.js",
      { scripts: items },
      cap,
    );
  assert.throws(() => run([]), /缺少网络/);
  assert.throws(() => run(scripts.concat(sample("joint"))), /非预期/);
  assert.throws(() => run(scripts.concat(sample("queue"))), /非预期/);
  assert.throws(
    () =>
      run([{ ...scripts[0], encoded: scripts[0].decoded }, scripts[1]]),
    /大小/,
  );
  assert.throws(() => run(scripts, 1), /预算/);
  assert.equal(
    run(scripts).bytes,
    scripts[0].encoded + scripts[1].encoded,
  );
});
test("多轮路径必须一致，耗时按实际中位数与最慢值区分", () => {
  const record = (visibleMs, bytes = 40) => [
    {
      name: "试排",
      visibleMs,
      bytes,
      blockingMs: Math.max(0, visibleMs - 50),
    },
  ];
  const [result] = summarize([record(72), record(20), record(40)]);
  assert.equal(result.median, 40);
  assert.equal(result.worst, 72);
  assert.equal(result.blocking, 22);
  assert.throws(() => summarize([record(10), record(15, 100)]), /变化/);
});
test("真实浏览器试排确认释放及联排回看", async () => {
  const b = await browser();
  try {
    const stages = await tour(b, out);
    assert.equal(stages.length, 7);
    assert.equal(stages[0].downloaded.length, 2);
    assert.equal(stages[3].bytes, 0);
    assert.equal(stages.at(-1).heading, "R1001 试排");
    assert.equal(stages.at(-1).bytes, 0);
  } finally {
    await b.close();
  }
});
