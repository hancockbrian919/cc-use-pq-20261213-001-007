import { node, grid, command } from "./ui.js";
export async function render({ panel, notice, api, open, current }) {
  const { revision, orders } = await api("/orders");
  if (!current()) return;
  const active = orders.filter((x) => x.state === "active");
  const hours = active
    .flatMap((x) => x.steps)
    .reduce((n, s) => n + s.hours, 0);
  const total = active.reduce((n, o) => n + o.total, 0);
  const filter = node("input", "", { type: "checkbox" });
  const label = node("label", "仅看生效订单");
  label.prepend(filter);
  const content = node("div");
  panel.replaceChildren(
    node("h1", "承诺簿 · " + revision),
    node(
      "p",
      active.length + " 单生效 / " + hours + " 工时 / ¥" + total,
    ),
    label,
    content,
  );
  function row(order) {
    const view = node("button", order.id, {
      onclick: () => open(order.request),
    });
    const release = node("button", "释放 " + order.id);
    const action = command("release", {
      id: order.id,
      revision: order.revision,
    });
    release.onclick = async () => {
      release.disabled = true;
      try {
        await api("/act", action);
        if (current()) open();
      } catch (error) {
        notice(error.message);
        release.disabled = false;
      }
    };
    const details = node("details");
    details.append(node("summary", order.steps.length + " 道"));
    for (const step of order.steps)
      details.append(
        node(
          "p",
          step.name + " 第" + step.shift + "班 " + step.hours + "小时",
        ),
      );
    return [
      view,
      order.request.count,
      order.end,
      order.total,
      details,
      order.state === "active" ? release : "已释放",
    ];
  }
  function show() {
    const source = filter.checked ? active : orders;
    content.replaceChildren(
      source.length
        ? grid(
            ["订单", "件数", "完工班", "费用", "安排", "状态"],
            source
              .slice()
              .sort((a, b) => b.revision - a.revision)
              .map(row),
          )
        : node("p", "暂无记录"),
    );
  }
  filter.onchange = show;
  show();
  performance.mark("register-visible");
}
