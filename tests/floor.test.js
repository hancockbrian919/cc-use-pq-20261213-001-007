import test from "node:test";
import assert from "node:assert/strict";
import {
  catalogue,
  eligibility,
  balance,
  diagnostics,
} from "../workshop/qualification.js";
import { normalize, schedule, inspect } from "../routing/search.js";
import { estimateGroup } from "../routing/campaign.js";
const a = {
  id: "A",
  name: "甲",
  zone: "west",
  skills: [{ code: "press", grade: 3, units: 4 }],
  slots: [
    [1, 8],
    [2, 5],
    [4, 8],
  ],
  rate: 12,
};
const b = {
  id: "B",
  name: "乙",
  zone: "east",
  skills: [{ code: "polish", grade: 2, units: 6 }],
  slots: [
    [2, 8],
    [3, 8],
  ],
  rate: 22,
};
const c = { ...a, id: "C", zone: "east", rate: 65 };
const cut = { code: "press", grade: 3, setup: 1 };
const finish = { code: "polish", grade: 2, setup: 0 };
const request = {
  id: "Q",
  start: 1,
  due: 4,
  count: 12,
  steps: [cut, finish],
  priority: "cost",
};
const stations = catalogue([a, b, c]);
const stock = balance(stations, []);
test("资格按件数向上取整，包含准备时间", () => {
  const m = stations.get("A");
  assert.deepEqual(eligibility(m, cut, 12), { hours: 4, cost: 48 });
  assert.deepEqual(eligibility(m, cut, 13), { hours: 5, cost: 60 });
  assert.equal(eligibility(m, cut, 28).hours, 8);
  assert.equal(eligibility(m, cut, 29).reason, "单班无法完工");
  assert.equal(eligibility(m, finish, 12).reason, "不支持此工艺");
  assert.equal(
    eligibility(m, { ...cut, grade: 4 }, 12).reason,
    "精度不足",
  );
});
test("重复资质、工位和重复班次均不允许", () => {
  assert.throws(() => catalogue([a, a]), /工位重复/);
  assert.throws(
    () => catalogue([{ ...a, skills: a.skills.concat(a.skills) }]),
    /资质重复/,
  );
  assert.throws(
    () =>
      catalogue([
        {
          ...a,
          slots: [
            [1, 8],
            [1, 1],
          ],
        },
      ]),
    /班次重复/,
  );
  assert.throws(() => catalogue([{ ...b, rate: 0 }]), /工时费/);
  assert.throws(() => catalogue([{ ...b, zone: " " }]), /编号/);
});
test("余量扣减不改变原始日历", () => {
  const steps = [{ machine: "A", shift: 1, hours: 5 }];
  const booked = [
    { state: "active", steps },
    { state: "released", steps },
  ];
  assert.equal(balance(stations, booked).get("A").get(1), 3);
  assert.equal(stations.get("A").calendar.get(1), 8);
  assert.throws(
    () => balance(stations, [booked[0], booked[0]]),
    /超额/,
  );
  const matrix = diagnostics(
    stations,
    balance(stations, booked),
    request,
  );
  assert.deepEqual(matrix[0].options[0].shifts, [2, 4]);
  assert.deepEqual(matrix[1].options[1].shifts, [2, 3]);
  assert.equal(matrix[0].options[1].reason, "不支持此工艺");
});
test("询单必须有实际时间窗与合法工艺", () => {
  assert.deepEqual(normalize(request), request);
  assert.throws(() => normalize({ ...request, due: 0 }), /交期/);
  assert.throws(() => normalize({ ...request, steps: [] }), /工艺数/);
  assert.throws(() => normalize({ ...request, count: 2.1 }), /批量/);
  assert.throws(
    () => normalize({ ...request, priority: "free" }),
    /排序/,
  );
  assert.throws(
    () => normalize({ ...request, steps: [{ ...cut, setup: -1 }] }),
    /准备/,
  );
});
test("低价路线预留跨区班次，赶工选择同区", () => {
  const slow = schedule(stations, stock, request).offer;
  assert.equal(slow.end, 3);
  assert.equal(slow.total, 212);
  assert.equal(slow.moves, 1);
  assert.deepEqual(
    slow.steps.map((s) => s.machine),
    ["A", "B"],
  );
  const rush = schedule(stations, stock, {
    ...request,
    priority: "speed",
  }).offer;
  assert.equal(rush.end, 2);
  assert.equal(rush.moves, 0);
  assert.equal(rush.total, 304);
  assert.equal(
    inspect(stations, stock, request, rush.steps),
    rush.total,
  );
  const fake = structuredClone(slow.steps);
  fake[1].shift = 2;
  assert.throws(() => inspect(stations, stock, request, fake), /转运/);
  fake[1].shift = 3;
  fake[0].hours = 1;
  assert.throws(() => inspect(stations, stock, request, fake), /计价/);
});
test("分清无资格与跨区来不及的失败位置", () => {
  const pair = catalogue([a, b]);
  const short = schedule(pair, balance(pair, []), {
    ...request,
    due: 2,
  });
  assert.equal(short.blocked, 1);
  assert.match(short.reason, /跨区/);
  const large = schedule(pair, balance(pair, []), {
    ...request,
    count: 50,
  });
  assert.equal(large.blocked, 0);
  assert.match(large.reason, /无合格/);
});
test("同班容量共享，先排宽限单会阻塞独占首班的急件", () => {
  const floor = catalogue([a]);
  const initial = balance(floor, []);
  const common = { ...request, steps: [cut], count: 16 };
  const urgent = { ...common, id: "U", due: 1 };
  const result = estimateGroup(floor, initial, [common, urgent]);
  assert.equal(result.evaluated, 1);
  assert.equal(result.winner.ids, "U / Q");
  assert.equal(result.winner.finish, 2);
  assert.deepEqual(result.failures[0].prefix, ["Q"]);
  assert.equal(initial.get("A").get(1), 8);
  assert.equal(
    estimateGroup(floor, initial, [urgent, { ...common, due: 1 }])
      .winner,
    null,
  );
  assert.throws(
    () => estimateGroup(floor, initial, [urgent, urgent]),
    /重复/,
  );
});
test("遍历小日历的所有两段组合，逐日比较最早与最低价路线", () => {
  for (const count of [4, 8, 17, 24, 28]) {
    for (const due of [1, 2, 3, 4]) {
      const alternatives = [];
      for (const station of [a, c]) {
        for (const [start, free] of station.slots) {
          for (const [end, remaining] of b.slots) {
            const change = station.zone !== b.zone;
            const hours = Math.ceil(count / 4) + 1;
            const polish = Math.ceil(count / 6);
            if (
              start + (change ? 1 : 0) >= end ||
              end > due ||
              free < hours ||
              remaining < polish
            )
              continue;
            alternatives.push({
              end,
              total:
                station.rate * hours +
                b.rate * polish +
                (change ? 120 : 0),
            });
          }
        }
      }
      for (const priority of ["speed", "cost"]) {
        const candidate = schedule(stations, stock, {
          ...request,
          priority,
          due,
          count,
        });
        if (!alternatives.length) {
          assert.ok(candidate.reason);
          assert.equal(candidate.offer, undefined);
          continue;
        }
        const { end, total } = candidate.offer;
        assert.ok(
          alternatives.some(
            (item) => item.end === end && item.total === total,
          ),
        );
        const better = alternatives.filter((item) =>
          priority === "speed"
            ? item.end < end || (item.end === end && item.total < total)
            : item.total < total ||
              (item.total === total && item.end < end),
        );
        assert.deepEqual(
          better,
          [],
          JSON.stringify({ count, due, priority }),
        );
      }
    }
  }
});
test("仅后段日历变化时重新计算可行前缀", () => {
  const occupied = balance(stations, [
    { state: "active", steps: [{ machine: "B", shift: 3, hours: 8 }] },
  ]);
  const quote = schedule(stations, occupied, request);
  assert.equal(quote.offer.end, 2);
  assert.equal(quote.offer.steps[0].machine, "C");
  assert.equal(quote.offer.moves, 0);
  const prior = schedule(stations, stock, request);
  assert.throws(
    () => inspect(stations, occupied, request, prior.offer.steps),
    /空班/,
  );
});
