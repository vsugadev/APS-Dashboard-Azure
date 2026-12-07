// v0.51.0 — static Avvaiyarpadasalai-branded pages for Azure App Service "Error pages" (errors Azure shows before the app runs:
// 403 / 502 / 503). Run after a build: node tools/gen-error-pages.js → infra/error-pages/<code>.html. Self-contained (inline CSS); the
// logo is the official file on the APS website; "Back to Dashboard" goes to the production address.
const fs = require('fs'), path = require('path');
const { renderErrorPage } = require('../dist/src/web/errorPage');
const out = path.join(__dirname, '..', 'infra', 'error-pages'); fs.mkdirSync(out, { recursive: true });
const home = process.env.APS_HOME_URL || 'https://aps-dashboard-ap.azurewebsites.net/';
for (const code of ['403', '502', '503']) {
  // Azure serves the same file every time, so the reference is fixed per page ("AZURE-<code>"); the time is when it was generated
  const html = renderErrorPage(code, { ref: 'APS-ERR-AZURE-' + code, logoUrl: 'https://www.avvaiyarpadasalai.org/media/aps-logo.jpg', homeUrl: home, standalone: true })
    .replace(/<div class="ref">Reference ID: <code>([^<]*)<\/code><br>[^<]*<\/div>/, '<div class="ref">Reference: <code>$1</code><br>Shown by Microsoft Azure before the APS Dashboard could answer.</div>');
  fs.writeFileSync(path.join(out, code + '.html'), html);
  console.log('infra/error-pages/' + code + '.html', html.length, 'bytes');
}
