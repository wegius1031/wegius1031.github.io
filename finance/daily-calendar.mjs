import {bounds, fmt, shift} from './engine.mjs?v=20261118-funds1';
import {dailyPanel} from './daily.mjs?v=20261202-days1';

export const firstDay = '1900-01-01';
export const lastDay = '2200-12-31';
const weekdays = ['一','二','三','四','五','六','日'];
const weekIndex = iso => (new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7;

export function validDay(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || iso < firstDay || iso > lastDay) return false;
  const parsed = new Date(iso + 'T12:00:00Z');
  return !isNaN(parsed) && parsed.toISOString().slice(0,10) === iso;
}

export function stepPeriod(iso,period,step) {
  if (period === 'week') return shift(iso,step*7);
  const next = shift(step === 1 ? bounds(iso,'month').end : bounds(iso,'month').start,step);
  const nextEnd = bounds(next,'month').end;
  return next.slice(0,8) + (iso.slice(8) < nextEnd.slice(8) ? iso.slice(8) : nextEnd.slice(8));
}

export function dailyCalendar(records, selected, period, start, end, current) {
  const amounts = new Map();
  let total = 0;
  for (const r of records) {
    if (r.kind !== 'expense' || r.date < start || r.date > end) continue;
    total += r.amount;
    amounts.set(r.date,(amounts.get(r.date) || 0) + r.amount);
  }
  const cells = Array(weekIndex(start)).fill('<span aria-hidden="true"></span>');
  for (let iso=start; iso<=end; iso=shift(iso,1)) {
    if (iso < firstDay || iso > lastDay) {
      cells.push('<span aria-hidden="true"></span>');
      continue;
    }
    const value = amounts.get(iso) || 0;
    const currentLabel = iso === current ? ' aria-current="date"' : '';
    const amount = fmt(value);
    cells.push(`<button type="button" class="spend-cell" data-spend-day="${iso}" aria-pressed="${iso===selected}"${currentLabel}
      aria-controls="daily-detail" aria-label="${iso}，生活开销 ${amount}" title="${iso}　${amount}">
      <b>${Number(iso.slice(8))}</b><small${value >= 100000 ? ' class="long-amount"' : ''}>${value ? amount.slice(1) : '—'}</small></button>`);
  }
  return `<section class="daily-workspace" aria-label="开销日历与当天明细">
    <section class="daily-picker" id="daily-picker" tabindex="-1" aria-labelledby="daily-calendar-title">
      <div class="daily-calendar-heading"><h2 id="daily-calendar-title">开销日历</h2><span>人民币元</span></div>
      <div class="daily-controls">
        <button type="button" class="day-step" data-day-step="-1" aria-label="前一天"${selected<=firstDay?' disabled':''}>‹</button>
        <input id="daily-date" type="date" value="${selected}" min="${firstDay}" max="${lastDay}" aria-label="选择日期">
        <button type="button" class="day-step" data-day-step="1" aria-label="后一天"${selected>=lastDay?' disabled':''}>›</button>
        <button type="button" class="day-today" data-day-today>今天</button>
      </div>
      <div class="spend-weekdays" aria-hidden="true">${weekdays.map(s=>'<span>周'+s+'</span>').join('')}</div>
      <div class="spend-calendar" role="group" aria-label="选择日期查看当天开销">${cells.join('')}</div>
      <div class="daily-period-total"><span>${period==='week'?'本周':'本月'}实际生活支出</span><strong>${fmt(total)}</strong></div>
      <p class="daily-method">按实际付款日统计。多月分摊费用在付款当天显示全额。</p>
    </section>
    <section id="daily-detail" class="daily-detail" aria-label="选定日期的消费明细">
      ${dailyPanel(records,selected)}
      <button class="under" type="button" data-day-entry>为这天记一笔</button>
      <a class="daily-back" href="#daily-picker">返回日历</a>
    </section>
  </section>`;
}
