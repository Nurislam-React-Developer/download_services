import { getJob } from '@/data/job-store';
import { subscribeJob } from '@/lib/progress-bus';
import { assertSameOrigin, errorResponse } from '@/lib/request-helpers';
import { statusSchema } from '@/lib/validation';

const encoder = new TextEncoder();

const formatEvent = (data: unknown) => `data: ${JSON.stringify(data)}\n\n`;

export async function GET(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return errorResponse((error as Error).message, 403);
  }

  const { searchParams } = new URL(request.url);
  const result = statusSchema.safeParse({ jobId: searchParams.get('jobId') });
  if (!result.success) {
    return errorResponse(result.error.issues[0]?.message ?? 'Некорректный запрос');
  }

  const initialJob = getJob(result.data.jobId);
  if (!initialJob) {
    return errorResponse('Задача не найдена', 404);
  }

  let unsubscribe: (() => void) | undefined;

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(formatEvent(initialJob)));

      unsubscribe = subscribeJob(result.data.jobId, () => {
        const job = getJob(result.data.jobId);
        if (!job) {
          return;
        }
        controller.enqueue(encoder.encode(formatEvent(job)));
        if (job.status === 'completed' || job.status === 'error') {
          unsubscribe?.();
          controller.close();
        }
      });
    },
    cancel() {
      unsubscribe?.();
    }
  });

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive'
    }
  });
}
