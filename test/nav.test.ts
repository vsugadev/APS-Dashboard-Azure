/** v0.60.0 — compact header + grouped menus + phone menu (NAV_V2): presentation only, off by default, every existing tab accounted for. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { loadConfig } from '../src/config';
import { DashboardPage } from '../src/web/render';

const PUB = path.join(__dirname, '..', '..', 'public');
const NAV = fs.readFileSync(path.join(PUB, 'aps-nav.js'), 'utf8');
const HTML = fs.readFileSync(path.join(PUB, 'Dashboard.html'), 'utf8');

test('NAV_V2: off by default; on/true/1/yes switch it on', () => {
  assert.equal(loadConfig({} as any).navV2, false);
  for (const v of ['on', 'true', '1', 'yes']) assert.equal(loadConfig({ NAV_V2: v } as any).navV2, true, v);
  assert.equal(loadConfig({ NAV_V2: 'off' } as any).navV2, false);
});

test('the page gets /aps-nav.js only when NAV_V2 is on (off = exactly the page as before)', () => {
  const page = new DashboardPage(path.join(PUB, 'Dashboard.html'));
  const v = { authUrl: 'https://accounts.google.com/x', token: null, user: null, error: null } as any;
  const off = page.render(v), on = page.render({ ...v, nav: true });
  assert.ok(!off.includes('/aps-nav.js'));
  assert.ok(on.includes('<script src="/aps-nav.js" defer></script>'));
  assert.equal(on.replace('<script src="/aps-nav.js" defer></script>', ''), off, 'nothing else changes');
});

test('v0.61.2: with a release tag every /aps-*.js link carries ?v=<release> (new release fetched at once); nothing else changes', () => {
  const page = new DashboardPage(path.join(PUB, 'Dashboard.html'));
  const v = { authUrl: 'https://accounts.google.com/x', token: null, user: null, error: null, nav: true, community: true } as any;
  const plain = page.render(v), tagged = page.render({ ...v, assetTag: '0.61.2' });
  assert.ok(tagged.includes('<script src="/aps-gas-shim.js?v=0.61.2"></script>'));
  assert.ok(tagged.includes('<script src="/aps-nav.js?v=0.61.2" defer></script>'));
  assert.ok(tagged.includes('<script src="/aps-community.js?v=0.61.2" defer></script>'));
  assert.equal(tagged.replace(/\?v=0\.61\.2"/g, '"'), plain, 'only the links change');
  assert.ok(/assetTag: APP_VERSION/.test(fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'server.ts'), 'utf8')), 'server passes the release');
});

test('every tab of the old tab bar has a place in the new menus (none lost); every id the menus click exists', () => {
  const bar = HTML.slice(HTML.indexOf('<div class="view-tabs">'), HTML.indexOf('</div>', HTML.indexOf('<div class="view-tabs">')));
  const tabs = Array.from(bar.matchAll(/<button class="view-tab[^"]*" id="([^"]+)"/g)).map((m) => m[1]);
  assert.ok(tabs.length >= 20, 'tabs found: ' + tabs.length);
  const moved = Array.from(bar.matchAll(/<button class="view-tab aps-moved" id="([^"]+)"/g)).map((m) => m[1]); // already sub-tabs of Assign Classroom / Admin Control
  const later = ['tabWorkspace', 'tabTranscript', 'tabWeeklyConfirm']; // added by the Azure scripts
  for (const id of tabs.filter((t) => moved.indexOf(t) < 0).concat(later)) assert.ok(NAV.includes("['" + id + "'"), 'in a menu group: ' + id);
  for (const id of ['subTabClasses', 'tabTeacherAvail', 'subTabCoverage', 'subTabCoverageTracking', 'subTabTempTeacher', 'clsSearchRow', 'search', 'studentSearch', 'clearFilters', 'clearStudentSearch', 'classesStatusToolbar', 'classesView', 'classesSubTabs', 'zoomBtn', 'shareIdeaBtn', 'googleReviewBtn'])
    assert.ok(HTML.includes('id="' + id + '"'), 'exists in Dashboard.html: ' + id);
  assert.match(NAV, /if \(extra\.length\) groups\.push\(\{ key: 'more'/, 'an unknown tab goes under More, never lost');
});

test('presentation only: clicks the existing buttons, no calls to the server, no new data, text only', () => {
  assert.ok(!/fetch\(|XMLHttpRequest|apsScriptRun|google\.script|window\.aps[A-Z]\w*\.call\(/.test(NAV), 'no server calls');
  const html = NAV.match(/innerHTML\s*=\s*[^;]+/g) || [];
  for (const h of html) assert.match(h, /^innerHTML = '<svg [^']*'$/, 'innerHTML only for fixed icons: ' + h.slice(0, 60));
  assert.match(NAV, /b\.click\(\)/); assert.match(NAV, /dispatchEvent\(new KeyboardEvent\('keydown', \{ key: 'Enter'/, 'the one search box runs the Dashboard\'s own search');
  assert.ok(!/https?:\/\//.test(NAV.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), 'no outside addresses');
  // the kural card follows the right-hand column
  const comm = fs.readFileSync(path.join(PUB, 'aps-community.js'), 'utf8');
  assert.match(comm, /function navSide\(\) \{ return document\.getElementById\('apsNavAside'\); \}/);
});

test('menu labels have Tamil entries for the Tamil / English switch', () => {
  const list = JSON.parse(fs.readFileSync(path.join(PUB, 'i18n', 'ta.json'), 'utf8')) as { en: string; ta: string }[];
  const en = new Set(list.map((x) => x.en));
  for (const k of ['Classes & Teaching', 'Students', 'Teachers & Volunteers', 'Learning', 'Integrations', 'Administration', 'Quick access', 'More', 'Help & Resources', 'Class / teacher', 'Student', 'Filters', 'APS Dashboard'])
    assert.ok(en.has(k), 'Tamil entry: ' + k);
});
