import { createRequire } from "node:module";
import { once } from "node:events";
import { service } from "../serve.js";
import { RouteBudget, summarize } from "./paths.js";
import assert from "node:assert/strict";
const require = createRequire(
  "/opt/ccusr/browser-runtime/package.json",
);
export async function browser() {
  assert.equal(require("playwright/package.json").version, "1.56.1");
  const b = await require("playwright").chromium.launch();
  if (b.version() !== "141.0.7390.37") {
    await b.close();
    throw Error("浏览器版本不匹配");
  }
  return b;
}
export async function tour(b, out = "dist") {
  const budget = new RouteBudget(out);
  const server = service(undefined, out).listen(0, "127.0.0.1");
  await once(server, "listening");
  const context = await b.newContext({
    viewport: { width: 1280, height: 880 },
    locale: "zh-CN",
  });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const session = await context.newCDPSession(page);
    await session.send("Emulation.setCPUThrottlingRate", { rate: 3 });
    await session.send("Network.enable");
    await session.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 25,
      downloadThroughput: 750000,
      uploadThroughput: 250000,
    });
    await page.addInitScript(() => {
      window.stalls = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          window.stalls.push({
            start: e.startTime,
            duration: e.duration,
          });
      }).observe({ type: "longtask", buffered: true });
    });
    async function capture(name, entry, limit) {
      const sample = await page.evaluate(async () => {
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
        const begin =
          performance.getEntriesByName("begin").at(-1)?.startTime ?? 0;
        const scripts = performance
          .getEntriesByType("resource")
          .filter(
            (x) =>
              x.initiatorType === "script" ||
              new URL(x.name).pathname.endsWith(".js"),
          )
          .map((x) => ({
            path: new URL(x.name).pathname,
            encoded: x.encodedBodySize,
            decoded: x.decodedBodySize,
            duration: x.duration,
          }));
        const heading = document.querySelector("article h1").innerText;
        const blocking = window.stalls
          .filter((x) => x.start >= begin)
          .reduce((sum, x) => sum + Math.max(0, x.duration - 50), 0);
        return {
          scripts,
          heading,
          blocking,
          elapsed: performance.now() - begin,
        };
      });
      budget.record(name, entry, sample, limit);
    }
    const button = (name) =>
      page.getByRole("button", { name, exact: true });
    const begin = () => page.evaluate(() => performance.mark("begin"));
    await page.goto("http://127.0.0.1:" + server.address().port);
    const first = page.locator("#list button").first();
    await first.waitFor();
    assert.match(await first.innerText(), /R1001/);
    assert.match(await page.locator("#count").innerText(), /240/);
    await capture("冷启动", "queue.js", 2400);
    await begin();
    await first.click();
    await button("确认占用").waitFor();
    assert.equal(await page.locator("article tbody tr").count(), 4);
    await capture("单笔试排", "estimate.js", 3800);
    await begin();
    await button("确认占用").click();
    await button("释放 R1001").waitFor();
    await capture("确认入簿", "register.js", 1600);
    await begin();
    await button("释放 R1001").click();
    await page.getByText("已释放", { exact: true }).waitFor();
    await capture("撤销", "register.js", 0);
    await begin();
    await button("联排").click();
    await button("加入").click();
    await button("加入").click();
    await button("对照联排").click();
    await button("整组确认").waitFor();
    await capture("双单试排", "joint.js", 2800);
    await begin();
    await button("整组确认").click();
    await button("释放 R1002").waitFor();
    assert.match(await page.locator("article").innerText(), /2 单生效/);
    await capture("联排入簿", "register.js", 0);
    await begin();
    await first.click();
    await page.getByText("订单已确认", { exact: true }).waitFor();
    await capture("回看", "estimate.js", 0);
    assert.deepEqual(errors, []);
    return budget.stages;
  } finally {
    await context.close();
    server.close();
    server.closeAllConnections();
  }
}
export async function measure() {
  const b = await browser();
  try {
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const report = await tour(b);
      console.log(JSON.stringify(report));
      runs.push(report);
    }
    console.table(summarize(runs));
  } finally {
    await b.close();
  }
}
