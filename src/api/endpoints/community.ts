/**
 * v0.49.0 — APS Community & Culture card (shown as "Dhinam Oru Thirukural / தினம் ஒரு திருக்குறள்" since v0.54.0) (Azure only; the Apps Script dashboard is unchanged). Off until app setting COMMUNITY_ENABLED=on.
 *   communityCard(token)                 → any signed-in role: today's Thirukkural, today's heritage picture, Connect With APS links,
 *                                          the Google review link, share text. Read-only; nothing personal in it.
 *   communitySettingsGet(token)          → Admin / Super Admin only (checked here, from the session — never from the browser)
 *   communitySettingsSave(token, values) → Admin / Super Admin only; every link must be https:// on that network's own domain
 * Links only — no third-party scripts, frames or tracking pixels on the page.
 */
import type { Registry } from '../registry';
import { requireSession, type AppContext } from '../../app/context';
import { kuralOfDay, kural, artOfDay, etDateLabel, KURAL_COUNT } from '../../community/kural';
import type { CommunityStore } from '../../community/store';

export interface CommunityService { store: CommunityStore; now?: () => Date }
export const COMMUNITY_SETTINGS_ROLES = ['admin', 'superadmin'];
export const DEFAULT_REVIEW_URL = 'https://g.page/r/CUwNOLbnb2InEAE/review';
export const DEFAULT_WEBSITE = 'https://www.avvaiyarpadasalai.org';
/** Each "Connect With APS" link: its label and the only domains it may point to. */
export const SOCIAL: { id: string; label: string; hosts: string[] }[] = [
  { id: 'website', label: 'Website', hosts: ['avvaiyarpadasalai.org', 'namaps.org'] },
  { id: 'facebook', label: 'Facebook', hosts: ['facebook.com', 'fb.com'] },
  { id: 'instagram', label: 'Instagram', hosts: ['instagram.com'] },
  { id: 'youtube', label: 'YouTube', hosts: ['youtube.com', 'youtu.be'] },
  { id: 'x', label: 'X', hosts: ['x.com', 'twitter.com'] },
  { id: 'linkedin', label: 'LinkedIn', hosts: ['linkedin.com'] },
  { id: 'whatsapp', label: 'WhatsApp', hosts: ['whatsapp.com', 'wa.me'] },
];
const REVIEW_HOSTS = ['g.page', 'google.com', 'goo.gl'];
const SECTIONS = ['showKural', 'showArt', 'showSocial', 'showReview', 'english'] as const;

/** An https link whose host is one of `hosts` (or a sub-domain of one) — no user:password@, no spaces / quotes / angle brackets. */
export function safeLink(raw: unknown, hosts: string[]): string | null {
  const s = String(raw === undefined || raw === null ? '' : raw).trim();
  if (!s || s.length > 500 || /[\s"'<>\\]/.test(s)) return null;
  let u: URL; try { u = new URL(s); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  const h = u.hostname.toLowerCase();
  return hosts.some((d) => h === d || h.endsWith('.' + d)) ? u.toString() : null;
}

let cache: { at: number; v: Record<string, string> } | null = null;
const CACHE_MS = 60_000;
export function clearCommunityCache(): void { cache = null; }
async function settingsOf(s: CommunityService, now: number): Promise<Record<string, string>> {
  if (cache && now - cache.at < CACHE_MS) return cache.v;
  const v = await s.store.getSettings().catch(() => (cache ? cache.v : {}));
  cache = { at: now, v }; return v;
}
function svc(ctx: AppContext): CommunityService {
  if (!ctx.community) throw new Error('Dhinam Oru Thirukural is not switched on.');
  return ctx.community;
}
const on = (st: Record<string, string>, k: string, dflt = true) => (st[k] === undefined ? dflt : st[k] === 'on');

export function buildCard(st: Record<string, string>, d: Date, canSettings: boolean) {
  const pinned = Number(st.pinnedKural || 0) || 0;
  const k = kuralOfDay(d, { pinned, includeInbam: on(st, 'includeInbam', false) });
  const english = on(st, 'english');
  const art = artOfDay(d);
  const links = SOCIAL.map((x) => ({ id: x.id, label: x.label, url: safeLink(x.id === 'website' ? (st['social.website'] || DEFAULT_WEBSITE) : st['social.' + x.id], x.hosts) }))
    .filter((x): x is { id: string; label: string; url: string } => !!x.url);
  const review = safeLink(st.reviewUrl || DEFAULT_REVIEW_URL, REVIEW_HOSTS);
  const site = safeLink(st['social.website'] || DEFAULT_WEBSITE, SOCIAL[0].hosts) || DEFAULT_WEBSITE;
  const shareText = k.line1 + '\n' + k.line2 + (english ? '\n\n' + k.popeVerse.replace(' / ', '\n') : '') + '\n\n— திருக்குறள் ' + k.n + ' (Thirukkural ' + k.n + '), shared from Avvaiyar Padasalai Tamil Virtual School';
  return {
    enabled: true, canSettings, switchedOff: st.enabled === 'off', date: etDateLabel(d),
    kural: on(st, 'showKural') ? { n: k.n, line1: k.line1, line2: k.line2, transliteration: k.transliteration, popeVerse: english ? k.popeVerse : '', prose: english ? k.prose : '',
      chapter: k.chapter, paal: k.paal, pinned: !!pinned } : null,
    art: on(st, 'showArt') ? { id: art.id, ta: art.ta, en: art.en, caption: english ? art.caption : '', src: '/community/' + art.id + '.svg' } : null,
    social: on(st, 'showSocial') ? links : [],
    review: on(st, 'showReview') && review ? { url: review } : null,
    share: { title: 'Thirukkural ' + k.n + ' — Avvaiyar Padasalai', text: shareText, url: site },
  };
}

export function registerCommunity(reg: Registry): void {
  reg.register('communityCard', async (ctx, [token]) => {
    const sess = await requireSession(ctx, token);
    if (!ctx.community) return { enabled: false };
    const s = ctx.community, d = s.now ? s.now() : new Date();
    const st = await settingsOf(s, d.getTime());
    const canSettings = COMMUNITY_SETTINGS_ROLES.indexOf(sess.role) > -1;
    if (st.enabled === 'off' && !canSettings) return { enabled: false };
    return buildCard(st, d, canSettings);
  });
  reg.register('communitySettingsGet', async (ctx, [token]) => {
    const sess = await requireSession(ctx, token), s = svc(ctx);
    if (COMMUNITY_SETTINGS_ROLES.indexOf(sess.role) < 0) throw new Error('Only APS administrators can change Dhinam Oru Thirukural settings.');
    const st = await s.store.getSettings();
    const out: Record<string, unknown> = { enabled: st.enabled !== 'off', includeInbam: on(st, 'includeInbam', false), pinnedKural: Number(st.pinnedKural || 0) || 0,
      reviewUrl: st.reviewUrl || DEFAULT_REVIEW_URL, social: Object.fromEntries(SOCIAL.map((x) => [x.id, st['social.' + x.id] || (x.id === 'website' ? DEFAULT_WEBSITE : '')])),
      networks: SOCIAL.map((x) => ({ id: x.id, label: x.label, hosts: x.hosts })), kuralCount: KURAL_COUNT, audit: await s.store.recentAudit(20).catch(() => []) };
    for (const k of SECTIONS) out[k] = on(st, k);
    return out;
  });
  reg.register('communitySettingsSave', async (ctx, [token, values]) => {
    const sess = await requireSession(ctx, token), s = svc(ctx);
    if (COMMUNITY_SETTINGS_ROLES.indexOf(sess.role) < 0) throw new Error('Only APS administrators can change Dhinam Oru Thirukural settings.');
    const x: any = values && typeof values === 'object' ? values : {};
    const out: Record<string, string | null> = {};
    if (typeof x.enabled === 'boolean') out.enabled = x.enabled ? 'on' : 'off';
    if (typeof x.includeInbam === 'boolean') out.includeInbam = x.includeInbam ? 'on' : 'off';
    for (const k of SECTIONS) if (typeof x[k] === 'boolean') out[k] = x[k] ? 'on' : 'off';
    if (x.pinnedKural !== undefined) {
      const n = Number(x.pinnedKural);
      if (x.pinnedKural === '' || x.pinnedKural === null || n === 0) out.pinnedKural = null;
      else if (!kural(n)) throw new Error('Pinned kural must be a number from 1 to ' + KURAL_COUNT + ' (or empty for the daily kural).');
      else out.pinnedKural = String(n);
    }
    if (x.reviewUrl !== undefined) {
      if (!String(x.reviewUrl || '').trim()) out.reviewUrl = null;
      else { const u = safeLink(x.reviewUrl, REVIEW_HOSTS); if (!u) throw new Error('The Google review link must be an https:// link on g.page or google.com.'); out.reviewUrl = u; }
    }
    if (x.social && typeof x.social === 'object') for (const net of SOCIAL) {
      if (x.social[net.id] === undefined) continue;
      if (!String(x.social[net.id] || '').trim()) { out['social.' + net.id] = null; continue; }
      const u = safeLink(x.social[net.id], net.hosts);
      if (!u) throw new Error('The ' + net.label + ' link must be an https:// link on ' + net.hosts.join(' or ') + '.');
      out['social.' + net.id] = u;
    }
    await s.store.saveSettings(out, sess.email);
    clearCommunityCache();
    await s.store.addAudit({ at: new Date().toISOString(), user: sess.email, role: sess.role, keys: Object.keys(out).join(',') }).catch(() => undefined);
    return { saved: Object.keys(out) };
  });
}
