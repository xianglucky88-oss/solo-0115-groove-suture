export function element(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = String(text);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}
export function field(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`页面缺少 ${id}`);
  return node;
}
