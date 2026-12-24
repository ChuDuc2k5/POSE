import { createClient, type User } from '@supabase/supabase-js';
import { bearerToken, isMobileClient, validOrigin, WebRequest, WebResponse } from '../../common/http.js';
import { normalizeEmail, validateCredentials } from '../../common/auth-validation.js';
import { accountEvents } from '../../common/account-events.js';
import { authClient, consumeSignIn, consumeVisitorAttempt, resetAttempts, sessionIdOf } from './session.js';
import { ensureGoogleProfile } from './google-profile.js';

type Context = { params: Promise<{ action: string }> };
const invalidRequest = 'Yêu cầu không hợp lệ.';
const disabledAccount = 'Tài khoản đã bị vô hiệu hóa hoặc phiên không còn hợp lệ.';
const adminAccount = 'Tài khoản quản trị chỉ sử dụng trên web.';
const facebookTerms = 'Vui lòng đồng ý điều khoản trước khi tiếp tục với Facebook.';
const facebookRateLimit = 'Bạn đã thử đăng nhập Facebook quá nhiều lần. Vui lòng thử lại sau 15 phút.';
const facebookUnavailable = 'Đăng nhập Facebook tạm thời chưa khả dụng. Bạn có thể dùng email và mật khẩu.';
const facebookFailed = 'Không thể đăng nhập bằng Facebook. Vui lòng thử lại.';
const facebookEmailRequired =
  'TERAVA cần email để tạo tài khoản. Hãy cho phép chia sẻ email từ Facebook hoặc đăng ký bằng email.';
const json = (body: object, status = 200) =>
  WebResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

function sessionBody(
  session: { access_token: string; refresh_token: string; expires_in: number },
  user: User,
  role: 'User' | 'Sales',
) {
  const metadata = user.user_metadata || {};
  const name = [metadata.display_name, metadata.full_name, metadata.name].find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  );
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresIn: session.expires_in,
    role,
    user: { id: user.id, email: user.email, name: name?.trim() || '' },
  };
}

async function revoke(access: string) {
  try {
    const { error } = await authClient().auth.admin.signOut(access, 'local');
    return Boolean(error && (!error.status || error.status >= 500));
  } catch {
    return true;
  }
}

async function roleFor(access: string, userId: string) {
  const { data, error } = await authClient(access).rpc('pose_access_context');
  if (error) throw new Error('AUTHORIZATION_UNAVAILABLE');
  if (!data || data.user_id !== userId || !data.active || !data.session_valid) return null;
  return data.role;
}

async function acceptedSession(
  session: { access_token: string; refresh_token: string; expires_in: number },
  user: User,
) {
  if (!user.email_confirmed_at)
    return {
      error: json({ message: 'Không thể đăng nhập. Kiểm tra thông tin đăng nhập và xác minh email của bạn.' }, 401),
    };
  const role = await roleFor(session.access_token, user.id);
  if (role === 'Admin') {
    await revoke(session.access_token);
    return { error: json({ message: adminAccount }, 403) };
  }
  if (role !== 'User' && role !== 'Sales') {
    await revoke(session.access_token);
    return { error: json({ message: disabledAccount }, 403) };
  }
  return { body: sessionBody(session, user, role) };
}

async function readJson(request: WebRequest, keys: readonly string[], limit: number) {
  if (Number(request.headers.get('content-length') || 0) > limit) return null;
  const raw = await request.text();
  if (raw.length > limit) return null;
  try {
    const input = JSON.parse(raw) as Record<string, unknown>;
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    if (Object.keys(input).some((key) => !keys.includes(key))) return null;
    return input;
  } catch {
    return null;
  }
}

async function providerEnabled(provider: string) {
  const response = await fetch(`${process.env.SUPABASE_URL}/auth/v1/settings`, {
    headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY || '' },
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });
  const settings = (await response.json()) as { external?: Record<string, boolean> };
  return response.ok && settings.external?.[provider] === true;
}

function mobilePkceClient(verifier: string) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error('AUTH_NOT_CONFIGURED');
  const storage = new Map<string, string>();
  const storageKey = 'pose-mobile-facebook';
  storage.set(`${storageKey}-code-verifier`, JSON.stringify(verifier));
  return createClient(url, key, {
    auth: {
      flowType: 'pkce',
      storageKey,
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storage: {
        getItem: (name: string) => storage.get(name) ?? null,
        setItem: (name: string, value: string) => {
          storage.set(name, value);
        },
        removeItem: (name: string) => {
          storage.delete(name);
        },
      },
    },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10000) }) },
  });
}

export async function POST(request: WebRequest, context: Context) {
  if (!isMobileClient(request) || !validOrigin(request)) return json({ message: invalidRequest }, 403);
  const { action } = await context.params;
  if (!['signin', 'google', 'facebook-start', 'facebook', 'refresh', 'signout'].includes(action))
    return json({ message: 'Không tìm thấy chức năng.' }, 404);
  try {
    if (action === 'signout') {
      const access = bearerToken();
      if (!access) return json({ message: 'Vui lòng đăng nhập.' }, 401);
      if (await revoke(access))
        return json(
          {
            message:
              'Đã xóa phiên trên trình duyệt, nhưng dịch vụ chưa xác nhận thu hồi phiên. Vui lòng thử lại khi dịch vụ hoạt động.',
          },
          503,
        );
      accountEvents.emit('signed-out', sessionIdOf(access));
      return json({ message: 'Đã đăng xuất.' });
    }
    const input =
      action === 'signin'
        ? await readJson(request, ['email', 'password'], 16384)
        : action === 'google'
          ? await readJson(request, ['idToken', 'nonce', 'acceptTerms'], 16384)
          : action === 'facebook-start'
            ? await readJson(request, ['codeChallenge', 'acceptTerms'], 16384)
            : action === 'facebook'
              ? await readJson(request, ['code', 'codeVerifier'], 16384)
              : await readJson(request, ['refreshToken'], 16384);
    if (!input) return json({ message: 'Dữ liệu không hợp lệ.' }, 400);
    const client = authClient();
    if (action === 'signin') {
      const message = validateCredentials(input);
      const email = normalizeEmail(input.email);
      if (message) return json({ message }, 400);
      if (!consumeSignIn(email))
        return json({ message: 'Bạn đã thử quá nhiều lần. Vui lòng thử lại sau 15 phút.' }, 429);
      const { data, error } = await client.auth.signInWithPassword({ email, password: input.password as string });
      if (error || !data.session || !data.user)
        return json({ message: 'Không thể đăng nhập. Kiểm tra thông tin đăng nhập và xác minh email của bạn.' }, 401);
      const result = await acceptedSession(data.session, data.user);
      if ('error' in result) return result.error;
      resetAttempts(email);
      return json(result.body);
    }
    if (action === 'google') {
      if (
        input.acceptTerms !== true ||
        typeof input.idToken !== 'string' ||
        !input.idToken ||
        input.idToken.length > 8192 ||
        (input.nonce !== undefined && (typeof input.nonce !== 'string' || input.nonce.length > 256))
      )
        return json({ message: 'Vui lòng đồng ý điều khoản trước khi tiếp tục với Google.' }, 400);
      if (!consumeVisitorAttempt('google-start', 30))
        return json({ message: 'Bạn đã thử đăng nhập Google quá nhiều lần. Vui lòng thử lại sau 15 phút.' }, 429);
      if (!(await providerEnabled('google')))
        return json({ message: 'Đăng nhập Google tạm thời chưa khả dụng. Bạn có thể dùng email và mật khẩu.' }, 503);
      const { data, error } = await client.auth.signInWithIdToken({
        provider: 'google',
        token: input.idToken,
        ...(input.nonce === undefined ? {} : { nonce: input.nonce as string }),
      });
      if (error || !data.session || !data.user)
        return json({ message: 'Không thể đăng nhập bằng Google. Vui lòng thử lại.' }, 401);
      await ensureGoogleProfile(data.session.access_token, data.user);
      const result = await acceptedSession(data.session, data.user);
      if ('error' in result) return result.error;
      return json(result.body);
    }
    if (action === 'facebook-start') {
      if (input.acceptTerms !== true) return json({ message: facebookTerms }, 400);
      if (typeof input.codeChallenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.codeChallenge))
        return json({ message: 'Dữ liệu không hợp lệ.' }, 400);
      if (!consumeVisitorAttempt('facebook-start', 30)) return json({ message: facebookRateLimit }, 429);
      if (!(await providerEnabled('facebook'))) return json({ message: facebookUnavailable }, 503);
      const params = new URLSearchParams({
        provider: 'facebook',
        redirect_to: process.env.MOBILE_AUTH_REDIRECT_URL || 'terava://auth-callback',
        code_challenge: input.codeChallenge,
        code_challenge_method: 's256',
        scopes: 'email public_profile',
      });
      return json({ url: `${process.env.SUPABASE_URL?.replace(/\/$/, '')}/auth/v1/authorize?${params}` });
    }
    if (action === 'facebook') {
      if (
        typeof input.code !== 'string' ||
        !input.code ||
        input.code.length > 4096 ||
        typeof input.codeVerifier !== 'string' ||
        !/^[A-Za-z0-9._~-]{43,128}$/.test(input.codeVerifier)
      )
        return json({ message: 'Dữ liệu không hợp lệ.' }, 400);
      if (!consumeVisitorAttempt('facebook-exchange', 30)) return json({ message: facebookRateLimit }, 429);
      let access: string | null = null;
      try {
        const { data, error } = await mobilePkceClient(input.codeVerifier).auth.exchangeCodeForSession(input.code);
        if (error || !data.session || !data.user) return json({ message: facebookFailed }, 401);
        access = data.session.access_token;
        const isFacebook = data.user.identities?.some((identity) => identity.provider === 'facebook');
        if (!isFacebook) {
          await revoke(access);
          return json({ message: facebookFailed }, 401);
        }
        if (!data.user.email || !data.user.email_confirmed_at) {
          await revoke(access);
          return json({ code: 'FACEBOOK_EMAIL_REQUIRED', message: facebookEmailRequired }, 422);
        }
        await ensureGoogleProfile(access, data.user);
        const result = await acceptedSession(data.session, data.user);
        if ('error' in result) return result.error;
        return json(result.body);
      } catch {
        if (access) await revoke(access);
        return json({ message: 'Dịch vụ tài khoản chưa khả dụng. Vui lòng thử lại sau.' }, 503);
      }
    }
    if (typeof input.refreshToken !== 'string' || !input.refreshToken || input.refreshToken.length > 2048)
      return json({ message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' }, 400);
    const { data, error } = await client.auth.refreshSession({ refresh_token: input.refreshToken });
    if (error || !data.session || !data.user)
      return json({ message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.' }, 401);
    const result = await acceptedSession(data.session, data.user);
    if ('error' in result) return result.error;
    return json(result.body);
  } catch {
    return json({ message: 'Dịch vụ tài khoản chưa khả dụng. Vui lòng thử lại sau.' }, 503);
  }
}
