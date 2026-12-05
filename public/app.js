(function () {
  'use strict';
  var KEY = 'pocketwise_v1', OLD_KEY = 'upi_tracker_proto_v1';
  var APK_URL = 'https://github.com/DevMekle/Pocketwise/releases/download/android-latest/pocketwise.apk';
  var N = window.PocketwiseNative || null;
  var IS_NATIVE = !!N;
  var state = load();
  var log = [];
  var ui = { step: 0, err: {}, toast: '', payBusy: false, payMsg: '', config: null, perm: {}, resetArmed: false, installEvt: null, pendingSms: 0, restoreMsg: '' };

  // ---------- storage ----------
  function load() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(KEY)) || JSON.parse(localStorage.getItem(OLD_KEY)); } catch (e) {}
    if (!s || !s.txns) s = Core.defaultState();
    s.bills = s.bills || []; delete s.reminders;
    s.settings = Object.assign({ monthlyBudget: 30000, payday: 1, tier: 'free', previewUsed: false, excludeCardBills: true, onboarded: false, licence: '' }, s.settings || {});
    s.rules = s.rules || {}; s.customCategories = s.customCategories || [];
    return s;
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }

  // ---------- helpers ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function inr(n) { return '₹' + Math.round(n).toLocaleString('en-IN'); }
  function niceDate(iso) { var d = new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)); return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }); }
  function $(id) { return document.getElementById(id); }
  function paid() { return state.settings.tier === 'paid'; }
  function nat(fn) {
    if (!N || typeof N[fn] !== 'function') return undefined;
    try { return N[fn].apply(N, [].slice.call(arguments, 1)); } catch (e) { return undefined; }
  }
  function toast(msg) { ui.toast = msg; }

  // ---------- licence ----------
  function licencePayload() {
    var t = state.settings.licence;
    if (!t) return null;
    try {
      var b = t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
      while (b.length % 4) b += '=';
      var p = JSON.parse(atob(b));
      return p.exp > Date.now() ? p : null;
    } catch (e) { return null; }
  }
  function syncTier() { state.settings.tier = licencePayload() ? 'paid' : 'free'; }
  function checkLicenceOnline() {
    if (!state.settings.licence) return;
    fetch('/api/license', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: state.settings.licence }) })
      .then(function (r) { return r.json(); })
      .then(function (v) { if (v.valid === false) { state.settings.licence = ''; syncTier(); save(); toast('Your Plus licence was not valid on this device.'); render(); } })
      .catch(function () {});
  }

  // ---------- capture ----------
  function run(items, ctx, quiet) {
    ctx = Object.assign({ now: Date.now() }, ctx || {});
    var before = state.txns.length;
    var r = Core.ingest(state, items, ctx);
    state = r.state;
    var added = state.txns.length - before;
    if (quiet) { if (added > 0) toast(added + (added > 1 ? ' new payments' : ' new payment') + ' captured'); }
    else log = r.log;
    save(); render();
    return added;
  }
  function permStatus() { ui.perm = { notif: !!nat('hasNotificationAccess'), sms: !!nat('hasSmsPermission'), notify: nat('canPostNotifications') !== false }; }
  function drain() {
    var raw = nat('drainQueue');
    if (!raw) return;
    var items; try { items = JSON.parse(raw); } catch (e) { return; }
    if (!items || !items.length) return;
    run(items.map(function (i) { return { kind: 'message', source: i.source, text: i.text, receivedAt: i.ts }; }), {}, true);
  }
  function importSms(days) {
    var raw = nat('readSmsHistory', days), items = [];
    try { items = JSON.parse(raw || '[]'); } catch (e) {}
    var preview = !paid();
    if (preview) state.settings.previewUsed = true;
    var n = run(items.map(function (i) { return { kind: 'message', source: 'sms', text: i.text, receivedAt: i.ts }; }), { preview: preview }, false);
    toast('Read ' + items.length + ' bank messages from the last ' + days + ' days, ' + n + ' new payments added.');
    render();
  }
  function askSms(days) {
    if (nat('hasSmsPermission')) importSms(days);
    else { ui.pendingSms = days; nat('requestSmsPermission'); }
  }
  window.onNativeCapture = function () { drain(); };
  window.onNativeResume = function () { permStatus(); syncTier(); drain(); render(); };
  window.onNativePermission = function (kind, granted) {
    permStatus();
    if (kind === 'sms' && granted && ui.pendingSms) { var d = ui.pendingSms; ui.pendingSms = 0; importSms(d); return; }
    if (kind === 'sms' && !granted) toast('SMS access was not allowed. If Android says it is restricted, see the steps under Capture.');
    ui.pendingSms = 0; render();
  };

  // ---------- payments ----------
  function loadConfig() {
    fetch('/api/config').then(function (r) { return r.json(); })
      .then(function (c) { ui.config = c; render(); })
      .catch(function () { ui.config = { enabled: false, offline: true }; render(); });
  }
  function loadScript(src) {
    return new Promise(function (ok, fail) {
      if (window.Razorpay) return ok();
      var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = fail; document.head.appendChild(s);
    });
  }
  function upgrade() {
    var c = ui.config;
    if (!c || !c.enabled) { ui.payMsg = c && c.offline ? 'You seem to be offline. Connect to the internet to upgrade.' : 'Payments are not set up yet.'; render(); return; }
    ui.payBusy = true; ui.payMsg = ''; render();
    loadScript('https://checkout.razorpay.com/v1/checkout.js')
      .then(function () { return fetch('/api/create-order', { method: 'POST' }); })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'order'); return j; }); })
      .then(function (o) {
        var rz = new window.Razorpay({
          key: o.keyId, amount: o.amount, currency: 'INR', order_id: o.orderId, name: 'Pocketwise', description: o.label,
          theme: { color: '#0f6e56' },
          handler: function (resp) {
            fetch('/api/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(resp) })
              .then(function (r) { return r.json(); })
              .then(function (v) {
                if (v.licence) { state.settings.licence = v.licence; syncTier(); save(); ui.payMsg = 'Pocketwise Plus is on. Payment ID ' + resp.razorpay_payment_id + ' (keep it to restore Plus on another device).'; }
                else ui.payMsg = v.error || 'Payment could not be confirmed.';
                ui.payBusy = false; render();
              })
              .catch(function () { ui.payBusy = false; ui.payMsg = 'Paid, but we could not confirm it. Use Restore in Settings with payment ID ' + resp.razorpay_payment_id + '.'; render(); });
          },
          modal: { ondismiss: function () { ui.payBusy = false; render(); } }
        });
        rz.on('payment.failed', function (e) { ui.payBusy = false; ui.payMsg = 'Payment failed: ' + ((e.error && e.error.description) || 'please try again') + '.'; render(); });
        rz.open();
      })
      .catch(function (e) { ui.payBusy = false; ui.payMsg = 'Could not start the payment. ' + (e && e.message && e.message !== 'order' ? e.message : 'Check your connection and try again.'); render(); });
  }
  function restore(pid) {
    ui.restoreMsg = 'Checking…'; render();
    fetch('/api/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paymentId: pid }) })
      .then(function (r) { return r.json(); })
      .then(function (v) {
        if (v.licence) { state.settings.licence = v.licence; syncTier(); save(); ui.restoreMsg = 'Plus restored on this device.'; }
        else ui.restoreMsg = v.error || 'Could not restore.';
        render();
      })
      .catch(function () { ui.restoreMsg = 'Could not reach the server. Check your connection.'; render(); });
  }

  // ---------- rendering ----------
  function priceText() { var c = ui.config; return c && c.amount ? inr(c.amount / 100) + ' a year' : '₹499 a year'; }

  function onboardingHtml() {
    var s = state.settings, step = ui.step;
    var dots = '<div class="steps">' + [0, 1].map(function (i) { return '<i class="' + (i <= step ? 'on' : '') + '"></i>'; }).join('') + '</div>';
    if (step === 0) {
      return '<div class="card">' + dots + '<div class="hero">See where your money goes, without typing.</div>' +
        '<p class="note" style="margin-top:0">Pocketwise picks up your UPI and bank payments by itself and tells you how much you can spend each day until payday. Everything stays on this phone.</p>' +
        '<label class="f" for="obBudget">Monthly spending budget (₹)</label><input id="obBudget" type="number" inputmode="numeric" min="1" value="' + esc(s.monthlyBudget) + '">' +
        '<label class="f" for="obPayday">Payday (day of the month)</label><input id="obPayday" type="number" inputmode="numeric" min="1" max="28" value="' + esc(s.payday) + '">' +
        '<div class="note" style="margin-top:4px">If you are paid on the 29th to 31st, enter 28.</div>' +
        (ui.err.ob ? '<div class="err" id="obErr">' + esc(ui.err.ob) + '</div>' : '') +
        '<div class="btns"><button class="btn accent block" id="obNext">Next</button></div></div>';
    }
    return '<div class="card">' + dots + '<div class="hero">Turn on automatic capture</div>' + captureSetupHtml(true) +
      '<div class="btns"><button class="btn accent block" id="obDone">Start using Pocketwise</button></div>' +
      '<div class="btns" style="justify-content:center"><button class="btn ghost" id="obSample">Try it with sample data first</button></div></div>';
  }

  function restrictedHelp() {
    return '<details style="margin-top:8px"><summary class="note">Android says the setting is restricted?</summary>' +
      '<ol class="note" style="padding-left:18px;margin:6px 0"><li>Tap <b>Open app info</b> below.</li><li>Tap the ⋮ menu at the top right.</li><li>Choose <b>Allow restricted settings</b> and confirm.</li><li>Come back and tap Turn on again.</li></ol>' +
      '<button class="chip" id="appInfo">Open app info</button></details>';
  }

  function captureSetupHtml(onboarding) {
    var p = ui.perm;
    if (IS_NATIVE) {
      var smsLine = paid()
        ? (p.sms ? '<span class="ok">On</span>' : '<button class="chip" id="smsOn">Turn on</button>')
        : (state.settings.previewUsed ? '<span class="badge paid">Plus</span>' : '<button class="chip" id="smsPreview">Preview 30 days</button>');
      return '<div class="status"><div><div><span class="dot ' + (p.notif ? 'on' : 'off') + '"></span><b>UPI app payments</b> <span class="badge free">Free</span></div>' +
        '<div class="note">Reads payment notifications from Google Pay, PhonePe, Paytm, BHIM and similar apps. Nothing else.</div></div>' +
        (p.notif ? '<span class="ok">On</span>' : '<button class="chip" id="notifOn">Turn on</button>') + '</div>' +
        '<div class="status"><div><div><span class="dot ' + (paid() && p.sms ? 'on' : '') + '"></span><b>Bank SMS</b> <span class="badge paid">Plus</span></div>' +
        '<div class="note">Adds card spends, bank debits and bill reminders. Only bank messages are read; personal SMS are ignored.' + (paid() ? '' : (state.settings.previewUsed ? ' You have used your free preview.' : ' Free once: see your last 30 days.')) + '</div></div>' + smsLine + '</div>' +
        (p.notif && (p.sms || !paid()) ? '' : restrictedHelp()) +
        (p.notify ? '' : '<div class="note" style="margin-top:8px">Tip: allow Pocketwise notifications to get a nudge to tag each new payment.</div>');
    }
    var android = /android/i.test(navigator.userAgent);
    return (android ? '<div class="status"><div><b>Get the Android app</b><div class="note">Captures UPI payments and bank SMS automatically. Android will warn you because it is not from the Play Store yet.</div></div><a class="chip" href="' + APK_URL + '" style="text-decoration:none">Download</a></div>' : '') +
      '<div class="status"><div><b>Share messages to Pocketwise</b><div class="note">' + (ui.installEvt ? 'Install Pocketwise, then share a bank SMS or payment message to it.' : 'Add Pocketwise to your home screen, then share bank messages to it, or paste them under Add.') + '</div></div>' +
      (ui.installEvt ? '<button class="chip" id="install">Install</button>' : '') + '</div>' +
      (onboarding ? '<div class="status"><div><b>Upload a bank statement</b><div class="note">CSV from your bank\'s net banking. Fills in anything you missed.</div></div></div>' : '');
  }

  function render() {
    var root = $('app');
    syncTier();
    if (!state.settings.onboarded) { root.innerHTML = '<header><h1>Pocketwise</h1></header>' + onboardingHtml(); bind(); return; }
    var now = Date.now(), st = Core.computeStats(state, now), s = state.settings;
    var cats = Core.categoriesFor(s.tier, state.customCategories);
    var pct = s.monthlyBudget > 0 ? Math.min(100, st.spent / s.monthlyBudget * 100) : 0;
    var h = '';

    if (ui.toast) h += '<div class="toast" role="status">' + esc(ui.toast) + '</div>';
    h += '<header><h1>Pocketwise</h1>' + (paid() ? '<span class="badge paid">Plus</span>' : '<span class="badge free">Free</span>') + '</header>';

    if (IS_NATIVE && !ui.perm.notif) {
      h += '<div class="card alert"><b>Automatic capture is off.</b><div style="font-size:14px;margin-top:2px">Turn on notification access so UPI payments are picked up by themselves.</div>' +
        '<div class="btns"><button class="btn" id="notifOn2">Turn on</button></div>' + restrictedHelp() + '</div>';
    }

    // summary
    h += '<div class="card"><div class="grid"><div><div class="note">Spent today</div><div class="big">' + inr(st.spentToday) + '</div></div>' +
      '<div><div class="note">You can spend per day</div><div class="big' + (st.overBudget ? '" style="color:var(--warn)' : '') + '">' + inr(st.dailyAllowance) + '</div></div></div>' +
      '<div class="bar' + (st.overBudget ? ' over' : '') + '"><i style="width:' + pct.toFixed(1) + '%"></i></div>' +
      '<div class="row note"><span>' + inr(st.spent) + ' of ' + inr(s.monthlyBudget) + ' spent</span><span>' + st.cycle.daysLeft + ' days to payday</span></div>' +
      '<div class="note" style="margin-top:6px">' + inr(s.monthlyBudget) + ' − ' + inr(st.spent) + ' spent' + (st.billsLinked ? ' − ' + inr(st.reserved) + ' bills due' : '') + ' = ' + inr(Math.max(0, st.remaining)) + ' ÷ ' + st.cycle.daysLeft + ' days' + (st.billsLinked ? '' : '. Upcoming bills are not held back on Free.') + '</div>' +
      (st.overBudget ? '<div class="err">Over budget by ' + inr(-st.remaining) + (st.reserved ? ' once bills due are paid' : '') + '.</div>' : '') + '</div>';

    // tag
    var untagged = state.txns.filter(function (t) { return t.direction === 'debit' && !t.category; }).slice(0, 4);
    if (untagged.length) {
      h += '<div class="card"><h2>What was this payment?</h2><div class="note">One tap. Pocketwise remembers the place next time.</div>' +
        untagged.map(function (t, i) {
          return '<div style="margin:12px 0 4px"><div class="row"><span><b>' + esc(t.merchant || 'Unknown') + '</b> · ' + niceDate(t.date) + (i === 0 ? ' <span class="badge free">Latest</span>' : '') + '</span><span class="a"><b>' + inr(t.amount) + '</b></span></div>' +
            '<div class="chips">' + cats.map(function (c) { return '<button class="chip" data-tag="' + esc(t.id) + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div></div>';
        }).join('') + (st.untagged > untagged.length ? '<div class="note">' + (st.untagged - untagged.length) + ' more to tag.</div>' : '') + '</div>';
    }

    // bills
    if (st.billsLinked) {
      var STATUS = { paid: 'Paid', overdue: 'Overdue', upcoming: 'Due' };
      var rows = st.bills.map(function (b) {
        return '<div class="tx"><div><div class="m">' + esc(b.name) + ' <span class="badge">' + esc(b.kind) + '</span>' + (b.source === 'sms' ? '<span class="badge">From SMS</span>' : '') + '</div>' +
          '<div class="note">' + STATUS[b.status] + ' ' + niceDate(b.due) + (b.status === 'paid' && b.matchedTxn ? ' · matched a payment' : b.status !== 'paid' ? ' · held back' : '') + '</div></div>' +
          '<div style="text-align:right"><div class="a"' + (b.status === 'overdue' ? ' style="color:var(--warn)"' : '') + '>' + inr(b.amount) + '</div>' +
          '<div class="btns" style="justify-content:flex-end;margin-top:4px"><button class="chip" data-bill-paid="' + esc(b.id) + '" data-to="' + (b.status === 'paid' ? '0' : '1') + '">' + (b.status === 'paid' ? 'Unpaid' : 'Paid') + '</button>' +
          '<button class="chip" data-bill-del="' + esc(b.id) + '" aria-label="Remove ' + esc(b.name) + '">Remove</button></div></div></div>';
      }).join('') || '<div class="note">No bills or EMIs due this pay cycle.</div>';
      var later = state.bills.length - st.bills.length;
      h += '<div class="card"><h2>Bills and EMIs</h2><div class="note" style="margin-bottom:6px">Unpaid bills due before payday are held back from your daily limit. A bill turns paid when a matching payment is captured.</div>' + rows +
        (later > 0 ? '<div class="note" style="margin-top:6px">' + later + ' more not due this cycle.</div>' : '') +
        '<details style="margin-top:10px"><summary>Add a monthly bill or EMI</summary>' +
        '<label class="f" for="bName">Name</label><input id="bName" placeholder="Home loan EMI">' +
        '<div class="grid"><div><label class="f" for="bAmt">Amount (₹)</label><input id="bAmt" type="number" inputmode="numeric" min="1"></div>' +
        '<div><label class="f" for="bDay">Due day</label><input id="bDay" type="number" inputmode="numeric" min="1" max="31" placeholder="1 to 31"></div></div>' +
        '<label class="f" for="bKind">Type</label><select id="bKind"><option>EMI</option><option>Bill</option></select>' +
        (ui.err.bill ? '<div class="err" id="bErr">' + esc(ui.err.bill) + '</div>' : '') +
        '<div class="btns"><button class="btn" id="bAdd">Add</button></div></details></div>';
    }

    // categories
    var catRows = Object.keys(st.byCategory).sort(function (a, b) { return st.byCategory[b] - st.byCategory[a]; }).map(function (k) {
      var w = st.spent ? st.byCategory[k] / st.spent * 100 : 0;
      return '<div class="cat"><span>' + esc(k) + '</span><div class="bar"><i style="width:' + w.toFixed(1) + '%"></i></div><span style="text-align:right">' + inr(st.byCategory[k]) + '</span></div>';
    }).join('');
    if (catRows) h += '<div class="card"><h2>Where it went this cycle</h2>' + catRows + '</div>';

    // repeat spends
    if (paid()) {
      var rep = Core.repeatSmallSpends(state, now);
      h += '<div class="card"><h2>Repeat small spends</h2><div class="note" style="margin-bottom:6px">Places you pay under ₹300 three or more times a cycle.</div>' + (rep.length ? rep.map(function (g) {
        return '<div class="row" style="margin:6px 0"><span>' + esc(g.merchant) + ' <span class="note">' + g.count + '× · avg ' + inr(g.avg) + '</span></span><span>' + inr(g.total) + ' <span class="note">→ ~' + inr(g.projectedMonthly) + '</span></span></div>';
      }).join('') : '<div class="note">Nothing yet this cycle.</div>') + '</div>';
    }

    // upgrade
    if (!paid()) {
      h += '<div class="card locked"><h2>Pocketwise Plus · ' + esc(priceText()) + '</h2><ul class="plain" style="font-size:14px">' +
        '<li>Link EMIs and bills, so your daily limit holds back money you already owe</li>' +
        '<li>Bank SMS capture for card spends and bank debits' + (IS_NATIVE ? '' : ' (Android app)') + ', plus 6 months of history</li>' +
        '<li>Repeat small spends: the ₹60 habits that add up</li><li>More categories</li></ul>' +
        (ui.config && ui.config.testMode ? '<div class="note" style="color:var(--paid);margin-top:6px">Test mode: no real money is charged. Use Razorpay test card 4111 1111 1111 1111, any future date, any CVV.</div>' : '') +
        (ui.payMsg ? '<div class="err" style="color:var(--paid)">' + esc(ui.payMsg) + '</div>' : '') +
        '<div class="btns"><button class="btn paid block" id="upgrade"' + (ui.payBusy ? ' disabled' : '') + '>' + (ui.payBusy ? 'Opening payment…' : 'Upgrade to Plus') + '</button></div></div>';
    } else if (ui.payMsg) {
      h += '<div class="card"><div class="ok">' + esc(ui.payMsg) + '</div></div>';
    }

    // add / capture
    h += '<div class="card"><h2>Add</h2>' +
      (IS_NATIVE ? captureSetupHtml(false) + (paid() && ui.perm.sms ? '<div class="btns"><button class="chip" id="smsHistory">Import 6 months of bank SMS</button></div>' : '') : captureSetupHtml(false)) +
      '<details style="margin-top:10px"' + (ui.err.manual ? ' open' : '') + '><summary>Cash or a missed payment</summary>' +
      '<div class="grid"><div><label class="f" for="mAmt">Amount (₹)</label><input id="mAmt" type="number" inputmode="decimal" min="1"></div>' +
      '<div><label class="f" for="mWhat">What for</label><input id="mWhat" placeholder="Auto, chai…"></div></div>' +
      (ui.err.manual ? '<div class="err" id="mErr">' + esc(ui.err.manual) + '</div>' : '') +
      '<div class="btns"><button class="btn" id="mAdd">Add cash spend</button></div></details>' +
      '<details style="margin-top:10px"' + (ui.err.paste ? ' open' : '') + '><summary>Paste bank or payment messages</summary>' +
      '<textarea id="txt" placeholder="Paste one or more messages, one per line"></textarea>' +
      (ui.err.paste ? '<div class="err" id="pErr">' + esc(ui.err.paste) + '</div>' : '') +
      '<div class="btns"><button class="btn" id="pAdd">Add messages</button></div></details>' +
      '<details style="margin-top:10px"><summary>Upload a bank statement (CSV)</summary>' +
      '<input id="csvFile" type="file" accept=".csv,text/csv,text/comma-separated-values" style="margin-top:8px">' +
      '<div class="note" style="margin-top:4px">Needs Date and Narration columns, plus withdrawal or amount columns. Matching payments are merged, not doubled.</div></details></div>';

    if (log.length) {
      h += '<div class="card"><div class="row"><h2>What happened</h2><button class="chip" id="clearLog">Close</button></div><ul class="log">' +
        log.map(function (l) { return '<li class="k-' + l.kind + '">' + esc(l.msg) + '</li>'; }).join('') + '</ul></div>';
    }

    // transactions
    var txHtml = state.txns.slice(0, 80).map(function (t) {
      var sel = t.direction === 'debit' ? '<select aria-label="Category" style="width:auto;padding:5px 8px;font-size:14px;margin-top:4px" data-cat-for="' + esc(t.id) + '"><option value="">Untagged</option>' +
        cats.concat(t.category && cats.indexOf(t.category) < 0 ? [t.category] : []).map(function (c) { return '<option' + (t.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' : '';
      var src = { upi: 'UPI app', sms: 'SMS', statement: 'Statement', share: 'Shared', manual: 'Added' };
      return '<div class="tx"><div><div class="m">' + esc(t.merchant || (t.direction === 'credit' ? 'Money received' : 'Unknown')) + '</div><div class="note">' + niceDate(t.date) + ' · ' + esc(t.instrument) +
        t.sources.map(function (x) { return '<span class="badge">' + esc(src[x] || x) + '</span>'; }).join('') + '</div></div>' +
        '<div style="text-align:right"><div class="a' + (t.direction === 'credit' ? ' cr' : '') + '">' + (t.direction === 'credit' ? '+' : '') + inr(t.amount) + '</div>' + sel +
        '<div><button class="chip" style="margin-top:4px;min-height:30px;padding:3px 10px;font-size:12px" data-del="' + esc(t.id) + '">Not a spend</button></div></div></div>';
    }).join('') || '<div class="note">No payments yet. ' + (IS_NATIVE ? 'Make a UPI payment and it will show up here.' : 'Paste a message or upload a statement above.') + '</div>';
    h += '<div class="card"><h2>Payments</h2>' + txHtml + (state.txns.length > 80 ? '<div class="note">Showing the latest 80.</div>' : '') + '</div>';

    // settings
    var lp = licencePayload();
    h += '<div class="card"><details' + (ui.err.settings || ui.restoreMsg ? ' open' : '') + '><summary>Settings</summary>' +
      '<div class="grid"><div><label class="f" for="budget">Monthly budget (₹)</label><input type="number" inputmode="numeric" id="budget" min="0" step="500" value="' + s.monthlyBudget + '"></div>' +
      '<div><label class="f" for="payday">Payday</label><input type="number" inputmode="numeric" id="payday" min="1" max="28" value="' + s.payday + '"></div></div>' +
      '<label class="check">Leave out credit card bill payments<input type="checkbox" id="cardbills"' + (s.excludeCardBills ? ' checked' : '') + '></label>' +
      '<div class="note" style="margin-top:-6px">Card spends are already counted when you use the card.</div>' +
      '<h2 style="margin-top:16px">Plan</h2><div class="note">' + (lp ? 'Plus until ' + new Date(lp.exp).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) + '. Payment ID ' + esc(lp.pay) + '.' : 'Free. Bought Plus on another device? Restore it with your payment ID.') + '</div>' +
      (lp ? '' : '<div class="grid" style="margin-top:6px;grid-template-columns:minmax(0,1fr) auto"><input id="restoreId" placeholder="pay_…" autocapitalize="off" autocomplete="off"><button class="btn ghost" id="restore">Restore</button></div>' + (ui.restoreMsg ? '<div class="note" style="margin-top:4px">' + esc(ui.restoreMsg) + '</div>' : '')) +
      '<h2 style="margin-top:16px">Your data</h2><div class="note">Stored only on this ' + (IS_NATIVE ? 'phone' : 'browser') + '. Nothing is uploaded.</div>' +
      '<div class="btns"><button class="btn ghost" id="export">Export CSV</button><button class="btn ghost" id="sample2">Add sample data</button>' +
      '<button class="btn ghost" id="reset" style="color:var(--warn)">' + (ui.resetArmed ? 'Tap again to erase everything' : 'Erase all data') + '</button></div>' +
      (IS_NATIVE ? '<div class="note" style="margin-top:10px">App version ' + esc(nat('appVersion') || '') + '</div>' : '') +
      '</details></div>';

    root.innerHTML = h;
    bind();
    if (ui.toast) { var t = ui.toast; setTimeout(function () { if (ui.toast === t) { ui.toast = ''; var el = document.querySelector('.toast'); if (el) el.remove(); } }, 4000); }
  }

  // ---------- events ----------
  function on(id, ev, fn) { var el = $(id); if (el) el[ev] = fn; }
  function clearErr(key, elId) { return function () { if (ui.err[key]) { ui.err[key] = ''; var e = $(elId); if (e) e.remove(); } }; }

  function bind() {
    on('obNext', 'onclick', function () {
      var b = Math.round(+$('obBudget').value), p = Math.round(+$('obPayday').value);
      if (!(b > 0)) { ui.err.ob = 'Enter a monthly budget above ₹0.'; render(); return; }
      if (!(p >= 1 && p <= 28)) { ui.err.ob = 'Enter a payday from 1 to 28.'; render(); return; }
      state.settings.monthlyBudget = b; state.settings.payday = p; ui.err.ob = ''; ui.step = 1; save(); render();
    });
    on('obBudget', 'oninput', clearErr('ob', 'obErr')); on('obPayday', 'oninput', clearErr('ob', 'obErr'));
    on('obDone', 'onclick', function () { state.settings.onboarded = true; save(); render(); window.scrollTo(0, 0); });
    on('obSample', 'onclick', function () { state.settings.onboarded = true; save(); run(Core.sampleData(Date.now()), { preview: true }); toast('Sample data added. You can erase it in Settings.'); render(); });

    ['notifOn', 'notifOn2'].forEach(function (id) { on(id, 'onclick', function () { nat('openNotificationSettings'); }); });
    on('appInfo', 'onclick', function () { nat('openAppSettings'); });
    on('smsOn', 'onclick', function () { if (nat('hasSmsPermission')) { permStatus(); render(); } else { ui.pendingSms = 0; nat('requestSmsPermission'); } });
    on('smsPreview', 'onclick', function () { askSms(30); });
    on('smsHistory', 'onclick', function () { askSms(180); });
    on('install', 'onclick', function () { var e = ui.installEvt; if (!e) return; e.prompt(); e.userChoice.then(function () { ui.installEvt = null; render(); }); });

    document.querySelectorAll('[data-tag]').forEach(function (b) { b.onclick = function () { state = Core.tagTransaction(state, b.dataset.tag, b.dataset.cat, true); save(); render(); }; });
    document.querySelectorAll('[data-cat-for]').forEach(function (sel) { sel.onchange = function () { state = Core.tagTransaction(state, sel.dataset.catFor, sel.value || null, !!sel.value); save(); render(); }; });
    document.querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () { state = Core.removeTxn(state, b.dataset.del); save(); toast('Removed.'); render(); }; });
    document.querySelectorAll('[data-bill-paid]').forEach(function (b) { b.onclick = function () { state = Core.setBillPaid(state, b.dataset.billPaid, b.dataset.to === '1', Date.now()); save(); render(); }; });
    document.querySelectorAll('[data-bill-del]').forEach(function (b) { b.onclick = function () { state = Core.removeBill(state, b.dataset.billDel); save(); render(); }; });

    on('bAdd', 'onclick', function () {
      var vals = { name: $('bName').value, amount: $('bAmt').value, kind: $('bKind').value, dueDay: $('bDay').value };
      var r = Core.addBill(state, vals);
      if (r.error) { ui.err.bill = r.error; render(); $('bName').value = vals.name; $('bAmt').value = vals.amount; $('bKind').value = vals.kind; $('bDay').value = vals.dueDay; $('bName').closest('details').open = true; return; }
      ui.err.bill = ''; state = r.state; save(); toast('Bill added.'); render();
    });
    ['bName', 'bAmt', 'bDay'].forEach(function (id) { on(id, 'oninput', clearErr('bill', 'bErr')); });

    on('mAdd', 'onclick', function () {
      var a = $('mAmt').value, w = $('mWhat').value;
      var r = Core.addManual(state, { amount: a, merchant: w }, Date.now());
      if (r.error) { ui.err.manual = r.error; render(); $('mAmt').value = a; $('mWhat').value = w; return; }
      ui.err.manual = ''; state = r.state; save(); toast('Added ' + inr(r.txn.amount) + (r.txn.category ? ' · ' + r.txn.category : '') + '.'); render();
    });
    ['mAmt', 'mWhat'].forEach(function (id) { on(id, 'oninput', clearErr('manual', 'mErr')); });

    on('pAdd', 'onclick', function () {
      var txt = $('txt').value.trim();
      if (!txt) { ui.err.paste = 'Paste at least one message first.'; render(); return; }
      ui.err.paste = '';
      run(txt.split(/\n+/).filter(function (l) { return l.trim(); }).map(function (l) { return { kind: 'message', source: 'share', text: l, receivedAt: Date.now() }; }));
    });
    on('txt', 'oninput', clearErr('paste', 'pErr'));
    on('csvFile', 'onchange', function () {
      var f = this.files && this.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () { run([{ kind: 'csv', text: String(rd.result || '') }]); };
      rd.onerror = function () { toast('Could not read that file.'); render(); };
      rd.readAsText(f);
    });
    on('clearLog', 'onclick', function () { log = []; render(); });

    on('upgrade', 'onclick', upgrade);
    on('restore', 'onclick', function () {
      var v = ($('restoreId').value || '').trim();
      if (!/^pay_[A-Za-z0-9]{6,30}$/.test(v)) { ui.restoreMsg = 'Enter the payment ID from your receipt. It starts with pay_.'; render(); return; }
      restore(v);
    });

    on('budget', 'onchange', function () { var v = Math.max(0, Math.round(+this.value || 0)); state.settings.monthlyBudget = v; save(); render(); });
    on('payday', 'onchange', function () { var v = Math.min(28, Math.max(1, Math.round(+this.value || 1))); state.settings.payday = v; save(); render(); });
    on('cardbills', 'onchange', function () { state.settings.excludeCardBills = this.checked; save(); render(); });
    on('export', 'onclick', function () {
      var csv = Core.toCSV(state);
      if (IS_NATIVE) { nat('shareText', csv, 'pocketwise-payments.csv'); return; }
      var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'pocketwise-payments.csv';
      document.body.appendChild(a); a.click(); a.remove();
    });
    on('sample2', 'onclick', function () { run(Core.sampleData(Date.now()), { preview: true }); });
    on('reset', 'onclick', function () {
      if (!ui.resetArmed) { ui.resetArmed = true; render(); setTimeout(function () { ui.resetArmed = false; render(); }, 5000); return; }
      var keep = { licence: state.settings.licence, onboarded: true, previewUsed: state.settings.previewUsed, monthlyBudget: state.settings.monthlyBudget, payday: state.settings.payday };
      state = Core.defaultState(); Object.assign(state.settings, keep); log = []; ui.resetArmed = false; save(); toast('All payments and bills erased.'); render();
    });
  }

  // ---------- start ----------
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); ui.installEvt = e; render(); });
  var qs = new URLSearchParams(location.search);
  var shared = [qs.get('title'), qs.get('text')].filter(Boolean).join('\n').trim();
  if (shared) history.replaceState(null, '', '/');
  permStatus();
  syncTier();
  render();
  if (shared) { if (!state.settings.onboarded) { state.settings.onboarded = true; } run(shared.split(/\n+/).map(function (l) { return { kind: 'message', source: 'share', text: l, receivedAt: Date.now() }; })); }
  drain();
  loadConfig();
  checkLicenceOnline();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(function () {});
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { permStatus(); drain(); render(); } });
})();
