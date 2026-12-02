/** v0.29.0 test helper: REST requests of the native jobs answered by the Apps Script mock services. */
import type { ApiRequest, ApiAnswer } from '../src/gas/jobsRuntime';
const J = (x: unknown) => JSON.parse(JSON.stringify(x));

/** REST request → the mock Apps Script advanced service (the reverse of src/gas/jobsRuntime.ts). */
export function restFromMock(G: any) {
  const calls: ApiRequest[] = [];
  const fetchApi = async (r: ApiRequest): Promise<ApiAnswer> => {
    calls.push(r);
    const u = new URL(r.url); const q: Record<string, any> = {};
    u.searchParams.forEach((v, k) => { if (k === 'courseStates') (q[k] = q[k] || []).push(v); else q[k] = /^\d+$/.test(v) && k === 'pageSize' ? Number(v) : v; });
    try {
      if (u.host === 'classroom.googleapis.com') {
        const parts = u.pathname.replace(/^\/v1\//, '').split('/').map(decodeURIComponent);
        const names: Record<string, string> = { courses: 'Courses', students: 'Students', teachers: 'Teachers', courseWork: 'CourseWork', studentSubmissions: 'StudentSubmissions', courseWorkMaterials: 'CourseWorkMaterials', announcements: 'Announcements', topics: 'Topics', userProfiles: 'UserProfiles', invitations: 'Invitations' };
        let node: any = G.Classroom; const ids: string[] = [];
        for (let i = 0; i < parts.length; i += 2) { node = node[names[parts[i]]]; if (parts[i + 1] !== undefined) ids.push(parts[i + 1]); }
        const isGet = parts.length % 2 === 0;
        const body = isGet ? node.get(...ids) : node.list(...ids, q);
        return { ok: true, status: 200, body: J(body) };
      }
      const m = /^\/admin\/reports\/v1\/activity\/users\/([^/]+)\/applications\/([^/]+)$/.exec(u.pathname);
      if (m) return { ok: true, status: 200, body: J(G.AdminReports.Activities.list(decodeURIComponent(m[1]), decodeURIComponent(m[2]), q)) };
      const d = /^\/admin\/directory\/v1\/users\/([^/]+)$/.exec(u.pathname);
      if (d) return { ok: true, status: 200, body: J(G.AdminDirectory.Users.get(decodeURIComponent(d[1]), q)) };
      return { ok: false, status: 404, body: null, error: 'not mocked: ' + r.url };
    } catch (e) { return { ok: false, status: 400, body: null, error: String((e as Error).message) }; }
  };
  return { fetchApi, calls };
}
