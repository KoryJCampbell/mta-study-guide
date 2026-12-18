/* Study progress shared by the guide, the Practice page and the game.
   Tracks which days you studied (for the streak) and, only if you connect a Google Form you own,
   sends a one-line summary of your progress to it when you leave the page. Nothing is sent otherwise.
   The summary holds counts and scores only: no names, notes or answers. */
(function () {
  'use strict';
  var TZ = 'America/Los_Angeles';
  var K = { days: 'mta.days.v1', sig: 'mta.sig.v1', sync: 'mta.sync.v1', meta: 'mta.meta.v1' };
  var WATCH = ['mta.fc.la.v3', 'mta.guide.la.v1', 'mta.studied.v1', 'mta.practice.v1', 'mta.game.v1'];

  function get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function raw(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  /* YYYY-MM-DD in Los Angeles time */
  function day(t) {
    var d = new Date(t || Date.now());
    try {
      var p = {};
      new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
      if (p.year && p.month && p.day) return p.year + '-' + p.month + '-' + p.day;
    } catch (e) {}
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function shift(k, n) { var d = new Date(k + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

  /* Any change to your saved progress counts today as a study day. The first run on a device only sets a baseline. */
  function tick() {
    var s = hash(WATCH.map(raw).join('\u0001'));
    var prev = get(K.sig);
    if (prev === s) return;
    set(K.sig, s);
    if (prev === null) return;
    var days = get(K.days);
    if (!Array.isArray(days)) days = [];
    var d = day();
    if (days.indexOf(d) < 0) {
      days.push(d); days.sort();
      if (days.length > 400) days = days.slice(-400);
      set(K.days, days);
    }
  }
  /* After a restore, accept the new progress without counting it as studying */
  function rebase() { set(K.sig, hash(WATCH.map(raw).join('\u0001'))); }

  function daySet() { var o = {}, a = get(K.days); if (Array.isArray(a)) a.forEach(function (d) { o[d] = 1; }); return o; }
  function streak() {
    var s = daySet(), k = day(), n = 0;
    if (!s[k]) k = shift(k, -1);
    while (s[k]) { n++; k = shift(k, -1); }
    return n;
  }
  function lastWeek() { var s = daySet(), k = day(), n = 0; for (var i = 0; i < 7; i++) if (s[shift(k, -i)]) n++; return n; }

  function dailyStreak(P) {
    var D = (P && P.daily) || {}, k = day(), n = 0;
    if (!(D[k] && D[k].done)) k = shift(k, -1);
    while (D[k] && D[k].done) { n++; k = shift(k, -1); }
    return n;
  }
  function device() {
    var u = navigator.userAgent || '';
    if (/iPhone/.test(u)) return 'iPhone';
    if (/iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)) return 'iPad';
    if (/Android/.test(u)) return 'Android';
    if (/Macintosh/.test(u)) return 'Mac';
    if (/Windows/.test(u)) return 'Windows';
    return 'Other';
  }
  function page() {
    var p = location.pathname;
    if (/practice/.test(p)) return 'practice';
    if (/game/.test(p)) return 'game';
    return 'guide';
  }
  function clean(s) { return String(s == null ? '' : s).replace(/[|\r\n]+/g, ' ').trim(); }

  /* Positional, so the sheet can split it into columns:
     v1 | device | cards learned | cards total | sections studied | sections total | tasks done | tasks total |
     study streak | days studied in the last 7 | Daily 10 streak | last test % | tests taken | weakest decks |
     crosswords solved | game best | page */
  function snapshot() {
    var m = get(K.meta) || {}, P = get('mta.practice.v1') || {}, G = get('mta.game.v1') || {};
    var tests = Array.isArray(P.tests) ? P.tests : [], last = tests[tests.length - 1];
    var xw = (P.xw && P.xw.stats && P.xw.stats.solved) || 0;
    var decks = m.decks || {}, weak = Object.keys(decks).map(function (k) {
      var v = decks[k] || [0, 0]; return { k: k, pct: v[1] ? Math.round(v[0] / v[1] * 100) : 0, tot: v[1] || 0 };
    }).filter(function (d) { return d.tot > 0; }).sort(function (a, b) { return a.pct - b.pct || b.tot - a.tot; })
      .slice(0, 3).map(function (d) { return d.k + ' ' + d.pct + '%'; }).join(', ');
    var studied = get('mta.studied.v1') || {};
    return ['v1', device(), m.learned || 0, m.total || 0, m.studied != null ? m.studied : Object.keys(studied).length, m.sections || 0,
      m.tasksDone || 0, m.tasks || 0, streak(), lastWeek(), dailyStreak(P), last ? last.pct : '', tests.length,
      weak, xw, G.best || 0, page()].map(clean).join('|');
  }

  function connected() { var c = get(K.sync); return !!(c && c.action && c.entry); }
  function send(force) {
    tick();
    var c = get(K.sync);
    if (!c || !c.action || !c.entry) return false;
    if (navigator.onLine === false) return false;
    var snap = snapshot(), sig = snap.split('|').slice(2, 16).join('|'), now = Date.now();
    if (!force && c.sig === sig) return false;
    if (!force && c.t && now - c.t < 60000) return false;
    var body = new URLSearchParams(); body.append(c.entry, snap);
    var ok = false;
    try { if (navigator.sendBeacon) ok = navigator.sendBeacon(c.action, body); } catch (e) {}
    if (!ok) {
      try { fetch(c.action, { method: 'POST', mode: 'no-cors', keepalive: true, body: body }); ok = true; } catch (e) {}
    }
    if (ok) { c.sig = sig; c.t = now; set(K.sync, c); }
    return ok;
  }
  /* Takes a Google Form pre-filled link: .../forms/d/e/<id>/viewform?usp=pp_url&entry.123=... */
  function connect(link) {
    var s = String(link || '').trim(), m = /\/forms\/d\/e\/([\w-]+)\//.exec(s), e = /[?&](entry\.\d+)=/.exec(s);
    if (!m || !e) return false;
    set(K.sync, { action: 'https://docs.google.com/forms/d/e/' + m[1] + '/formResponse', entry: e[1], since: Date.now() });
    return true;
  }
  function disconnect() { try { localStorage.removeItem(K.sync); } catch (e) {} }
  function status() { var c = get(K.sync); return c && c.action ? { connected: true, last: c.t || 0 } : { connected: false, last: 0 }; }

  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') send(false); else tick(); });
  window.addEventListener('pagehide', function () { send(false); });
  setInterval(tick, 30000);
  tick();

  window.MTASync = { tick: tick, rebase: rebase, send: send, connect: connect, disconnect: disconnect, status: status,
    connected: connected, streak: streak, lastWeek: lastWeek, snapshot: snapshot, day: day };
})();
