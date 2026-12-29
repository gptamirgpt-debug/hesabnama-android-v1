// Phase-1 financial-correctness tests for حساب‌نما. Run: node tests/phase1.test.js
const { chromium } = require('playwright');
const path = require('path');
const URL = 'file://' + path.resolve(__dirname, '../web/index.html');
let pass = 0, fail = 0; const failures = [];
function ok(name, cond, extra) { if (cond) { pass++; console.log('PASS', name); } else { fail++; failures.push(name); console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); } }
const near = (a, b) => Math.abs(a - b) < 1;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto(URL); await page.waitForTimeout(300);
  await page.evaluate(() => { openSandbox(); });
  await page.waitForTimeout(200);
  // ---- helpers inside the page ----
  await page.evaluate(() => {
    window.T = {};
    T.reset = () => { const d = activeData(); d.items = []; d.payments = {}; d.partialPayments = []; d.settlements = []; saveActive(); };
    T.addLoan = (o) => { const it = Object.assign({ id: 'L' + Math.random().toString(36).slice(2, 6), type: 'loan', title: 'تست', bank: 'ملت', amount: 1000000, firstDue: '1405/11/01', repeat: 'monthly', count: 6, loan: { principal: 6000000, rate: 0, method: 'reducing', amountManual: true, countMode: 'manual' } }, o); activeData().items.push(it); saveActive(); return it; };
    T.dues = (it) => duesFor(it);
    T.pay = (key, amount, choice) => { openPay(key); $('#paymentAmount').value = String(amount); const b = $('#paymentBank'); b.value = 'نقدی'; b.dispatchEvent(new Event('change', { bubbles: true })); savePayment(key); if (choice) commitPayment(key, choice); closeModal(); };
    T.led = (it) => installmentLedger(it).entries;
  });
  const run = (fn, arg) => page.evaluate(fn, arg);

  // 1) full payment of one installment (future item, early payment)
  let r = await run(() => { T.reset(); const it = T.addLoan({}); const k = T.led(it)[0].key; T.pay(k, 1000000); const e = T.led(it); return { paid: e[0].paid, n: Object.keys(activeData().payments).length, second: e[1].effectiveAmount, early: e[0].days > 0 }; });
  ok('1 پرداخت کامل یک قسط (زودتر از موعد)', r.paid && r.n === 1 && r.second === 1000000 && r.early, r);

  // 2) overdue cumulative: 4 overdue rows, pay 4th with 4M -> 4 payments, total 4M, no double count
  r = await run(() => { T.reset(); const it = T.addLoan({ firstDue: '1405/07/01', count: 8 }); const e0 = T.led(it); const od = e0.filter(x => !x.paid && x.date.date < todayDate); const k = od[3].key; const need = od[3].cumulativeAmount; T.pay(k, need); const pays = Object.values(activeData().payments); return { overdue: od.length, need, count: pays.length, sum: pays.reduce((t, p) => t + p.amount, 0), paidRows: T.led(it).filter(x => x.paid).length, fin: loanFinancials(it).paidTotal }; });
  ok('2 پرداخت تجمیعی چند قسط معوق بدون دوبار‌شماری', r.overdue >= 4 && r.need === 4000000 && r.count === 4 && r.sum === 4000000 && r.paidRows === 4 && r.fin === 4000000, r);

  // 3) partial payment
  r = await run(() => { T.reset(); const it = T.addLoan({}); const k = T.led(it)[0].key; T.pay(k, 400000, 'partial'); const e = T.led(it)[0]; return { partials: activeData().partialPayments.length, eff: e.effectiveAmount, paid: e.paid, fin: loanFinancials(it).paidTotal }; });
  ok('3 پرداخت ناقص یک قسط', r.partials === 1 && r.eff === 600000 && !r.paid && r.fin === 400000, r);

  // 4) overpayment applied to future installments
  r = await run(() => { T.reset(); const it = T.addLoan({}); const k = T.led(it)[0].key; T.pay(k, 1500000, 'over'); const e = T.led(it); return { r1: e[0].paid, r2: e[1].effectiveAmount, r3: e[2].effectiveAmount }; });
  ok('4 پرداخت بیشتر از مبلغ قسط (مازاد به اقساط آینده)', r.r1 && r.r2 === 500000 && r.r3 === 1000000, r);

  // 5) deficit carried to next installment
  r = await run(() => { T.reset(); const it = T.addLoan({}); const k = T.led(it)[0].key; T.pay(k, 700000, 'carry'); const e = T.led(it); return { r1: e[0].paid, r2: e[1].effectiveAmount }; });
  ok('5 انتقال کسری قسط به دوره بعد', r.r1 && r.r2 === 1300000, r);

  // 6) pay several installments at once (surplus covers two later rows)
  r = await run(() => { T.reset(); const it = T.addLoan({}); const k = T.led(it)[0].key; T.pay(k, 3000000, 'over'); const e = T.led(it); return { paid: e.slice(0, 3).every(x => x.paid), n4: e[3].effectiveAmount, dues: T.dues(it).length }; });
  ok('6 پرداخت هم‌زمان چند قسط', r.paid && r.n4 === 1000000 && r.dues === 3, r);

  // 7) last installment & full settlement
  r = await run(() => { T.reset(); const it = T.addLoan({}); for (let i = 0; i < 6; i++) { const d = T.dues(it)[0]; T.pay(d.key, d.effectiveAmount); } const lf = loanFinancials(it); return { dues: T.dues(it).length, pb: lf.principalBalance, tr: lf.totalRemaining, carry: installmentLedger(it).carryBalance }; });
  ok('7 پرداخت آخرین قسط و تسویه کامل (مانده صفر)', r.dues === 0 && r.pb === 0 && r.tr === 0 && r.carry === 0, r);

  // 8) principal / total remaining split with interest (reducing)
  r = await run(() => { T.reset(); const P = 6000000, n = 6, rate = 12, mr = rate / 1200; const pmt = Math.round(P * mr / (1 - Math.pow(1 + mr, -n))); const it = T.addLoan({ amount: pmt, loan: { principal: P, rate, method: 'reducing', amountManual: false, countMode: 'manual' } }); for (let i = 0; i < 2; i++) { const d = T.dues(it)[0]; T.pay(d.key, d.effectiveAmount); } let bal = P; for (let i = 0; i < 2; i++) { const intr = bal * mr; bal -= (pmt - intr); } const lf = loanFinancials(it); return { pb: lf.principalBalance, exp: bal, tr: lf.totalRemaining, expTr: pmt * 4, ir: lf.interestRemaining }; });
  ok('8 مانده اصل = محاسبه استاندارد وام و کل تعهدات = ۴ قسط', near(r.pb, r.exp) && near(r.tr, r.expTr) && r.ir > 0 && near(r.pb + r.ir, r.tr), r);

  // 9) edit payment recalculates dependents
  r = await run(() => { T.reset(); const it = T.addLoan({}); const k = T.led(it)[0].key; T.pay(k, 1000000); openEditPayment(k); $('#paymentAmount').value = '1200000'; saveEditPayment(); const e = T.led(it); return { amt: activeData().payments[k].amount, r2: e[1].effectiveAmount, fin: loanFinancials(it).paidTotal }; });
  ok('9 ویرایش پرداخت و محاسبه مجدد قسط بعدی', r.amt === 1200000 && r.r2 === 800000 && r.fin === 1200000, r);

  // 10) delete payment restores state
  r = await run(() => { T.reset(); const it = T.addLoan({}); const k = T.led(it)[0].key; T.pay(k, 1500000, 'over'); delete activeData().payments[k]; saveActive(); const e = T.led(it); const lf = loanFinancials(it); return { r1: e[0].paid, r2: e[1].effectiveAmount, tr: lf.totalRemaining, paid: lf.paidTotal }; });
  ok('10 حذف پرداخت وضعیت اقساط و مانده را برمی‌گرداند', !r.r1 && r.r2 === 1000000 && r.tr === 6000000 && r.paid === 0, r);

  // 11) change installment amount after payments: paid rows must not create fake carry
  r = await run(() => { T.reset(); const it = T.addLoan({}); T.pay(T.led(it)[0].key, 1000000); it.amount = 1100000; saveActive(); const e = T.led(it); return { r1: e[0].paid, r2: e[1].effectiveAmount, carry: e[1].carriedDeficit, baseR1: e[0].baseAmount }; });
  ok('11 تغییر مبلغ قسط بعد از پرداخت، کسری کاذب نمی‌سازد', r.r1 && r.r2 === 1100000 && !r.carry && r.baseR1 === 1000000, r);

  // 12) schedule change with existing payments is refused
  r = await run(() => { T.reset(); const it = T.addLoan({}); T.pay(T.led(it)[0].key, 1000000); openEdit(it.id); const fd = $('#firstDue'); fd.value = '1406/03/01'; persistForm(); const cur = allItems().find(x => x.id === it.id); return { first: cur.firstDue, pay: Object.keys(activeData().payments).length, toast: $('#toast').textContent }; });
  ok('12 تغییر تاریخ شروع با پرداخت ثبت‌شده رد می‌شود و پرداخت‌ها حفظ می‌مانند', r.first === '1405/11/01' && r.pay === 1 && r.toast.includes('پرداخت ثبت‌شده'), r);

  // 13) storage failure: no false success, state rolled back
  r = await run(() => { T.reset(); const it = T.addLoan({}); const k = T.led(it)[0].key; const orig = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('quota', 'QuotaExceededError'); }; T.pay(k, 1000000); const res = { pays: Object.keys(activeData().payments).length, toast: $('#toast').textContent, paid: T.led(allItems().find(x => x.id === it.id))[0].paid }; Storage.prototype.setItem = orig; return res; });
  ok('13 شکست ذخیره: خطای واضح، بدون پیام موفقیت، بازگشت به حالت قبل', r.pays === 0 && !r.paid && r.toast.includes('ذخیره‌سازی انجام نشد') && !r.toast.includes('با موفقیت'), r);

  // 14) backup validation
  r = await run(() => { T.reset(); const it = T.addLoan({}); T.pay(T.led(it)[0].key, 1000000); const good = JSON.parse(JSON.stringify(activeData())); const bad = (m) => { const c = JSON.parse(JSON.stringify(good)); m(c); return validateBackup(c).errors.length; }; return { good: validateBackup(good).errors.length, noItems: validateBackup({}).errors.length, noId: bad(c => { delete c.items[0].id; }), badType: bad(c => { c.items[0].type = 'x'; }), badPay: bad(c => { c.payments['a|b'] = { amount: 'zz' }; }), dup: bad(c => { c.items.push(JSON.parse(JSON.stringify(c.items[0]))); }), badDate: bad(c => { c.items[0].firstDue = '9999/99/99'; }) }; });
  ok('14 اعتبارسنجی فایل پشتیبان', r.good === 0 && r.noItems > 0 && r.noId > 0 && r.badType > 0 && r.badPay > 0 && r.dup > 0 && r.badDate > 0, r);

  // 15) restore: broken JSON & invalid file leave data untouched; valid restore keeps ids/links, makes snapshot (max 3)
  r = await run(async () => { T.reset(); const it = T.addLoan({}); T.pay(T.led(it)[0].key, 1000000); const text = JSON.stringify(activeData()); const before = JSON.stringify(activeData()); importBackupText('{not json'); await new Promise(r => setTimeout(r, 150)); const t1 = $('#toast').textContent; importBackupText(JSON.stringify({ items: [{ id: 'x' }] })); await new Promise(r => setTimeout(r, 150)); const t2 = $('#toast').textContent; const same = JSON.stringify(activeData()) === before; let snaps = 0; for (let i = 0; i < 5; i++) { importBackupText(text); await new Promise(r => setTimeout(r, 120)); const b = document.querySelector('[data-modal-choice="0"]'); if (b) b.click(); await new Promise(r => setTimeout(r, 200)); } snaps = snapshotKeys().length; const it2 = allItems().find(x => x.id === it.id); return { t1, t2, same, snaps, linked: !!activeData().payments[Object.keys(activeData().payments)[0]] && Object.keys(activeData().payments)[0].startsWith(it.id + '|'), items: allItems().length }; });
  ok('15 بازیابی: فایل خراب رد می‌شود، داده دست‌نخورده، ۳ نسخه، ارتباط وام و پرداخت حفظ', r.t1.includes('JSON') && r.t2.includes('ایراد') && r.same && r.snaps === 3 && r.linked && r.items === 1, r);

  // 16) snapshot restore returns older data
  r = await run(async () => { T.reset(); T.addLoan({ title: 'نسخه-الف' }); const text = JSON.stringify({ items: [], payments: {}, partialPayments: [], settlements: [] }); importBackupText(text); await new Promise(r => setTimeout(r, 150)); document.querySelector('[data-modal-choice="0"]').click(); await new Promise(r => setTimeout(r, 250)); const emptied = allItems().length; const k = snapshotKeys()[0]; const snap = readSnapshot(k); const ok = await applyBackupData(JSON.parse(JSON.stringify(snap.data)), 'test'); return { emptied, restored: allItems().map(x => x.title), ok }; });
  ok('16 بازگردانی نسخه قبلی', r.emptied === 0 && r.restored.includes('نسخه-الف') && r.ok, r);

  // 17) monthly summary identity & report consistency across every state
  r = await run(() => { const near = (a, b) => Math.abs(a - b) < 1; T.reset(); const out = []; const mk = (first) => T.addLoan({ firstDue: first, count: 6 }); const a = mk('1405/09/01'); const b = mk('1405/10/01'); T.pay(T.led(a)[0].key, 700000, 'carry'); T.pay(T.led(b)[0].key, 400000, 'partial'); const chk = () => { const x = monthlySummaryFor(['loan']); out.push(near(x.total + x.carried, x.paid + x.carryOut + x.remaining) ? 0 : 1); return x; }; const s1 = chk(); T.pay(T.led(a)[1].key, 1300000); const s2 = chk(); const alr = JSON.stringify(go('reports')); const html = document.querySelector('#mainContent')?.innerText || document.body.innerText; return { s1, s2, bad: out.reduce((t, v) => t + v, 0), hasSection: html.includes('تعهدات ماه جاری') }; });
  ok('17 گزارش ماهانه: مجموع + کسری منتقل‌شده = پرداخت + انتقال + مانده', r.bad === 0 && r.s1.carried === 300000 && r.hasSection, r);

  // 18) reports total payments ignore trashed items and match details
  r = await run(() => { T.reset(); const a = T.addLoan({}), b = T.addLoan({}); T.pay(T.led(a)[0].key, 1000000); T.pay(T.led(b)[0].key, 1000000); b.deletedAt = Date.now(); saveActive(); go('reports'); const txt = document.body.innerText; return { has: txt.includes('۱٬۰۰۰٬۰۰۰') || txt.includes('1,000,000') }; });
  ok('18 گزارش پرداخت‌ها مورد حذف‌شده را نمی‌شمارد', r.has, r);

  // 19) dates: conversion vs Intl over 200 years and leap years
  r = await run(() => { let bad = 0; for (let d = new Date(1921, 2, 1); d < new Date(2121, 2, 1); d.setDate(d.getDate() + 1)) { const j = jalaliFromDate(d); const g = j2g(j.y, j.m, j.d); if (g.getTime() !== new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) bad++; } return { bad, leap: [1403, 1408, 1412, 1416].map(y => monthLength(y, 12)), non: [1404, 1405, 1406, 1407].map(y => monthLength(y, 12)), v1: !!parseJalali('1403/12/30'), v2: !!parseJalali('1404/12/30'), v3: !!parseJalali('1408/12/30') }; });
  ok('19 تاریخ شمسی: ۲۰۰ سال بدون مغایرت و کبیسه‌ها درست', r.bad === 0 && r.leap.every(v => v === 30) && r.non.every(v => v === 29) && r.v1 && !r.v2 && r.v3, r);

  // 20) layouts on several Android screen sizes
  const sizes = [[320, 568], [360, 640], [412, 915], [768, 1024]]; let overflow = []; let rendered = 0;
  for (const [w, h] of sizes) { const p2 = await browser.newPage({ viewport: { width: w, height: h } }); const e2 = []; p2.on('pageerror', e => e2.push(e.message)); await p2.goto(URL); await p2.waitForTimeout(250); await p2.evaluate(() => openSandbox()); for (const v of ['home', 'commitments', 'calendar', 'reports', 'more']) { await p2.evaluate(x => go(x), v); await p2.waitForTimeout(200); const ov = await p2.evaluate(() => document.documentElement.scrollWidth - innerWidth); rendered++; if (ov > 1) overflow.push(`${w}x${h}:${v}:${ov}`); } if (e2.length) overflow.push(`${w}: ${e2[0]}`); await p2.close(); }
  ok('20 بدون سرریز افقی و خطا در ۴ اندازه صفحه اندروید', overflow.length === 0 && rendered === 20, overflow);

  r = await run(() => { const d = activeData(); d.items = []; d.payments = {}; d.partialPayments = []; d.settlements = [];
    const mk = (id, type, off) => { const j = jalaliFromDate(new Date(todayDate.getTime() + off * 86400000)); d.items.push({ id, type, title: 'T' + id, amount: 1000, firstDue: '', debt: { person: 'x', transactionDate: jstr(TODAY), expectedDate: jstr(j) } }); };
    mk('a', 'payable', 2); mk('b', 'receivable', -3); mk('c', 'payable', 20); saveActive(); tab = 'home'; currentView = 'home'; render();
    const n = document.querySelectorAll('[data-action="home-debt"]').length; document.querySelector('[data-action="home-debt"]').click();
    return { n, dots: [...attentionTypes()].sort().join(), f: commitFilter }; });
  ok('21 کارت سررسید بدهکار/بستانکار در خانه (شامل معوق) و ناوبری', r.n === 2 && r.dots === 'payable,receivable' && r.f === 'payable', r);

  ok('بدون خطای جاوااسکریپت در کل اجرا', errs.length === 0, errs);
  console.log(`\nنتیجه: ${pass} قبول، ${fail} رد`); if (fail) console.log('ردشده‌ها:', failures.join(' | '));
  await browser.close(); process.exit(fail ? 1 : 0);
})();
