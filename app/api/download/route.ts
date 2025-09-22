import { createJob } from '@/data/job-store';
import { runDownload } from '@/lib/download-runner';
import { getProvider, matchProvider } from '@/lib/providers';
import { assertSameOrigin, errorResponse, getClientIp, jsonResponse } from '@/lib/request-helpers';
import { rateLimit } from '@/lib/rate-limit';
import { downloadSchema } from '@/lib/validation';

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return errorResponse((error as Error).message, 403);
  }

  const ip = getClientIp(request);
  const limit = rateLimit(`download:${ip}`);
  if (!limit.allowed) {
    return errorResponse('Слишком много загрузок. Попробуйте позже.', 429);
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch (error) {
    return errorResponse('Не удалось прочитать тело запроса');
  }

  const parsed = downloadSchema.safeParse(payload);
  if (!parsed.success) {
    return errorResponse(parsed.error.issues[0]?.message ?? 'Некорректный запрос');
  }

  const { url, provider: providerId, formatId, quality, type } = parsed.data;

  const provider = getProvider(providerId);
  if (!provider) {
    return errorResponse('Указанный провайдер недоступен', 422);
  }

  const matched = matchProvider(url);
  if (!matched || matched.id !== providerId) {
    return errorResponse('URL не соответствует выбранному источнику', 422);
  }

  const job = createJob(url, providerId);

  runDownload(job.id, { url, provider: providerId, formatId, quality, type }).catch((error) => {
    console.error(`[download] job ${job.id} failed`, error);
  });

  return jsonResponse({
    jobId: job.id,
    statusUrl: `/api/status?jobId=${job.id}`,
    fileUrl: `/api/file/${job.id}`
  });
}
