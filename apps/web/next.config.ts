import type { NextConfig } from 'next';

const extraConnectOrigins: string[] = [];
const publicApiUrl = process.env.NEXT_PUBLIC_API_URL;
if (publicApiUrl && /^https?:\/\//i.test(publicApiUrl)) {
  try {
    const parsed = new URL(publicApiUrl);
    extraConnectOrigins.push(parsed.origin);
    extraConnectOrigins.push(parsed.origin.replace(/^http/i, 'ws'));
  } catch {
    // Ignore invalid NEXT_PUBLIC_API_URL
  }
}

const connectSrc = Array.from(
  new Set([
    "'self'",
    'http://localhost:8000',
    'http://127.0.0.1:8000',
    'ws://localhost:8000',
    'ws://127.0.0.1:8000',
    ...extraConnectOrigins,
  ])
).join(' ');

const frameSrc =
  process.env.NEXT_PUBLIC_ENABLE_PHET_EMBED === 'true'
    ? "frame-src 'self' https://phet.colorado.edu"
    : "frame-src 'self'";

const SECURITY_HEADERS = [
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://upload.wikimedia.org",
      "font-src 'self' data:",
      `connect-src ${connectSrc}`,
      frameSrc,
      "object-src 'none'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
  },
  ...(process.env.NODE_ENV === 'production'
    ? [
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=31536000; includeSubDomains',
        },
      ]
    : []),
  {
    key: 'X-Frame-Options',
    value: 'DENY',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'microphone=(self), camera=(self), geolocation=()',
  },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  experimental: {
    middlewareClientMaxBodySize: '210mb',
    proxyTimeout: 600_000,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: SECURITY_HEADERS,
      },
    ];
  },
  async rewrites() {
    const backendOrigin = process.env.INTERNAL_API_URL || 'http://127.0.0.1:8000';
    return [
      {
        source: '/api/:path*',
        destination: `${backendOrigin}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
