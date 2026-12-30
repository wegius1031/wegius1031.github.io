import{instrumentCatalogue,identifyInstrument,chooseInstrument,linkInstruments,instrumentActivity}from'./instruments.mjs?v=20261118-funds1';
import{stable,empty,validate,fromLegacy,toLegacy,report,balance,bounds,move,today,shift,cents,fmt,signed,kinds,merge,mergeImport}from'./engine.mjs?v=20261118-funds1';
import{xlsx}from'./xlsx.mjs?v=20261118-funds1';
import {dailyCalendar, firstDay, lastDay, stepPeriod, validDay} from './daily-calendar.mjs?v=20261202-days1';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),api=window.zhoujianSupabase,uid=$('wallet-root').dataset.userId;
let doc=empty(),base=empty(),version=0,dirty=false,requestId=null,db=null,mode='loading',view=new URLSearchParams(location.search).get('view')==='daily'?'daily':'overview',period='month',day=today(),busy=false,legacy=[],editing=null,editingBase=null,oldPending=false,liveCatalogue=[];
let lastDailyMarkup = null;
const clone=o=>structuredClone(o),random=()=>crypto.randomUUID(),value=id=>$(id).value;
const note=m=>{$('status-message').textContent=m},showError=e=>{note(e?.message||'操作失败，请重试');$('notice').textContent=e?.message||'操作失败，请重试';$('notice').hidden=false;};
function download(content,name,type){const u=URL.createObjectURL(content instanceof Blob?content:new Blob([content],{type})),a=document.createElement('a');a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1500)}
async function openCache(){return new Promise((resolve,reject)=>{const r=indexedDB.open('weekly-wallet-v2',1);r.onupgradeneeded=()=>r.result.createObjectStore('wallets');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}
async function cache(write){if(!db)return null;return new Promise((resolve,reject)=>{const t=db.transaction('wallets',write?'readwrite':'readonly'),s=t.objectStore('wallets'),r=write?s.put({base,doc,version,dirty,requestId},uid):s.get(uid);let result;r.onsuccess=()=>result=r.result;t.oncomplete=()=>resolve(result);t.onerror=()=>reject(t.error)})}
async function pendingOld(){try{if(!indexedDB.databases)return false;const list=await indexedDB.databases();if(!list.some(x=>x.name==='zhoujian-cloud-v1'))return false;return await new Promise(resolve=>{const r=indexedDB.open('zhoujian-cloud-v1');r.onerror=()=>resolve(false);r.onsuccess=()=>{const d=r.result;if(!d.objectStoreNames.contains('queue')){d.close();resolve(false);return}const q=d.transaction('queue').objectStore('queue').getAll();q.onsuccess=()=>{resolve(q.result.some(x=>x.userId===uid));d.close()};q.onerror=()=>{resolve(false);d.close()}}})}catch{return false}}
async function getV2(){const{data,error}=await api.from('weekly_wallet_documents').select('data,version').eq('user_id',uid).maybeSingle();if(error)throw error;return data}
async function sync(){if(busy||mode!=='v2')return;busy=true;note('正在同步…');try{let cloud=await getV2();if(!dirty){if(cloud){doc=validate(cloud.data);base=clone(doc);version=cloud.version}await cache(true);note('云端已同步');return}if(cloud&&cloud.version!==version){doc=merge(base,doc,validate(cloud.data));base=clone(cloud.data);version=cloud.version;requestId=random();await cache(true)}for(let attempt=0;attempt<3;attempt++){const{data,error}=await api.rpc('weekly_wallet_save',{document:doc,expected_version:version,request_id:requestId});if(error)throw error;if(data.conflict){const remote=data.data||empty();doc=merge(base,doc,remote);base=clone(remote);version=data.version;requestId=random();await cache(true);continue}doc=validate(data.data);base=clone(doc);version=data.version;dirty=false;requestId=null;await cache(true);note('云端已同步');return}throw Error('其它设备正在修改，请稍后点击同步')}catch(e){note(dirty?'待同步 · '+(e.message||'网络不可用'):'读取失败 · '+(e.message||'请重试'));if(/冲突|同一记录/.test(e.message||'')){$('notice').textContent=e.message+'。此设备未同步的改动仍保留，可先导出完整备份。';$('notice').hidden=false}}finally{busy=false;render()}}
async function persist(next,waitForSync=false){next=linkInstruments(next);if(oldPending)throw Error('旧版还有未同步记录，请先打开旧版完成同步再刷新');validate(next);if(mode!=='v2')throw Error('此功能需要升级数据库；日常收支仍可记账');if(busy)throw Error('正在同步，请稍后再保存');if(!db)throw Error('此浏览器不能保存待同步改动，请允许本机存储后重试');const previous=doc,wasDirty=dirty,oldId=requestId;doc=next;dirty=true;requestId=random();try{await cache(true)}catch(e){doc=previous;dirty=wasDirty;requestId=oldId;throw Error('本机存储失败，本次改动未保存')}render();if(waitForSync)await sync();else void sync()}
async function saveRecord(r){if(editingBase&&r.id===editingBase.id&&stable(doc.records.find(x=>x.id===r.id))!==stable(editingBase))throw Error('这笔记录在编辑期间已更新，请关闭后重新编辑');if(oldPending)throw Error('旧版还有未同步改动，请先完成同步');if(mode==='legacy'){const original=legacy.find(x=>x.id===r.id)||null,newRecord=toLegacy(r);const{data,error}=await api.rpc('zhoujian_apply_operation',{op:{id:random(),kind:'upsert',record:newRecord,base:original}});if(error)throw error;if(data.conflict)throw Error('记录在其它设备已修改，请刷新后重试');legacy=data.records;doc.records=legacy.map(fromLegacy);note('云端已保存');render();return}const next=clone(doc),i=next.records.findIndex(x=>x.id===r.id);if(i<0)next.records.push(r);else next.records[i]=r;await persist(next)}
async function removeRecord(id){if(!confirm('删除这笔记录？请确认已留存需要的备份。'))return;if(mode==='legacy'){const original=legacy.find(x=>x.id===id);const{data,error}=await api.rpc('zhoujian_apply_operation',{op:{id:random(),kind:'delete',recordId:id,base:original}});if(error)throw error;if(data.conflict)throw Error('记录已在其它设备修改，请刷新后重试');legacy=data.records;doc.records=legacy.map(fromLegacy);render()}else{const next=clone(doc);next.records=next.records.filter(x=>x.id!==id);await persist(next)}}
function heading(n,title,meta=''){return`<div class="section-head"><span class="no">${n}</span><h2>${esc(title)}</h2><span class="meta">${esc(meta)}</span></div>`}
function metrics(rows){return`<section class="summary grid">${rows.map(([l,n,f])=>`<div class="metric"><span class="label">${esc(l)}</span><b class="value">${esc(n)}</b><span class="foot">${esc(f)}</span></div>`).join('')}</section>`}
function table(rows,headers=['项目','金额 / CNY'],cls=''){return`<div class="table-wrap"><table class="${cls}"><thead><tr>${headers.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${r.map((x,i)=>`<td data-label="${esc(headers[i])}">${x&&typeof x==='object'&&x.addTo?`<button class="holding-add" data-add-to="${esc(x.addTo)}">＋ 加仓</button>`:esc(x)}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${headers.length}">此期间暂无记录</td></tr>`}</tbody></table></div>`}
const flow=(l,n)=>`<div class="flow-row"><span>${esc(l)}</span><strong>${esc(n)}</strong></div>`;
function instrumentName(r){return identifyInstrument(liveCatalogue,r)?.name||r.instrument||''}
function holdings(b){if(!b)return'<p class="notation">尚无资产快照。导入已整理的数据包，或添加一份资产快照。</p>';const{start,end}=bounds(day,period),flows=instrumentActivity(doc,start,end);return table(b.snapshot.holdings.map(h=>{const e=identifyInstrument(liveCatalogue,h),t=flows.get(e?.id)||{buy:0,sell:0};return[h.name,fmt(h.value),fmt(h.cost),fmt(h.pending||0),h.cost==null?'待补成本':signed(h.value-(h.pending||0)-h.cost),fmt(t.buy),fmt(t.sell),h.estimated?'近似估值':'手动快照',e?{addTo:e.id}:'待关联']}),['投资标的','快照金额','已确认持仓成本','确认中买入','持仓盈亏','本期加仓','本期卖出到账','估值口径','操作'],'investment-table')}
function trend(start,end) {
  const days = [];
  const totals = new Map();
  for(let date=start;date<=end;date=shift(date,1)) {
    const point = {date,expense:0,investment:0};
    totals.set(date,point);
    days.push(point);
  }
  for(const row of doc.records) {
    const point = totals.get(row.date);
    if(!point) continue;
    if(row.kind==='expense') point.expense += row.amount;
    if(row.kind==='buy') point.investment += row.amount;
    if(row.kind==='sell') point.investment -= row.amount-(row.fee||0);
  }
  const values = days.flatMap(point=>[point.expense,point.investment]);
  const max = Math.max(0,...values), min = Math.min(0,...values);
  const scale = Math.max(100,max-min);
  const unit = 10**Math.floor(Math.log10(scale/2));
  const tick = [1,2,5,10].find(multiplier=>multiplier*unit>=scale/2)*unit;
  const low = Math.floor(min/tick)*tick;
  const high = Math.max(low+tick, Math.ceil(max/tick)*tick);
  const left=76,right=638,top=22,bottom=166;
  const x=i=>left+i*(right-left)/Math.max(1,days.length-1);
  const y=value=>bottom-(value-low)*(bottom-top)/(high-low);
  const path=key=>days.map((point,i)=>(i?'L':'M')+x(i).toFixed(1)+' '+y(point[key]).toFixed(1)).join(' ');
  const rules=[];
  for(let value=low;value<=high;value+=tick){
    const yuan = value/100;
    const amount = Math.abs(yuan)>=10000 ? Number((yuan/10000).toFixed(2))+'万' : String(yuan);
    rules.push('<line class="'+(value===0?'zero-line':'grid-line')+'" x1="'+left+'" x2="'+right+'" y1="'+y(value)+'" y2="'+y(value)+'"/><text x="0" y="'+(y(value)+4)+'">'+amount+'</text>');
  }
  return '<svg class="chart" viewBox="0 0 660 204" role="img" aria-labelledby="trend-desc"><title id="trend-desc">每日生活现金支出与投资净流出，单位元。负值表示投资款净流入。期间生活现金支出 '+fmt(days.reduce((sum,p)=>sum+p.expense,0))+'，投资净流出 '+signed(days.reduce((sum,p)=>sum+p.investment,0))+'。</title>'
    +rules.join('')+'<path class="expense-line" d="'+path('expense')+'"/><path class="invest-line" d="'+path('investment')+'"/>'
    +'<text x="'+left+'" y="195">'+start.slice(5)+'</text><text x="'+right+'" y="195" text-anchor="end">'+end.slice(5)+'</text></svg>';
}
const header = document.querySelector('.wallet-header');
const menuTabs = [...document.querySelectorAll('[data-tab]')];
function renderHeader(start,end,r,b) {
  const periodName = period==='week'?'本周':'本月';
  const meta = {
    overview: [periodName+'财务总览',periodName+'生活花费',fmt(r.expense),'人民币元，跨期生活费用按月分摊。'],
    daily: ['每日开销','','','点选日期，查看当天的生活支出和逐笔记录。'],
    income: ['收支损益',periodName+'收支结余',r.missingCosts?'待补成本':signed(r.surplus),'主动收入与被动收入按所选期间汇总。'],
    balance: ['资产负债','期末净资产',fmt(b?.netAssets),b?'最近可用资产快照 '+b.snapshot.date:'建立资产快照后可查看期末余额。'],
    cash: ['现金流量',periodName+'现金净增加',signed(r.netFlow),'按生活、投资与负债活动归集实际收付。'],
    records: ['交易明细',periodName+'流水',r.rows.length+' 笔','按类型筛选流水，也可以搜索投资标的和备注。'],
    settings: ['设置与备份','','','导入或导出完整账本，调整日常保留资金。']
  }[view];
  $('wallet-root').dataset.view=view;
  $('report-hero').classList.toggle('is-compact',view!=='overview');
  $('report-dock').hidden=view!=='overview';
  $('eyebrow').textContent=view==='settings'?'我的账本':start+' 至 '+end;
  $('title').textContent=meta[0];
  $('hero-kpi').hidden=!meta[1];
  $('hero-label').textContent=meta[1];
  $('hero-value').textContent=mode==='loading'?'载入中':meta[2];
  $('hero-note').textContent=meta[3];
  $('date-label').textContent=start+' 至 '+end;
  $('export').textContent=view==='daily' ? (period==='week'?'导出周报':'导出月报') : '导出 Excel';
  $('setup-notice').hidden=mode!=='legacy';
  $('snapshot-date').textContent=b?'资产基准日 '+b.snapshot.date:'尚未建立资产快照';
  $('content').setAttribute('aria-labelledby','tab-'+view);
  for(const button of menuTabs) {
    const selected=button.dataset.tab===view;
    button.setAttribute('aria-selected',String(selected));
    button.tabIndex=selected?0:-1;
  }
  document.querySelectorAll('[data-period]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.period===period)));
}
function render() {
  liveCatalogue=instrumentCatalogue(doc);
  const {start,end}=bounds(day,period),r=report(doc,start,end),b=balance(doc,end);
  const historical=doc.investmentHistoryIncomplete&&(!doc.snapshots.length||start<=doc.snapshots[0].date),unknown=r.missingCosts>0;
  renderHeader(start,end,r,b);
  if (view==='daily') {
    const waiting=mode==='loading' && !version && !dirty && !doc.records.length && !doc.snapshots.length;
    const markup=waiting
      ? '<p class="daily-empty">'+($('notice').hidden?'正在读取每日开销…':'暂时无法读取开销，请在账本工具中重新同步。')+'</p>'
      : dailyCalendar(r.rows,day,period,start,end,today());
    if (lastDailyMarkup!==markup) $('content').innerHTML=markup;
    lastDailyMarkup=markup;
    $('prev').disabled=!validDay(stepPeriod(day,period,-1)) && day===firstDay;
    $('next').disabled=!validDay(stepPeriod(day,period,1)) && day===lastDay;
    document.querySelector('.reserve').hidden=true;
    return;
  }
  lastDailyMarkup=null;
  $('prev').disabled=$('next').disabled=false;
  document.querySelector('.reserve').hidden=false;
  let html='';const warnings=[];if(historical)warnings.push('此期间的历史投资买卖尚未完整补录；投资金额仅统计已录入的交易。');if(unknown)warnings.push(`${r.missingCosts} 笔卖出缺少成本，收益与结余暂不完整。`);if(b?.changedInvestments)warnings.push('快照后发生了投资交易，请更新持仓估值；总资产与投资盈亏暂不估算。');if(b?.negativeAccounts)warnings.push('部分账户推算余额为负，请核对账户名称及快照后的流水。');
if(view==='overview'){html=metrics([['本期收入合计',unknown?'待补成本':fmt(r.incomeTotal),'主动收入与已实现被动收入'],['投资净投入',fmt(r.buy-r.sell),historical?'历史投资待补录':'已录入买入 − 卖出到账'],['已实现投资收益',unknown?'待补成本':signed(r.realized+r.dividend),'卖出盈亏 + 现金分红'],['可用现金',fmt(b?.cash),'来自期末可用资产快照']])+`<div class="grid"><section class="module span8">${heading('01','花费与投资节奏','实际收付口径')}<div class="legend"><span><i></i>生活现金支出</span><span><i class="investment"></i>投资净流出</span></div>${trend(start,end)}</section><section class="module span4">${heading('02','投资资金流')}${flow('投资买入',fmt(r.buy))}${flow('投资卖出到账',fmt(r.sell))}${flow('现金分红',fmt(r.dividend))}${flow('卖出已实现盈亏',unknown?'待补成本':signed(r.realized))}</section><section class="module span8">${heading('03','生活花费构成')}${table(Object.entries(r.expenses).sort((a,b)=>b[1]-a[1]).map(([k,v])=>[k,fmt(v),r.expense?(v/r.expense*100).toFixed(2)+'%':'—']),['分类','金额 / CNY','占比'])}</section><section class="module span4">${heading('04','资产与负债',b?.snapshot.date||'待建立快照')}${flow('总资产（含近似估值）',fmt(b?.assets))}${flow('净资产（含近似估值）',fmt(b?.netAssets))}${flow('总负债',fmt(b?.debt))}${flow('投资资产占比',b?.allocation==null?'待补全':(b.allocation*100).toFixed(2)+'%')}</section><section class="module span12">${heading('05','逐项投资持仓',b?.snapshot.date||'待建立快照')}${holdings(b)}</section></div>`;}
if(view==='income'){html=metrics([['收入合计',unknown?'待补成本':fmt(r.incomeTotal),'主动收入 + 已实现被动收入'],['生活花费',fmt(r.expense),'跨期费用按覆盖月份分摊'],['收支结余',unknown?'待补成本':signed(r.surplus),'不包含持仓浮盈亏'],['持仓盈亏（快照）',signed(b?.pnl),b?'基准日 '+b.snapshot.date:'不是本期收益变动']])+`<div class="grid report"><section class="module span8">${heading('01','收支损益表')}<details open><summary>主动收入 · ${fmt(r.active)}</summary>${table(Object.entries(r.activeIncome).map(([k,v])=>[k,fmt(v)]))}</details><details open><summary>被动收入 · ${unknown?'待补成本':fmt(r.passive)}</summary>${table([...Object.entries(r.passiveIncome).map(([k,v])=>[k,fmt(v)]),['现金分红',fmt(r.dividend)],['投资卖出盈亏',unknown?'待补成本':signed(r.realized)]])}</details><details open><summary>生活花费 · ${fmt(r.expense)}</summary>${table(Object.entries(r.expenses).map(([k,v])=>[k,fmt(v)]))}</details><div class="report-key"><span>本期收支结余</span><b>${unknown?'待补成本':signed(r.surplus)}</b></div></section><aside class="module span4">${heading('02','统计口径')}<p class="notation">基金与积存金买入单列为投资活动。卖出款拆分为本金与收益，缺少成本时保留待补标记。<br><br>多月费用按覆盖月份分摊，周报按当月天数分配；分钱尾差在最后一期处理。单次消费不分摊。</p></aside></div>`;}
if(view==='balance'){html=metrics([['总资产（约）',fmt(b?.assets),'现金 + 投资资产'],['净资产（约）',fmt(b?.netAssets),'总资产 − 总负债'],['投资占比',b?.allocation==null?'待补全':(b.allocation*100).toFixed(2)+'%','含确认中的买入金额'],['持仓浮盈亏（约）',signed(b?.pnl),'以快照估值和持仓成本计算']])+`<div class="grid report"><section class="module span8">${heading('01','资金账户',b?.snapshot.date||'尚无快照')}${b?table(b.accounts.map(a=>[a.name,fmt(a.amount)])):'<p class="notation">历史收支不能替代账户余额，请导入或添加资产快照。</p>'}<div class="report-key"><span>总负债</span><b>${fmt(b?.debt)}</b></div></section><aside class="module span4">${heading('02','分期与保留资金')}${flow('每期应还',fmt(b?.snapshot.nextPayment))}${flow('下次还款',b?.snapshot.dueWindow||'待补日期')}${flow('剩余期数',b?.snapshot.installments==null?'待补全':b.snapshot.installments+' 期')}${flow('保留资金',fmt(doc.reserve))}<button class="solid" id="snapshot-edit">添加 / 更新快照</button><p class="footnote">快照为该日期结束后的余额。后续日期的流水用于推算现金和负债；投资估值需更新快照。</p></aside><section class="module span12">${heading('03','基金与积存金')}${holdings(b)}</section></div>`;}
if(view==='cash'){html=metrics([['生活现金净流量',signed(r.operating),'按实际收款、付款'],['投资现金净流量',signed(r.investing),'卖出到账 − 买入付款'],['负债现金净流量',signed(r.financing),'借款到账 − 偿还负债'],['现金净增加',signed(r.netFlow),'不含内部转账与估值变化']])+`<section class="module report">${heading('01','现金流量表')}${table([['生活与收入活动',signed(r.operating)],['投资活动',signed(r.investing)],['负债活动',signed(r.financing)],['本期现金净增加',signed(r.netFlow)],['期末可用现金',fmt(b?.cash)]])}<p class="footnote">没有对应日期资产快照时，不伪造期初或期末现金。完整历史投资尚未补录时，净流量仅反映已录入流水。</p></section>`;}
if(view==='records'){const rows=[...r.rows].sort((a,b)=>b.date.localeCompare(a.date));html=`<section class="module">${heading('01','交易明细',rows.length+' 笔')}<div class="record-filter"><label>搜索<input id="record-search" placeholder="分类、标的或备注"></label><label>类型<select id="record-filter"><option value="">全部类型</option>${Object.entries(kinds).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label></div><div class="table-wrap"><table class="records-table"><thead><tr><th>日期</th><th>类型 / 分类</th><th>账户</th><th>金额</th><th>备注 / 标的</th><th>操作</th></tr></thead><tbody>${rows.map(x=>`<tr data-kind="${x.kind}" data-search="${esc(x.category+' '+x.note+' '+instrumentName(x))}"><td data-label="日期">${x.date}</td><td data-label="类型 / 分类">${kinds[x.kind]} / ${esc(x.category)}</td><td data-label="账户">${esc(x.account)}</td><td data-label="金额">${fmt(x.amount)}</td><td data-label="备注 / 标的">${esc(instrumentName(x)||x.note)}</td><td data-label="操作"><button data-edit="${x.id}" class="under">编辑</button> <button data-delete="${x.id}" class="under">删除</button></td></tr>`).join('')||'<tr><td colspan="6">此期间暂无记录</td></tr>'}</tbody></table></div></section>`;}
if(view==='settings'){html=`<div class="grid"><section class="module span6">${heading('01','数据与备份')}<p>完整 JSON 备份用于恢复和迁移。Excel 导出包含当前周／月的三张报表及明细，资产数据标明基准日。</p><button class="solid" id="backup">导出完整 JSON 备份</button><button class="under" id="import">导入 JSON 数据包</button><p class="footnote">导入前显示新增记录数量，已有相同记录按出现次数匹配，保留真实的同日同金额消费。</p></section><section class="module span6">${heading('02','保留资金与账户')}<label>保留资金（元）<input id="reserve-value" inputmode="decimal" value="${(doc.reserve/100).toFixed(2)}"></label><button class="solid" id="reserve-save">保存保留资金</button><button class="under" id="logout">退出登录</button><p class="footnote">本机按登录账号分别保存待同步改动。未同步时退出会再次提示。</p></section></div>`;}
$('content').innerHTML=warnings.map(w=>`<p class="inline-warning">${esc(w)}</p>`).join('')+html;$('available').textContent=fmt(b?.available);$('available-formula').textContent=b?`现金 ${fmt(b.cash)} − 保留资金 ${fmt(doc.reserve)} − 一期应还 ${fmt(b.snapshot.nextPayment||0)}。还款时间：${b.snapshot.dueWindow||'待补日期'}。`:'先建立资产快照，再计算可动用余额。';
document.querySelectorAll('[data-add-to]').forEach(b=>b.onclick=()=>openRecord(null,b.dataset.addTo));$('snapshot-edit')?.addEventListener('click',openSnapshot);$('backup')?.addEventListener('click',()=>download(JSON.stringify(doc,null,2),'Weekly-Wallet_完整备份_'+today()+'.json','application/json'));$('import')?.addEventListener('click',()=>$('import-file').click());$('reserve-save')?.addEventListener('click',async()=>{try{const next=clone(doc);next.reserve=cents(value('reserve-value'));await persist(next)}catch(e){showError(e)}});$('logout')?.addEventListener('click',async()=>{if(dirty&&!confirm('还有待同步改动，是否仍要退出？建议先导出完整备份。'))return;await api.auth.signOut()});document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>openRecord(b.dataset.edit));document.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>removeRecord(b.dataset.delete).catch(showError));function filter(){const term=value('record-search').toLocaleLowerCase(),kind=value('record-filter');document.querySelectorAll('.records-table tbody tr[data-kind]').forEach(row=>row.hidden=!!((kind&&row.dataset.kind!==kind)||!row.dataset.search.toLocaleLowerCase().includes(term)))}$('record-search')?.addEventListener('input',filter);$('record-filter')?.addEventListener('change',filter);}
function accounts(){
  if(mode==='legacy') return ['微信','支付宝','其它'];
  return [...new Set(['中行','微信','支付宝','其它',...doc.snapshots.flatMap(s=>s.accounts.map(a=>a.name))])].filter(name=>name!=='银行卡');
}
function updateInstrumentOptions(query='',selected){const catalogue=instrumentCatalogue(doc),current=selected??value('instrument-choice'),q=query.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,'');const filtered=catalogue.filter(e=>e.id===current||!q||e.name.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g,'').includes(q));$('instrument-choice').innerHTML='<option value="">请选择已有持仓</option>'+filtered.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')+'<option value="__new__">＋ 新增标的</option>';$('instrument-choice').value=current==='__new__'||filtered.some(e=>e.id===current)?current:''}
function applyInstrumentChoice(){const choice=value('instrument-choice'),entry=instrumentCatalogue(doc).find(e=>e.id===choice),investing=['buy','sell'].includes(value('kind'));$('instrument-choice').required=investing;$('new-instrument-label').hidden=!investing||choice!=='__new__';$('instrument').required=investing&&choice==='__new__';$('instrument-display').hidden=!investing||!entry;$('instrument-display').textContent=entry?.name||'';$('category').disabled=!!entry&&investing;if(entry&&investing)$('category').value=entry.category}
function updateForm(){const kind=value('kind'),map={income:['工资','补贴','奖金','兼职','其它收入','利息','其它被动收入'],expense:['餐饮','社交','学习成长','通勤','其它生活支出'],buy:['基金','积存金'],sell:['基金','积存金'],dividend:['分红'],transfer:['内部转账'],borrow:['新增负债'],repay:['偿还负债']};$('category').innerHTML=map[kind].map(c=>`<option>${c}</option>`).join('');$('invest-fields').hidden=!['buy','sell'].includes(kind);$('sell-cost-label').hidden=kind!=='sell';$('transfer-label').hidden=kind!=='transfer';$('months-label').hidden=kind!=='expense';$('income-class-label').hidden=kind!=='income';updateInstrumentOptions(value('instrument-search'));applyInstrumentChoice()}
$('instrument-search').oninput=()=>updateInstrumentOptions(value('instrument-search'));$('instrument-choice').onchange=applyInstrumentChoice;
function openRecord(id,addTo){if(mode==='loading'){showError(Error('账本尚未加载，请稍后重试'));return}$('entry-title').textContent=id?'编辑记录':addTo?'为持仓加仓':'记一笔';editing=id||null;editingBase=id?clone(doc.records.find(r=>r.id===id)):null;$('entry-form').reset();$('instrument-help').textContent='加仓请选择已有持仓；名称和类型会自动带入。不同份额类别请分别选择。';$('instrument-search').value='';$('kind').value='expense';$('entry-date').value=today();$('account').innerHTML=accounts().map(a=>`<option>${esc(a)}</option>`).join('');$('to-account').innerHTML=$('account').innerHTML;updateForm();if(id){const r=doc.records.find(r=>r.id===id);if(!r)return;$('kind').value=r.kind;updateForm();$('entry-date').value=r.date;$('amount').value=(r.amount/100).toFixed(2);if(![...$('category').options].some(o=>o.value===r.category)){const o=document.createElement('option');o.textContent=r.category;$('category').appendChild(o)}$('category').value=r.category;for(const [field,name]of [['account',r.account],['to-account',r.toAccount]])if(name==='银行卡'){const option=document.createElement('option');option.value=name;option.textContent='银行卡（历史记录，仅保留原值）';option.disabled=true;$(field).appendChild(option)}$('account').value=r.account;$('to-account').value=r.toAccount||'';$('entry-note').value=r.note;const match=identifyInstrument(instrumentCatalogue(doc),r);$('instrument').value=r.instrument||'';updateInstrumentOptions('',match?.id||(r.instrument?'__new__':''));applyInstrumentChoice();if(!match&&r.instrument)$('instrument-help').textContent='原名称未匹配已有持仓。请优先从上方列表选择，避免重复分类。';$('fee').value=r.fee!=null?(r.fee/100).toFixed(2):'';$('cost').value=r.cost!=null?(r.cost/100).toFixed(2):'';$('months').value=r.months||1;$('income-class').value=r.incomeClass||'active';$('units').value=r.units||''}if(addTo){$('kind').value='buy';updateForm();updateInstrumentOptions('',addTo);applyInstrumentChoice()}$('entry-error').textContent='';$('entry-dialog').showModal();if(addTo)$('amount').focus()}
$('kind').onchange=updateForm;$('entry-form').onsubmit=async e=>{e.preventDefault();const button=$('entry-submit');if(button.disabled)return;button.disabled=true;try{const r={id:editing||random(),date:value('entry-date'),kind:value('kind'),amount:cents(value('amount')),category:value('category'),account:value('account'),note:value('entry-note'),incomeClass:value('income-class')};if(r.kind==='expense')r.months=Number(value('months'));if(['buy','sell'].includes(r.kind)){Object.assign(r,chooseInstrument(instrumentCatalogue(doc),value('instrument-choice'),value('instrument'),value('category'),()=>'asset_'+random()));r.fee=value('fee')?cents(value('fee')):0;r.units=validFundUnits(value('units'));if(r.kind==='sell')r.cost=value('cost')?cents(value('cost')):null}if(r.kind==='transfer')r.toAccount=value('to-account');validate({...doc,records:[...doc.records.filter(x=>x.id!==r.id),r]});await saveRecord(r);$('entry-dialog').close()}catch(e){$('entry-error').textContent=e.message}finally{button.disabled=false}};

// Fund confirmations always update the original transaction. No prices,
// account identifiers or pasted text are sent to a confirmation service.
function validFundUnits(raw){
  const v=String(raw??'').trim();
  if(!v)return '';
  if(!/^\d{1,11}(?:\.\d{1,6})?$/.test(v)||Number(v)<=0)throw Error('确认份额或克重应为正数，最多保留六位小数。');
  const [whole,fraction='']=v.split('.');
  return String(Number(whole))+(fraction.replace(/0+$/,'')?'.'+fraction.replace(/0+$/,''):'');
}
function reviewCode(name){
  const label=String(name||'').normalize('NFKC').toUpperCase();
  const s=label.replace(/\s/g,'');
  if(/反向|做空|杠杆|倍|[2-9]X/.test(s))return '';
  const ids=label.match(/\d{6,}/g)||[];
  if(ids.length)return ids.length===1&&/^(01330[89]|01751[56])$/.test(ids[0])?ids[0]:'';
  if(!s.includes('易方达'))return '';
  const c=/C类?$/.test(s),a=/A类?$/.test(s);
  if(/恒生科技ETF联?接|恒生科技ETF连接/.test(s))return c?'013309':a?'013308':'';
  if(/北证50成[分份]指数/.test(s))return c?'017516':a?'017515':'';
  return '';
}
function reviewRows(records,asOf){
  return records.filter(r=>['buy','sell'].includes(r.kind)&&r.date>='2026-12-22'&&r.date<=asOf&&reviewCode(r.instrument))
    .map(r=>({...r,code:reviewCode(r.instrument)})).sort((a,b)=>b.date.localeCompare(a.date));
}
function reviewChanges(rows,manual,paste){
  const pending=new Map(),seen=new Set();
  const add=(row,units,cost,where)=>{
    if(seen.has(row.id))throw Error(where+'与已填写的交易重复。');
    seen.add(row.id);
    const original=validFundUnits(row.units),n=validFundUnits(units);
    if(!n&&!original)throw Error(where+'缺少确认份额。');
    if(n&&original&&original!==n)throw Error(where+'与原确认份额冲突，请在交易明细核对。');
    const patch={};
    if(n&&!original)patch.units=n;
    if(cost!==''){
      if(row.kind!=='sell')throw Error(where+'买入无需填写卖出成本。');
      const paid=cents(cost);
      if(row.cost!=null&&paid!==row.cost)throw Error(where+'与原卖出成本冲突。');
      if(row.cost==null)patch.cost=paid;
    }
    if(!Object.keys(patch).length)throw Error(where+'已经确认，无需重复录入。');
    pending.set(row.id,patch);
  };
  for(const [index,entry] of manual.entries()){
    if(entry.units||entry.cost)add(rows[index],entry.units,entry.cost,'手填第 '+(index+1)+' 笔');
  }
  for(const [i,line] of paste.trim().split(/\r?\n/).entries()){
    if(!line.trim())continue;
    const fields=line.trim().split(/[\t ]+/);
    const [code,date,side,amount,units,cost='']=fields;
    const where='粘贴第 '+(i+1)+' 行';
    const kind=['买入','申购'].includes(side)?'buy':['卖出','赎回'].includes(side)?'sell':'';
    if(![5,6].includes(fields.length)||!kind||!/^\d{6}$/.test(code)||!/^\d{4}-\d\d-\d\d$/.test(date))
      throw Error(where+'格式有误，请用空格或制表符分列。');
    const money=cents(amount);
    const matches=rows.filter(r=>r.code===code&&r.date===date&&r.kind===kind&&r.amount===money);
    if(!matches.length)throw Error(where+'未匹配，请检查代码、记账日、方向和金额。');
    if(matches.length!==1)throw Error(where+'匹配到多笔交易，请在交易明细中逐笔核实。');
    add(matches[0],units,cost,where);
  }
  if(!pending.size)throw Error('请先填写确认份额或粘贴确认记录。');
  return pending;
}
function applyReview(original,changes){
  const next=clone(original);
  for(const r of next.records)if(changes.has(r.id))Object.assign(r,changes.get(r.id));
  return next;
}
// End of pure confirmation helpers.
let snapshotBase=null,snapshotDay='';
function clearSnapshotUnits(){
  if(snapshotDay===value('asof'))return;
  snapshotDay=value('asof');
  for(const el of $('holding-rows').querySelectorAll('.h-units'))el.value='';
  $('snapshot-error').textContent='日期已更改，请按快照日重新填写确认份额。';
}
$('asof').addEventListener('change',clearSnapshotUnits);
function snapshotHolding(row){
  const field=key=>row.querySelector('.h-'+key);
  const instrumentId=row.dataset.instrumentId||undefined;
  const previous=instrumentId&&snapshotBase?.date===snapshotDay?
    snapshotBase.holdings.find(h=>h.instrumentId===instrumentId):null;
  const units=validFundUnits(field('units').value);
  const h={...previous,instrumentId,name:field('name').value.trim(),value:cents(field('value').value),
    cost:field('cost').value?cents(field('cost').value):null,pending:cents(field('pending').value||'0'),estimated:field('estimated').checked};
  if(units)h.units=units;else delete h.units;
  return h;
}
let confirmSession;
function mountFundReview(){
  const trigger=document.createElement('button');
  trigger.id='fund-confirm';trigger.type='button';trigger.className='under';trigger.textContent='基金确认';
  trigger.onclick=openFundReview;$('export').before(trigger);
  $('units').placeholder='按确认单填写，最多六位小数';
  const dialog=document.createElement('dialog');
  dialog.id='fund-review';dialog.setAttribute('aria-labelledby','fund-title');
  dialog.innerHTML=`<div class="modal-top"><h2 id="fund-title">基金确认</h2><button type="button" id="fund-close">关闭</button></div>
    <p class="footnote">恒生科技与北证 50 · 2026 年 12 月 22 日起。按基金公司确认单补齐原流水，申购在途请留空。</p>
    <p id="fund-status" class="notation" role="status"></p>
    <div id="fund-fields">
      <details id="fund-bulk"><summary>批量粘贴确认记录</summary>
        <p class="footnote">每行依次填代码、记账日、买入或卖出、金额（元）、确认份额。卖出可在末尾加对应成本（元）。买入含费，卖出填扣费前金额。用空格或制表符分列，保留代码开头的零。</p>
        <textarea id="fund-paste" rows="4" maxlength="50000" autocomplete="off" spellcheck="false" aria-label="批量确认记录" placeholder="013309 2026-12-23 买入 100.00 83.51&#10;017516 2026-12-25 卖出 80.50 62.22 78.00"></textarea></details>
      <div id="fund-lines"></div>
    </div>
    <div id="fund-preview" hidden></div><p role="alert" class="danger" id="fund-error"></p>
    <div class="fund-actions"><button type="button" id="fund-back" class="under" hidden>返回修改</button>
    <button type="button" class="solid" id="fund-next">预览变更</button></div>
    <p class="footnote">云端同步完成后，Invest 将在下一次检查时更新。<a href="https://qqq-barbell-notebook.ample-ring-8489.chatgpt.site/discipline.html" rel="noreferrer">返回交易纪律 ↗</a></p>`;
  const css=document.createElement('style');
  css.textContent=`#fund-review{width:min(740px,calc(100% - 24px))}#fund-review [hidden]{display:none}
    #fund-review .fund-row{border-top:1px solid var(--line);padding:12px 0;display:grid;grid-template-columns:minmax(0,1.6fr) minmax(120px,1fr) minmax(120px,1fr);gap:12px;align-items:center;font-variant-numeric:tabular-nums}
    #fund-review .fund-row small{display:block;color:var(--sub);overflow-wrap:anywhere}
    #fund-review details{margin:14px 0;background:var(--field);border-radius:10px;padding:12px}
    #fund-review summary{cursor:pointer;font-size:14px;font-weight:600}
    #fund-review textarea{box-sizing:border-box;width:100%;padding:10px;border-radius:8px;background:var(--paper);color:var(--ink);border:1px solid var(--line);font:inherit;font-size:16px;resize:vertical}
    #fund-review .fund-actions{display:flex;align-items:center;gap:8px}#fund-review .solid{margin:0}
    #fund-review .footnote,#fund-review .notation{margin:10px 0}
    @media(max-width:620px){#fund-review .fund-row{grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px}#fund-review .fund-ident{grid-column:1/-1}#fund-review input{min-width:0;width:100%}}`;
  document.head.appendChild(css);document.body.appendChild(dialog);
  $('fund-close').onclick=()=>dialog.close();
  dialog.addEventListener('cancel',e=>{if(confirmSession?.saving)e.preventDefault()});
  dialog.addEventListener('close',()=>{
    confirmSession=null;$('fund-lines').replaceChildren();$('fund-preview').replaceChildren();$('fund-paste').value='';
  });
  $('fund-next').onclick=reviewAction;
  $('fund-back').onclick=()=>reviewStage(false);
}
function reviewStage(preview){
  $('fund-error').textContent='';$('fund-fields').hidden=preview;
  $('fund-preview').hidden=!preview;$('fund-back').hidden=!preview;
  $('fund-next').textContent=preview?'确认保存 '+confirmSession.changes.size+' 笔':'预览变更';
  if(!preview)confirmSession.changes=null;
}
function openFundReview(){
  const rows=reviewRows(doc.records,today());
  const blocked=mode!=='v2'||!db||oldPending;
  confirmSession={rows,version,saving:false,original:stable(doc)};
  reviewStage(false);
  $('fund-bulk').open=false;
  const missing=rows.filter(r=>!String(r.units??'').trim()||r.kind==='sell'&&r.cost==null);
  $('fund-status').textContent=blocked?'账本未就绪，请先完成登录和云端同步。':
    dirty||!navigator.onLine?'有待同步记录或设备离线，联网同步后请重新打开。':
    '共 '+rows.length+' 笔 · '+missing.length+' 笔待补。'+(rows.length?'已填项目请在交易明细中更正。':'请先核对流水中的基金名称和份额类别。');
  $('fund-lines').innerHTML=blocked?'':rows.map((r,i)=>{
    const label=r.date+' '+r.code+' '+kinds[r.kind]+' '+fmt(r.amount);
    const has=!!String(r.units??'').trim();
    return `<div class="fund-row"><div class="fund-ident"><strong>${esc(r.code)} · ${kinds[r.kind]} ${esc(fmt(r.amount))}</strong>
      <small>${esc(r.date)} · ${esc(r.account)} · ${esc(r.instrument)}</small></div>
      <label>确认份额<input inputmode="decimal" autocomplete="off" aria-label="${esc(label)} 确认份额" class="fund-units" value="${esc(r.units??'')}" ${has?'readonly':''}></label>
      ${r.kind==='sell'?`<label>对应成本（元）<input inputmode="decimal" autocomplete="off" aria-label="${esc(label)} 对应成本" class="fund-cost" value="${r.cost==null?'':(r.cost/100).toFixed(2)}" ${r.cost!=null?'readonly':''}></label>`:''}</div>`;
  }).join('');
  $('fund-fields').hidden=blocked||!rows.length;
  $('fund-next').hidden=blocked||!missing.length;
  $('fund-review').showModal();
}
async function reviewAction(){
  const session=confirmSession;
  if(!session||session.saving)return;
  const verify=()=>{
    if(!navigator.onLine||dirty)throw Error('请先联网同步，再重新打开基金确认。');
    if(busy)throw Error('正在同步，请稍后重试。');
    if(session.version!==version||session.original!==stable(doc))throw Error('账本已更新，请关闭并重新核对。');
  };
  const buttons=['fund-next','fund-back','fund-close'];
  try{
    verify();
    if(!session.changes){
      const typed=[...$('fund-lines').querySelectorAll('.fund-row')].map(row=>{
        const read=sel=>{const el=row.querySelector(sel);return el&&!el.readOnly?el.value.trim():''};
        return {units:read('.fund-units'),cost:read('.fund-cost')};
      });
      const changes=reviewChanges(session.rows,typed,value('fund-paste'));
      const preview=session.rows.filter(r=>changes.has(r.id)).map(r=>{
        const next={...r,...changes.get(r.id)};
        return [r.date,r.code,kinds[r.kind],fmt(r.amount),next.units,r.kind==='sell'?fmt(next.cost):'—'];
      });
      $('fund-preview').innerHTML='<h3>核对原交易 · 不新增流水</h3>'+table(preview,['记账日','代码','方向','金额','份额','卖出成本']);
      session.changes=changes;reviewStage(true);$('fund-review').scrollTop=0;return;
    }
    session.saving=true;buttons.forEach(id=>$(id).disabled=true);
    const cloud=await getV2();
    verify();
    if(!cloud||cloud.version!==version||stable(cloud.data)!==session.original)throw Error('云端版本已变化，请同步后重新核对。');
    await persist(applyReview(doc,session.changes),true);
    $('fund-status').textContent=dirty?'已在本机保存，云端尚未确认。请核对同步状态，避免重复录入。':'已更新 '+session.changes.size+' 笔原始交易，云端已同步。';
    $('fund-error').textContent='';$('fund-next').hidden=true;$('fund-back').hidden=true;
  }catch(e){$('fund-error').textContent=e.message||'本次核对未完成，请检查网络及同步状态。'}
  finally{session.saving=false;buttons.forEach(id=>$(id).disabled=false)}
}

function accountRows(rows){return rows.map(a=>`<div class="asset-row"><input aria-label="账户名称" class="a-name" value="${esc(a.name)}" required maxlength="80"><input aria-label="账户余额" class="a-amount" inputmode="decimal" value="${(a.amount/100).toFixed(2)}" required></div>`).join('')}
function holdingRow(h={}){return`<div class="holding-row" data-instrument-id="${esc(h.instrumentId||'')}"><label>标的名称<input class="h-name" value="${esc(h.name||'')}" maxlength="160" required></label><label>资产金额（含确认中）<input class="h-value" inputmode="decimal" value="${h.value!=null?(h.value/100).toFixed(2):''}" required></label><label>已确认持仓成本（选填）<input class="h-cost" inputmode="decimal" value="${h.cost!=null?(h.cost/100).toFixed(2):''}"></label><label>确认份额 / 克重（选填）<input class="h-units" inputmode="decimal" placeholder="快照日已确认总量" value="${esc(h.units??'')}"></label><label>确认中买入<input class="h-pending" inputmode="decimal" value="${((h.pending||0)/100).toFixed(2)}"></label><label><input class="h-estimated" type="checkbox" ${h.estimated?'checked':''}>近似估值</label><button type="button" class="under remove-holding">移除此标的</button></div>`}
function bindHoldings(){$('holding-rows').querySelectorAll('.remove-holding').forEach(b=>b.onclick=()=>b.closest('.holding-row').remove())}
function openSnapshot(){if(mode!=='v2'){showError(Error('请先完成数据库升级，再导入资产数据包或创建快照'));return}const b=balance(linkInstruments(doc),today()),s=b?.snapshot;$('snapshot-form').reset();$('asof').value=today();$('account-rows').innerHTML=accountRows(b?.accounts||accounts().map(name=>({name,amount:0})));$('holding-rows').innerHTML=(s?.holdings||[]).map(h=>holdingRow(s.date===today()?h:{...h,units:''})).join('');snapshotDay=value('asof');snapshotBase=s;$('debt').value=((b?.debt||0)/100).toFixed(2);$('payment').value=((s?.nextPayment||0)/100).toFixed(2);$('due-window').value=s?.dueWindow||'';$('installments').value=s?.installments??'';bindHoldings();$('snapshot-error').textContent='';$('snapshot-dialog').showModal()}
$('add-account').onclick=()=>{$('account-rows').insertAdjacentHTML('beforeend',accountRows([{name:'新账户',amount:0}]))};$('add-holding').onclick=()=>{$('holding-rows').insertAdjacentHTML('beforeend',holdingRow());bindHoldings()};
$('snapshot-form').onsubmit=async e=>{e.preventDefault();const button=$('snapshot-submit');button.disabled=true;try{if(snapshotDay!==value('asof')){clearSnapshotUnits();throw Error('快照日期已更改，请重新核对确认份额')}const s={id:random(),date:value('asof'),accounts:[...$('account-rows').querySelectorAll('.asset-row')].map(r=>({name:r.querySelector('.a-name').value.trim(),amount:cents(r.querySelector('.a-amount').value)})),holdings:[...$('holding-rows').querySelectorAll('.holding-row')].map(snapshotHolding),debt:cents(value('debt')),nextPayment:cents(value('payment')||'0'),dueWindow:value('due-window'),installments:value('installments')?Number(value('installments')):null};if(new Set(s.accounts.map(a=>a.name)).size!==s.accounts.length||s.accounts.some(a=>!a.name))throw Error('账户名称不能为空或重复');const next=clone(doc),existing=next.snapshots.find(x=>x.date===s.date);if(existing){if(!confirm('该日期已有资产快照，替换为本次填写的余额？'))return;next.snapshots=next.snapshots.filter(x=>x.id!==existing.id)}next.snapshots.push(s);await persist(next);$('snapshot-dialog').close()}catch(e){$('snapshot-error').textContent=e.message}finally{button.disabled=false}};
$('import-file').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(mode!=='v2')throw Error('请先升级数据库，再导入新版完整数据包');if(f.size>10000000)throw Error('文件不得超过10MB');let input=JSON.parse(await f.text());if(input.schemaVersion!==2&&input.version===1&&Array.isArray(input.records))input={...empty(),records:input.records.map(fromLegacy)};const result=mergeImport(doc,input);const newSnapshots=result.doc.snapshots.length-doc.snapshots.length;if(!confirm(`导入将追加 ${result.added} 笔交易、${newSnapshots} 份快照、${result.adjusted} 项分类调整，并采用文件中的保留资金设置。已有交易不覆盖，是否继续？`))return;await persist(result.doc);note('导入已加入同步队列')}catch(e){showError(e)}finally{e.target.value=''}};
function exportExcel(){const{start,end}=bounds(day,period),r=report(doc,start,end),b=balance(doc,end),num=n=>n==null?'待补全':n/100,title=(name,headers,rows)=>[[],['Weekly Wallet / '+name],[start+' — '+end+' / CNY；资产基准日 '+(b?.snapshot.date||'未提供')],headers,...rows];const sheets=[{name:'总览',rows:title('个人财务报表',['项目','金额 / 比例','口径'],[['生活花费',num(r.expense),'费用分摊口径'],['收入合计',r.missingCosts?'待补成本':num(r.incomeTotal),'仅已录入交易'],['投资净投入',num(r.buy-r.sell),'买入减卖出到账'],['总资产（约）',num(b?.assets),'含近似估值'],['净资产（约）',num(b?.netAssets),'总资产减负债'],['保留资金',num(doc.reserve),'用户设置'],['历史投资','尚未补全','历史净流量不代表账户余额']])},{name:'收支损益',rows:title('收支损益表',['项目','金额 / CNY'],[['主动收入',num(r.active)],['被动收入',r.missingCosts?'待补成本':num(r.passive)],...Object.entries(r.expenses).map(([k,v])=>[k,num(v)]),['生活花费合计',num(r.expense)],['收支结余',r.missingCosts?'待补成本':num(r.surplus)]])},{name:'资产负债',rows:title('资产负债表',['项目','金额 / CNY'],[...(b?.accounts||[]).map(a=>[a.name,num(a.amount)]),['现金合计',num(b?.cash)],['投资资产（约）',num(b?.investment)],['总资产（约）',num(b?.assets)],['负债',num(b?.debt)],['净资产（约）',num(b?.netAssets)]])},{name:'现金流量',rows:title('现金流量表',['活动','金额 / CNY'],[['生活与收入',num(r.operating)],['投资活动',num(r.investing)],['负债活动',num(r.financing)],['现金净增加',num(r.netFlow)],['期末可用现金',num(b?.cash)]])},{name:'投资持仓',widths:[54,20,20,20,22,24],filter:true,rows:title('投资持仓',['名称','资产金额','已确认成本','确认中买入','持仓盈亏','估值日期'],(b?.snapshot.holdings||[]).map(h=>[h.name,num(h.value),num(h.cost),num(h.pending||0),h.cost==null?'待补成本':num(h.value-(h.pending||0)-h.cost),b.snapshot.date]))},{name:'交易明细',widths:[17,18,20,18,18,40,35],filter:true,rows:title('交易明细',['日期','类型','分类','账户','金额','标的','备注'],r.rows.map(x=>[x.date,kinds[x.kind],x.category,x.account,num(x.amount),instrumentName(x),x.note]))}];download(xlsx(sheets),'Weekly-Wallet_'+period+'_'+start+'.xlsx')}
function closeMenu(returnFocus=false) {
  header.dataset.menuOpen='false';
  $('nav-toggle').setAttribute('aria-expanded','false');
  if(returnFocus) $('nav-toggle').focus();
}
function switchView(next,event,keepMenu=false) {
  const previous=view;
  if(previous!==next) window.dispatchEvent(new Event('wallet:beforeviewchange'));
  const open=header.dataset.menuOpen==='true';
  if(next==='daily' && !validDay(day)) day=today();
  view=next;
  if(!keepMenu) closeMenu(open);
  render();
  if(!keepMenu) window.scrollTo({top:0,behavior:'instant'});
  if(previous!==next) {
    const point=event?.type==='click' && event.detail>0 ? {x:event.clientX,y:event.clientY} : null;
    window.dispatchEvent(new CustomEvent('wallet:viewchange',{detail:{from:previous,to:next,point}}));
  }
}
document.querySelectorAll('[data-report-target]').forEach(button=>{
  button.onclick=event=>{
    switchView(button.dataset.reportTarget,event);
    $('title').tabIndex=-1;
    $('title').focus({preventScroll:true});
  };
});
$('nav-toggle').addEventListener('click',()=>{
  const open=header.dataset.menuOpen!=='true';
  header.dataset.menuOpen=String(open);
  $('nav-toggle').setAttribute('aria-expanded',String(open));
  if(open) menuTabs.find(button=>button.dataset.tab===view)?.focus();
});
document.addEventListener('click',event=>{
  if(header.dataset.menuOpen==='true'&&!header.contains(event.target)) closeMenu();
  const tools=document.querySelector('.account-tools');
  if(tools.open&&!tools.contains(event.target)) tools.open=false;
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&header.dataset.menuOpen==='true') closeMenu(true);
});
for(const [index,button] of menuTabs.entries()){
  button.onclick=event=>switchView(button.dataset.tab,event);
  button.addEventListener('keydown',event=>{
    const keys={ArrowRight:(index+1)%menuTabs.length,ArrowLeft:(index+menuTabs.length-1)%menuTabs.length,Home:0,End:menuTabs.length-1};
    if(!Object.hasOwn(keys,event.key)) return;
    event.preventDefault();
    const next=menuTabs[keys[event.key]];
    next.focus();
    switchView(next.dataset.tab,event,true);
  });
}
document.querySelectorAll('[data-period]').forEach(button=>button.onclick=()=>{period=button.dataset.period;render()});
function changePeriod(step) {
  if(view==='daily') {
    const next=stepPeriod(day,period,step);
    day=next<firstDay?firstDay:next>lastDay?lastDay:next;
  } else day=move(day,period,step);
  render();
}
$('prev').onclick=()=>changePeriod(-1);
$('next').onclick=()=>changePeriod(1);
$('current').onclick=()=>{day=today();render()};
$('new-record').onclick=()=>startEntry();
function startEntry() {
  openRecord();
  if(view==='daily' && $('entry-dialog').open) $('entry-date').value=day;
}
document.querySelector('[data-open-daily]').onclick=event=>{
  switchView('daily',event);
  $('title').tabIndex=-1;
  $('title').focus({preventScroll:true});
};
function selectSpendingDay(next,focusSelector) {
  if(!validDay(next)) return;
  day=next;
  render();
  $('content').querySelector(focusSelector)?.focus({preventScroll:true});
  const amount=$('daily-detail').querySelector('.daily-total strong').textContent;
  $('daily-selection-status').textContent=next+'，生活开销 '+amount;
}
$('content').addEventListener('change',event=>{
  if(view==='daily' && event.target.id==='daily-date') {
    if(validDay(event.target.value)) selectSpendingDay(event.target.value,'#daily-date');
    else event.target.value=day;
  }
});
$('content').addEventListener('click',event=>{
  if(view!=='daily') return;
  const button=event.target.closest('button');
  if(!button) return;
  if(button.hasAttribute('data-day-entry')) return startEntry();
  if(button.hasAttribute('data-day-today')) return selectSpendingDay(today(),'[data-day-today]');
  if(button.hasAttribute('data-day-step')) {
    const step=Number(button.dataset.dayStep);
    if(step===1 || step===-1) selectSpendingDay(shift(day,step),'[data-day-step="'+step+'"]:not(:disabled),[data-spend-day="'+shift(day,step)+'"]');
  } else if(button.hasAttribute('data-spend-day')) {
    selectSpendingDay(button.dataset.spendDay,'[data-spend-day="'+button.dataset.spendDay+'"]');
    const detail=$('daily-detail');
    if(event.detail>0 && matchMedia('(max-width:760px)').matches &&
        detail.getBoundingClientRect().top>window.innerHeight-140) detail.scrollIntoView({block:'start'});
  }
});
$('export').onclick=exportExcel;
$('sync').onclick=()=>{
  $('sync').closest('details').open=false;
  if(mode==='v2') void sync(); else void load();
};
document.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>button.closest('dialog').close());
$('open-settings').onclick=event=>{
  $('open-settings').closest('details').open=false;
  switchView('settings',event);
  const toggle=$('nav-toggle');
  if(toggle.offsetWidth) toggle.focus(); else $('tab-settings').focus();
};
async function load(){if(busy)return;busy=true;note('正在读取云端账本…');try{if(!db)db=await openCache().catch(()=>null);const saved=await cache(false);if(saved){validate(saved.doc);validate(saved.base);({doc,base,version,dirty,requestId}=saved)}oldPending=await pendingOld();let cloud;try{cloud=await getV2();mode='v2'}catch(e){if(e.code==='PGRST205'||e.code==='42P01'){mode='legacy'}else throw e}
if(mode==='legacy'){const{data,error}=await api.from('zhoujian_ledgers').select('records').eq('user_id',uid).maybeSingle();if(error)throw error;legacy=data?.records||[];if(dirty){throw Error('此设备有新版待同步改动，但新表暂不可用；请先导出备份，避免切回旧账本')}doc={...empty(),records:legacy.map(fromLegacy)};base=clone(doc);note('已连接原数据库 · 新版扩展待启用')}else if(cloud){if(dirty){doc=merge(base,doc,validate(cloud.data));base=clone(cloud.data);version=cloud.version}else{doc=validate(cloud.data);base=clone(doc);version=cloud.version}}else if(!dirty){const{data,error}=await api.from('zhoujian_ledgers').select('records').eq('user_id',uid).maybeSingle();if(error)throw error;doc={...empty(),records:(data?.records||[]).map(fromLegacy)};base=clone(doc);version=0;note('已读取原账本，新记录会使用新版云端结构')}if(oldPending){$('notice').textContent='旧版有尚未上传的记录。请先打开旧版完成同步，再回到本页刷新。';$('notice').hidden=false}await cache(true);if(mode==='v2'&&!dirty)note('云端已同步')}catch(e){showError(e);if(mode==='loading'&&dirty)mode='v2'}finally{busy=false;render();if(dirty&&mode==='v2')void sync()}}
window.addEventListener('online',()=>mode==='v2'?sync():load());window.addEventListener('focus',()=>{if(mode==='v2')void sync()});setInterval(()=>{if(!document.hidden&&mode==='v2')void sync()},30000);render();mountFundReview();void load().then(()=>{
  if(new URLSearchParams(location.search).get('view')==='invest')openFundReview();
});
