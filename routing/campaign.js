import { schedule, normalize, inspect } from "./search.js";
import { requireRule } from "../workshop/qualification.js";
function deduct(stock, steps) {
  const changed = new Map(stock);
  for (const { machine, shift, hours } of steps) {
    const slots = new Map(changed.get(machine));
    slots.set(shift, slots.get(shift) - hours);
    changed.set(machine, slots);
  }
  return changed;
}
export function estimateGroup(floor, stock, inputs) {
  requireRule(
    Array.isArray(inputs) && inputs.length >= 2 && inputs.length <= 4,
    "联排需要二到四份需求",
  );
  const requests = inputs.map(normalize);
  requireRule(
    new Set(requests.map((r) => r.id)).size === requests.length,
    "重复订单",
  );
  const failures = [];
  let winner = null;
  let evaluated = 0;
  function search(remaining, available, orders, cost, finish) {
    if (!remaining.length) {
      evaluated++;
      const ids = orders.map((o) => o.id).join(" / ");
      const candidate = { cost, finish, ids, orders };
      if (
        !winner ||
        cost < winner.cost ||
        (cost === winner.cost &&
          (finish < winner.finish ||
            (finish === winner.finish && ids < winner.ids)))
      )
        winner = candidate;
      return;
    }
    for (const request of remaining) {
      const { offer, reason, blocked } = schedule(
        floor,
        available,
        request,
      );
      if (!offer) {
        failures.push({
          prefix: orders.map((x) => x.id),
          id: request.id,
          reason,
          blocked,
        });
        continue;
      }
      const order = { id: request.id, request, ...offer };
      const verified = inspect(floor, available, request, order.steps);
      search(
        remaining.filter((x) => x !== request),
        deduct(available, offer.steps),
        orders.concat(order),
        cost + verified,
        Math.max(finish, offer.end),
      );
    }
  }
  search(requests, stock, [], 0, 0);
  return { winner, evaluated, failures, requests };
}
