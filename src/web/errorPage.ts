/**
 * v0.51.0 — Avvaiyarpadasalai branded error pages (ErrorPageComponent / NotFoundPageComponent on the server).
 *
 * One renderer for every error the Azure app can answer itself (400 401 403 404 408 429 500 502 503 504, network, unexpected),
 * used by the GlobalErrorHandler in server.ts, by /error/<code> (a preview, and the page Azure's own error pages point to), and by
 * tools/gen-error-pages.js for the static pages uploaded to Azure App Service "Error pages" (errors Azure shows before the app runs).
 *
 * Logo: the OFFICIAL Avvaiyarpadasalai logo that the dashboard already uses (https://www.avvaiyarpadasalai.org/media/aps-logo.jpg),
 * served by the app at /brand/aps-logo (src/web/brand.ts) — never redrawn or replaced. If it cannot be loaded the page shows the
 * organisation's name in text instead.
 * Security: no stack traces, exception text, tokens or settings are ever put on the page — only the code, a fixed friendly message,
 * the reference ID and the time.
 */
import crypto from 'node:crypto';

export type ErrorKind = '400' | '401' | '403' | '404' | '408' | '429' | '500' | '502' | '503' | '504' | 'network' | 'unexpected';
export interface ErrorInfo { status: number; icon: string; title: string; ta: string; text: string; retry: boolean; signIn: boolean }

export const ERRORS: Record<ErrorKind, ErrorInfo> = {
  '400': { status: 400, icon: '⚠️', title: 'Bad request', ta: 'தவறான கோரிக்கை', text: 'The request could not be understood. Please go back to the dashboard and try again.', retry: true, signIn: false },
  '401': { status: 401, icon: '🔐', title: 'Please sign in', ta: 'உள்நுழைவு தேவை', text: 'Your sign-in has expired or you are not signed in. Sign in with your APS Google account to continue.', retry: false, signIn: true },
  '403': { status: 403, icon: '⛔', title: 'Access denied', ta: 'அனுமதி இல்லை', text: 'Your account does not have access to this page. If you think this is wrong, contact the APS admin team with the reference ID below.', retry: false, signIn: true },
  '404': { status: 404, icon: '🔎', title: 'Page not found', ta: 'பக்கம் கிடைக்கவில்லை', text: 'The page you are looking for does not exist or has moved. Use the button below to go back to the APS Dashboard.', retry: false, signIn: false },
  '408': { status: 408, icon: '⏳', title: 'Request timed out', ta: 'நேரம் கடந்துவிட்டது', text: 'The request took too long. Please check your connection and try again.', retry: true, signIn: false },
  '429': { status: 429, icon: '🚦', title: 'Too many requests', ta: 'அதிகமான கோரிக்கைகள்', text: 'Too many requests were sent in a short time. Please wait a minute, then try again.', retry: true, signIn: false },
  '500': { status: 500, icon: '🛠️', title: 'Something went wrong', ta: 'ஏதோ தவறு நடந்துவிட்டது', text: 'The APS Dashboard ran into a problem. Your data is safe. Please try again; if it keeps happening, send the reference ID to the APS admin team.', retry: true, signIn: false },
  '502': { status: 502, icon: '🔌', title: 'Bad gateway', ta: 'சேவை இணைப்பில் சிக்கல்', text: 'The dashboard could not reach one of its services. This is usually brief — please try again in a moment.', retry: true, signIn: false },
  '503': { status: 503, icon: '🔧', title: 'Service unavailable', ta: 'சேவை தற்காலிகமாக கிடைக்கவில்லை', text: 'The APS Dashboard is starting up or being updated. Please try again in a minute.', retry: true, signIn: false },
  '504': { status: 504, icon: '⌛', title: 'Gateway timeout', ta: 'சேவை பதில் தாமதம்', text: 'A service took too long to answer. Please try again in a moment.', retry: true, signIn: false },
  network: { status: 0, icon: '📡', title: 'No connection', ta: 'இணைய இணைப்பு இல்லை', text: 'Your device could not reach the APS Dashboard. Check your internet connection, then try again.', retry: true, signIn: false },
  unexpected: { status: 500, icon: '❗', title: 'Unexpected error', ta: 'எதிர்பாராத பிழை', text: 'Something unexpected happened in the dashboard. Please reload the page; if it keeps happening, send the reference ID to the APS admin team.', retry: true, signIn: false },
};

/** APS-ERR-YYYYMMDD-XXXXXXXX (random, unguessable, safe to show and to search for in the Azure log). */
export function errorRef(d: Date = new Date()): string {
  return 'APS-ERR-' + d.toISOString().slice(0, 10).replace(/-/g, '') + '-' + crypto.randomBytes(5).toString('hex').toUpperCase().slice(0, 8);
}
export function kindForStatus(status: number): ErrorKind {
  const k = String(status) as ErrorKind;
  if (ERRORS[k] && k !== 'network' && k !== 'unexpected') return k;
  return status >= 500 ? '500' : status >= 400 ? '400' : 'unexpected';
}
/** Remove anything that could be secret before a message is logged: tokens, long hex / base64, key=value secrets, e-mail local parts. */
export function sanitizeForLog(s: unknown): string {
  return String(s === undefined || s === null ? '' : s)
    .replace(/(authorization|token|secret|password|key|sig|code)=([^&\s]+)/gi, '$1=[hidden]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [hidden]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[hidden]')
    .replace(/([A-Za-z0-9._%+-]{2})[A-Za-z0-9._%+-]*@/g, '$1•••@')
    .replace(/[\r\n\t]+/g, ' ').slice(0, 300);
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);

export interface ErrorPageOptions {
  ref?: string; at?: Date; logoUrl?: string; homeUrl?: string; supportEmail?: string; supportUrl?: string;
  /** static pages for Azure "Error pages": absolute links, no app-relative assets */
  standalone?: boolean;
}
export function renderErrorPage(kind: ErrorKind, o: ErrorPageOptions = {}): string {
  const e = ERRORS[kind] || ERRORS.unexpected;
  const ref = o.ref || errorRef(o.at);
  const at = o.at || new Date();
  const when = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short' }).format(at) + ' ET';
  const home = o.homeUrl || '/';
  const logo = o.logoUrl || '/brand/aps-logo';
  const code = e.status ? String(e.status) : kind === 'network' ? 'Offline' : 'Error';
  const support = [o.supportEmail && /^[^\s@<>"]+@[^\s@<>"]+$/.test(o.supportEmail) ? '<a href="mailto:' + esc(o.supportEmail) + '?subject=' + encodeURIComponent('APS Dashboard ' + code + ' ' + ref) + '">' + esc(o.supportEmail) + '</a>' : '',
    o.supportUrl && /^https:\/\/[^\s"<>]+$/.test(o.supportUrl) ? '<a href="' + esc(o.supportUrl) + '" target="_blank" rel="noopener noreferrer">APS support</a>' : ''].filter(Boolean).join(' · ');
  const buttons = [
    e.retry ? '<button type="button" class="btn primary" onclick="location.reload()">Try again</button>' : '',
    '<a class="btn' + (e.retry ? '' : ' primary') + '" href="' + esc(home) + '">Back to Dashboard</a>',
    e.signIn ? '<a class="btn" href="' + esc(home) + '">Sign in</a>' : '',
  ].join('');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(code)} · ${esc(e.title)} — APS Dashboard</title>
<style>
:root{--p:#400000;--g:#c8962e;--bg:#f5f3ee;--card:#fff;--ink:#202124;--mut:#5f6368}
*{box-sizing:border-box}html,body{margin:0}
body{background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans Tamil","Latha","Nirmala UI",sans-serif;min-height:100vh;display:flex;flex-direction:column}
header{background:#fff;border-bottom:4px solid var(--p);padding:12px 20px;display:flex;align-items:center;gap:14px}
header img{height:52px;width:auto;max-width:180px;object-fit:contain;display:block}
.brand b{display:block;color:var(--p);font-size:18px}.brand span{font-size:13px;color:var(--mut)}
.wordmark{display:none;font-weight:800;color:var(--p);font-size:18px}
main{flex:1;display:flex;align-items:center;justify-content:center;padding:24px 16px}
.card{background:var(--card);border-radius:16px;max-width:560px;width:100%;padding:28px 26px;box-shadow:0 6px 24px rgba(64,0,0,.08);border-top:6px solid var(--p);text-align:center}
.icon{font-size:52px;line-height:1}.code{font-size:15px;font-weight:700;letter-spacing:.08em;color:var(--g);margin:10px 0 2px}
h1{margin:4px 0 2px;color:var(--p);font-size:26px}.ta{font-size:18px;color:#8a3b12;margin:0 0 12px;font-weight:600}
p.text{font-size:15px;line-height:1.6;color:#3c4043;margin:0 0 16px}
.ref{display:inline-block;background:#fbf3e4;border:1px dashed var(--g);border-radius:10px;padding:8px 12px;font-size:13px;color:#5c3d14;margin-bottom:18px;word-break:break-all}
.ref code{font-weight:700;font-size:14px}
.actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}
.btn{display:inline-block;border:1px solid #d9c3a0;background:#fff;color:var(--p);border-radius:999px;padding:10px 18px;font-size:15px;font-weight:600;text-decoration:none;cursor:pointer;font-family:inherit}
.btn.primary{background:var(--p);border-color:var(--p);color:#fff}.btn:focus-visible{outline:3px solid var(--g);outline-offset:2px}
.support{margin-top:16px;font-size:13px;color:var(--mut)}.support a{color:var(--p)}
footer{display:flex;align-items:center;justify-content:center;gap:8px;padding:14px;font-size:12px;color:var(--mut)}
footer img{height:22px;width:auto;object-fit:contain}
@media (max-width:480px){header{padding:10px 12px}header img{height:40px}.card{padding:22px 16px}h1{font-size:22px}.btn{flex:1 1 100%}}
</style></head>
<body>
<header><img src="${esc(logo)}" alt="Avvaiyarpadasalai logo" onerror="this.style.display='none';document.querySelector('.wordmark').style.display='block'"><span class="wordmark">Avvaiyar Padasalai</span>
<div class="brand"><b>APS Dashboard</b><span>Avvaiyar Padasalai Tamil Virtual School</span></div></header>
<main><section class="card" role="alert" aria-labelledby="t">
<div class="icon" aria-hidden="true">${e.icon}</div>
<div class="code">${esc(code)}</div>
<h1 id="t">${esc(e.title)}</h1>
<p class="ta" lang="ta">${esc(e.ta)}</p>
<p class="text">${esc(e.text)}</p>
<div class="ref">Reference ID: <code>${esc(ref)}</code><br>${esc(when)}</div>
<div class="actions">${buttons}</div>
${support ? '<div class="support">Need help? ' + support + ' — please include the reference ID.</div>' : ''}
</section></main>
<footer><img src="${esc(logo)}" alt="" aria-hidden="true" onerror="this.remove()">© Avvaiyar Padasalai · APS Dashboard on Microsoft Azure</footer>
</body></html>`;
}
