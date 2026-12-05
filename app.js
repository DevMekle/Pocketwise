(function () {
  var KEY = 'upi_tracker_proto_v1';
  var state = load(), lastLog = [], formError = '', billError = '';
  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.txns) { s.bills = s.bills || []; delete s.reminders; return s; } } catch (e) {}
    return Core.defaultState();
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function inr(n) { return '₹' + Math.round(n).toLocaleString('en-IN'); }
  function niceDate(iso) { var d = new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)); return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); }
  function tier() { return state.settings.tier; }
  function paid() { return tier() === 'paid'; }
  function run(items, ctx) {
    ctx = Object.assign({ now: Date.now() }, ctx || {});
    var r = Core.ingest(state, items, ctx);
    state = r.state; lastLog = r.log; save(); render();
  }
  var SRC = { upi: 'UPI notif', sms: 'SMS', statement: 'Statement' };

  function render() {
    var now = Date.now(), st = Core.computeStats(state, now), s = state.settings;
    var cats = Core.categoriesFor(tier(), state.customCategories);
    var pct = s.monthlyBudget > 0 ? Math.min(100, st.spent / s.monthlyBudget * 100) : 0;
    var catRows = Object.keys(st.byCategory).sort(function (a, b) { return st.byCategory[b] - st.byCategory[a]; }).map(function (k) {
      var w = st.spent ? st.byCategory[k] / st.spent * 100 : 0;
      return '<div class="cat"><span>' + esc(k) + '</span><div class="bar"><i style="width:' + w.toFixed(1) + '%"></i></div><span style="text-align:right">' + inr(st.byCategory[k]) + '</span></div>';
    }).join('');
    var untagged = state.txns.filter(function (t) { return t.direction === 'debit' && !t.category; }).slice(0, 5);
    var tagHtml = untagged.map(function (t) {
      return '<div style="margin:8px 0"><div class="row"><span><b>' + esc(t.merchant || 'Unknown') + '</b> · ' + niceDate(t.date) + (t === untagged[0] ? ' <span class="badge free">Latest</span>' : '') + '</span><span>' + inr(t.amount) + '</span></div><div class="chips">' +
        cats.map(function (c) { return '<button class="chip" data-tag="' + esc(t.id) + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div></div>';
    }).join('');

    var insights;
    if (paid()) {
      var rep = Core.repeatSmallSpends(state, now);
      var repHtml = rep.length ? rep.map(function (g) {
        return '<div class="row" style="margin:4px 0"><span>' + esc(g.merchant) + ' <span class="note">' + g.count + '× · avg ' + inr(g.avg) + '</span></span><span>' + inr(g.total) + ' <span class="note">→ ~' + inr(g.projectedMonthly) + '/cycle</span></span></div>';
      }).join('') : '<div class="note">No merchant with 3 or more spends under ₹300 this cycle yet.</div>';
      insights = '<div class="card"><h2>Repeat small spends <span class="badge paid">Paid</span></h2>' + repHtml + '</div>';
    } else {
      insights = '<div class="card locked"><h2>Repeat small spends</h2><div style="font-size:13px">Paid feature. Switch to Paid at the top to test it.</div></div>';
    }


    var STATUS = { paid: 'Paid', overdue: 'Overdue', upcoming: 'Due' };
    var billsCard;
    if (st.billsLinked) {
      var rows = st.bills.map(function (b) {
        return '<div class="tx"><div><div class="m">' + esc(b.name) + ' <span class="badge">' + esc(b.kind) + '</span>' + (b.source === 'sms' ? '<span class="badge">From SMS</span>' : '') + '</div>' +
          '<div class="note">' + STATUS[b.status] + ' ' + niceDate(b.due) + (b.status === 'paid' && b.matchedTxn ? ' · matched a captured payment' : b.status !== 'paid' ? ' · held back from your daily limit' : '') + '</div></div>' +
          '<div style="text-align:right"><div class="a"' + (b.status === 'overdue' ? ' style="color:var(--warn)"' : '') + '>' + inr(b.amount) + '</div>' +
          '<div class="btns" style="justify-content:flex-end;margin-top:4px"><button class="chip" data-bill-paid="' + esc(b.id) + '" data-to="' + (b.status === 'paid' ? '0' : '1') + '">' + (b.status === 'paid' ? 'Mark unpaid' : 'Mark paid') + '</button>' +
          '<button class="chip" data-bill-del="' + esc(b.id) + '" aria-label="Remove ' + esc(b.name) + '">Remove</button></div></div></div>';
      }).join('') || '<div class="note">No bills or EMIs due this cycle. Add one below, or load the sample messages to pick up bill and EMI reminders from SMS.</div>';
      var notThisCycle = (state.bills || []).length - st.bills.length;
      billsCard = '<div class="card"><h2>Bills and EMIs <span class="badge paid">Paid</span></h2>' +
        '<div class="note" style="margin-bottom:6px">Unpaid bills due before payday are held back, so your daily limit only counts money that is really free. A bill is marked paid when a matching payment is captured.</div>' + rows +
        (notThisCycle > 0 ? '<div class="note" style="margin-top:6px">' + notThisCycle + ' more not due this cycle.</div>' : '') +
        '<div style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px"><div class="note" style="margin-bottom:6px">Add a monthly bill or EMI</div>' +
        '<div style="display:grid;grid-template-columns:minmax(0,1fr) 96px;gap:8px"><input id="bName" placeholder="Name, e.g. Home loan EMI" aria-label="Bill name"><input id="bAmt" type="number" min="1" placeholder="₹ amount" aria-label="Amount"></div>' +
        '<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:8px;margin-top:8px"><select id="bKind" aria-label="Type"><option>EMI</option><option>Bill</option></select><input id="bDay" type="number" min="1" max="31" placeholder="Due day (1-31)" aria-label="Due day of month"><button class="btn" id="bAdd">Add</button></div>' +
        (billError ? '<div class="err" id="bErr">' + esc(billError) + '</div>' : '') + '</div></div>';
    } else {
      billsCard = '<div class="card locked"><h2>Link your EMIs and bills</h2><div style="font-size:13px">Paid feature. Your daily limit would hold back money for EMIs and bills due before payday, so it matches what you can really spend. Switch to Paid at the top to test it.</div></div>';
    }
    var breakdown = st.billsLinked ? '<div class="note" style="margin-top:6px">' + inr(s.monthlyBudget) + ' budget − ' + inr(st.spent) + ' spent − ' + inr(st.reserved) + ' bills due = ' + inr(Math.max(0, st.remaining)) + ' ÷ ' + st.cycle.daysLeft + ' days</div>'
      : '<div class="note" style="margin-top:6px">' + inr(s.monthlyBudget) + ' budget − ' + inr(st.spent) + ' spent = ' + inr(Math.max(0, st.remaining)) + ' ÷ ' + st.cycle.daysLeft + ' days. Upcoming bills are not held back on Free.</div>';
    var txHtml = state.txns.slice(0, 60).map(function (t) {
      var sel = t.direction === 'debit' ? '<select data-cat-for="' + esc(t.id) + '"><option value="">Untagged</option>' + cats.concat(t.category && cats.indexOf(t.category) < 0 ? [t.category] : []).map(function (c) { return '<option' + (t.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' : '';
      return '<div class="tx"><div><div class="m">' + esc(t.merchant || (t.direction === 'credit' ? 'Money received' : 'Unknown')) + '</div><div class="note">' + niceDate(t.date) + ' · ' + esc(t.instrument) +
        t.sources.map(function (x) { return '<span class="badge">' + esc(SRC[x] || x) + '</span>'; }).join('') + '</div></div><div style="text-align:right"><div class="a' + (t.direction === 'credit' ? ' cr' : '') + '">' + (t.direction === 'credit' ? '+' : '') + inr(t.amount) + '</div>' + sel + '</div></div>';
    }).join('') || '<div class="note">No transactions yet. Load the samples below or paste a message.</div>';

    var logHtml = lastLog.length ? '<div class="card"><h2>What happened</h2><ul class="log">' + lastLog.map(function (l) { return '<li class="k-' + l.kind + '">' + esc(l.msg) + '</li>'; }).join('') + '</ul></div>' : '';

    document.getElementById('app').innerHTML =
      '<header><h1>Spend tracker</h1><div class="seg" role="group" aria-label="Plan"><button data-tier="free" class="' + (paid() ? '' : 'on') + '">Free</button><button data-tier="paid" class="' + (paid() ? 'on' : '') + '">Paid</button></div></header>' +
      '<div class="note">Prototype for testing the logic. A browser cannot read SMS or notifications, so paste messages or load samples. Everything stays in this browser.</div>' +
      '<div class="card"><div class="grid"><div><div class="note">Spent today</div><div class="big">' + inr(st.spentToday) + '</div></div><div><div class="note">You can spend per day</div><div class="big">' + inr(st.dailyAllowance) + '</div></div></div>' +
      '<div class="bar' + (st.overBudget ? ' over' : '') + '"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<div class="row note"><span>' + inr(st.spent) + ' of ' + inr(s.monthlyBudget) + ' spent this cycle</span><span>' + st.cycle.daysLeft + ' days to payday</span></div>' +
      breakdown + (st.overBudget ? '<div class="err">Over by ' + inr(-st.remaining) + (st.reserved ? ' once bills due are paid' : '') + '</div>' : '') + '</div>' +
      (tagHtml ? '<div class="card"><h2>What was this payment? <span class="note">(' + st.untagged + ' to tag)</span></h2><div class="note">One tap. The app remembers the merchant next time.</div>' + tagHtml + '</div>' : '') +
      billsCard +
      (catRows ? '<div class="card"><h2>Where it went</h2>' + catRows + '</div>' : '') +
      insights +
      '<div class="card"><h2>Capture</h2>' +
      '<div class="row"><select id="src"><option value="upi">UPI app notification</option><option value="sms">Bank SMS' + (paid() ? '' : ' (paid)') + '</option><option value="csv">Statement CSV</option></select><span class="note">One message per line</span></div>' +
      '<textarea id="txt" placeholder="Paid ₹120 to Swiggy"></textarea>' + (formError ? '<div class="err">' + esc(formError) + '</div>' : '') +
      '<div class="btns"><button class="btn" id="add">Add</button><button class="btn ghost" id="sample">Load sample messages</button><button class="btn ghost" id="sampleCsv">Load sample statement</button></div>' +
      (paid() ? '' : '<div class="btns"><button class="btn paid" id="preview"' + (s.previewUsed ? ' disabled' : '') + '>' + (s.previewUsed ? '30-day SMS preview used' : 'Run 30-day SMS preview (once)') + '</button></div>') +
      '</div>' + logHtml +
      '<div class="card"><h2>Transactions</h2>' + txHtml + '</div>' +
      '<div class="card"><details><summary>Settings</summary>' +
      '<label class="f">Monthly budget (₹)<input type="number" id="budget" min="0" step="500" value="' + s.monthlyBudget + '"></label>' +
      '<label class="f">Payday (day of month)<input type="number" id="payday" min="1" max="28" value="' + s.payday + '"></label>' +
      '<label class="f">Leave out credit card bill payments<input type="checkbox" id="cardbills"' + (s.excludeCardBills ? ' checked' : '') + '></label>' +
      '<div class="btns"><button class="btn ghost" id="export">Export CSV</button><button class="btn ghost" id="reset">Reset all data</button></div></details></div>';
    bind();
  }

  function bind() {
    var $ = function (id) { return document.getElementById(id); };
    document.querySelectorAll('[data-tier]').forEach(function (b) { b.onclick = function () { state.settings.tier = b.dataset.tier; save(); render(); }; });
    document.querySelectorAll('[data-tag]').forEach(function (b) { b.onclick = function () { state = Core.tagTransaction(state, b.dataset.tag, b.dataset.cat, true); save(); render(); }; });
    document.querySelectorAll('[data-cat-for]').forEach(function (sel) { sel.onchange = function () { state = Core.tagTransaction(state, sel.dataset.catFor, sel.value || null, !!sel.value); save(); render(); }; });
    $('txt').oninput = function () { if (formError) { formError = ''; var e = document.querySelector('.card .err'); if (e && e.previousElementSibling === $('txt')) e.remove(); } };
    $('add').onclick = function () {
      var src = $('src').value, txt = $('txt').value.trim();
      if (!txt) { formError = 'Paste at least one message or statement first.'; render(); return; }
      formError = '';
      if (src === 'csv') run([{ kind: 'csv', text: txt }]);
      else run(txt.split(/\n+/).filter(Boolean).map(function (line) { return { kind: 'message', source: src, text: line, receivedAt: Date.now() }; }));
    };
    document.querySelectorAll('[data-bill-paid]').forEach(function (b) { b.onclick = function () { state = Core.setBillPaid(state, b.dataset.billPaid, b.dataset.to === '1', Date.now()); save(); render(); }; });
    document.querySelectorAll('[data-bill-del]').forEach(function (b) { b.onclick = function () { state = Core.removeBill(state, b.dataset.billDel); save(); render(); }; });
    if ($('bAdd')) {
      ['bName', 'bAmt', 'bDay'].forEach(function (id) { $(id).oninput = function () { if (billError) { billError = ''; var e = $('bErr'); if (e) e.remove(); } }; });
      $('bAdd').onclick = function () {
        var r = Core.addBill(state, { name: $('bName').value, amount: $('bAmt').value, kind: $('bKind').value, dueDay: $('bDay').value });
        if (r.error) { var keep = { n: $('bName').value, a: $('bAmt').value, k: $('bKind').value, d: $('bDay').value }; billError = r.error; render(); $('bName').value = keep.n; $('bAmt').value = keep.a; $('bKind').value = keep.k; $('bDay').value = keep.d; return; }
        billError = ''; state = r.state; save(); render();
      };
    }
    $('sample').onclick = function () { run(Core.sampleData(Date.now())); };
    $('sampleCsv').onclick = function () { run([{ kind: 'csv', text: Core.sampleCSV(Date.now()) }]); };
    if ($('preview')) $('preview').onclick = function () {
      var sms = Core.sampleData(Date.now()).filter(function (i) { return i.source === 'sms'; });
      state.settings.previewUsed = true; run(sms, { preview: true });
    };
    $('budget').onchange = function () { var v = Math.max(0, +this.value || 0); state.settings.monthlyBudget = v; save(); render(); };
    $('payday').onchange = function () { var v = Math.min(28, Math.max(1, Math.round(+this.value || 1))); state.settings.payday = v; save(); render(); };
    $('cardbills').onchange = function () { state.settings.excludeCardBills = this.checked; save(); render(); };
    $('export').onclick = function () {
      var blob = new Blob([Core.toCSV(state)], { type: 'text/csv' }), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = 'spends.csv'; document.body.appendChild(a); a.click(); a.remove();
    };
    $('reset').onclick = function () { var t = state.settings.tier; state = Core.defaultState(); state.settings.tier = t; lastLog = []; save(); render(); };
  }
  render();
})();
