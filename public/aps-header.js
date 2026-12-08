/*
 * APS Dashboard on Azure — v0.54.0 merged, redesigned header (HEADER_V2=on) and the "online now" badge (ONLINE_NOW=on).
 * Added by the Azure page only (render.ts). Nothing in Dashboard.html changes: every existing header element (title, accreditation line,
 * sync / live status, role badge, Sign Out, School Leave banner, the five buttons, Google Review) keeps its id, link and click handler —
 * this file only adds a class, the decorations (thoranam, kolam, Tamil line) and CSS. The Community & Culture card (aps-community.js) moves
 * into the header when this is on, with all its features (Hide / Show, Settings, kural, share, links, review, picture).
 * v0.55.0 layout: two columns — the existing header block on the left (title, Tamil line, status, then Online now · role · Sign Out on one
 * row), a SMALL "Dhinam Oru Thirukural" card in the right-hand space; "Review APS on Google" next to Share Your Idea; Connect With APS in the
 * page footer (restyled). Elements are only moved / wrapped (ids, links and handlers unchanged), never removed.
 * v0.55.2: the Online now tooltip / list are fixed-position (placed under the badge), so the banner's rounded clip no longer cuts them.
 * Online now: getOnlineNow every 30 s; the SERVER answers { allowed: false } to every role but Admin / Super Admin — then nothing is shown
 * and polling stops. Text only (never HTML from the server).
 */
(function () {
  'use strict';
  if (window.__apsHeaderLoaded) return; window.__apsHeaderLoaded = true;
  var me = document.currentScript, HERO = !!(me && me.getAttribute('data-hero')), ONLINE = !!(me && me.getAttribute('data-online'));
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; }

  function css() {
    var s = document.createElement('style'); s.id = 'apsHeaderCss';
    s.textContent = [
      /* ---- merged hero header ---- */
      '.app-header.aps-hero{position:relative;overflow:hidden;border-radius:20px!important;border:0!important;padding:0 0 0!important;background:linear-gradient(135deg,#400000 0%,#5c0a0a 45%,#7a1a12 100%)!important;color:#fff;box-shadow:0 10px 30px rgba(64,0,0,.25)!important}',
      '.aps-hero .aps-thoranam{height:34px;background:url(/community/thoranam.svg) repeat-x center top/auto 34px;filter:drop-shadow(0 2px 2px rgba(0,0,0,.25))}',
      '.aps-hero .aps-kolam{position:absolute;right:-60px;top:-40px;width:340px;height:340px;border-radius:50%;background:radial-gradient(circle,rgba(232,190,90,.18) 2px,transparent 3px) 0 0/22px 22px;opacity:.7;pointer-events:none}',
      '.aps-hero-grid{position:relative;display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,430px);gap:20px;padding:4px 24px 0;align-items:start}',
      '.aps-hero-grid:has(> .aps-hero-side:empty){grid-template-columns:minmax(0,1fr)}.aps-hero-side:empty{display:none}',
      '.aps-hero .app-header-top{position:relative;padding:0!important;display:flex!important;flex-wrap:wrap;align-items:center;gap:8px 10px;justify-content:flex-start!important}',
      '.aps-hero .app-header-top > div:first-child{flex:1 1 100%}',
      '.aps-hero .aps-online{margin-left:0}',
      /* footer (Connect With APS lives here) */
      '.app-footer.aps-hero-footer{background:linear-gradient(135deg,#2b0a0a,#400000)!important;color:#f6e7da!important;border-radius:18px;padding:18px 24px!important;margin:14px 0 8px;display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:14px;text-align:left!important;position:relative;overflow:hidden;border:0!important}',
      '.app-footer.aps-hero-footer:before{content:"";position:absolute;inset:0;background:radial-gradient(circle,rgba(232,190,90,.12) 2px,transparent 3px) 0 0/22px 22px;pointer-events:none}',
      '.aps-foot-left{position:relative;font-weight:700;color:#fff;font-size:15px}.aps-foot-left small{display:block;font-weight:400;font-size:12px;color:#e0c9b9;margin-top:2px}',
      '.aps-hero .brand-logo{height:64px!important;width:64px!important;object-fit:contain!important;background:#fff;border-radius:50%!important;border:3px solid #e8be5a;padding:3px;box-shadow:0 4px 12px rgba(0,0,0,.25)}',
      '.aps-hero #dashboardTitle{color:#fff!important;font-size:23px!important}',
      '.aps-hero .aps-hero-ta{font-size:14px;color:#f3dfb7;margin:2px 0 0}',
      '.aps-hero .brand-accreditation,.aps-hero .aps-deployment-info{color:#e7cfc4!important}',
      '.aps-hero .subtitle{color:#f6e7da!important;margin-top:8px}',
      '.aps-hero #syncInfo{display:inline-block;background:rgba(255,255,255,.1);border-radius:8px;padding:5px 10px}',
      '.aps-hero .viewer-badge{background:rgba(255,255,255,.12)!important;color:#fff!important;border:1px solid rgba(255,255,255,.28)!important}',
      '.aps-hero #apsSignOutBtn{background:transparent!important;color:#fff!important;border:1px solid rgba(255,255,255,.4)!important;border-radius:999px!important}',
      '.aps-hero .header-actions{position:relative;padding:14px 24px 16px;gap:8px}',
      '.aps-hero .header-actions .header-link-btn{background:#fff!important;color:#400000!important;border:0!important;border-radius:12px!important;padding:9px 14px!important;font-weight:700!important;box-shadow:0 3px 8px rgba(0,0,0,.18)}',
      '.aps-hero .header-actions .zoom-btn{background:linear-gradient(135deg,#e8be5a,#c8962e)!important;color:#3a1e00!important;border:0!important;border-radius:12px!important;font-weight:700!important}',
      '.aps-hero .aps-school-leave-banner{margin:10px 24px 0}',
      /* Community & Culture inside the header */
      '.aps-hero .apsc.in-hero{margin:0!important;border:0!important;border-top:4px solid #c8962e!important;border-radius:0!important;box-shadow:none!important;background:#fdf4e3!important;color:#2b1b0e}',
      '@media (max-width:760px){.aps-hero-grid{grid-template-columns:1fr;padding:4px 14px 0;gap:12px}.app-footer.aps-hero-footer{padding:16px!important}}',
      '@media (max-width:640px){.aps-hero .app-header-top{padding:0!important}.aps-hero .brand-logo{height:48px!important;width:48px!important}.aps-hero #dashboardTitle{font-size:17px!important}.aps-hero .header-actions{padding:10px 14px 12px}}',
      /* ---- online now (Admin / Super Admin) ---- */
      '.aps-online{position:relative;display:flex;align-items:center;gap:10px;background:#fff;color:#2b1b0e;border-radius:14px;padding:8px 12px;box-shadow:0 6px 18px rgba(0,0,0,.18);cursor:pointer;border:1px solid #ead9bd;font-family:inherit;margin-left:auto}',
      '.aps-online:focus-visible{outline:3px solid #c8962e;outline-offset:2px}',
      '.aps-online .on-dot{width:10px;height:10px;border-radius:50%;background:#22c55e;box-shadow:0 0 0 4px rgba(34,197,94,.2);animation:apsOn 1.6s infinite}',
      '@keyframes apsOn{50%{box-shadow:0 0 0 7px rgba(34,197,94,.08)}}',
      '.aps-online .on-n{font-size:22px;font-weight:800;line-height:1}.aps-online .on-l{font-size:11px;color:#6b5a48;line-height:1.15;text-align:left}',
      '.aps-online .on-tag{font-size:11px;border-radius:999px;padding:2px 7px;background:#f5efe2;color:#5c3d14;font-weight:700;white-space:nowrap}',
      '.aps-online .on-admin{position:absolute;top:-9px;right:8px;font-size:9px;font-weight:800;background:#c8962e;color:#fff;border-radius:6px;padding:1px 6px;letter-spacing:.04em}',
      '.aps-on-tip{position:fixed;left:12px;top:0;width:260px;max-height:calc(100vh - 24px);overflow:auto;background:#1f1410;color:#fff;border-radius:12px;padding:12px 14px;box-shadow:0 14px 30px rgba(0,0,0,.35);z-index:9000;font-size:13px;text-align:left;display:none;cursor:default}',
      '.aps-on-tip:before{content:"";position:absolute;top:-6px;left:var(--ax,40px);width:12px;height:12px;background:#1f1410;transform:rotate(45deg)}',
      '.aps-online:hover .aps-on-tip,.aps-online:focus-within .aps-on-tip{display:block}.aps-online.open .aps-on-tip{display:none!important}',
      '.aps-on-tip .h{font-weight:800;color:#e8be5a;margin-bottom:6px;font-size:12px;letter-spacing:.04em;text-transform:uppercase}',
      '.aps-on-tip .r{display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid rgba(255,255,255,.08)}.aps-on-tip .r.z{opacity:.45}',
      '.aps-on-tip .t{display:flex;justify-content:space-between;padding-top:6px;font-weight:800;color:#e8be5a}.aps-on-tip .f{font-size:11px;color:#bfa98f;margin-top:6px}',
      '.aps-on-pop{position:fixed;left:12px;top:0;width:min(400px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;background:#fff;color:#2b1b0e;border-radius:16px;box-shadow:0 18px 40px rgba(0,0,0,.3);padding:14px;z-index:9001;text-align:left;cursor:default;display:none}',
      '.aps-online.open .aps-on-pop{display:block}',
      '.aps-on-pop h3{margin:0 0 2px;font-size:15px;color:#400000}.aps-on-pop .s{font-size:11.5px;color:#6b5a48;margin-bottom:10px}',
      '.aps-on-pop .bars{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px}.aps-on-pop .bar{border-radius:10px;padding:7px 4px;background:#faf5ec;text-align:center}',
      '.aps-on-pop .bar b{display:block;font-size:19px;color:#400000}.aps-on-pop .bar span{font-size:10.5px;color:#6b5a48}',
      '.aps-on-pop svg{width:100%;height:46px;margin:2px 0 8px}',
      '.aps-on-pop .list{max-height:240px;overflow:auto;font-size:12.5px}',
      '.aps-on-pop .p{display:flex;align-items:center;gap:8px;border-bottom:1px solid #f2ebde;padding:5px 0}.aps-on-pop .av{width:24px;height:24px;border-radius:50%;color:#fff;display:flex;align-items:center;justify-content:center;font-size:10.5px;font-weight:700;flex:none}',
      '.aps-on-pop .p .w{margin-left:auto;font-size:11px;color:#6b5a48;white-space:nowrap}.aps-on-pop .foot{font-size:11px;color:#6b5a48;margin-top:8px}',
      '@media (max-width:640px){.aps-online{margin-left:0;flex:1 1 100%}}',
      '@media (prefers-reduced-motion:reduce){.aps-online .on-dot{animation:none}}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ---------------- merged header ---------------- */
  function hero() {
    var h = document.querySelector('.app-header'); if (!h || h.classList.contains('aps-hero')) return !!h;
    h.classList.add('aps-hero');
    h.insertBefore(el('div', 'aps-kolam'), h.firstChild);
    h.insertBefore(el('div', 'aps-thoranam'), h.firstChild);
    var row = h.querySelector('.brand-row');
    if (row && row.parentNode) { var ta = el('div', 'aps-hero-ta', 'ஔவையார் பாடசாலை · உலகின் முதல் இணையவழித் தமிழ்ப் பள்ளி'); ta.lang = 'ta'; row.parentNode.insertBefore(ta, row.nextSibling); }
    // v0.55.0: two columns — the existing header block (moved, unchanged) on the left, the small kural card (aps-community.js) on the right
    var top = h.querySelector('.app-header-top');
    if (top && !h.querySelector('.aps-hero-grid')) { var grid = el('div', 'aps-hero-grid'); h.insertBefore(grid, top); grid.appendChild(top); var side = el('div', 'aps-hero-side'); side.id = 'apsHeroSide'; grid.appendChild(side); }
    // the page footer becomes the maroon footer where Connect With APS is shown (its text is kept, only wrapped)
    var f = document.querySelector('footer.app-footer');
    if (f && !f.classList.contains('aps-hero-footer')) {
      f.classList.add('aps-hero-footer');
      var left = el('div', 'aps-foot-left'); while (f.firstChild) left.appendChild(f.firstChild); left.appendChild(el('small', null, 'APS Dashboard on Microsoft Azure')); f.appendChild(left);
    }
    return true;
  }

  /* ---------------- online now ---------------- */
  var badge = null, timer = null, last = null;
  var COLORS = { superadmin: '#8a6018', admin: '#400000', hm: '#7a1a12', vp: '#a0522d', bod: '#4b5563', teacher: '#3f7d3a', student: '#1d4ed8', other: '#6b7280' };
  var ICON = { superadmin: '⭐', admin: '🛡️', hm: '🏫', vp: '🧭', bod: '🏛️', teacher: '👩‍🏫', student: '🎓', other: '👤' };
  function initials(n) { var p = String(n || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase(); }
  function ago(s) { return s < 60 ? 'just now' : Math.round(s / 60) + ' min ago'; }
  function build() {
    var top = document.querySelector('.app-header-top'); if (!top) return null;
    var b = el('div', 'aps-online'); b.tabIndex = 0; b.setAttribute('role', 'button'); b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-label', 'People online now');
    b.appendChild(el('span', 'on-admin', 'ADMIN ONLY')); b.appendChild(el('span', 'on-dot'));
    var n = el('div'); n.appendChild(el('div', 'on-n', '–')); n.appendChild(el('div', 'on-l', 'online now')); b.appendChild(n);
    var tags = el('div'); tags.style.cssText = 'display:flex;gap:6px'; b.appendChild(tags);
    b.appendChild(el('div', 'aps-on-tip')); b.appendChild(el('div', 'aps-on-pop'));
    var vb = document.getElementById('viewerBadge'); top.insertBefore(b, vb || null);
    // v0.55.2: the tooltip and the list float over the page (fixed, placed under the badge) — the rounded banner no longer cuts them off
    b.addEventListener('mouseenter', place); b.addEventListener('focusin', place);
    window.addEventListener('scroll', function () { if (badge) place(); }, { passive: true, capture: true }); window.addEventListener('resize', function () { if (badge) place(); });
    b.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('.aps-on-pop')) return; b.classList.toggle('open'); place(); });
    b.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); b.classList.toggle('open'); place(); } if (e.key === 'Escape') b.classList.remove('open'); });
    document.addEventListener('click', function (e) { if (!b.contains(e.target)) b.classList.remove('open'); });
    return b;
  }
  function place() {
    if (!badge) return; var r = badge.getBoundingClientRect(), vw = document.documentElement.clientWidth || window.innerWidth;
    [['.aps-on-tip', 260], ['.aps-on-pop', Math.min(400, vw - 24)]].forEach(function (x) {
      var f = badge.querySelector(x[0]); if (!f) return;
      var left = Math.max(12, Math.min(r.left, vw - x[1] - 12));
      f.style.left = Math.round(left) + 'px'; f.style.top = Math.round(r.bottom + 10) + 'px';
      f.style.setProperty('--ax', Math.max(14, Math.min(x[1] - 26, Math.round(r.left + 30 - left))) + 'px');
    });
  }
  function render(d) {
    if (!badge) badge = build(); if (!badge) return;
    var c = d.counts || {};
    badge.querySelector('.on-n').textContent = String(d.total);
    var staff = (c.superadmin || 0) + (c.admin || 0) + (c.hm || 0) + (c.vp || 0) + (c.bod || 0) + (c.other || 0);
    var tags = badge.children[3]; tags.textContent = '';
    [['👩‍🏫', c.teacher || 0, 'Teachers'], ['🎓', c.student || 0, 'Students'], ['🛡️', staff, 'Admin / HM / VP / BOD / other']].forEach(function (t) { var x = el('span', 'on-tag', t[0] + ' ' + t[1]); x.setAttribute('aria-label', t[2] + ': ' + t[1]); tags.appendChild(x); });
    place();
    // tooltip: count by role
    var tip = badge.querySelector('.aps-on-tip'); tip.textContent = '';
    tip.appendChild(el('div', 'h', 'Online now by role'));
    (d.roles || []).forEach(function (r) { if (r.key === 'other' && !r.count) return; var row = el('div', 'r' + (r.count ? '' : ' z')); row.appendChild(el('span', null, (ICON[r.key] || '') + ' ' + r.label)); row.appendChild(el('b', null, String(r.count))); tip.appendChild(row); });
    var t = el('div', 't'); t.appendChild(el('span', null, 'Total')); t.appendChild(el('b', null, String(d.total))); tip.appendChild(t);
    tip.appendChild(el('div', 'f', 'Active in the last ' + d.windowMinutes + ' min · click for the list'));
    // panel
    var pop = badge.querySelector('.aps-on-pop'); pop.textContent = '';
    pop.appendChild(el('h3', null, '🟢 ' + d.total + ' ' + (d.total === 1 ? 'person' : 'people') + ' on the APS Dashboard now'));
    pop.appendChild(el('div', 's', 'Active in the last ' + d.windowMinutes + ' minutes · updates every 30 s · ' + new Date(d.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })));
    var bars = el('div', 'bars');
    [['Students', c.student || 0], ['Teachers', c.teacher || 0], ['HM / VP', (c.hm || 0) + (c.vp || 0)], ['Admin / BOD', (c.superadmin || 0) + (c.admin || 0) + (c.bod || 0)]].forEach(function (x) { var b = el('div', 'bar'); b.appendChild(el('b', null, String(x[1]))); b.appendChild(el('span', null, x[0])); bars.appendChild(b); });
    pop.appendChild(bars);
    var tr = (d.trend || []).slice().reverse();
    if (tr.length > 1) {
      var max = Math.max.apply(null, tr.map(function (x) { return x.n; }).concat([1]));
      var pts = tr.map(function (x) { return Math.round((60 - x.minutesAgo) / 60 * 350) + ',' + Math.round(42 - x.n / max * 34); }).join(' ');
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 0 350 46'); svg.setAttribute('preserveAspectRatio', 'none');
      var pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline'); pl.setAttribute('points', pts); pl.setAttribute('fill', 'none'); pl.setAttribute('stroke', '#c8962e'); pl.setAttribute('stroke-width', '2.5');
      var tx = document.createElementNS('http://www.w3.org/2000/svg', 'text'); tx.setAttribute('x', '0'); tx.setAttribute('y', '10'); tx.setAttribute('font-size', '10'); tx.setAttribute('fill', '#8a6018');
      tx.textContent = 'last ' + Math.max.apply(null, tr.map(function (x) { return x.minutesAgo; })) + ' min' + (d.peak ? ' · peak ' + d.peak.n + (d.peak.minutesAgo ? ' (' + d.peak.minutesAgo + ' min ago)' : ' (now)') : '');
      svg.appendChild(pl); svg.appendChild(tx); pop.appendChild(svg);
    }
    var list = el('div', 'list');
    (d.people || []).forEach(function (p) { var r = el('div', 'p'); var av = el('span', 'av', initials(p.name)); av.style.background = COLORS[p.bucket] || '#6b7280'; r.appendChild(av); r.appendChild(el('span', null, p.name + ' · ' + p.role)); r.appendChild(el('span', 'w', ago(p.secondsAgo))); list.appendChild(r); });
    if (!(d.people || []).length) list.appendChild(el('div', null, 'Nobody else is online right now.'));
    pop.appendChild(list);
    pop.appendChild(el('div', 'foot', (d.truncated ? 'First ' + d.people.length + ' shown · ' : '') + 'Visible only to Admin and Super Admin · names are never shown to other roles'));
  }
  function poll() {
    if (!window.apsHeader || !window.apsHeader.ready()) return;
    window.apsHeader.online(function (d) {
      if (!d || !d.allowed) { clearInterval(timer); timer = null; if (badge) badge.remove(); badge = null; return; } // not Admin / Super Admin: nothing shown, polling stops
      last = d; render(d);
    }, function () { /* keep the last numbers; try again next time */ });
  }

  function start() {
    css();
    if (HERO) { var tries = 0, t = setInterval(function () { if (hero() || ++tries > 40) clearInterval(t); }, 250); }
    if (ONLINE) {
      var w = setInterval(function () { if (window.apsHeader && window.apsHeader.ready()) { clearInterval(w); poll(); timer = setInterval(function () { if (!document.hidden) poll(); }, 30000); } }, 2000);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
