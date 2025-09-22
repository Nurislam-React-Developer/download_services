import { createReadStream } from 'fs';
import { stat } from 'fs/promises';
import { basename } from 'path';
import { getJob } from '@/data/job-store';
import { assertSameOrigin, errorResponse } from '@/lib/request-helpers';

export async function GET(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return errorResponse((error as Error).message, 403);
  }

  const job = getJob(params.id);
  if (!job || job.status !== 'completed' || !job.downloadPath) {
    return errorResponse('Файл недоступен или срок хранения истёк', 404);
  }

  try {
    const fileStats = await stat(job.downloadPath);
    const stream = createReadStream(job.downloadPath);
    const filename = job.downloadFilename ?? basename(job.downloadPath);

    return new Response(stream as unknown as BodyInit, {
      headers: {
        'content-type': job.mimeType ?? 'application/octet-stream',
        'content-length': String(fileStats.size),
        'content-disposition': `attachment; filename="${filename}"`
      }
    });
  } catch (error) {
    console.error('[file] failed', error);
    return errorResponse('Файл недоступен', 410);
  }
}
