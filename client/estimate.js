import { node, grid, command } from "./ui.js";
import { draw } from "./timeline.js";
function editor(request, run) {
  const form = node("form");
  const fields = {};
  for (const [key, title, cap] of [
    ["count", "件数", 10000],
    ["start", "首班", 90],
    ["due", "截止班", 90],
  ]) {
    const label = node("label", title);
    const input = node("input", "", {
      type: "number",
      min: 1,
      max: cap,
      required: true,
      value: request[key],
      name: key,
    });
    fields[key] = input;
    label.append(input);
    form.append(label);
  }
  const select = node("select", "", { name: "priority" });
  select.add(new Option("成本优先", "cost"));
  select.add(new Option("交期优先", "speed"));
  select.value = request.priority;
  form.append(select, node("button", "试排"));
  form.onsubmit = (event) => {
    event.preventDefault();
    const next = { ...request, priority: select.value };
    for (const [key, input] of Object.entries(fields))
      next[key] = input.valueAsNumber;
    run(next);
  };
  return form;
}
function options(matrix, operations) {
  return matrix.map(({ code, options }, i) => {
    const box = node("details");
    const available = options.filter((o) => o.shifts.length);
    box.append(
      node(
        "summary",
        i +
          1 +
          " · " +
          (operations[code] ?? code) +
          " / " +
          available.length +
          " 个候选工位",
      ),
    );
    box.ontoggle = () => {
      if (!box.open || box.children.length > 1) return;
      const rows = options.map(({ name, reason, hours, shifts }) => [
        name,
        reason,
        hours ?? "—",
        shifts.join("、") || "—",
      ]);
      box.append(grid(["工位", "资格", "工时", "空班"], rows));
    };
    return box;
  });
}
export async function render(
  { panel, api, notice, current, open, operations },
  request,
) {
  const result = node("div");
  let attempt = 0;
  const form = editor(request, preview);
  form.oninput = () => {
    ++attempt;
    result.replaceChildren();
    notice("条件已变更，请试排");
  };
  panel.replaceChildren(node("h1", request.id + " 试排"), form, result);
  async function preview(input) {
    const id = ++attempt;
    const live = () => current() && id === attempt;
    result.replaceChildren();
    notice("核对班次…");
    try {
      const quote = await api("/quote", input);
      if (!live()) return;
      const { offer, reason, matrix, token, revision } = quote;
      notice("承诺簿版本 " + revision);
      if (offer) {
        const summary = node(
          "h2",
          "第 " + offer.end + " 班完工 · ¥" + offer.total,
        );
        const commit = node("button", "确认占用");
        const action = command("book", {
          token,
          request: quote.request,
        });
        commit.onclick = async () => {
          if (!live()) return;
          commit.disabled = true;
          for (const el of form.elements) el.disabled = true;
          try {
            await api("/act", action);
            if (live()) open();
          } catch (error) {
            if (live()) {
              notice(error.message);
              commit.disabled = false;
              for (const el of form.elements) el.disabled = false;
            }
          }
        };
        const rows = offer.steps.map((s) => [
          operations[s.code],
          s.name,
          s.shift,
          s.hours,
          s.cost,
          s.freight,
        ]);
        result.append(
          summary,
          draw(quote.request, offer.steps),
          grid(
            ["工序", "工位", "班次", "工时", "加工费", "转运费"],
            rows,
          ),
          commit,
        );
      } else result.append(node("h2", reason));
      result.append(...options(matrix, operations));
      performance.mark("schedule-visible");
    } catch (error) {
      if (live()) notice(error.message);
    }
  }
  await preview(request);
}
