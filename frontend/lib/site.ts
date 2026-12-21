export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || 'https://terava.vercel.app').replace(/\/$/, '');
}

export function absoluteSiteUrl(path: string): string {
  return new URL(path, `${siteUrl()}/`).toString();
}
