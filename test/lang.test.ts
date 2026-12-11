/** v0.57.0 — Tamil / English switch, Stage 1 (docs/TAMIL_TOGGLE_PLAN.md): off by default, only added by the Azure page, word list well-formed. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { loadConfig } from '../src/config';
import { DashboardPage } from '../src/web/render';

const PUB = path.join(__dirname, '..', '..', 'public');

test('LANG_TOGGLE: off by default; on/true/1/yes switch it on', () => {
  assert.equal(loadConfig({} as any).langToggle, false);
  for (const v of ['on', 'true', '1', 'yes', 'ON']) assert.equal(loadConfig({ LANG_TOGGLE: v } as any).langToggle, true, v);
  assert.equal(loadConfig({ LANG_TOGGLE: 'off' } as any).langToggle, false);
});

test('the page gets /aps-lang.js only when the switch is on (off = exactly the page as before)', () => {
  const page = new DashboardPage(path.join(PUB, 'Dashboard.html'));
  const v = { authUrl: 'https://accounts.google.com/x', token: null, user: null, error: null } as any;
  const off = page.render(v), on = page.render({ ...v, lang: true });
  assert.ok(!off.includes('/aps-lang.js'));
  assert.ok(on.includes('<script src="/aps-lang.js" defer></script>'));
  assert.equal(on.replace('<script src="/aps-lang.js" defer></script>', ''), off, 'nothing else changes');
});

test('word list public/i18n/ta.json: [{en, ta}], Tamil text, no duplicates, no HTML; the script and the list exist', () => {
  const list = JSON.parse(fs.readFileSync(path.join(PUB, 'i18n', 'ta.json'), 'utf8'));
  assert.ok(Array.isArray(list) && list.length >= 250, 'Stage 1 has ~290 entries: ' + list.length);
  const seen = new Set<string>();
  for (const x of list) {
    assert.equal(typeof x.en, 'string'); assert.equal(typeof x.ta, 'string');
    assert.ok(x.en.trim() && x.ta.trim(), JSON.stringify(x));
    assert.ok(/[஀-௿]/.test(x.ta), 'Tamil script: ' + x.en);
    assert.ok(!/[<>]/.test(x.en + x.ta), 'no HTML: ' + x.en);
    assert.ok(!seen.has(x.en), 'duplicate: ' + x.en); seen.add(x.en);
  }
  for (const k of ['Classes', 'Sign Out', 'Search']) assert.ok(seen.has(k), k);
  const js = fs.readFileSync(path.join(PUB, 'aps-lang.js'), 'utf8');
  assert.ok(!/innerHTML\s*=\s*[^'"]/.test(js.replace(/sw\.innerHTML = '[^']*'/, '')), 'only fixed markup via innerHTML');
  assert.ok(!/https?:\/\/(?!www\.w3)/.test(js), 'no third-party requests');
});
