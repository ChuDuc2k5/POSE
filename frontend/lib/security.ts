function originFor(value: string | undefined): string[] {
  if (!value) return [];
  try {
    const url = new URL(value);
    return [url.origin, `${url.protocol === 'https:' ? 'wss:' : 'ws:'}//${url.host}`];
  } catch {
    return [];
  }
}

export function contentSecurityPolicy(isDevelopment = process.env.NODE_ENV === 'development'): string {
  const connectSources = ["'self'", ...originFor(process.env.NEXT_PUBLIC_API_URL)];
  if (isDevelopment) connectSources.push('ws:');
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: data: https:",
    `connect-src ${connectSources.join(' ')}`,
    "worker-src 'self' blob:",
  ].join('; ');
}
