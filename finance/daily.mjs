import {fmt} from './engine.mjs?v=20261118-funds1';

const characters = {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'};
const escape = value => String(value ?? '').replace(/[&<>"']/g, ch => characters[ch]);
const dayFormat = new Intl.DateTimeFormat('zh-CN', {
  year:'numeric', month:'long', day:'numeric', weekday:'long', timeZone:'UTC'
});

export function dailySpending(records, isoDay) {
  const summary = {date:isoDay, expense:0, buy:0, expenses:[], buys:[], categories:[]};
  const byCategory = new Map();
  for (const record of records) {
    if (record.date !== isoDay) continue;
    if (record.kind === 'buy') {
      summary.buy += record.amount;
      summary.buys.push(record);
    } else if (record.kind === 'expense') {
      // The daily cash view uses the full payment on its date, including prepaid expenses.
      summary.expense += record.amount;
      summary.expenses.push(record);
      const name = record.category || '其它生活支出';
      const category = byCategory.get(name) || {name, amount:0, count:0};
      category.amount += record.amount;
      category.count++;
      byCategory.set(name,category);
    }
  }
  summary.categories = [...byCategory.values()].sort((a,b) => b.amount - a.amount || a.name.localeCompare(b.name,'zh-CN'));
  return summary;
}

function ledgerRow(title, metadata, amount) {
  return `<li class="daily-row"><div class="daily-name"><strong>${escape(title)}</strong>
    <small>${escape(metadata.filter(Boolean).join(' / '))}</small></div>
    <span class="daily-amount">${fmt(amount)}</span></li>`;
}

export function dailyPanel(records, isoDay) {
  const day = dailySpending(records,isoDay);
  const heading = dayFormat.format(new Date(isoDay + 'T12:00:00Z'));
  const categoryRows = day.categories.map(category =>
    ledgerRow(category.name,[category.count + ' 笔'],category.amount)
  ).join('');
  const expenseRows = day.expenses.map(record =>
    ledgerRow(record.category || '其它生活支出',[
      record.account, record.note, record.months > 1 ? `按月分摊 ${record.months} 个月` : ''
    ],record.amount)
  ).join('');
  const buyRows = day.buys.map(record =>
    ledgerRow(record.instrument || record.category,[record.account,record.note],record.amount)
  ).join('');
  return `<div class="daily-summary">
    <div class="daily-headline"><h3><time datetime="${escape(isoDay)}">${escape(heading)}</time></h3>
      <div class="daily-total"><span>当日生活开销</span><strong>${fmt(day.expense)}</strong><small>${day.expenses.length} 笔</small></div>
    </div>
    ${expenseRows ? `<div class="daily-columns">
      <section class="daily-breakdown"><h4>分类合计</h4><ul>${categoryRows}</ul></section>
      <section class="daily-ledger"><h4>逐笔支出</h4><ul>${expenseRows}</ul></section>
    </div>` : '<p class="daily-empty">这一天暂无生活支出记录。</p>'}
    ${buyRows ? `<section class="daily-investments"><div class="daily-invest-head"><h4>当日投资买入</h4>
      <strong>${fmt(day.buy)}</strong></div><ul>${buyRows}</ul></section>` : ''}
  </div>`;
}
