import {
  requireRule,
  integer,
  symbol,
  eligibility,
  diagnostics,
} from "../workshop/qualification.js";
export function normalize(raw) {
  requireRule(
    raw &&
      Array.isArray(raw.steps) &&
      raw.steps.length >= 1 &&
      raw.steps.length <= 8,
    "工艺数无效",
  );
  const start = integer(raw.start, "最早班", 90);
  const due = integer(raw.due, "交期", 90, start);
  const steps = raw.steps.map(({ code, grade, setup }) => ({
    code: symbol(code),
    grade: integer(grade, "精度", 5),
    setup: integer(setup, "准备工时", 7, 0),
  }));
  const priority = raw.priority ?? "cost";
  requireRule(["speed", "cost"].includes(priority), "排序策略错误");
  return {
    id: symbol(raw.id),
    count: integer(raw.count, "批量"),
    start,
    due,
    steps,
    priority,
  };
}
function compare(a, b, priority) {
  const time = a.end - b.end;
  const price = a.total - b.total;
  return (
    (priority === "cost" ? price || time : time || price) ||
    a.moves - b.moves ||
    a.signature.localeCompare(b.signature, "en")
  );
}
export function transit(previous, next) {
  if (!previous || previous.zone === next.zone)
    return { gap: 0, fee: 0 };
  return { gap: 1, fee: 120 };
}
export function schedule(floor, stock, request) {
  const matrix = diagnostics(floor, stock, request);
  let frontier = [
    {
      steps: [],
      total: 0,
      end: request.start - 1,
      moves: 0,
      signature: "",
    },
  ];
  for (const [index, stage] of matrix.entries()) {
    const next = new Map();
    for (const station of stage.options) {
      if (!station.shifts.length) continue;
      const m = floor.get(station.id);
      for (const prior of frontier) {
        const change = transit(prior.last, m);
        // 相同前缀在同一工位越早完工越好，等待没有额外费用。
        const shift = Math.min(
          ...station.shifts.filter((x) => x > prior.end + change.gap),
        );
        if (!Number.isFinite(shift)) continue;
        const step = {
          index,
          machine: m.id,
          name: m.name,
          code: stage.code,
          shift,
          hours: station.hours,
          cost: station.cost,
          freight: change.fee,
        };
        const path = {
          steps: [...prior.steps, step],
          last: m,
          end: shift,
          total: prior.total + step.cost + step.freight,
          moves: prior.moves + change.gap,
          signature: prior.signature + "/" + m.id + "@" + shift,
        };
        const key = m.zone + ":" + shift;
        if (
          !next.has(key) ||
          compare(path, next.get(key), request.priority) < 0
        )
          next.set(key, path);
      }
    }
    if (!next.size)
      return {
        matrix,
        blocked: index,
        reason: stage.options.some((x) => x.shifts.length)
          ? "前序或跨区转运挤占交期"
          : "无合格空班",
      };
    frontier = [...next.values()];
  }
  const [{ steps, total, end, moves, signature }] = frontier.sort(
    (a, b) => compare(a, b, request.priority),
  );
  return { matrix, offer: { steps, total, end, moves, signature } };
}
export function inspect(floor, stock, request, steps) {
  requireRule(steps.length === request.steps.length, "工序不完整");
  let end = request.start - 1,
    last,
    total = 0;
  for (const [index, step] of steps.entries()) {
    const machine = floor.get(step.machine);
    requireRule(
      machine &&
        step.index === index &&
        request.steps[index].code === step.code,
      "工艺顺序错误",
    );
    const expected = eligibility(
      machine,
      request.steps[index],
      request.count,
    );
    requireRule(
      !expected.reason &&
        expected.hours === step.hours &&
        expected.cost === step.cost,
      "资格或计价不符",
    );
    const move = transit(last, machine);
    requireRule(
      step.shift > end + move.gap &&
        step.shift <= request.due &&
        move.fee === step.freight,
      "转运或期限冲突",
    );
    requireRule(
      stock.get(machine.id).get(step.shift) >= step.hours,
      "空班不足",
    );
    end = step.shift;
    last = machine;
    total += step.cost + step.freight;
  }
  return total;
}
