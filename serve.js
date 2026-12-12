import { createServer } from "node:http";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { inquiries, park, operations } from "./workshop/park.js";
import { openDesk } from "./desk/file.js";
import { requireRule } from "./workshop/qualification.js";
import { Book } from "./desk/book.js";
async function payload(req) {
  const data = [];
  let size = 0;
  requireRule(
    req.headers["content-type"] === "application/json",
    "仅接受 JSON",
  );
  for await (const piece of req) {
    size += piece.length;
    requireRule(size <= 32768, "请求过大");
    data.push(piece);
  }
  return JSON.parse(Buffer.concat(data).toString());
}
export function service(book = new Book(park()), out = "dist") {
  const requests = inquiries();
  const files = JSON.parse(readFileSync(out + "/manifest.json"));
  const assets = new Set(Object.values(files).map((x) => x.url));
  return createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname;
    function reply(status, item) {
      res.writeHead(status, {
        "content-type": "application/json;charset=utf-8",
        "cache-control": "no-store",
      });
      res.end(JSON.stringify(item));
    }
    try {
      if (req.method === "POST") {
        const data = await payload(req);
        if (path === "/joint") return reply(200, book.joint(data));
        if (path === "/quote") return reply(200, book.preview(data));
        if (path === "/act") return reply(200, book.apply(data));
      }
      if (req.method !== "GET")
        return reply(405, { error: "不支持的请求" });
      if (path === "/queue")
        return reply(200, { requests, operations });
      if (path === "/orders") return reply(200, book.list());
      const script = assets.has(path);
      if (!script && path !== "/" && path !== "/style.css")
        return reply(404, { error: "不存在" });
      const zipped =
        script && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
      const file = path === "/" ? "/index.html" : path;
      const body = readFileSync(out + file + (zipped ? ".gz" : ""));
      res.setHeader(
        "content-type",
        (script
          ? "text/javascript"
          : path === "/"
            ? "text/html"
            : "text/css") + ";charset=utf-8",
      );
      res.setHeader(
        "cache-control",
        script ? "public,max-age=31536000,immutable" : "no-cache",
      );
      if (script) res.setHeader("vary", "Accept-Encoding");
      if (zipped) res.setHeader("content-encoding", "gzip");
      res.end(body);
    } catch (error) {
      if (
        error instanceof RangeError ||
        error instanceof TypeError ||
        error instanceof SyntaxError
      )
        return reply(409, { error: error.message });
      console.error(error);
      reply(500, { error: "服务暂时不可用，请核对承诺簿" });
    }
  });
}
if (process.argv[1] === resolve("serve.js")) {
  const port = Number(process.env.PORT || 4173);
  service(openDesk(park(), "orders.ledger")).listen(
    port,
    "127.0.0.1",
    () => console.log("http://127.0.0.1:" + port),
  );
}
