/*
 * APS "Dhinam Oru Thirukural / தினம் ஒரு திருக்குறள்" card (v0.49.0 "Community & Culture", renamed v0.54.0) for the APS Dashboard on Azure. Added by the Azure page only (render.ts, COMMUNITY_ENABLED=on);
 * the Apps Script dashboard is unchanged. The server (communityCard) decides whether it shows and who may change settings; every save is
 * checked again on the server (Admin / Super Admin). Everything is shown as text (never HTML from the server); links are https only.
 * Pictures are original APS illustrations served from /community/ — no third-party scripts, frames or trackers.
 */
(function () {
  'use strict';
  if (window.__apsCommunityLoaded) return; window.__apsCommunityLoaded = true;
  var card = null, root = null;
  var KEY = 'apsCommunityCollapsed';
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; }
  function call(fn, args) { return new Promise(function (res, rej) { window.apsCommunity.call(fn, args || [], res, function (e) { rej(e || new Error('failed')); }); }); }
  function https(u) { return typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : ''; }
  function getPref() { try { return window.localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  var HKEY = 'apsKuralHidden_v2';
  function heroHidden() { try { return window.sessionStorage.getItem(HKEY) === '1'; } catch (e) { return false; } }
  function setHeroHidden(v) { try { window.sessionStorage.setItem(HKEY, v ? '1' : '0'); } catch (e) { /* private window */ } }
  function setPref(v) { try { window.localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) { /* private window */ } }

  function css() {
    if (document.getElementById('apsCommunityCss')) return;
    var s = document.createElement('style'); s.id = 'apsCommunityCss';
    s.textContent = [
      '.apsc{position:relative;background:#fffaf1;border:1px solid #ead9bd;border-radius:14px;margin:0 0 14px;overflow:hidden;box-shadow:0 1px 3px rgba(64,0,0,.06)}',
      '.apsc-thoranam{height:30px;background:url(/community/thoranam.svg) repeat-x center top/auto 30px;opacity:.95}',
      '.apsc-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:2px 16px 6px}',
      '.apsc-title{margin:0;font-size:17px;color:var(--aps-primary,#400000);flex:1;min-width:200px}',
      '.apsc-title small{display:block;font-size:12px;font-weight:500;color:#7a5a3a;margin-top:2px}',
      '.apsc-btn{border:1px solid #d9c3a0;background:#fff;color:var(--aps-primary,#400000);border-radius:999px;padding:6px 12px;font-size:13px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;gap:6px;line-height:1.2}',
      '.apsc-btn:hover{background:#fbf0dc}',
      '.apsc-btn.primary{background:var(--aps-primary,#400000);border-color:var(--aps-primary,#400000);color:#fff}',
      '.apsc-btn.primary:hover{filter:brightness(1.15)}',
      '.apsc-body{display:grid;grid-template-columns:minmax(0,1fr) 210px;gap:16px;padding:6px 16px 12px;align-items:start}',
      '.apsc-label{font-size:12px;font-weight:700;letter-spacing:.04em;color:#8a6018;text-transform:uppercase;margin-bottom:6px}',
      '.apsc-kural{background:#fff;border:1px solid #f0e2c8;border-left:4px solid #c8962e;border-radius:10px;padding:12px 14px}',
      '.apsc-ta{font-size:19px;line-height:1.7;color:#2b1b0e;font-weight:600;margin:0}',
      '.apsc-ta .apsc-l,.apsc-ct .apsc-l{display:block;white-space:nowrap}', /* v0.60.1: line 1 = 4 words, line 2 = 3 words */
      '.apsc-tr{font-size:12.5px;color:#7a5a3a;font-style:italic;margin:4px 0 8px}',
      '.apsc-en{font-size:14px;line-height:1.55;color:#3a2a1a;margin:0}',
      '.apsc-prose{font-size:13px;color:#5f5345;margin:6px 0 0}',
      '.apsc-meta{font-size:12px;color:#8a6018;margin-top:8px}',
      '.apsc-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}',
      '.apsc-art{margin:0;text-align:center}',
      '.apsc-art img{width:100%;max-width:210px;height:auto;border-radius:12px;display:block;margin:0 auto}',
      '.apsc-art figcaption{font-size:12px;color:#5f5345;margin-top:6px;line-height:1.4}',
      '.apsc-art b{display:block;color:var(--aps-primary,#400000);font-size:13px}',
      '.apsc-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 16px 14px;border-top:1px dashed #e5d3b3;background:#fdf4e3}',
      '.apsc-foot .apsc-label{margin:0 6px 0 0}',
      '.apsc-collapsed .apsc-body,.apsc-collapsed .apsc-foot{display:none}',
      '.apsc-peek{display:none;font-size:13px;color:#5f5345;padding:0 16px 10px}',
      '.apsc-collapsed .apsc-peek{display:block}',
      '.apsc-note{font-size:12px;color:#b5321f;padding:0 16px 6px}',
      '.apsc-menu{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}',
      '.apsc-msg{font-size:12px;color:#1e7d32;margin-top:6px;min-height:14px}',
      '.apsc-modal{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:99999;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px 12px}',
      '.apsc-dlg{background:#fff;border-radius:12px;max-width:620px;width:100%;padding:18px;box-shadow:0 10px 40px rgba(0,0,0,.25)}',
      '.apsc-dlg h3{margin:0 0 10px;color:var(--aps-primary,#400000)}',
      '.apsc-dlg label{display:block;font-size:13px;margin:8px 0 3px;font-weight:600;color:#3a2a1a}',
      '.apsc-dlg input[type=text],.apsc-dlg input[type=number]{width:100%;box-sizing:border-box;padding:7px 9px;border:1px solid #c4c9d2;border-radius:6px;font-size:14px}',
      '.apsc-dlg .chk{display:flex;align-items:center;gap:8px;font-weight:500;margin:5px 0}',
      '.apsc-dlg .hint{font-size:12px;color:#6b6b6b;font-weight:400}',
      '.apsc-dlg table{border-collapse:collapse;font-size:12px;margin-top:6px}',
      '.apsc-dlg td{padding:3px 8px;border-bottom:1px solid #f0f0f0}',
      /* v0.55.0 small card in the merged header (HEADER_V2) */
      '.apsc.apsc-compact{margin:0!important;padding:0!important;color:#2b1b0e;border-radius:18px!important;border:1.5px solid #e8be5a!important;background:radial-gradient(circle at 100% 100%,rgba(200,150,46,.16) 0 70px,transparent 71px),linear-gradient(160deg,#fffdf7 0%,#fdf3dc 100%)!important;box-shadow:0 10px 26px rgba(0,0,0,.28),inset 0 0 0 3px rgba(255,255,255,.55)!important;display:grid;grid-template-columns:70px minmax(0,1fr);column-gap:12px;align-items:start;overflow:hidden}',
      '.apsc-compact .apsc-rib{grid-column:1/-1;display:flex;align-items:center;gap:8px;padding:8px 10px 8px 14px;background:linear-gradient(90deg,#400000,#6e1410 60%,#8a2a12);color:#fff;border-bottom:2px solid #e8be5a}',
      '.apsc-compact .apsc-kt{flex:1;margin:0;line-height:1.15;min-width:0}',
      '.apsc-compact .apsc-kt .ta{display:block;font-size:15px;font-weight:800;color:#f6d27a;font-family:"Noto Sans Tamil","Latha","Nirmala UI",sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.apsc-compact .apsc-kt .en{display:block;font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#f3e3c8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '@media (max-width:480px){.apsc-compact .apsc-no{display:none}.apsc-compact .apsc-kt .en{letter-spacing:.06em}.apsc.apsc-compact{grid-template-columns:44px minmax(0,1fr)}.apsc-compact .apsc-pic{width:34px;height:34px;margin:12px 0 12px 8px}}',
      '.apsc-compact .apsc-no{font-size:11px;font-weight:800;background:#e8be5a;color:#3a1e00;border-radius:999px;padding:3px 9px;white-space:nowrap;flex:none}',
      '.apsc-ico{width:26px;height:26px;border-radius:8px;border:1px solid rgba(255,255,255,.35);background:rgba(255,255,255,.12);display:inline-flex;align-items:center;justify-content:center;font-size:13px;color:#fff;cursor:pointer;padding:0;line-height:1;flex:none}',
      '.apsc-ico:hover{background:rgba(255,255,255,.25)}.apsc-ico:focus-visible,.apsc-more:focus-visible{outline:3px solid #e8be5a;outline-offset:2px}',
      '.apsc-compact .apsc-pic{width:62px;height:62px;margin:12px 0 12px 12px;border-radius:50%;background:#fff;border:2px solid #fff;box-shadow:0 0 0 2px #e8be5a,0 4px 10px rgba(64,0,0,.2);display:block;object-fit:cover}',
      '.apsc-compact.no-art{grid-template-columns:minmax(0,1fr)}.apsc-compact.no-art .apsc-cb{padding-left:14px}',
      '.apsc-compact .apsc-cb{padding:10px 14px 10px 0;min-width:0}',
      '.apsc-compact .apsc-ct{position:relative;font-size:15.5px;font-weight:700;line-height:1.55;margin:0;color:#3b0d06;font-family:"Noto Sans Tamil","Latha","Nirmala UI",sans-serif;padding-left:14px;border-left:3px solid #c8962e}',
      '.apsc-compact .apsc-ce{font-size:11.5px;font-style:italic;color:#5a4330;line-height:1.45;margin:6px 0 0}',
      '.apsc-compact .apsc-cm{font-size:10.5px;color:#8a6018;margin-top:6px;display:flex;justify-content:space-between;align-items:center;gap:8px}',
      '.apsc-more{background:#400000;border:0;color:#f6d27a;font-weight:700;font-size:11px;cursor:pointer;padding:4px 10px;border-radius:999px;white-space:nowrap}.apsc-more:hover{background:#6e1410}',
      '.apsc-compact .apsc-cd{grid-column:1/-1;border-top:1px dashed #e0c792;margin:0 14px;padding:8px 0 12px;font-size:12px;color:#4a3626}.apsc-compact .apsc-cd p{margin:3px 0}',
      '.apsc-compact.apsc-collapsed{grid-template-columns:minmax(0,1fr)}.apsc-compact.apsc-collapsed .apsc-pic,.apsc-compact.apsc-collapsed .apsc-cb,.apsc-compact.apsc-collapsed .apsc-cd{display:none}',
      '.apsc-compact.apsc-collapsed .apsc-rib{border-bottom:0}',
      '.header-actions .aps-review-btn{background:#fff7e0!important;border:1px solid #e8be5a!important}.aps-review-btn .s{color:#e0a800;letter-spacing:1px;margin-right:4px}',
      '.aps-connect{position:relative;display:flex;flex-direction:column;align-items:flex-end;gap:6px}.aps-connect .lab{font-size:11px;font-weight:800;letter-spacing:.07em;color:#e8be5a;text-transform:uppercase}',
      '.aps-connect .links{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}',
      '.aps-connect a{display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.18);border-radius:999px;padding:6px 12px 6px 6px;font-size:13px;font-weight:600;color:#fff;text-decoration:none}',
      '.aps-connect a:hover{background:rgba(255,255,255,.16)}.aps-connect .ic{width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:800}',
      '@media (max-width:760px){.aps-connect{align-items:flex-start}.aps-connect .links{justify-content:flex-start}}',
      '@media (max-width:720px){.apsc-head{padding:2px 12px 6px}.apsc-title{flex-basis:100%;font-size:16px}.apsc-head .apsc-btn{padding:4px 10px;font-size:12px}.apsc-body{padding:6px 12px 10px}.apsc-prose{display:none}.apsc-foot{padding:10px 12px 12px}.apsc-body{grid-template-columns:1fr}.apsc-art{display:flex;gap:12px;align-items:center;text-align:left}.apsc-art img{width:96px;margin:0}.apsc-ta{font-size:17px}}'
    ].join('\n');
    document.head.appendChild(s);
  }

  function shareMenu(box, sh) {
    var text = sh.text + '\n' + sh.url;
    var msg = box.querySelector('.apsc-msg');
    function copied(ok) { msg.textContent = ok ? 'Copied — paste it anywhere.' : 'Could not copy — select the kural text and copy it.'; }
    if (navigator.share) { navigator.share({ title: sh.title, text: sh.text, url: sh.url }).catch(function () { /* cancelled */ }); return; }
    var old = box.querySelector('.apsc-menu'); if (old) { old.remove(); return; }
    var m = el('div', 'apsc-menu');
    var c = el('button', 'apsc-btn', 'Copy text'); c.type = 'button';
    c.onclick = function () { if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { copied(true); }, function () { copied(false); }); else copied(false); };
    var w = el('a', 'apsc-btn', 'WhatsApp'); w.href = 'https://wa.me/?text=' + encodeURIComponent(text); w.target = '_blank'; w.rel = 'noopener noreferrer';
    var e = el('a', 'apsc-btn', 'Email'); e.href = 'mailto:?subject=' + encodeURIComponent(sh.title) + '&body=' + encodeURIComponent(text);
    m.appendChild(c); m.appendChild(w); m.appendChild(e); box.insertBefore(m, msg);
  }

  /* ---- v0.55.0: with the merged header — a SMALL card in the banner, Review next to Share Your Idea, Connect With APS in the footer ---- */
  var NET = { website: ['🌐', '#7a1a12'], facebook: ['f', '#1877f2'], instagram: ['◎', '#e1306c'], youtube: ['▶', '#ff0000'], x: ['𝕏', '#111111'], linkedin: ['in', '#0a66c2'], whatsapp: ['✆', '#25d366'] };
  function ico(label, title, fn) { var b = el('button', 'apsc-ico', label); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.onclick = fn; return b; }
  function placeExtras(c) {
    // Review APS on Google — right after Share Your Idea (ours: created and removed only by this file)
    var old = document.getElementById('apsReviewBtn'); if (old) old.parentNode.removeChild(old);
    var idea = document.getElementById('shareIdeaBtn');
    if (c.review && https(c.review.url) && idea && idea.parentNode) {
      var r = el('a', 'header-link-btn aps-review-btn'); r.id = 'apsReviewBtn'; r.href = https(c.review.url); r.target = '_blank'; r.rel = 'noopener noreferrer';
      r.appendChild(el('span', 's', '★★★★★')); r.appendChild(document.createTextNode('Review APS on Google'));
      idea.parentNode.insertBefore(r, idea.nextSibling);
    }
    oneReview();
    // Connect With APS — in the page footer
    var oldC = document.getElementById('apsConnectFooter'); if (oldC) oldC.parentNode.removeChild(oldC);
    var f = document.querySelector('footer.app-footer'), links = (c.social || []).filter(function (x) { return https(x.url); });
    if (f && links.length) {
      var box = el('div', 'aps-connect'); box.id = 'apsConnectFooter'; box.appendChild(el('div', 'lab', 'Connect With APS'));
      var row = el('div', 'links');
      links.forEach(function (x) { var a = el('a'); a.href = https(x.url); a.target = '_blank'; a.rel = 'noopener noreferrer'; var n = NET[x.id] || ['↗', '#7a1a12']; var i = el('span', 'ic', n[0]); i.style.background = n[1]; a.appendChild(i); a.appendChild(document.createTextNode(x.label)); row.appendChild(a); });
      box.appendChild(row); f.appendChild(box);
    }
  }
  // v0.55.2: ONE Google review button. Students also get the Dashboard's own ⭐ Google Review (#googleReviewBtn — it records the click);
  // when it is showing, ours is hidden and theirs takes our place and look (moved next to Share Your Idea, ★★★★★ label; link and click
  // handler unchanged). Watched, because the Dashboard shows it only after the student's review state arrives.
  var reviewWatch = false;
  function oneReview() {
    var g = document.getElementById('googleReviewBtn'), r = document.getElementById('apsReviewBtn'); if (!g) return;
    var gOn = g.style.display !== 'none';
    if (r) r.style.display = gOn ? 'none' : '';
    if (gOn && !g.getAttribute('data-aps-review')) {
      g.setAttribute('data-aps-review', '1'); g.classList.add('aps-review-btn'); g.textContent = '';
      g.appendChild(el('span', 's', '★★★★★')); g.appendChild(document.createTextNode('Review APS on Google'));
    }
    if (gOn) { var at = r || document.getElementById('shareIdeaBtn'); if (at && at.parentNode && at.nextSibling !== g) at.parentNode.insertBefore(g, at.nextSibling); }
    if (!reviewWatch && window.MutationObserver) { reviewWatch = true; new MutationObserver(oneReview).observe(g, { attributes: true, attributeFilter: ['style'] }); }
  }
  /** v0.60.1: the kural as the poet wrote it, line 1 (4 words) and line 2 (3 words), each kept on ONE line: when the card is
   *  narrow the text gets smaller (down to 10.5px) instead of wrapping. Text only (textContent). */
  function kuralLines(cls, k) {
    var p = el('p', cls); p.lang = 'ta';
    p.appendChild(el('span', 'apsc-l', k.line1)); p.appendChild(el('span', 'apsc-l', k.line2));
    setTimeout(function () { fitKural(p); }, 0);
    return p;
  }
  function fitKural(p) {
    if (!p || !p.isConnected) return;
    p.style.fontSize = '';
    var size = parseFloat(getComputedStyle(p).fontSize) || 15, avail = p.clientWidth - (parseFloat(getComputedStyle(p).paddingLeft) || 0) - (parseFloat(getComputedStyle(p).paddingRight) || 0);
    if (!(avail > 0)) return;
    var widest = function () { var w = 0; p.querySelectorAll('.apsc-l').forEach(function (l) { w = Math.max(w, l.scrollWidth); }); return w; };
    var guard = 0;
    while (widest() > avail + 0.5 && size > 10.5 && guard++ < 40) { size -= 0.5; p.style.fontSize = size + 'px'; }
  }
  var fitTimer = 0;
  window.addEventListener('resize', function () { clearTimeout(fitTimer); fitTimer = setTimeout(function () { document.querySelectorAll('#apsCommunityCard .apsc-ct, #apsCommunityCard .apsc-ta').forEach(fitKural); }, 150); });
  if (window.ResizeObserver) new ResizeObserver(function () { document.querySelectorAll('#apsCommunityCard .apsc-ct, #apsCommunityCard .apsc-ta').forEach(fitKural); }).observe(document.documentElement);
  function renderCompact() {
    var c = card, k = c.kural, hid = heroHidden(); root.textContent = '';
    root.className = 'apsc apsc-compact' + (hid ? ' apsc-collapsed' : '') + (c.art ? '' : ' no-art');
    // v0.55.2: maroon ribbon (title, kural number, icons), then picture + kural; shown by default on every visit (Hide lasts this visit only)
    var kh = el('div', 'apsc-rib'), tt = el('h2', 'apsc-kt'); tt.setAttribute('aria-label', 'தினம் ஒரு திருக்குறள் · Dhinam Oru Thirukural');
    var tta = el('span', 'ta', 'தினம் ஒரு திருக்குறள்'); tta.lang = 'ta'; tt.appendChild(tta); tt.appendChild(el('span', 'en', 'Dhinam Oru Thirukural')); kh.appendChild(tt);
    if (k) kh.appendChild(el('span', 'apsc-no', 'குறள் ' + k.n));
    var details = el('div', 'apsc-cd'); details.hidden = true;
    if (k) kh.appendChild(ico('↗', 'Share this kural', function () { if (heroHidden()) { setHeroHidden(false); render(); return; } details.hidden = false; shareMenu(details, c.share); }));
    kh.appendChild(ico(hid ? '+' : '–', hid ? 'Show the kural' : 'Hide for this visit', function () { setHeroHidden(!heroHidden()); render(); }));
    if (c.canSettings) kh.appendChild(ico('⚙', 'Settings (Admin)', settings));
    root.appendChild(kh);
    if (c.art) { var img = el('img', 'apsc-pic'); img.src = c.art.src; img.alt = c.art.en + ' — Tamil heritage illustration'; img.width = 62; img.height = 62; img.decoding = 'async'; img.title = c.art.ta + ' · ' + c.art.en; root.appendChild(img); }
    var b = el('div', 'apsc-cb');
    if (c.switchedOff) b.appendChild(el('div', 'apsc-note', 'Switched off for other users — only administrators see this card.'));
    if (k) {
      var ta = kuralLines('apsc-ct', k); b.appendChild(ta); // v0.60.1: 4 words / 3 words, each on one line
      if (k.popeVerse) b.appendChild(el('p', 'apsc-ce', k.popeVerse));
      var cm = el('div', 'apsc-cm'); cm.appendChild(el('span', null, k.chapter.ta + ' (' + k.chapter.en + ') · ' + String(c.date || '').replace(/,\s*\d{4}$/, '')));
      var more = el('button', 'apsc-more', 'More ›'); more.type = 'button'; more.setAttribute('aria-expanded', 'false');
      more.onclick = function () { details.hidden = !details.hidden; more.textContent = details.hidden ? 'More ›' : 'Less ‹'; more.setAttribute('aria-expanded', details.hidden ? 'false' : 'true'); };
      cm.appendChild(more); b.appendChild(cm);
      // the full view (everything the large card shows)
      details.appendChild(el('p', 'apsc-tr', k.transliteration));
      if (k.prose) details.appendChild(el('p', null, 'Meaning: ' + k.prose));
      details.appendChild(el('p', 'apsc-meta', k.paal.ta + ' (' + k.paal.en + ')' + (k.pinned ? ' · chosen by APS' : '') + (k.popeVerse ? ' · English verse: G. U. Pope' : '')));
      if (c.art && c.art.caption) details.appendChild(el('p', null, c.art.ta + ' · ' + c.art.en + ' — ' + c.art.caption));
      var shb = el('button', 'apsc-btn primary', 'Share this kural'); shb.type = 'button'; shb.onclick = function () { shareMenu(details, c.share); };
      var act = el('div', 'apsc-actions'); act.appendChild(shb); details.appendChild(act); details.appendChild(el('div', 'apsc-msg'));
    }
    root.appendChild(b); root.appendChild(details);
    placeExtras(c);
  }

  function render() {
    if (heroHeader() || navSide()) { renderCompact(); return; } // v0.60.0: the compact card also in the NAV_V2 right-hand column
    var c = card; root.textContent = '';
    root.className = 'apsc' + (getPref() ? ' apsc-collapsed' : '') + (heroHeader() ? ' in-hero' : '');
    if (c.art && !heroHeader()) root.appendChild(el('div', 'apsc-thoranam')); // the merged header has its own thoranam
    var head = el('div', 'apsc-head');
    var h = el('h2', 'apsc-title', 'தினம் ஒரு திருக்குறள் · Dhinam Oru Thirukural'); h.appendChild(el('small', null, c.date)); head.appendChild(h);
    var tg = el('button', 'apsc-btn', getPref() ? 'Show' : 'Hide'); tg.type = 'button'; tg.setAttribute('aria-expanded', getPref() ? 'false' : 'true');
    tg.onclick = function () { setPref(!getPref()); render(); };
    head.appendChild(tg);
    if (c.canSettings) { var sb = el('button', 'apsc-btn', 'Settings'); sb.type = 'button'; sb.onclick = settings; head.appendChild(sb); }
    root.appendChild(head);
    if (c.switchedOff) root.appendChild(el('div', 'apsc-note', 'Switched off for other users — only administrators see this card.'));
    if (c.kural) root.appendChild(el('div', 'apsc-peek', 'குறள் ' + c.kural.n + ': ' + c.kural.line1 + ' ' + c.kural.line2));
    var body = el('div', 'apsc-body');
    if (c.kural) {
      var k = c.kural, box = el('div', 'apsc-kural');
      box.appendChild(el('div', 'apsc-label', 'இன்றைய குறள் · Today’s Thirukkural' + (k.pinned ? ' (chosen by APS)' : '')));
      var ta = kuralLines('apsc-ta', k); box.appendChild(ta);
      box.appendChild(el('p', 'apsc-tr', k.transliteration));
      if (k.popeVerse) { var en = el('p', 'apsc-en'); k.popeVerse.split(' / ').forEach(function (line, i) { if (i) en.appendChild(el('br')); en.appendChild(document.createTextNode(line)); }); box.appendChild(en); }
      if (k.prose) box.appendChild(el('p', 'apsc-prose', 'Meaning: ' + k.prose));
      box.appendChild(el('div', 'apsc-meta', 'குறள் ' + k.n + ' · ' + k.chapter.ta + ' (' + k.chapter.en + ') · ' + k.paal.ta + ' (' + k.paal.en + ')' + (k.popeVerse ? ' · English verse: G. U. Pope' : '')));
      var act = el('div', 'apsc-actions'), shb = el('button', 'apsc-btn primary', 'Share this kural'); shb.type = 'button';
      shb.onclick = function () { shareMenu(box, c.share); }; act.appendChild(shb); box.appendChild(act);
      box.appendChild(el('div', 'apsc-msg'));
      body.appendChild(box);
    }
    if (c.art) {
      var f = el('figure', 'apsc-art'), img = el('img'); img.src = c.art.src; img.alt = c.art.en + ' — Tamil heritage illustration'; img.width = 210; img.height = 210; img.loading = 'lazy'; img.decoding = 'async';
      f.appendChild(img); var cap = el('figcaption'); cap.appendChild(el('b', null, c.art.ta + ' · ' + c.art.en)); if (c.art.caption) cap.appendChild(document.createTextNode(c.art.caption)); f.appendChild(cap);
      body.appendChild(f);
    }
    if (body.children.length) root.appendChild(body);
    if ((c.social && c.social.length) || c.review) {
      var ft = el('div', 'apsc-foot'); ft.appendChild(el('span', 'apsc-label', 'Connect With APS'));
      (c.social || []).forEach(function (s) { var u = https(s.url); if (!u) return; var a = el('a', 'apsc-btn', s.label); a.href = u; a.target = '_blank'; a.rel = 'noopener noreferrer'; ft.appendChild(a); });
      if (c.review && https(c.review.url)) { var r = el('a', 'apsc-btn primary', '★ Review APS on Google'); r.href = https(c.review.url); r.target = '_blank'; r.rel = 'noopener noreferrer'; ft.appendChild(r); }
      root.appendChild(ft);
    }
  }

  function settings() {
    var ov = el('div', 'apsc-modal'), d = el('div', 'apsc-dlg'); ov.appendChild(d); document.body.appendChild(ov);
    ov.addEventListener('click', function (e) { if (e.target === ov) ov.remove(); });
    d.appendChild(el('h3', null, 'Dhinam Oru Thirukural settings')); var m = el('div', 'apsc-msg', 'Loading…'); d.appendChild(m);
    call('communitySettingsGet').then(function (s) {
      m.textContent = '';
      var f = el('div'); d.insertBefore(f, m);
      function chk(key, label, hint) { var w = el('label', 'chk'), i = el('input'); i.type = 'checkbox'; i.checked = !!s[key]; i.dataset.k = key; w.appendChild(i); w.appendChild(document.createTextNode(label)); if (hint) w.appendChild(el('span', 'hint', ' — ' + hint)); f.appendChild(w); return i; }
      function txt(label, val, hint, type) { f.appendChild(el('label', null, label)); var i = el('input'); i.type = type || 'text'; i.value = val || ''; i.maxLength = 500; f.appendChild(i); if (hint) f.appendChild(el('div', 'hint', hint)); return i; }
      var boxes = [chk('enabled', 'Show the card to all users', 'off = only administrators see it'), chk('showKural', 'Daily Thirukkural'), chk('english', 'English (G. U. Pope verse + meaning)'),
        chk('includeInbam', 'Include Inbam (Love) kurals 1081–1330 in the daily rotation', 'off by default for students'), chk('showArt', 'Tamil heritage pictures'), chk('showSocial', 'Connect With APS links'), chk('showReview', 'Google review button')];
      var pin = txt('Pinned kural (1–' + s.kuralCount + ')', s.pinnedKural || '', 'Empty = a new kural every day (same for everyone, changes at midnight New York time).', 'number');
      var rev = txt('Google review link', s.reviewUrl, 'https:// on g.page or google.com');
      var soc = {}; s.networks.forEach(function (n) { soc[n.id] = txt(n.label + ' link', s.social[n.id], 'https:// on ' + n.hosts.join(' or ') + (n.id === 'website' ? ' — empty = www.avvaiyarpadasalai.org' : ' — empty hides it')); });
      var row = el('div', 'apsc-actions'), save = el('button', 'apsc-btn primary', 'Save'), close = el('button', 'apsc-btn', 'Close'); save.type = close.type = 'button';
      row.appendChild(save); row.appendChild(close); f.appendChild(row);
      close.onclick = function () { ov.remove(); };
      save.onclick = function () {
        var v = { pinnedKural: pin.value.trim(), reviewUrl: rev.value.trim(), social: {} };
        boxes.forEach(function (b) { v[b.dataset.k] = b.checked; });
        Object.keys(soc).forEach(function (k) { v.social[k] = soc[k].value.trim(); });
        save.disabled = true; m.style.color = '#1e7d32'; m.textContent = 'Saving…';
        call('communitySettingsSave', [v]).then(function () { m.textContent = 'Saved.'; save.disabled = false; load(); }, function (e) { save.disabled = false; m.style.color = '#c62828'; m.textContent = e.message || 'Not saved.'; });
      };
      if (s.audit && s.audit.length) {
        f.appendChild(el('label', null, 'Recent changes')); var tb = el('table');
        s.audit.forEach(function (a) { var tr = el('tr'); [new Date(a.at).toLocaleString(), a.user, a.keys].forEach(function (x) { tr.appendChild(el('td', null, String(x || ''))); }); tb.appendChild(tr); });
        f.appendChild(tb);
      }
    }, function (e) { m.style.color = '#c62828'; m.textContent = e.message || 'Could not load the settings.'; });
  }

  /** v0.54.0: with the merged header (HEADER_V2 — .app-header.aps-hero) the card sits at the bottom of the header, on every tab;
   *  otherwise at the top of the Classes view as before. */
  function heroHeader() { return document.querySelector('.app-header.aps-hero'); }
  /** v0.60.0 (NAV_V2): aps-nav.js makes a right-hand column (#apsNavAside) — the small kural card goes there. */
  function navSide() { return document.getElementById('apsNavAside'); }
  function place() {
    var hero = heroHeader(), view = navSide() || (hero ? (hero.querySelector('.aps-hero-side') || hero) : document.getElementById('classesView')); if (!view) return false; // v0.55.0: the right-hand space of the banner
    if (!root) { css(); root = el('section'); root.id = 'apsCommunityCard'; root.setAttribute('aria-label', 'Dhinam Oru Thirukural'); }
    if (root.parentNode !== view) { if (hero || navSide()) view.appendChild(root); else view.insertBefore(root, view.firstChild); }
    return true;
  }
  function load() {
    return call('communityCard').then(function (c) {
      if (!c || !c.enabled) { if (root && root.parentNode) root.parentNode.removeChild(root); ['apsReviewBtn', 'apsConnectFooter'].forEach(function (id) { var x = document.getElementById(id); if (x) x.parentNode.removeChild(x); }); return true; }
      card = c; if (place()) render();
      if (document.querySelector('script[src="/aps-header.js"][data-hero]') && !heroHeader()) { var n = 0, m = setInterval(function () { if (heroHeader()) { clearInterval(m); place(); render(); } else if (++n > 40) clearInterval(m); }, 250); }
      return true;
    });
  }
  var tries = 0, t = setInterval(function () {
    if (++tries > 400 || !window.apsCommunity || !window.apsCommunity.ready()) { if (tries > 400) clearInterval(t); return; }
    load().then(function () { clearInterval(t); }, function () { /* not signed in yet — try again */ });
  }, 2000);
})();
