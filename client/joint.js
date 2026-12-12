import { node, grid, command } from "./ui.js";
export function render({ api, panel, notice, current, open }, rows) {
  const chosen = new Map();
  const input = node("select", "", { ariaLabel: "询单" });
  for (const { request, labels } of rows)
    input.add(new Option(request.id + " " + labels, request.id));
  const preview = node("button", "对照联排");
  const result = node("div");
  const list = node("div");
  const add = node("button", "加入");
  const bar = node("div", "", { className: "row" });
  let turn = 0;
  bar.append(input, add, preview);
  panel.replaceChildren(
    node("h1", "联排询单"),
    node(
      "p",
      "选 2 至 4 份询单。逐一比较各个受理顺序，按原始询单试排，整组确认后可逐单释放。",
    ),
    bar,
    list,
    result,
  );
  function invalidate() {
    turn++;
    result.replaceChildren();
    notice("");
    add.disabled = chosen.size >= 4;
    preview.disabled = chosen.size < 2;
    list.replaceChildren(
      grid(
        ["编号", "批量", "工艺", "截止班", "优先", "操作"],
        [...chosen.values()].map(({ request, labels }) => {
          const remove = node("button", "移除 " + request.id);
          remove.onclick = () => {
            chosen.delete(request.id);
            invalidate();
          };
          return [
            request.id,
            request.count,
            labels,
            request.due,
            request.priority === "cost" ? "低价" : "早交",
            remove,
          ];
        }),
      ),
    );
  }
  add.onclick = () => {
    if (chosen.has(input.value)) {
      notice("这份需求已在列表");
      return;
    }
    chosen.set(
      input.value,
      rows.find((x) => x.request.id === input.value),
    );
    if (input.selectedIndex < input.length - 1) input.selectedIndex++;
    invalidate();
  };
  preview.onclick = async () => {
    const id = ++turn;
    const live = () => current() && id === turn;
    notice("正在比较受理顺序…");
    result.replaceChildren();
    try {
      const response = await api(
        "/joint",
        [...chosen.values()].map((x) => x.request),
      );
      if (!live()) return;
      const { winner, failures, requests, token, evaluated } = response;
      notice("可完整排入的顺序有 " + evaluated + " 种");
      if (winner) {
        const accept = node("button", "整组确认");
        const action = command("group", { requests, token });
        const plan = winner.orders.map((x) => [
          x.id,
          x.steps
            .map((step) => step.machine + " · " + step.shift)
            .join(" → "),
          x.end,
          x.total,
        ]);
        result.append(
          node(
            "h2",
            "总价 ¥" +
              winner.cost +
              " · 第 " +
              winner.finish +
              " 班收尾",
          ),
          grid(["顺序", "工位与班次", "完工班", "费用"], plan),
          accept,
        );
        accept.onclick = async () => {
          if (!live()) return;
          const controls = [
            ...panel.querySelectorAll("button,select"),
          ].filter((x) => !x.disabled);
          controls.forEach((x) => (x.disabled = true));
          try {
            await api("/act", action);
            if (live()) open();
          } catch (error) {
            if (live()) {
              controls.forEach((x) => (x.disabled = false));
              notice(error.message);
            }
          }
        };
      } else result.append(node("h2", "按当前各单策略未找到可用顺序"));
      if (failures.length) {
        const rejected = node("details");
        rejected.append(
          node("summary", "查看排入受阻的环节"),
          grid(
            ["已安排", "卡住的订单", "第几道", "原因"],
            failures.map((x) => [
              x.prefix.join("、") || "无",
              x.id,
              x.blocked + 1,
              x.reason,
            ]),
          ),
        );
        result.append(rejected);
      }
      performance.mark("joint-visible");
    } catch (error) {
      if (live()) notice(error.message);
    }
  };
  invalidate();
}
