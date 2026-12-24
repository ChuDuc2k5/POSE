import { type User } from '@supabase/supabase-js';
import { validOrigin, WebRequest, WebResponse } from '../../common/http.js';
import { accountEvents } from '../../common/account-events.js';
import { authClient, authenticatedSession, clearSession, consumeAttempt } from '../auth/session.js';
import { storageClient, systemClient } from '../supabase/supabase.service.js';

const json = (body: object, status = 200) =>
  WebResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const unavailable = 'Chưa thể xoá tài khoản. Vui lòng thử lại sau.';

/** Accounts made with Google or Facebook only have no password to ask for. */
function hasPassword(user: User) {
  const providers: unknown = user.app_metadata?.providers ?? [user.app_metadata?.provider];
  return !Array.isArray(providers) || !providers.some(Boolean) || providers.includes('email');
}

async function customerSession() {
  const session = await authenticatedSession();
  if (!session) return { error: json({ message: 'Vui lòng đăng nhập.' }, 401) } as const;
  if (session.role !== 'User')
    return { error: json({ message: 'Tài khoản nhân viên do quản trị viên quản lý.' }, 403) } as const;
  return session;
}

export async function GET() {
  try {
    const session = await customerSession();
    if ('error' in session) return session.error;
    return json({ requiresPassword: hasPassword(session.user) });
  } catch {
    return json({ message: 'Chưa thể tải thông tin tài khoản.' }, 503);
  }
}

async function readInput(request: WebRequest) {
  const raw = await request.text();
  if (raw.length > 4096) return null;
  try {
    const input = JSON.parse(raw) as Record<string, unknown>;
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    if (Object.keys(input).some((key) => !['confirm', 'password'].includes(key))) return null;
    if (input.confirm !== true || (input.password !== undefined && typeof input.password !== 'string')) return null;
    return { password: (input.password as string | undefined) || '' };
  } catch {
    return null;
  }
}

/** Returns 'ok', 'wrong' or 'unavailable' without leaving a second session behind. */
async function checkPassword(user: User, password: string) {
  const client = authClient();
  const { data, error } = await client.auth.signInWithPassword({ email: user.email!, password });
  if (error && (!error.status || error.status === 429 || error.status >= 500)) return 'unavailable';
  if (error || !data.session || data.user?.id !== user.id) return 'wrong';
  try {
    await client.auth.admin.signOut(data.session.access_token, 'local');
  } catch {
    // Deleting the account ends every session anyway.
  }
  return 'ok';
}

/** Files left behind are unreachable; they must not stop the deletion. */
async function removeFiles(files: Record<string, unknown>) {
  const buckets = { avatars: 'account-avatars', images: 'conversation-images', recordings: 'call-recordings' };
  for (const [key, bucket] of Object.entries(buckets)) {
    const paths = Array.isArray(files[key]) ? (files[key] as unknown[]).filter((p) => typeof p === 'string') : [];
    for (let start = 0; start < paths.length; start += 100) {
      try {
        const { error } = await storageClient()
          .storage.from(bucket)
          .remove(paths.slice(start, start + 100) as string[]);
        if (error) throw error;
      } catch {
        console.warn(`Account deletion left files in ${bucket}`);
      }
    }
  }
}

export async function POST(request: WebRequest) {
  if (!validOrigin(request)) return json({ message: 'Yêu cầu không hợp lệ.' }, 403);
  try {
    const session = await customerSession();
    if ('error' in session) return session.error;
    const input = await readInput(request);
    if (!input) return json({ message: 'Dữ liệu không hợp lệ.' }, 400);
    if (hasPassword(session.user)) {
      if (!input.password) return json({ code: 'PASSWORD_REQUIRED', message: 'Vui lòng nhập mật khẩu.' }, 400);
      if (!consumeAttempt('delete-account', session.user.id, 5))
        return json({ message: 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau 15 phút.' }, 429);
      const checked = await checkPassword(session.user, input.password);
      if (checked === 'unavailable') return json({ message: unavailable }, 503);
      if (checked === 'wrong') return json({ code: 'PASSWORD_WRONG', message: 'Mật khẩu không đúng.' }, 400);
    }
    const system = systemClient();
    const erased = await system.rpc('pose_system_erase_customer_account', { p_user: session.user.id });
    if (erased.error) return json({ message: unavailable }, 503);
    await removeFiles((erased.data || {}) as Record<string, unknown>);
    accountEvents.emit('revoked', session.user.id);
    // Soft delete keeps the id that appointments and leads point at, and frees
    // the email so the person can sign up again.
    const removed = await system.auth.admin.deleteUser(session.user.id, true);
    if (removed.error) return json({ message: unavailable }, 503);
    await clearSession();
    return json({ message: 'Đã xoá tài khoản.' });
  } catch {
    return json({ message: unavailable }, 503);
  }
}
