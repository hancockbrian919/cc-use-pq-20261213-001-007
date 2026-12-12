import { node, api } from "./ui.js";
const get = (selector) => document.querySelector(selector);
const list = get("#list");
const panel = get("article");
const status = get("[role=status]");
let chosen = null,
  generation = 0,
  limit = 20;
function paint() {
  const term = get("#find").value.trim().toUpperCase();
  const visible = rows.filter((item) => item.search.includes(term));
  get("#count").textContent = visible.length + " 份询单";
  get("#more").hidden = visible.length <= limit;
  list.replaceChildren(
    ...visible.slice(0, limit).map(({ request, labels }) => {
      const button = node(
        "button",
        request.id + " · " + request.count + " 件",
        { onclick: () => open(request) },
      );
      button.append(node("small", labels));
      button.setAttribute(
        "aria-current",
        String(request.id === chosen),
      );
      return button;
    }),
  );
}
function open(request, group = false) {
  chosen = request?.id;
  paint();
  const turn = ++generation;
  const current = () => turn === generation;
  panel.replaceChildren();
  const notice = (text) => {
    if (current()) status.textContent = text;
  };
  notice("正在读取…");
  const context = { panel, current, notice, open, operations, api };
  async function show() {
    const feature = group
      ? await import("./joint.js")
      : request
        ? await import("./estimate.js")
        : await import("./register.js");
    if (!current()) return;
    notice("");
    await feature.render(context, group ? rows : request);
  }
  show().catch((error) => {
    if (current()) {
      notice(error.message);
      panel.replaceChildren(
        node("button", "重试", { onclick: () => open(request, group) }),
      );
    }
  });
}
let rows = [],
  operations = {};
async function start() {
  const data = await api("/queue");
  operations = data.operations;
  rows = data.requests.map((request) => {
    const labels = request.steps
      .map((s) => operations[s.code])
      .join(" → ");
    return { request, labels, search: request.id + " " + labels };
  });
  get("#more").onclick = () => {
    limit += 20;
    paint();
  };
  get("#find").oninput = () => {
    limit = 20;
    paint();
  };
  get("#joint").onclick = () => open(null, true);
  get("#orders").onclick = () => open();
  paint();
  performance.mark("queue-visible");
}
start().catch((error) => {
  status.textContent = error.message;
});
