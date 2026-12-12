import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Book } from "../desk/book.js";
import { openDesk } from "../desk/file.js";
import { park, inquiries } from "../workshop/park.js";
import { service } from "../serve.js";
import { packageSite } from "../pack.js";
import { once } from "node:events";
const [a, b, c] = inquiries();
function confirm(book, request, key) {
  return {
    action: "book",
    request,
    token: book.preview(request).token,
    key,
  };
}
function group(book) {
  const requests = [a, b];
  return {
    action: "group",
    key: "multi",
    requests,
    token: book.joint(requests).token,
  };
}
function release(order, key) {
  return {
    action: "release",
    id: order.id,
    revision: order.revision,
    key,
  };
}
test("同版两份试排，确认后旧报价失效，释放与重签不混淆", () => {
  const book = new Book(park());
  const first = confirm(book, a, "one");
  const second = confirm(book, b, "two");
  const before = book.availability();
  const receipt = book.apply(first);
  const step = receipt.order.steps[0];
  const free = (stock) => stock.get(step.machine).get(step.shift);
  assert.equal(free(book.availability()), free(before) - step.hours);
  assert.equal(book.preview(a).reason, "订单已确认");
  assert.throws(() => book.apply(second), /报价失效/);
  assert.equal(book.list().revision, 1);
  const cancel = release(receipt.order, "cancel");
  book.apply(cancel);
  assert.equal(free(book.availability()), free(before));
  assert.equal(book.list().orders[0].state, "released");
  const next = book.apply(confirm(book, a, "next"));
  assert.equal(next.order.revision, 3);
  assert.throws(
    () => book.apply({ ...cancel, key: "other" }),
    /已变更/,
  );
  assert.equal(book.apply(cancel).revision, 2);
  assert.equal(book.list().orders[0].revision, 3);
});
test("业务流水重试返回首次回执且不泄露可变对象", () => {
  const book = new Book(park());
  const input = confirm(book, a, "once");
  const receipt = book.apply(input);
  const expected = structuredClone(receipt);
  receipt.order.total = 0;
  receipt.order.steps.pop();
  assert.deepEqual(book.apply(input), expected);
  assert.deepEqual(book.list().orders[0], expected.order);
  assert.throws(
    () => book.apply({ ...input, token: "different" }),
    /流水号/,
  );
  assert.equal(book.list().revision, 1);
});
test("联排争用失败不产生部分承诺", () => {
  const book = new Book(park());
  const offer = group(book);
  book.apply(confirm(book, c, "other"));
  const before = book.list();
  assert.throws(() => book.apply(offer), /联排条件/);
  assert.deepEqual(book.list(), before);
  const revised = group(book);
  const receipt = book.apply(revised);
  assert.equal(receipt.orders.length, 2);
  assert.ok(receipt.orders.every((order) => order.revision === 2));
  assert.deepEqual(book.apply(revised), receipt);
  assert.throws(() => book.joint([b, c]), /已有承诺/);
  assert.equal(book.list().orders.length, 3);
  book.apply(release(receipt.orders[0], "free"));
  assert.equal(
    book.list().orders.filter((x) => x.state === "active").length,
    2,
  );
});
test("写入失败保持原有可用班次，同一联排可重试", () => {
  let fail = true;
  const log = [];
  const book = new Book(park(), [], (event) => {
    if (fail) throw Error("存储失败");
    log.push(event);
  });
  const input = group(book);
  const slots = book.availability();
  assert.throws(() => book.apply(input), /存储失败/);
  assert.deepEqual(book.availability(), slots);
  assert.equal(book.list().revision, 0);
  fail = false;
  const receipt = book.apply(input);
  book.apply(release(receipt.orders[0], "remove"));
  const recovered = new Book(park(), log);
  assert.deepEqual(recovered.list(), book.list());
  assert.deepEqual(recovered.availability(), book.availability());
  assert.deepEqual(recovered.apply(input), receipt);
  assert.equal(log.length, 2);
  log[1].hash = "invalid";
  assert.throws(() => new Book(park(), log), /历史记录/);
});
test("文件承诺簿重开后可回读并继续追加，损坏时拒绝空簿启动", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "book-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "orders.ledger");
  const first = openDesk(park(), file);
  const input = confirm(first, a, "r");
  const r = first.apply(input);
  const second = openDesk(park(), file);
  assert.deepEqual(second.apply(input), r);
  second.apply(release(r.order, "r2"));
  const last = openDesk(park(), file);
  assert.equal(last.list().orders[0].state, "released");
  assert.equal(last.list().revision, 2);
  writeFileSync(file, "{");
  assert.throws(() => openDesk(park(), file), SyntaxError);
});
test("通过公开入口竞争最后一版报价，客户端可重新试排", async (t) => {
  const out = mkdtempSync(join(tmpdir(), "site-"));
  packageSite("client", out);
  const book = new Book(park());
  const server = service(book, out).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
    rmSync(out, { recursive: true });
  });
  const root = "http://127.0.0.1:" + server.address().port;
  const post = (path, body) =>
    fetch(root + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const [quote1, quote2] = await Promise.all(
    [a, b].map(async (request) =>
      (await post("/quote", request)).json(),
    ),
  );
  const commit = (q) =>
    post("/act", {
      action: "book",
      key: q.request.id,
      request: q.request,
      token: q.token,
    });
  const results = await Promise.all([commit(quote1), commit(quote2)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const [win, loss] = results[0].ok ? [a, b] : [b, a];
  const outstanding = await (await fetch(root + "/orders")).json();
  assert.equal(outstanding.orders[0].id, win.id);
  const retry = await (await post("/quote", loss)).json();
  assert.notEqual(
    retry.token,
    results[0].ok ? quote2.token : quote1.token,
  );
  assert.equal((await commit(retry)).status, 200);
  assert.equal(book.list().orders.length, 2);
  assert.equal((await post("/joint", [a, b])).status, 409);
  assert.equal((await fetch(root + "/desk/book.js")).status, 404);
  assert.equal((await post("/quote", { ...a, count: -1 })).status, 409);
});
