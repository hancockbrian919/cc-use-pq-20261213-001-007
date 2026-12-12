export function requireRule(ok, message) {
  if (!ok) throw new RangeError(message);
}
export function integer(value, field, limit = 10000, min = 1) {
  requireRule(
    Number.isSafeInteger(value) && value >= min && value <= limit,
    field + "超出范围",
  );
  return value;
}
export function symbol(value) {
  requireRule(
    typeof value === "string" &&
      /^[a-zA-Z][A-Za-z0-9_-]{0,31}$/.test(value),
    "无效编号",
  );
  return value;
}
export function catalogue(input) {
  const byId = new Map();
  requireRule(Array.isArray(input) && input.length > 0, "缺少工位");
  for (const { id, name, skills, slots, rate, zone } of input) {
    symbol(id);
    symbol(zone);
    requireRule(!byId.has(id), "工位重复");
    requireRule(
      typeof name === "string" && name.trim(),
      "缺少工位名称",
    );
    const qualified = new Map();
    for (const { code, grade, units } of skills) {
      symbol(code);
      requireRule(!qualified.has(code), "资质重复");
      qualified.set(code, {
        grade: integer(grade, "等级", 5),
        units: integer(units, "产能"),
      });
    }
    requireRule(qualified.size, "无资质");
    const calendar = new Map();
    for (const [shift, hours] of slots) {
      integer(shift, "班次", 90);
      requireRule(!calendar.has(shift), "班次重复");
      calendar.set(shift, integer(hours, "开机时长", 8));
    }
    byId.set(id, {
      id,
      name,
      zone,
      qualified,
      calendar,
      rate: integer(rate, "工时费"),
    });
  }
  return byId;
}
export function eligibility(station, step, count) {
  const cap = station.qualified.get(step.code);
  if (!cap) return { reason: "不支持此工艺" };
  if (cap.grade < step.grade) return { reason: "精度不足" };
  const hours = Math.ceil(count / cap.units) + step.setup;
  if (hours > 8) return { reason: "单班无法完工" };
  return { hours, cost: hours * station.rate };
}
export function balance(floor, orders) {
  const stock = new Map();
  for (const machine of floor.values())
    stock.set(machine.id, new Map(machine.calendar));
  for (const { state, steps } of orders) {
    if (state === "released") continue;
    for (const { machine, shift, hours } of steps) {
      const slots = stock.get(machine);
      requireRule(slots?.has(shift), "班次不存在");
      const free = slots.get(shift) - integer(hours, "占用", 8);
      requireRule(free >= 0, "班次超额");
      slots.set(shift, free);
    }
  }
  return stock;
}
export function diagnostics(floor, stock, request) {
  return request.steps.map((step) => {
    const options = [];
    for (const m of floor.values()) {
      const quote = eligibility(m, step, request.count);
      const shifts = [];
      if (!quote.reason) {
        for (const [shift, free] of stock.get(m.id)) {
          if (
            shift >= request.start &&
            shift <= request.due &&
            free >= quote.hours
          )
            shifts.push(shift);
        }
      }
      options.push({
        id: m.id,
        name: m.name,
        ...quote,
        shifts,
        reason: quote.reason ?? (shifts.length ? "可用" : "窗口无余量"),
      });
    }
    return { code: step.code, options };
  });
}
