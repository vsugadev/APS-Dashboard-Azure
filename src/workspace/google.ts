/**
 * v0.58.0 — Google Workspace Directory API for User Management, through the Azure service account (domain-wide delegation, the
 * GOOGLE_IMPERSONATE_USER account). Two scopes, each asked for only when needed:
 *   list             admin.directory.user.readonly   (already approved for the Dashboard)
 *   suspend/restore  admin.directory.user            (NEW — add it to the service account's domain-wide delegation once)
 * No delete, no password, no rename: Delete stays in the Google Admin console.
 */
import { GOOGLE_SCOPES, googleFetchJson, type AccessTokenProvider } from '../google/serviceAccount';
import type { WsUser } from './store';

export const DIRECTORY_WRITE_SCOPE = 'https://www.googleapis.com/auth/admin.directory.user';
const BASE = 'https://admin.googleapis.com/admin/directory/v1/users';
const FIELDS = 'nextPageToken,users(primaryEmail,name/fullName,suspended,suspensionReason,archived,isAdmin,creationTime,lastLoginTime,orgUnitPath,recoveryEmail)';

export interface WorkspaceDirectory {
  list(): Promise<WsUser[]>;
  setSuspended(email: string, suspended: boolean): Promise<void>;
}

/** Google gives 1970-01-01T00:00:00.000Z for "never signed in". */
export function normalizeUser(u: any): WsUser {
  const email = String(u.primaryEmail || '').toLowerCase();
  const ll = String(u.lastLoginTime || '');
  return {
    email, name: String((u.name && u.name.fullName) || email), domain: email.split('@')[1] || '',
    suspended: u.suspended === true, suspensionReason: String(u.suspensionReason || ''), archived: u.archived === true, isAdmin: u.isAdmin === true,
    created: String(u.creationTime || ''), lastLogin: !ll || /^1970-/.test(ll) ? '' : ll, orgUnit: String(u.orgUnitPath || '/'),
    recoveryEmail: String(u.recoveryEmail || '').toLowerCase(),
  };
}

/** A clear message for an administrator — never Google's free text. */
export function friendlyGoogleError(e: unknown, write: boolean): string {
  const m = String((e as Error)?.message || e);
  if (/unauthorized_client|invalid_scope|access_denied/i.test(m) || (write && /GOOGLE_API_403/.test(m)))
    return write ? 'Suspend / Restore is not set up yet: add the scope ' + DIRECTORY_WRITE_SCOPE + ' to the APS service account (Google Admin console → Security → API controls → Domain-wide delegation), and make sure the impersonated account can manage users.'
      : 'Reading Google Workspace users is not allowed for the APS service account (scope ' + GOOGLE_SCOPES.directory + ').';
  if (/GOOGLE_NOT_CONFIGURED/.test(m)) return 'The Google service account is not set up on Azure.';
  if (/GOOGLE_API_404/.test(m)) return 'That Google account was not found.';
  if (/GOOGLE_API_(429|5\d\d)/.test(m)) return 'Google is busy right now. Please try again in a few minutes.';
  return 'Google Workspace request failed (' + (m.match(/GOOGLE_API_\d+[A-Z_ ]*/) || ['error'])[0].trim() + ').';
}

export function googleDirectory(tokens: AccessTokenProvider, maxPages = 60): WorkspaceDirectory {
  return {
    async list() {
      const token = await tokens([GOOGLE_SCOPES.directory]);
      const out: WsUser[] = []; let page = '';
      for (let i = 0; i < maxPages; i++) {
        const url = BASE + '?customer=my_customer&maxResults=500&projection=basic&orderBy=email&fields=' + encodeURIComponent(FIELDS) + (page ? '&pageToken=' + encodeURIComponent(page) : '');
        const r = await googleFetchJson<{ users?: any[]; nextPageToken?: string }>(url, token);
        for (const u of r.users || []) out.push(normalizeUser(u));
        if (!r.nextPageToken) break; page = r.nextPageToken;
      }
      return out;
    },
    async setSuspended(email: string, suspended: boolean) {
      const token = await tokens([DIRECTORY_WRITE_SCOPE]);
      await googleFetchJson(BASE + '/' + encodeURIComponent(email) + '?fields=primaryEmail,suspended', token,
        { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ suspended }) }, 2);
    },
  };
}
