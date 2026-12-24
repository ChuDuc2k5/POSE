import { bearerToken, cookies, currentClientIp, visitorIp } from '../../common/http.js';
import { createHash } from 'node:crypto';
import { type Role } from '../../common/roles.js';

export const ACCESS_COOKIE = 'pose-access';
export const REFRESH_COOKIE = 'pose-refresh';

export { authClient } from '../supabase/supabase.service.js';
import { authClient } from '../supabase/supabase.service.js';

export async function saveSession(session: { access_token: string; refresh_token: string; expires_in: number }) {
  const jar = await cookies();
  const options = {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax' as const,
    path: '/',
  };
  jar.set(ACCESS_COOKIE, session.access_token, { ...options, maxAge: session.expires_in });
  jar.set(REFRESH_COOKIE, session.refresh_token, { ...options, maxAge: 60 * 60 * 24 * 7 });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
}

async function accessContext(access: string, userId: string) {
  const { data, error } = await authClient(access).rpc('pose_access_context');
  if (error) throw new Error('AUTHORIZATION_UNAVAILABLE');
  if (!data || data.user_id !== userId || !data.active || !data.session_valid) return null;
  if (!['User', 'Sales', 'Admin'].includes(data.role)) return null;
  return data.role as Role;
}

export async function verifyAccessSession(access: string) {
  const { data, error } = await authClient().auth.getUser(access);
  if (error && (!error.status || error.status === 429 || error.status >= 500)) throw new Error('AUTH_UNAVAILABLE');
  if (error || !data.user?.email_confirmed_at) return null;
  const role = await accessContext(access, data.user.id);
  return role ? { user: data.user, access, role } : null;
}

export async function authenticatedSession({ writable = true }: { writable?: boolean } = {}) {
  const jar = await cookies();
  const client = authClient();
  const access = jar.get(ACCESS_COOKIE)?.value || bearerToken();
  if (access) {
    const { data, error } = await client.auth.getUser(access);
    if (error && (!error.status || error.status === 429 || error.status >= 500)) throw new Error('AUTH_UNAVAILABLE');
    if (!error && data.user?.email_confirmed_at) {
      const role = await accessContext(access, data.user.id);
      if (role) return { user: data.user, access, role };
      if (writable) await clearSession();
      return null;
    }
  }
  // Server Components cannot write cookies. Refresh through a Route Handler.
  if (!writable) return null;
  const refresh = jar.get(REFRESH_COOKIE)?.value;
  if (refresh) {
    const { data, error } = await client.auth.refreshSession({ refresh_token: refresh });
    if (!error && data.session && data.user?.email_confirmed_at) {
      const role = await accessContext(data.session.access_token, data.user.id);
      if (!role) {
        await clearSession();
        return null;
      }
      await saveSession(data.session);
      return { user: data.user, access: data.session.access_token, role };
    }
    if (error && (!error.status || error.status === 429 || error.status >= 500)) throw new Error('AUTH_UNAVAILABLE');
  }
  await clearSession();
  return null;
}

// Single-process local limit. Provider-side limits remain required in production.
// Each scope has its own list, and a full list drops its oldest entry: filling one
// with made-up emails must not lock everyone else out.
const attempts = new Map<string, Map<string, { count: number; expires: number }>>();
const maxAttemptEntries = 10000;
const attemptKey = (value: string) => createHash('sha256').update(value).digest('hex');
export function consumeAttempt(scope: string, subject: string, limit: number, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const entries = attempts.get(scope) ?? new Map<string, { count: number; expires: number }>();
  attempts.set(scope, entries);
  const key = attemptKey(subject);
  let entry = entries.get(key);
  if (!entry || entry.expires <= now) {
    entries.delete(key);
    if (entries.size >= maxAttemptEntries)
      for (const [old, value] of entries) if (value.expires <= now) entries.delete(old);
    if (entries.size >= maxAttemptEntries) entries.delete(entries.keys().next().value!);
    entry = { count: 0, expires: now + windowMs };
    entries.set(key, entry);
  }
  if (entry.count >= limit) return false;
  entry.count++;
  return true;
}

// One visitor gets `limit` tries; everyone behind the same connection shares a much
// larger number, so a made-up address does not give endless tries.
export function consumeVisitorAttempt(scope: string, limit: number) {
  return (
    consumeAttempt(scope, visitorIp(), limit) && consumeAttempt(`${scope}-connection`, currentClientIp(), limit * 20)
  );
}

// Five tries for one visitor on one email. A stranger failing on purpose then blocks
// themselves, not the owner, until the much higher limit of the email is reached.
const signInKey = (email: string, visitor: string) => `${email} ${visitor}`;
export function consumeSignIn(email: string) {
  return consumeAttempt('signin', signInKey(email, visitorIp()), 5) && consumeAttempt('signin-email', email, 30);
}

export function resetAttempts(email: string, visitor = visitorIp()) {
  attempts.get('signin')?.delete(attemptKey(signInKey(email, visitor)));
  attempts.get('signin-email')?.delete(attemptKey(email));
}

/** The provider's id of the session a verified access token belongs to. */
export function sessionIdOf(access: string | undefined) {
  try {
    const claims = JSON.parse(Buffer.from(access!.split('.')[1], 'base64url').toString()) as { session_id?: unknown };
    return typeof claims.session_id === 'string' ? claims.session_id : undefined;
  } catch {
    return undefined;
  }
}
