(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var DAY = 86400000;
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  var FREE_CATEGORIES = ['Food', 'Groceries', 'Transport', 'Shopping', 'Bills', 'Other'];
  var PAID_CATEGORIES = FREE_CATEGORIES.concat(['Entertainment', 'Health', 'Travel']);
  var FEATURES = {
    upi_notifications: 'free', statement_import: 'free', one_tap_tag: 'free', budget: 'free', export: 'free',
    sms_capture: 'paid', full_history: 'paid', bill_reminders: 'paid', repeat_spends: 'paid',
    custom_categories: 'paid', linked_bills: 'paid', cross_source_merge: 'free', encrypted_backup: 'paid'
  };
  var CATEGORY_RULES = [
    ['Food', /zomato|swiggy|dominos|domino|mcdonald|kfc|pizza|cafe|restaurant|chai|coffee|starbucks|burger|biryani|bakery/],
    ['Groceries', /bigbasket|blinkit|zepto|dmart|grofers|instamart|reliance fresh|grocery|kirana|milk/],
    ['Transport', /uber|ola|rapido|irctc|metro|petrol|fuel|bpcl|hpcl|indian oil|fastag|redbus/],
    ['Shopping', /amazon|flipkart|myntra|ajio|nykaa|meesho|decathlon/],
    ['Bills', /airtel|jio|vodafone|bsnl|electricity|bescom|tata power|gas|broadband|insurance|lic\b/],
    ['Entertainment', /netflix|spotify|hotstar|bookmyshow|prime video|youtube|sony liv|zee5/],
    ['Health', /pharmeasy|apollo|medplus|1mg|netmeds|hospital|clinic|pharmacy/],
    ['Travel', /makemytrip|goibibo|cleartrip|airlines|indigo|hotel|oyo/]
  ];

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function isoParts(y, m, d) { return y + '-' + pad(m) + '-' + pad(d); }
  function validDate(y, m, d) {
    if (m < 1 || m > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return false;
    var t = new Date(y, m - 1, d); return t.getMonth() === m - 1 && t.getDate() === d;
  }
  function parseDateIn(text) {
    var m = text.match(/\b(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{2,4})\b/);
    if (m) {
      var y = +m[3]; if (y < 100) y += 2000;
      if (validDate(y, +m[2], +m[1])) return isoParts(y, +m[2], +m[1]);
    }
    m = text.match(/\b(\d{1,2})[-\s]?([A-Za-z]{3})[a-z]*[-\s,]*(\d{2,4})\b/);
    if (m && MONTHS[m[2].toLowerCase()]) {
      var y2 = +m[3]; if (y2 < 100) y2 += 2000;
      if (validDate(y2, MONTHS[m[2].toLowerCase()], +m[1])) return isoParts(y2, MONTHS[m[2].toLowerCase()], +m[1]);
    }
    return null;
  }
  function toNum(s) { return parseFloat(String(s).replace(/,/g, '')); }
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function titleCase(s) { return s.toLowerCase().replace(/(^|[\s&])([a-z])/g, function (_, a, b) { return a + b.toUpperCase(); }); }

  function cleanMerchant(name) {
    if (!name) return '';
    var s = String(name).trim();
    if (s.indexOf('@') > 0) s = s.split('@')[0];
    s = s.replace(/[._]/g, ' ').replace(/\b(pvt|ltd|private|limited|llp)\b\.?/gi, '').replace(/\s+/g, ' ').trim();
    s = s.replace(/[-\s]+$/, '');
    if (/^\d{6,}$/.test(s.replace(/\s/g, ''))) return 'UPI contact ' + s.replace(/\s/g, '').slice(-4);
    return titleCase(s);
  }
  function squash(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function merchantsSimilar(a, b) {
    var x = squash(a), y = squash(b);
    if (!x || !y || /^upicontact/.test(x) || /^upicontact/.test(y)) return true;
    return x.indexOf(y) >= 0 || y.indexOf(x) >= 0;
  }
  function bankOf(text) {
    var m = text.match(/\b(hdfc|sbi|icici|axis|kotak|pnb|bob|idfc|yes bank|indusind|canara|union bank)\b/i);
    return m ? m[1].toUpperCase() : '';
  }
  function findAmount(raw) {
    var re = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/gi, m;
    while ((m = re.exec(raw))) {
      var before = raw.slice(Math.max(0, m.index - 22), m.index).toLowerCase();
      if (/bal|limit|avl|available|outstanding/.test(before)) continue;
      return toNum(m[1]);
    }
    m = raw.match(/\b(?:debited|credited|paid|sent|received|spent)\s+(?:by\s+|for\s+|with\s+)?([\d,]+(?:\.\d{1,2})?)\b/i);
    return m ? toNum(m[1]) : null;
  }
  var STOP = '(?=\\s+(?:on|ref|refno|upi|via|using|from|credited|for|at|avl|bal|if)\\b|\\s*[.(,;]|\\s+-|$)';
  function findMerchant(raw, direction) {
    var m;
    if (direction === 'credit') {
      m = raw.match(new RegExp('\\b(?:from|by)\\s+(?:neft[-\\s]*|imps[-\\s]*|upi[-\\s]*)?([A-Za-z0-9&@._\' -]{2,40}?)' + STOP, 'i'));
      return m ? m[1] : '';
    }
    m = raw.match(/\b(?:to|at)\s+VPA\s+([A-Za-z0-9._\-]+@[A-Za-z0-9]+)/i); if (m) return m[1];
    m = raw.match(new RegExp('\\b(?:paid|sent)\\s+(?:rs\\.?|inr|₹)\\s*[\\d,.]+\\s+to\\s+([A-Za-z0-9&@._\' -]{2,40}?)' + STOP, 'i')); if (m) return m[1];
    m = raw.match(new RegExp('\\b(?:trf to|transfer to|to)\\s+([A-Za-z0-9&@._\' -]{2,40}?)' + STOP, 'i'));
    if (m && !/^(your|a\/c|ac|account|self)\b/i.test(m[1])) return m[1];
    m = raw.match(new RegExp('\\bat\\s+([A-Za-z0-9&._\' -]{2,40}?)' + STOP, 'i')); if (m) return m[1];
    m = raw.match(/;\s*([A-Za-z0-9&._' -]{2,40}?)\s+credited/i); if (m) return m[1];
    return '';
  }
  function findRef(raw) {
    var m = raw.match(/(?:upi\s*ref(?:\s*no\.?)?|ref(?:erence)?\s*(?:no\.?|number)?|refno|rrn|utr|txn\s*id|upi)\s*[:#\-]?\s*(\d{9,14})/i);
    if (m) return m[1];
    m = raw.match(/\b(\d{12})\b/); return m ? m[1] : '';
  }

  function parseMessage(text, opts) {
    opts = opts || {};
    var raw = String(text || '').replace(/\s+/g, ' ').trim();
    var source = opts.source || 'sms';
    var receivedAt = opts.receivedAt || Date.now();
    if (!raw) return { status: 'ignored', reason: 'empty' };
    if (/\b(otp|one[- ]time password|verification code|cvv)\b/i.test(raw)) return { status: 'ignored', reason: 'otp' };
    if (/\b(failed|declined|unsuccessful|not processed|could not be processed)\b/i.test(raw)) return { status: 'ignored', reason: 'failed' };
    var amount = findAmount(raw);
    if (amount == null || !(amount > 0)) return { status: 'ignored', reason: 'no_amount', text: raw };
    var hasDebit = /\b(debited|spent|paid|sent|purchase|withdrawn|withdrawal)\b/i.test(raw);
    var hasCredit = /\b(credited|received|deposited|refund(?:ed)?)\b/i.test(raw);
    var direction = hasDebit ? 'debit' : hasCredit ? 'credit' : null;
    if (!direction) return { status: 'ignored', reason: 'no_direction', text: raw };
    var merchantRaw = findMerchant(raw, direction);
    var merchant = cleanMerchant(merchantRaw);
    var instrument = /\batm\b|cash withdrawal/i.test(raw) ? 'ATM'
      : /\bcard\b/i.test(raw) ? 'Card'
      : (/\bupi\b|\bvpa\b|@[a-z]+/i.test(raw) || source === 'upi') ? 'UPI' : 'Bank';
    var date = parseDateIn(raw) || iso(receivedAt);
    var ref = findRef(raw);
    var txn = {
      direction: direction, amount: amount, merchant: merchant, instrument: instrument, ref: ref, date: date,
      ts: receivedAt, source: source, bank: bankOf(raw)
    };
    if (/\brefund|reversal|reversed\b/i.test(raw)) return { status: 'excluded', reason: 'refund', txn: txn };
    if (direction === 'credit') return { status: 'credit', txn: txn };
    if (/\b(to|for)\s+self\b|\bself[- ]transfer|transfer to self|own account/i.test(raw)) return { status: 'excluded', reason: 'self_transfer', txn: txn };
    if (/credit card|\bcc\b\s*(bill|payment)|card bill|card payment/i.test(raw) || /^cred( club)?$/i.test(merchant)) txn.cardBill = true;
    return { status: 'spend', txn: txn };
  }

  function categorise(merchant, rules, tier, custom) {
    var key = squash(merchant), cat = null, k;
    rules = rules || {};
    for (k in rules) { if (key && key === squash(k)) cat = rules[k]; }
    if (!cat) {
      var lower = String(merchant || '').toLowerCase();
      for (var i = 0; i < CATEGORY_RULES.length; i++) if (CATEGORY_RULES[i][1].test(lower)) { cat = CATEGORY_RULES[i][0]; break; }
    }
    if (!cat) return null;
    var allowed = categoriesFor(tier, custom);
    return allowed.indexOf(cat) >= 0 ? cat : 'Other';
  }
  function categoriesFor(tier, custom) {
    return tier === 'paid' ? PAID_CATEGORIES.concat(custom || []) : FREE_CATEGORIES;
  }
  function canUse(tier, feature) { return FEATURES[feature] === 'free' || (FEATURES[feature] === 'paid' && tier === 'paid'); }

  function defaultState() {
    return { txns: [], bills: [], rules: {}, customCategories: [],
      settings: { monthlyBudget: 30000, payday: 1, tier: 'free', previewUsed: false, excludeCardBills: true } };
  }

  function richer(a, b) {
    if (!a) return b; if (!b) return a;
    var an = /^UPI contact/.test(a), bn = /^UPI contact/.test(b);
    if (an && !bn) return b; if (bn && !an) return a;
    return b.length > a.length ? b : a;
  }
  function findDuplicate(state, t, windowMin) {
    var win = (windowMin || 10) * 60000;
    for (var i = 0; i < state.txns.length; i++) {
      var e = state.txns[i];
      if (e.direction !== t.direction) continue;
      if (t.ref && e.ref && t.ref === e.ref) return e;
      if (e.amount !== t.amount || !merchantsSimilar(e.merchant, t.merchant)) continue;
      var differentSource = e.sources.indexOf(t.source) < 0;
      if (!differentSource) continue;
      var statement = t.source === 'statement' || e.sources.indexOf('statement') >= 0;
      if (statement ? e.date === t.date : Math.abs(e.ts - t.ts) <= win) return e;
    }
    return null;
  }
  function mergeInto(e, t) {
    e.merchant = richer(e.merchant, t.merchant);
    if (!e.ref && t.ref) e.ref = t.ref;
    if (e.instrument === 'Bank' && t.instrument !== 'Bank') e.instrument = t.instrument;
    if (t.instrument === 'Card') e.instrument = 'Card';
    if (!e.bank && t.bank) e.bank = t.bank;
    if (t.source !== 'statement' && e.sources.indexOf('statement') >= 0) { e.ts = t.ts; }
    if (e.sources.indexOf(t.source) < 0) e.sources.push(t.source);
    if (!e.category && t.category) e.category = t.category;
  }

  function parseCSVLine(line) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < line.length; i++) {
      var c = line[i];
      if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur); return out.map(function (s) { return s.trim(); });
  }
  function narrationMerchant(n) {
    var up = String(n || '').toUpperCase();
    if (/^ATM|CASH WDL|CASH WITHDRAWAL/.test(up)) return 'ATM withdrawal';
    var parts = up.split(/[\/-]/).map(function (s) { return s.trim(); });
    var skip = { UPI: 1, PAY: 1, PAYMENT: 1, TO: 1, FROM: 1, POS: 1, IMPS: 1, NEFT: 1, ORDER: 1, REF: 1 };
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (p.length >= 3 && /^[A-Z][A-Z0-9 &.@]*$/.test(p) && !skip[p] && !/^\d+$/.test(p)) {
        if (p.indexOf('@') > 0 && i > 0) continue; return cleanMerchant(p);
      }
    }
    return cleanMerchant(parts[0]);
  }
  function parseStatementCSV(text, opts) {
    opts = opts || {};
    var lines = String(text || '').split(/\r?\n/).filter(function (l) { return l.trim(); });
    var h = -1, cols = {};
    for (var i = 0; i < Math.min(lines.length, 15); i++) {
      var cells = parseCSVLine(lines[i]).map(function (c) { return c.toLowerCase(); });
      var di = cells.findIndex(function (c) { return /^(txn )?date|value date|transaction date/.test(c); });
      var ni = cells.findIndex(function (c) { return /narration|description|particulars|remarks|details/.test(c); });
      if (di >= 0 && ni >= 0) {
        h = i; cols.date = di; cols.narr = ni;
        cols.debit = cells.findIndex(function (c) { return /withdrawal|debit|^dr\b/.test(c); });
        cols.credit = cells.findIndex(function (c) { return /deposit|credit|^cr\b/.test(c); });
        cols.amount = cells.findIndex(function (c) { return /^amount/.test(c); });
        cols.type = cells.findIndex(function (c) { return /^(type|dr\/cr)/.test(c); });
        cols.ref = cells.findIndex(function (c) { return /ref|chq|utr/.test(c); });
        break;
      }
    }
    if (h < 0) return { txns: [], skipped: 0, error: 'Could not find Date and Narration columns' };
    var txns = [], skipped = 0;
    for (var r = h + 1; r < lines.length; r++) {
      var c = parseCSVLine(lines[r]);
      var date = parseDateIn(c[cols.date] || '');
      var amt = null, dir = null;
      if (cols.debit >= 0 && c[cols.debit] && toNum(c[cols.debit]) > 0) { amt = toNum(c[cols.debit]); dir = 'debit'; }
      else if (cols.credit >= 0 && c[cols.credit] && toNum(c[cols.credit]) > 0) { amt = toNum(c[cols.credit]); dir = 'credit'; }
      else if (cols.amount >= 0 && c[cols.amount]) { amt = Math.abs(toNum(c[cols.amount])); dir = /cr/i.test(c[cols.type] || '') ? 'credit' : 'debit'; }
      if (!date || !amt || !(amt > 0)) { skipped++; continue; }
      var narr = c[cols.narr] || '';
      var ref = (narr.match(/\b(\d{12})\b/) || [])[1] || '';
      if (!ref && cols.ref >= 0 && /^\d{9,14}$/.test(c[cols.ref] || '')) ref = c[cols.ref];
      var t = { direction: dir, amount: amt, merchant: narrationMerchant(narr), instrument: /^UPI/i.test(narr) ? 'UPI' : /^ATM|CASH WDL/i.test(narr) ? 'ATM' : 'Bank',
        ref: ref, date: date, ts: new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), 12).getTime(), source: 'statement', bank: '' };
      if (/\bself\b/i.test(narr)) t.excluded = 'self_transfer';
      if (/credit card|card bill|cc bill/i.test(narr)) t.cardBill = true;
      txns.push(t);
    }
    return { txns: txns, skipped: skipped };
  }

  function parseReminder(text, opts) {
    var raw = String(text || '').replace(/\s+/g, ' ').trim();
    if (!/\b(due|emi|premium|bill)\b/i.test(raw) || /\b(debited|credited|paid)\b/i.test(raw)) return null;
    var amount = findAmount(raw), due = parseDateIn(raw.replace(/.*?\bdue (?:on|by|date)\b/i, ''));
    if (!amount || !due) return null;
    var m = raw.match(/\b(airtel|jio|vi|vodafone|bsnl|electricity|insurance|credit card|loan|emi|broadband|gas|lic|netflix)\b/i);
    var kind = /emi|loan/i.test(raw) ? 'EMI' : 'Bill', nm = m ? titleCase(m[1]) : 'Bill';
    if (kind === 'EMI' && /^(Emi|Loan)$/.test(nm)) nm = 'Loan EMI';
    return { name: nm, amount: amount, due: due, kind: kind };
  }

  function ingest(state, items, ctx) {
    ctx = ctx || {};
    var now = ctx.now || Date.now(), tier = state.settings.tier, log = [];
    state = JSON.parse(JSON.stringify(state)); state.bills = state.bills || [];
    function addTxn(t, label) {
      if (t.source === 'share') t.instrument = t.instrument === 'Bank' ? 'Bank' : t.instrument;
      if (t.direction === 'debit' && t.cardBill && state.settings.excludeCardBills) { log.push({ kind: 'excluded', msg: label + ': card bill payment, not counted (counted when the card was used)' }); return; }
      if (t.excluded) { log.push({ kind: 'excluded', msg: label + ': ' + t.excluded.replace('_', ' ') + ', not counted' }); return; }
      t.category = t.direction === 'debit' ? categorise(t.merchant, state.rules, tier, state.customCategories) : null;
      t.sources = [t.source];
      var dup = findDuplicate(state, t, ctx.windowMin);
      if (dup) {
        mergeInto(dup, t);
        log.push({ kind: 'merged', msg: label + ': same payment as ' + (dup.merchant || 'earlier entry') + ' from ' + dup.sources.join(' + ') });
        return;
      }
      pushNew(t, label);
    }
    function pushNew(t, label) {
      t.id = hash([t.source, t.ref, t.amount, t.ts, t.merchant].join('|'));
      if (state.txns.some(function (e) { return e.id === t.id ||
          (e.sources.indexOf(t.source) >= 0 && e.direction === t.direction && e.amount === t.amount && squash(e.merchant) === squash(t.merchant) && Math.abs(e.ts - t.ts) < 30000); })) { log.push({ kind: 'duplicate', msg: label + ': already imported' }); return; }
      state.txns.push(t);
      log.push({ kind: 'added', msg: label + ': ' + (t.direction === 'debit' ? 'spent ' : 'received ') + '₹' + t.amount + (t.merchant ? ' · ' + t.merchant : '') + ' (' + t.instrument + (t.category ? ', ' + t.category : ', untagged') + ')' });
    }
    items.forEach(function (it, n) {
      var label = (it.kind === 'csv' ? 'Statement' : it.source === 'upi' ? 'UPI notification' : it.source === 'share' ? 'Shared message' : 'Bank SMS') + (items.length > 1 ? ' #' + (n + 1) : '');
      if (it.kind === 'csv') {
        var res = parseStatementCSV(it.text);
        if (res.error) { log.push({ kind: 'ignored', msg: label + ': ' + res.error }); return; }
        if (!canUse(tier, 'full_history') && ctx.freeHistoryDays) {
          var cutoff = now - ctx.freeHistoryDays * DAY;
          res.txns = res.txns.filter(function (t) { return t.ts >= cutoff; });
        }
        res.txns.forEach(function (t, i) { addTxn(t, 'Statement row ' + (i + 1)); });
        if (res.skipped) log.push({ kind: 'ignored', msg: label + ': skipped ' + res.skipped + ' rows without a date or amount' });
        return;
      }
      var source = it.source || 'sms';
      if (source === 'sms' && !canUse(tier, 'sms_capture')) {
        if (!ctx.preview) { log.push({ kind: 'blocked', msg: label + ': SMS capture is a paid feature' }); return; }
        if ((it.receivedAt || now) < now - 30 * DAY) { log.push({ kind: 'blocked', msg: label + ': older than the 30-day free preview' }); return; }
      }
      var p = parseMessage(it.text, { source: source, receivedAt: it.receivedAt || now });
      if (p.status === 'ignored' && p.reason === 'no_direction' && (source === 'sms' || source === 'share')) {
        var r = parseReminder(it.text);
        if (r && !canUse(tier, 'bill_reminders')) { log.push({ kind: 'blocked', msg: label + ': ' + r.kind + ' reminder found (bill reminders are paid)' }); return; }
        if (r) { addBillTo(state, { name: r.name, amount: r.amount, kind: r.kind, recurring: false, dueDate: r.due, source: 'sms' }); log.push({ kind: 'reminder', msg: label + ': ' + r.kind + ' reminder, ' + r.name + ' ₹' + r.amount + ' due ' + r.due }); return; }
      }
      if (p.status === 'ignored') { log.push({ kind: 'ignored', msg: label + ': ignored (' + p.reason.replace('_', ' ') + ')' }); return; }
      if (p.status === 'excluded') { log.push({ kind: 'excluded', msg: label + ': ' + p.reason.replace('_', ' ') + ', not counted' }); return; }
      addTxn(p.txn, label);
    });
    state.txns.sort(function (a, b) { return b.ts - a.ts; });
    return { state: state, log: log };
  }


  function addManual(state, input, now) {
    var amount = toNum(input.amount), name = String(input.merchant || '').trim();
    if (!(amount > 0)) return { error: 'Enter an amount above ₹0.' };
    now = now || Date.now();
    state = JSON.parse(JSON.stringify(state));
    var t = { direction: 'debit', amount: amount, merchant: name ? cleanMerchant(name) : 'Cash', instrument: input.cash === false ? 'Other' : 'Cash',
      ref: '', date: input.date || iso(now), ts: now, source: 'manual', bank: '', sources: ['manual'] };
    t.category = input.category || categorise(t.merchant, state.rules, state.settings.tier, state.customCategories);
    t.id = hash(['manual', amount, now, t.merchant].join('|'));
    state.txns.push(t); state.txns.sort(function (a, b) { return b.ts - a.ts; });
    return { state: state, txn: t };
  }
  function removeTxn(state, id) { state = JSON.parse(JSON.stringify(state)); state.txns = state.txns.filter(function (t) { return t.id !== id; }); return state; }
  function tagTransaction(state, id, category, remember) {
    state = JSON.parse(JSON.stringify(state));
    var t = state.txns.find(function (x) { return x.id === id; });
    if (!t) return state;
    t.category = category;
    if (remember !== false && t.merchant) state.rules[t.merchant] = category;
    if (remember !== false && t.merchant) state.txns.forEach(function (x) { if (!x.category && squash(x.merchant) === squash(t.merchant) && x.direction === 'debit') x.category = category; });
    return state;
  }

  function cycleOf(now, payday) {
    var d = new Date(now), y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
    var pd = Math.min(Math.max(1, payday | 0), 28);
    var sy = y, sm = m;
    if (day < pd) { sm = m - 1; if (sm < 1) { sm = 12; sy = y - 1; } }
    var ey = sy, em = sm + 1; if (em > 12) { em = 1; ey = sy + 1; }
    var start = new Date(sy, sm - 1, pd), nextStart = new Date(ey, em - 1, pd);
    var today = new Date(y, m - 1, day);
    var totalDays = Math.round((nextStart - start) / DAY);
    var daysLeft = Math.round((nextStart - today) / DAY);
    return { start: iso(start.getTime()), end: iso(nextStart.getTime() - DAY), daysLeft: daysLeft, totalDays: totalDays, elapsed: totalDays - daysLeft + 1 };
  }

  function addBillTo(state, b) {
    state.bills = state.bills || [];
    var key = squash(b.name) + '|' + (b.recurring ? 'd' + b.dueDay : b.dueDate);
    if (state.bills.some(function (x) { return squash(x.name) + '|' + (x.recurring ? 'd' + x.dueDay : x.dueDate) === key; })) return false;
    b.id = hash(key + '|' + b.amount); b.paidCycles = []; state.bills.push(b); return true;
  }
  function addBill(state, input) {
    var name = String(input.name || '').trim(), amount = toNum(input.amount), day = Math.round(+input.dueDay);
    if (!name) return { error: 'Enter a name, for example Home loan EMI.' };
    if (!(amount > 0)) return { error: 'Enter an amount above ₹0.' };
    if (!(day >= 1 && day <= 31)) return { error: 'Enter a due day from 1 to 31.' };
    state = JSON.parse(JSON.stringify(state));
    var ok = addBillTo(state, { name: name, amount: amount, kind: input.kind === 'EMI' ? 'EMI' : 'Bill', recurring: true, dueDay: day, source: 'manual' });
    return ok ? { state: state } : { error: 'That bill is already in the list.' };
  }
  function removeBill(state, id) { state = JSON.parse(JSON.stringify(state)); state.bills = (state.bills || []).filter(function (b) { return b.id !== id; }); return state; }
  function setBillPaid(state, id, paid, now) {
    state = JSON.parse(JSON.stringify(state)); var c = cycleOf(now || Date.now(), state.settings.payday);
    (state.bills || []).forEach(function (b) {
      if (b.id !== id) return; b.paidCycles = (b.paidCycles || []).filter(function (x) { return x !== c.start; });
      b.unpaidCycles = (b.unpaidCycles || []).filter(function (x) { return x !== c.start; });
      (paid ? b.paidCycles : b.unpaidCycles).push(c.start);
    });
    return state;
  }
  function billDueInCycle(b, c) {
    if (!b.recurring) return b.dueDate >= c.start && b.dueDate <= c.end ? b.dueDate : null;
    var y = +c.start.slice(0, 4), m = +c.start.slice(5, 7);
    for (var i = 0; i < 2; i++) {
      var yy = y, mm = m + i; if (mm > 12) { mm -= 12; yy++; }
      var d = isoParts(yy, mm, Math.min(b.dueDay, new Date(yy, mm, 0).getDate()));
      if (d >= c.start && d <= c.end) return d;
    }
    return null;
  }
  function namesMatch(a, b) { var x = squash(a), y = squash(b); return !!x && !!y && x.length > 2 && y.length > 2 && (x.indexOf(y) >= 0 || y.indexOf(x) >= 0); }
  function billsForCycle(state, now) {
    var c = cycleOf(now, state.settings.payday), today = iso(now), used = {};
    return (state.bills || []).map(function (b) {
      var due = billDueInCycle(b, c); if (!due) return null;
      var match = state.txns.find(function (t) {
        return !used[t.id] && t.direction === 'debit' && t.amount === b.amount && t.date >= c.start && t.date <= c.end &&
          (namesMatch(t.merchant, b.name) || t.category === 'Bills');
      });
      if (match) used[match.id] = 1;
      var manualPaid = (b.paidCycles || []).indexOf(c.start) >= 0, manualUnpaid = (b.unpaidCycles || []).indexOf(c.start) >= 0;
      var paid = manualPaid || (!!match && !manualUnpaid);
      return { id: b.id, name: b.name, amount: b.amount, kind: b.kind, due: due, source: b.source, recurring: b.recurring,
        status: paid ? 'paid' : due < today ? 'overdue' : 'upcoming', matchedTxn: match && !manualUnpaid ? match.id : null };
    }).filter(Boolean).sort(function (a, b) { return a.due < b.due ? -1 : 1; });
  }
  function spendTxns(state) { return state.txns.filter(function (t) { return t.direction === 'debit'; }); }
  function computeStats(state, now) {
    now = now || Date.now();
    var s = state.settings, c = cycleOf(now, s.payday), today = iso(now);
    var spend = spendTxns(state).filter(function (t) { return t.date >= c.start && t.date <= c.end; });
    var spent = spend.reduce(function (a, t) { return a + t.amount; }, 0);
    var spentToday = spend.filter(function (t) { return t.date === today; }).reduce(function (a, t) { return a + t.amount; }, 0);
    var byCat = {};
    spend.forEach(function (t) { var k = t.category || 'Untagged'; byCat[k] = (byCat[k] || 0) + t.amount; });
    var linked = canUse(s.tier, 'linked_bills'), bills = linked ? billsForCycle(state, now) : [];
    var reserved = bills.filter(function (b) { return b.status !== 'paid'; }).reduce(function (a, b) { return a + b.amount; }, 0);
    var remaining = s.monthlyBudget - spent - reserved;
    var daily = c.daysLeft > 0 ? Math.max(0, Math.floor(remaining / c.daysLeft)) : 0;
    return { cycle: c, spent: spent, spentToday: spentToday, remaining: remaining, dailyAllowance: daily,
      overBudget: remaining < 0, reserved: reserved, bills: bills, billsLinked: linked, byCategory: byCat, count: spend.length, untagged: spend.filter(function (t) { return !t.category; }).length };
  }
  function repeatSmallSpends(state, now, opts) {
    opts = opts || {}; var max = opts.max || 300, minCount = opts.minCount || 3;
    var c = cycleOf(now || Date.now(), state.settings.payday), groups = {};
    spendTxns(state).forEach(function (t) {
      if (t.amount > max || t.date < c.start || t.date > c.end || !t.merchant) return;
      var k = squash(t.merchant); if (!k || /^upicontact/.test(k)) return;
      (groups[k] = groups[k] || { merchant: t.merchant, count: 0, total: 0 });
      groups[k].count++; groups[k].total += t.amount;
    });
    return Object.keys(groups).map(function (k) { return groups[k]; }).filter(function (g) { return g.count >= minCount; })
      .map(function (g) { g.avg = Math.round(g.total / g.count); g.projectedMonthly = Math.round(g.total / Math.max(1, c.elapsed) * c.totalDays); return g; })
      .sort(function (a, b) { return b.total - a.total; });
  }
  function toCSV(state) {
    var rows = [['date', 'direction', 'amount', 'merchant', 'category', 'instrument', 'sources', 'ref']];
    state.txns.forEach(function (t) { rows.push([t.date, t.direction, t.amount, t.merchant, t.category || '', t.instrument, t.sources.join('+'), t.ref]); });
    return rows.map(function (r) { return r.map(function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\n');
  }

  function sampleData(now) {
    function at(off, h, m) { var d = new Date(now); d.setDate(d.getDate() - off); d.setHours(h, m, 0, 0); return d; }
    function dmy(d, sep, yl) { return pad(d.getDate()) + sep + pad(d.getMonth() + 1) + sep + (yl === 4 ? d.getFullYear() : String(d.getFullYear()).slice(2)); }
    function mon(d, sep) { return pad(d.getDate()) + sep + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()] + sep + String(d.getFullYear()).slice(2); }
    var out = [], d;
    function add(source, d, text) { out.push({ kind: 'message', source: source, receivedAt: d.getTime(), text: text }); }
    d = at(0, 9, 12); add('upi', d, 'Paid ₹60 to Chai Point'); add('sms', d, 'Rs.60.00 debited from A/c XX1234 on ' + dmy(d, '-') + ' to VPA chaipoint@icici (UPI Ref No 412345678901). Not you? Call 1800-000-000');
    d = at(0, 13, 40); add('upi', d, 'Paid ₹450 to Zomato'); add('sms', d, 'Sent Rs.450.00 From HDFC Bank A/C *1234 To ZOMATO On ' + dmy(d, '/') + ' Ref 412345678902');
    d = at(1, 20, 5); add('sms', d, 'Rs 1,299.00 spent on HDFC Bank Card x5678 at AMAZON on ' + dmy(d, '-', 4) + '. Avl limit Rs 85,000.00');
    d = at(1, 20, 4); add('sms', d, 'Your OTP for transaction of Rs 1,299.00 at AMAZON is 482910. Do not share it with anyone.');
    [1, 2, 3, 4].forEach(function (o) { add('upi', at(o, 9, 5 + o), 'Paid ₹60 to Chai Point'); });
    d = at(2, 19, 0); add('sms', d, 'Dear UPI user A/C X1234 debited by 230.0 on date ' + mon(d, '') + ' trf to BLINKIT Refno 412345678903. If not u? call 1800-111-111');
    add('upi', at(3, 18, 30), 'Paid ₹3,500 to Rahul Sharma');
    d = at(5, 11, 0); add('sms', d, 'Rs.5000.00 debited from A/c XX1234 on ' + dmy(d, '-') + ' for HDFC Credit Card bill payment. UPI Ref 412345678904');
    d = at(4, 10, 0); add('sms', d, 'Rs.45,000.00 credited to A/c XX1234 on ' + dmy(d, '-') + ' by NEFT-ACME CORP SALARY');
    d = at(5, 15, 0); add('sms', d, 'Rs.10000.00 debited from A/c XX1234 on ' + dmy(d, '-') + ' to VPA mynameself@sbi - Transfer to self (UPI Ref 412345678905)');
    var due = at(-4, 9, 0); add('sms', at(1, 8, 0), 'Your Airtel postpaid bill of Rs 799.00 is due on ' + dmy(due, '-', 4) + '. Pay now to avoid late fee.');
    add('sms', at(2, 9, 0), 'EMI of Rs 12,500.00 for your Home Loan a/c XX9921 is due on ' + dmy(at(-10, 9, 0), '-', 4) + '. Keep sufficient balance.');
    add('sms', at(1, 12, 0), 'Your UPI payment of Rs 250.00 to SWIGGY failed. Amount not debited.');
    d = at(6, 21, 0); add('sms', d, 'ICICI Bank Acct XX123 debited for Rs 899.00 on ' + mon(d, '-') + '; NETFLIX credited. UPI:412345678906.');
    d = at(6, 8, 30); add('sms', d, 'Rs 187.50 debited from A/c XX1234 on ' + dmy(d, '-') + ' to VPA uber@axis UPI Ref 412345678907');
    d = at(45, 14, 0); add('sms', d, 'Rs.340.00 debited from A/c XX1234 on ' + dmy(d, '-') + ' to VPA dominos@icici (UPI Ref No 412345678908)');
    return out;
  }
  function sampleCSV(now) {
    function dd(off) { var d = new Date(now); d.setDate(d.getDate() - off); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); }
    return ['Date,Narration,Chq/Ref No,Withdrawal Amt,Deposit Amt,Closing Balance',
      dd(2) + ',UPI-BLINKIT-blinkit@ybl-412345678903-PAYMENT,412345678903,230.00,,52000.00',
      dd(7) + ',UPI-SWIGGY-swiggy@icici-412345678909-ORDER,412345678909,610.00,,51390.00',
      dd(8) + ',ATM WDL MUMBAI,000123,2000.00,,49390.00',
      dd(9) + ',SALARY CREDIT ACME CORP,,,45000.00,94390.00',
      dd(10) + ',UPI-RAPIDO-rapido@axisbank-412345678910-RIDE,412345678910,95.00,,94295.00'].join('\n');
  }

  return { parseMessage: parseMessage, parseStatementCSV: parseStatementCSV, parseReminder: parseReminder, ingest: ingest,
    categorise: categorise, categoriesFor: categoriesFor, canUse: canUse, defaultState: defaultState, tagTransaction: tagTransaction, addManual: addManual, removeTxn: removeTxn, addBill: addBill, removeBill: removeBill, setBillPaid: setBillPaid, billsForCycle: billsForCycle,
    computeStats: computeStats, repeatSmallSpends: repeatSmallSpends, cycleOf: cycleOf, toCSV: toCSV, sampleData: sampleData,
    sampleCSV: sampleCSV, cleanMerchant: cleanMerchant, iso: iso, FEATURES: FEATURES, FREE_CATEGORIES: FREE_CATEGORIES, PAID_CATEGORIES: PAID_CATEGORIES };
});
