import { normalizeOrigin } from '../config.ts';
export type Account = { id: string; generation: number };
export type Transport = (url: string, init: RequestInit) => Promise<Response>;
export type Snapshot = () => Account | null;
const reads = ['me', 'p_config', 'p_feed', 'p_reels', 'p_reel_get', 'p_get', 'p_reel_data_export'] as const;
type ReadAction = typeof reads[number];
const queryKeys: Partial<Record<ReadAction, readonly string[]>> = { p_feed: ['cursor'], p_reels: ['cursor'], p_get: ['pk'], p_reel_get: ['pk'], p_reel_data_export: ['section','cursor'] };
export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status=status; this.name = 'ApiError'; }
}
// Transport must enforce HTTPS, no cross-origin redirect and server-authenticated
// session. Native authenticated reads use createSession and the platform HTTPS bridge.
export function createApiClient(rawOrigin: string, transport: Transport, snapshot: Snapshot) {
  const origin = normalizeOrigin(rawOrigin);
  if (!origin) throw new Error('API origin not configured');
  return {
    async read(action: ReadAction, params: Record<string, string> = {}, signal?: AbortSignal): Promise<Record<string, unknown>> {
      if (!(reads as readonly string[]).includes(action)) throw new Error('Unsupported API action');
      const account = snapshot();
      if (action !== 'me' && (!account || !/^[1-9]\d{0,19}$/.test(account.id))) throw new ApiError(401, 'Sign in required');
      const url = new URL('/api.php', origin); url.searchParams.set('a', action);
      for (const [key,value] of Object.entries(params)) {
        if (!queryKeys[action]?.includes(key) || typeof value !== 'string' || value.length > 2048) throw new Error('Invalid query parameter');
        url.searchParams.set(key,value);
      }
      const headers: Record<string,string> = { Accept: 'application/json', 'Cache-Control': 'no-store' };
      if (account) { headers['X-Mayuric-Account'] = account.id; if (action.startsWith('p_')) headers['X-Posts-Account'] = account.id; }
      const controller = new AbortController(); const abort = () => controller.abort();
      if (signal?.aborted) abort(); else signal?.addEventListener('abort',abort,{once:true});
      const timer = setTimeout(abort,15000);
      const fresh = () => { const now=snapshot(); return account?.id===now?.id && account?.generation===now?.generation; };
      try {
        if (controller.signal.aborted) throw new ApiError(0,'Request cancelled');
        const response = await transport(url.href,{method:'GET',headers,signal:controller.signal,redirect:'error',cache:'no-store'});
        if (!fresh() || controller.signal.aborted) throw new ApiError(409,'Request no longer current');
        if (response.redirected || (response.url && new URL(response.url).origin !== origin)) throw new ApiError(0,'Unexpected redirect');
        if (!response.ok) throw new ApiError(response.status,response.status===401?'Sign in required':response.status===409?'Account changed. Refresh.':'Request failed');
        if (!response.headers.get('content-type')?.includes('application/json')) throw new ApiError(0,'Invalid response');
        const body: unknown = await response.json();
        if (!fresh() || controller.signal.aborted) throw new ApiError(409,'Request no longer current');
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(0,'Invalid response');
        return body as Record<string,unknown>;
      } finally { clearTimeout(timer); signal?.removeEventListener('abort',abort); }
    }
  };
}
