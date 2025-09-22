import { matchProvider } from '@/lib/providers';
import { errorResponse, jsonResponse, assertSameOrigin, getClientIp } from '@/lib/request-helpers';
import { rateLimit } from '@/lib/rate-limit';
import { resolveSchema } from '@/lib/validation';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return errorResponse((error as Error).message, 403);
  }

  const ip = getClientIp(request);
  const limit = rateLimit(`resolve:${ip}`);
  if (!limit.allowed) {
    return errorResponse('Слишком много запросов. Попробуйте позже.', 429);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch (error) {
    return errorResponse('Не удалось прочитать тело запроса');
  }

  const result = resolveSchema.safeParse(payload);
  if (!result.success) {
    return errorResponse(result.error.issues[0]?.message ?? 'Некорректный URL');
  }

  const provider = matchProvider(result.data.url);
  if (!provider) {
    return errorResponse('Источник не поддерживается', 422);
  }

  try {
    const meta = await provider.getInfo(result.data.url);
    return jsonResponse({ provider: provider.id, meta });
  } catch (error) {
    console.error('[resolve] failed', error);
    return errorResponse(
      error instanceof Error ? error.message : 'Не удалось получить метаданные',
      500
    );
  }
}
