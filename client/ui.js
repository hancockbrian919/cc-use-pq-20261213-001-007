export function node(tag, text = "", props = {}) {
  const el = document.createElement(tag);
  el.textContent = text;
  Object.assign(el, props);
  return el;
}
export function grid(head, rows) {
  const table = node("table");
  const tr = node("tr");
  for (const value of head) tr.append(node("th", value));
  table.createTHead().append(tr);
  const body = table.createTBody();
  for (const row of rows) {
    const item = body.insertRow();
    for (const value of row) {
      const cell = item.insertCell();
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value;
    }
  }
  return table;
}
export async function api(path, body) {
  const response = await fetch(
    path,
    body
      ? {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "content-type": "application/json" },
        }
      : {},
  );
  const value = await response.json();
  if (!response.ok) throw Error(value.error);
  return value;
}
export function command(action, data) {
  return {
    action,
    key: "K" + crypto.randomUUID().replaceAll("-", "").slice(0, 30),
    ...data,
  };
}
