import { SCOREBOOK } from './scorebook.js';

const headings = ['分组', '牌型', '闲家点胡', '庄家点胡', '大包', '包庄', '闲家自摸', '庄家自摸'];
export function scoreSheet() {
  const groups = new Map();
  for (const [key, [group, label, ...cells]] of Object.entries(SCOREBOOK)) {
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push({ key, label, cells });
  }
  const body = [...groups]
    .map(
      ([group, rows]) =>
        `<tbody>${rows
          .map(
            ({ key, label, cells }, i) =>
              `<tr data-score="${key}">${i === 0 ? `<th scope="rowgroup" rowspan="${rows.length}">${group}</th>` : ''}
    <th scope="row">${label}</th>${cells.map((cell) => `<td>${Array.isArray(cell) ? cell.join('/') : cell}</td>`).join('')}</tr>`,
          )
          .join('')}</tbody>`,
    )
    .join('');
  return `<div class="score-paper"><h2>榆次麻将 · 牌局点数表</h2>
    <div class="score-scroll"><table class="point-table"><thead><tr>${headings.map((title) => `<th scope="col">${title}</th>`).join('')}</tr></thead>${body}</table></div>
    <div class="score-key">闲家三数依次为两闲家、庄家各付。庄家一数为三闲家各付。大包给闲家，包庄给庄家。</div></div>`;
}
