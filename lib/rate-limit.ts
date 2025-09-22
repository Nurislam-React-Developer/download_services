import { getEnv } from '@/lib/env';

interface RateLimiterState {
  windowStart: number;
  count: number;
}

const buckets = new Map<string, RateLimiterState>();

export const rateLimit = (key: string) => {
  const env = getEnv();
  const now = Date.now();
  const windowMs = env.RATE_LIMIT_WINDOW_MINUTES * 60 * 1000;
  const existing = buckets.get(key);

  if (!existing || now - existing.windowStart > windowMs) {
    buckets.set(key, { windowStart: now, count: 1 });
    return { allowed: true, remaining: env.RATE_LIMIT_MAX_REQUESTS - 1 };
  }

  if (existing.count >= env.RATE_LIMIT_MAX_REQUESTS) {
    return { allowed: false, retryAfter: existing.windowStart + windowMs - now };
  }

  existing.count += 1;
  return { allowed: true, remaining: env.RATE_LIMIT_MAX_REQUESTS - existing.count };
};
