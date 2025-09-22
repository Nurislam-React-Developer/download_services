import { getEnv } from '@/lib/env';

export const getClientIp = (request: Request) => {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim();
  }
  const realIp = request.headers.get('x-real-ip');
  if (realIp) {
    return realIp;
  }
  return request.headers.get('cf-connecting-ip') ?? 'unknown';
};

export const assertSameOrigin = (request: Request) => {
  const origin = request.headers.get('origin');
  if (!origin) return;
  const env = getEnv();
  const allowedOrigin = new URL(env.APP_URL).origin;
  if (origin !== allowedOrigin) {
    throw new Error('Cross-origin requests are not allowed');
  }
};

export const jsonResponse = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      ...(init?.headers ?? {})
    }
  });

export const errorResponse = (message: string, status = 400) =>
  jsonResponse({ error: message }, { status });
