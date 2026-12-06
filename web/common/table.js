import { element } from './dom.js';
export function drawTable(host, headers, rows) {
  const table = element('table');
  const body = element('tbody');
  const head = element('thead');
  const titleRow = element('tr');
  titleRow.append(...headers.map(value => element('th', value, { scope: 'col' })));
  head.append(titleRow);
  for (const values of rows) {
    const row = element('tr');
    row.append(...values.map(value => element('td', value ?? '—')));
    body.append(row);
  }
  table.append(head, body);
  host.replaceChildren(table);
}
