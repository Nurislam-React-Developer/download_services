import { listRecentJobs } from '@/data/job-store';
import { assertSameOrigin, errorResponse, jsonResponse } from '@/lib/request-helpers';

export async function GET(request: Request) {
  try {
    assertSameOrigin(request);
  } catch (error) {
    return errorResponse((error as Error).message, 403);
  }

  const jobs = listRecentJobs(10).map((job) => ({
    id: job.id,
    url: job.url,
    provider: job.provider,
    status: job.status,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt
  }));

  return jsonResponse({ jobs });
}
