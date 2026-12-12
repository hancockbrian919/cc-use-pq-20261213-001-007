import { catalogue } from "./qualification.js";
export const operations = {
  cut: "下料",
  turn: "车削",
  finish: "精磨",
  check: "检测",
  weld: "焊接",
  coat: "涂层",
};
export function park(size = 36) {
  const codes = Object.keys(operations);
  return catalogue(
    Array.from({ length: size }, (_, i) => {
      const zone = ["river", "north", "east"][Math.floor(i / 6) % 3];
      const label = { north: "北厂", east: "东厂", river: "滨河" }[
        zone
      ];
      const code = codes[i % 6];
      const skills = [{ code, grade: 3 + (i % 3), units: 6 + (i % 5) }];
      if (i % 4 === 0)
        skills.push({ code: codes[(i + 1) % 6], grade: 2, units: 4 });
      const slots = [];
      for (let s = 1; s <= 30; s++) {
        if ((i + s) % 9 !== 0)
          slots.push([s, (i + s) % 7 === 0 ? 4 : 8]);
      }
      return {
        id: "M" + (100 + i),
        name: label + " · " + operations[code] + " " + (100 + i),
        zone,
        skills,
        slots,
        rate: 45 + ((i * 13) % 37),
      };
    }),
  );
}
export function inquiries() {
  const recipes = [
    ["cut", "turn", "finish", "check"],
    ["cut", "weld", "coat"],
    ["turn", "check"],
    ["finish", "coat", "check"],
  ];
  return Array.from({ length: 240 }, (_, i) => ({
    id: "R" + (1001 + i),
    count: 18 + (i % 20),
    start: 1 + (i % 10),
    due: 10 + (i % 21),
    steps: recipes[i % recipes.length].map((code, k) => ({
      code,
      grade: 1 + ((i + k) % 3),
      setup: k % 2,
    })),
    priority: i % 2 ? "speed" : "cost",
  }));
}
