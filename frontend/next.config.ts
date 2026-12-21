import path from 'node:path';
import type { NextConfig } from 'next';
import { contentSecurityPolicy } from './lib/security';
const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.resolve(process.cwd(), '..'),
  turbopack: { root: path.resolve(process.cwd(), '..') },
  experimental: { proxyClientMaxBodySize: '22mb', proxyTimeout: 250000 },
  images: { qualities: [75, 90] },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self)' },
          { key: 'Content-Security-Policy', value: contentSecurityPolicy() },
        ],
      },
    ];
  },
  // Browsers still probe /favicon.ico; answer with the brand icon instead of a 404.
  async rewrites() {
    return [{ source: '/favicon.ico', destination: '/brand/terava-icon-navy.svg' }];
  },
};
export default nextConfig;
