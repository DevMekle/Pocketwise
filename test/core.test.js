const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/core.js');
const NOW = new Date(2026, 11, 5, 15, 0).getTime();
const p = (t, o) => C.parseMessage(t, Object.assign({ receivedAt: NOW }, o));

test('UPI notification', () => {
  const r = p('Paid ₹450 to Zomato', { source: 'upi' });
  assert.equal(r.status, 'spend'); assert.equal(r.txn.amount, 450); assert.equal(r.txn.merchant, 'Zomato'); assert.equal(r.txn.instrument, 'UPI');
});
test('VPA debit SMS with ref and date', () => {
  const r = p('Rs.60.00 debited from A/c XX1234 on 03-12-26 to VPA chaipoint@icici (UPI Ref No 412345678901).');
  assert.equal(r.txn.amount, 60); assert.equal(r.txn.merchant, 'Chaipoint'); assert.equal(r.txn.ref, '412345678901'); assert.equal(r.txn.date, '2026-12-03');
});
test('HDFC sent format', () => {
  const r = p('Sent Rs.450.00 From HDFC Bank A/C *1234 To ZOMATO On 05/12/26 Ref 412345678902');
  assert.equal(r.txn.merchant, 'Zomato'); assert.equal(r.txn.bank, 'HDFC'); assert.equal(r.txn.ref, '412345678902');
});
test('SBI format with month name date', () => {
  const r = p('Dear UPI user A/C X1234 debited by 230.0 on date 03Dec26 trf to BLINKIT Refno 412345678903.');
  assert.equal(r.txn.amount, 230); assert.equal(r.txn.merchant, 'Blinkit'); assert.equal(r.txn.date, '2026-12-03');
});
test('ICICI "; X credited" debit is a debit', () => {
  const r = p('ICICI Bank Acct XX123 debited for Rs 899.00 on 29-Nov-26; NETFLIX credited. UPI:412345678906.');
  assert.equal(r.status, 'spend'); assert.equal(r.txn.merchant, 'Netflix'); assert.equal(r.txn.ref, '412345678906');
});
test('card spend ignores available limit amount', () => {
  const r = p('Rs 1,299.00 spent on HDFC Bank Card x5678 at AMAZON on 04-12-2026. Avl limit Rs 85,000.00');
  assert.equal(r.txn.amount, 1299); assert.equal(r.txn.merchant, 'Amazon'); assert.equal(r.txn.instrument, 'Card');
});
test('OTP, failed, promo are ignored', () => {
  assert.equal(p('Your OTP for transaction of Rs 1,299.00 at AMAZON is 482910.').reason, 'otp');
  assert.equal(p('Your UPI payment of Rs 250.00 to SWIGGY failed.').reason, 'failed');
  assert.equal(p('Get 20% cashback up to Rs 200 on your next order!').status, 'ignored');
});
test('credit, self transfer, refund, card bill', () => {
  assert.equal(p('Rs.45,000.00 credited to A/c XX1234 on 01-12-26 by NEFT-ACME CORP SALARY').status, 'credit');
  assert.equal(p('Rs.10000.00 debited from A/c XX1234 to VPA me@sbi - Transfer to self (UPI Ref 412345678905)').reason, 'self_transfer');
  assert.equal(p('Refund of Rs 610.00 for your Swiggy order has been credited').reason, 'refund');
  assert.equal(p('Rs.5000.00 debited from A/c XX1234 for HDFC Credit Card bill payment.').txn.cardBill, true);
});
test('numeric VPA becomes UPI contact', () => {
  assert.equal(p('Rs 100 debited from A/c XX1 to VPA 9876543210@ybl Ref 412345678999').txn.merchant, 'UPI contact 3210');
});
test('categorise defaults, free maps paid categories to Other', () => {
  assert.equal(C.categorise('Zomato', {}, 'free'), 'Food');
  assert.equal(C.categorise('Netflix', {}, 'free'), 'Other');
  assert.equal(C.categorise('Netflix', {}, 'paid'), 'Entertainment');
  assert.equal(C.categorise('Rahul Sharma', {}, 'free'), null);
  assert.equal(C.categorise('Rahul Sharma', { 'Rahul Sharma': 'Bills' }, 'free'), 'Bills');
});
test('notification + SMS of same payment merge; same-source repeats stay', () => {
  const s = C.defaultState(); s.settings.tier = 'paid';
  const items = [
    { source: 'upi', text: 'Paid ₹60 to Chai Point', receivedAt: NOW },
    { source: 'sms', text: 'Rs.60.00 debited from A/c XX1234 on 05-12-26 to VPA chaipoint@icici (UPI Ref No 412345678901)', receivedAt: NOW + 20000 },
    { source: 'upi', text: 'Paid ₹60 to Chai Point', receivedAt: NOW + 60000 }
  ];
  const { state, log } = C.ingest(s, items, { now: NOW });
  assert.equal(state.txns.length, 2);
  const merged = state.txns.find(t => t.sources.length === 2);
  assert.equal(merged.ref, '412345678901'); assert.equal(merged.merchant, 'Chai Point');
  assert.ok(log.some(l => l.kind === 'merged'));
});
test('free tier blocks SMS unless preview, and preview is limited to 30 days', () => {
  const s = C.defaultState();
  const old = { source: 'sms', text: 'Rs.340.00 debited from A/c XX1234 to VPA dominos@icici (UPI Ref No 412345678908)', receivedAt: NOW - 45 * 86400000 };
  const fresh = { source: 'sms', text: 'Rs.99.00 debited from A/c XX1234 to VPA uber@axis UPI Ref 412345678907', receivedAt: NOW - 86400000 };
  assert.equal(C.ingest(s, [fresh], { now: NOW }).state.txns.length, 0);
  const r = C.ingest(s, [old, fresh], { now: NOW, preview: true });
  assert.equal(r.state.txns.length, 1);
  assert.ok(r.log.some(l => /30-day/.test(l.msg)));
});
test('statement CSV parses and merges with SMS by ref', () => {
  const s = C.defaultState(); s.settings.tier = 'paid';
  let r = C.ingest(s, [{ source: 'sms', text: 'Dear UPI user A/C X1234 debited by 230.0 on date 03Dec26 trf to BLINKIT Refno 412345678903.', receivedAt: NOW - 2 * 86400000 }], { now: NOW });
  r = C.ingest(r.state, [{ kind: 'csv', text: C.sampleCSV(NOW) }], { now: NOW });
  const blinkit = r.state.txns.filter(t => /blinkit/i.test(t.merchant));
  assert.equal(blinkit.length, 1); assert.deepEqual(blinkit[0].sources.sort(), ['sms', 'statement']);
  assert.ok(r.state.txns.some(t => t.merchant === 'ATM withdrawal' && t.amount === 2000));
  assert.ok(r.state.txns.some(t => t.direction === 'credit' && t.amount === 45000));
  assert.ok(r.state.txns.some(t => t.merchant === 'Rapido'));
});
test('card bill excluded by default, counted when setting is off', () => {
  const s = C.defaultState(); s.settings.tier = 'paid';
  const it = [{ source: 'sms', text: 'Rs.5000.00 debited from A/c XX1234 for HDFC Credit Card bill payment. UPI Ref 412345678904', receivedAt: NOW }];
  assert.equal(C.ingest(s, it, { now: NOW }).state.txns.length, 0);
  s.settings.excludeCardBills = false;
  assert.equal(C.ingest(s, it, { now: NOW }).state.txns.length, 1);
});
test('bill reminder is a paid feature', () => {
  const t = [{ source: 'sms', text: 'Your Airtel postpaid bill of Rs 799.00 is due on 09-12-2026. Pay now.', receivedAt: NOW }];
  const s = C.defaultState(); s.settings.tier = 'paid';
  const r = C.ingest(s, t, { now: NOW });
  const b = r.state.bills[0]; assert.equal(b.name, 'Airtel'); assert.equal(b.amount, 799); assert.equal(b.dueDate, '2026-12-09'); assert.equal(b.kind, 'Bill');
});
test('budget cycle and daily allowance', () => {
  const c = C.cycleOf(NOW, 1);
  assert.equal(c.start, '2026-12-01'); assert.equal(c.end, '2026-12-31'); assert.equal(c.daysLeft, 27);
  const c2 = C.cycleOf(NOW, 25);
  assert.equal(c2.start, '2026-11-25'); assert.equal(c2.end, '2026-12-24'); assert.equal(c2.daysLeft, 20);
  const s = C.defaultState(); s.settings.monthlyBudget = 30000;
  s.txns = [{ direction: 'debit', amount: 3000, date: '2026-12-05', ts: NOW, sources: ['upi'], category: 'Food' },
            { direction: 'debit', amount: 999, date: '2026-11-20', ts: NOW, sources: ['upi'] },
            { direction: 'credit', amount: 45000, date: '2026-12-02', ts: NOW, sources: ['sms'] }];
  const st = C.computeStats(s, NOW);
  assert.equal(st.spent, 3000); assert.equal(st.spentToday, 3000); assert.equal(st.dailyAllowance, Math.floor(27000 / 27));
});
test('full sample run: paid tier', () => {
  const s = C.defaultState(); s.settings.tier = 'paid'; s.settings.payday = 25;
  const r = C.ingest(s, C.sampleData(NOW), { now: NOW });
  const spends = r.state.txns.filter(t => t.direction === 'debit');
  const zom = spends.filter(t => t.merchant === 'Zomato'); assert.equal(zom.length, 1); assert.equal(zom[0].sources.length, 2);
  assert.equal(spends.filter(t => /chai/i.test(t.merchant)).length, 5);
  assert.equal(r.state.bills.length, 2); assert.ok(r.state.bills.some(b => b.name === 'Loan EMI' && b.amount === 12500));
  assert.ok(!spends.some(t => t.amount === 10000 || t.amount === 5000));
  const rep = C.repeatSmallSpends(r.state, NOW);
  assert.equal(rep[0].count, 5); assert.equal(rep[0].total, 300);
  assert.ok(C.toCSV(r.state).split('\n').length > 5);
});
test('full sample run: free tier without preview keeps only UPI notifications', () => {
  const r = C.ingest(C.defaultState(), C.sampleData(NOW), { now: NOW });
  assert.ok(r.state.txns.every(t => t.sources.includes('upi')));
  assert.equal(r.state.bills.length, 0);
});
test('tagging remembers merchant', () => {
  let r = C.ingest(C.defaultState(), [{ source: 'upi', text: 'Paid ₹3,500 to Rahul Sharma', receivedAt: NOW }, { source: 'upi', text: 'Paid ₹500 to Rahul Sharma', receivedAt: NOW - 86400000 }], { now: NOW });
  const st = C.tagTransaction(r.state, r.state.txns[0].id, 'Bills');
  assert.ok(st.txns.every(t => t.category === 'Bills')); assert.equal(st.rules['Rahul Sharma'], 'Bills');
});

test('paid: unpaid bills in cycle are held back from the daily limit', () => {
  let s = C.defaultState(); s.settings.tier = 'paid'; s.settings.monthlyBudget = 30000;
  let r = C.addBill(s, { name: 'Home loan EMI', amount: 12500, kind: 'EMI', dueDay: 15 }); s = r.state;
  r = C.addBill(s, { name: 'Airtel', amount: 799, kind: 'Bill', dueDay: 3 }); s = r.state;
  s.txns = [{ id: 'a', direction: 'debit', amount: 3000, date: '2026-12-05', ts: NOW, sources: ['upi'], merchant: 'Zomato', category: 'Food' }];
  let st = C.computeStats(s, NOW);
  assert.equal(st.reserved, 13299); assert.equal(st.bills.find(b => b.name === 'Airtel').status, 'overdue');
  assert.equal(st.dailyAllowance, Math.floor((30000 - 3000 - 13299) / 27));
  s.txns.push({ id: 'b', direction: 'debit', amount: 799, date: '2026-12-04', ts: NOW, sources: ['sms'], merchant: 'Airtel', category: 'Bills' });
  st = C.computeStats(s, NOW);
  assert.equal(st.reserved, 12500); assert.equal(st.bills.find(b => b.name === 'Airtel').status, 'paid');
  assert.equal(st.spent, 3799); assert.equal(st.dailyAllowance, Math.floor((30000 - 3799 - 12500) / 27));
  const emi = st.bills.find(b => b.kind === 'EMI');
  s = C.setBillPaid(s, emi.id, true, NOW); assert.equal(C.computeStats(s, NOW).reserved, 0);
  s = C.setBillPaid(s, emi.id, false, NOW); assert.equal(C.computeStats(s, NOW).reserved, 12500);
});
test('free: bills are not linked, limit is budget only', () => {
  let s = C.defaultState(); s.settings.tier = 'paid';
  s = C.addBill(s, { name: 'Rent', amount: 15000, kind: 'Bill', dueDay: 10 }).state;
  s.settings.tier = 'free';
  const st = C.computeStats(s, NOW); assert.equal(st.reserved, 0); assert.equal(st.dailyAllowance, Math.floor(30000 / 27));
});
test('bill due day maps into a cycle that crosses months', () => {
  let s = C.defaultState(); s.settings.tier = 'paid'; s.settings.payday = 25;
  s = C.addBill(s, { name: 'Rent', amount: 15000, dueDay: 5 }).state;
  s = C.addBill(s, { name: 'Gym', amount: 1500, dueDay: 31 }).state;
  const bills = C.billsForCycle(s, NOW);
  assert.equal(bills.find(b => b.name === 'Rent').due, '2026-12-05'); assert.equal(bills.find(b => b.name === 'Gym').due, '2026-11-30');
});
test('addBill validates input', () => {
  const s = C.defaultState();
  assert.ok(C.addBill(s, { name: '', amount: 10, dueDay: 2 }).error);
  assert.ok(C.addBill(s, { name: 'X', amount: 0, dueDay: 2 }).error);
  assert.ok(C.addBill(s, { name: 'X', amount: 10, dueDay: 40 }).error);
});

test('real UPI app notification wording', () => {
  const cases = [['₹450 paid to Zomato', 450, 'Zomato'], ['You paid ₹120.00 to Swiggy', 120, 'Swiggy'],
    ['Payment successful. ₹1,250 sent to Rahul Sharma', 1250, 'Rahul Sharma'], ['Money sent! ₹75 to MS RADHA STORES', 75, 'Ms Radha Stores'],
    ['PhonePe: ₹99 paid successfully to Spotify India', 99, 'Spotify India']];
  for (const [t, a, m] of cases) { const r = p(t, { source: 'upi' }); assert.equal(r.status, 'spend', t); assert.equal(r.txn.amount, a); assert.equal(r.txn.merchant, m); }
  assert.equal(p('₹500 received from Amit', { source: 'upi' }).status, 'credit');
});
test('shared messages work on free; same notification twice is one entry', () => {
  const sms = 'Rs.60.00 debited from A/c XX1234 on 05-12-26 to VPA chaipoint@icici (UPI Ref No 412345678901)';
  let r = C.ingest(C.defaultState(), [{ source: 'share', text: sms, receivedAt: NOW }], { now: NOW });
  assert.equal(r.state.txns.length, 1);
  r = C.ingest(C.defaultState(), [{ source: 'upi', text: 'Paid ₹60 to Chai Point', receivedAt: NOW }, { source: 'upi', text: 'Paid ₹60 to Chai Point', receivedAt: NOW + 5000 }], { now: NOW });
  assert.equal(r.state.txns.length, 1);
});
test('manual cash entry', () => {
  const s = C.defaultState();
  assert.ok(C.addManual(s, { amount: 0 }).error);
  const r = C.addManual(s, { amount: '150', merchant: 'Auto' }, NOW);
  assert.equal(r.txn.amount, 150); assert.equal(r.txn.instrument, 'Cash'); assert.equal(C.computeStats(r.state, NOW).spent, 150);
  assert.equal(C.removeTxn(r.state, r.txn.id).txns.length, 0);
});
