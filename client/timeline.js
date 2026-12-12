export function draw(request, steps) {
  const width = 720;
  const left = 112;
  const unit = (width - left) / (request.due - request.start + 1);
  function svg(tag, attrs) {
    const el = document.createElementNS(
      "http://www.w3.org/2000/svg",
      tag,
    );
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  }
  const height = steps.length * 36 + 48;
  const chart = svg("svg", {
    viewBox: [0, 0, width, height].join(" "),
    role: "img",
    "aria-label": "班次安排，橙色为跨区转运",
  });
  function text(x, y, value) {
    const t = svg("text", { x, y, fill: "#15353d", "font-size": 14 });
    t.textContent = value;
    chart.append(t);
  }
  const pos = (s) => left + (s - request.start) * unit;
  text(0, 20, "班次");
  for (let s = request.start; s <= request.due; s++) {
    const x = pos(s);
    chart.append(
      svg("line", {
        x1: x,
        x2: x,
        y1: 24,
        y2: height,
        stroke: "#dfebe7",
      }),
    );
    if ((s - request.start) % Math.ceil(24 / unit) === 0)
      text(x, 20, s);
  }
  for (const [i, step] of steps.entries()) {
    const y = i * 36 + 34;
    text(0, y + 16, step.machine);
    const x = pos(step.shift);
    if (step.freight)
      chart.append(
        svg("rect", {
          x: x - unit,
          y,
          width: unit,
          height: 22,
          fill: "#f4a640",
        }),
      );
    const rect = svg("rect", {
      x,
      y,
      width: unit * 0.95,
      height: 22,
      fill: "#17635c",
      rx: 3,
    });
    const title = svg("title", {});
    title.textContent = step.name + " · " + step.hours + " 小时";
    rect.append(title);
    chart.append(rect);
  }
  return chart;
}
