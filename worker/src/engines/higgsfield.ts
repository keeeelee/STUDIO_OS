import { workerConfig } from '../config.js';

const MODEL = 'kling-video/v2.5-turbo/standard/image-to-video';
const BASE_URL = workerConfig.higgsfieldBaseUrl;
const POLL_INTERVAL_MS = 5000;
const TIMEOUT_MS = 20 * 60 * 1000;

interface HiggsfieldResponse {
  request_id?: string;
  status?: string;
  video?: {
    url?: string;
  };
}

async function request(
  path: string,
  options: RequestInit = {},
): Promise<HiggsfieldResponse> {
  const apiKey = workerConfig.higgsfieldApiKey;

  if (!apiKey) {
    throw new Error('HF_API_KEY is missing.');
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      Authorization: `Key ${apiKey}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(`Higgsfield API error: HTTP ${response.status}`);
  }

  return (await response.json()) as HiggsfieldResponse;
}

export async function generateHiggsfieldVideo(
  prompt: string,
  imageUrl: string,
  runId: string,
  onAccepted?: (id: string) => void,
): Promise<{
  requestId: string;
  buffer: Buffer;
}> {
  if (!prompt.trim()) {
    throw new Error('Video prompt is empty.');
  }

  if (!imageUrl.startsWith('https://')) {
    throw new Error('A valid HTTPS reference image URL is required.');
  }

  const result = await request(`/${MODEL}`, {
    method: 'POST',
    headers: {
      'Idempotency-Key': runId,
    },
    body: JSON.stringify({
      prompt,
      image_url: imageUrl,
      duration: 5,
      cfg_scale: 0.5,
      negative_prompt: '',
    }),
  });

  const requestId = result.request_id;

  if (!requestId) {
    throw new Error('Higgsfield request ID is missing.');
  }

  onAccepted?.(requestId);
  console.log('Higgsfield request ID:', requestId);
  return readVideoResult(requestId, result);
}

// Recovery can only look up a previous ID. It never calls the paid submission endpoint.
async function videoStatus(requestId: string) {
  const result = await request(`/requests/${encodeURIComponent(requestId)}/status`, { method: 'GET' });
  if (result.request_id && result.request_id !== requestId) throw Error('Higgsfield request ID mismatch.');
  return result;
}

export async function resumeHiggsfieldVideo(requestId: string) {
  return readVideoResult(requestId, await videoStatus(requestId));
}

async function readVideoResult(requestId: string, result: HiggsfieldResponse) {
  const deadline = Date.now() + TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (result.status === 'completed') {
      const videoUrl = result.video?.url;

      if (!videoUrl || !videoUrl.startsWith('https://')) {
        throw new Error('Generated video URL is missing or invalid.');
      }

      const response = await fetch(videoUrl, {
        signal: AbortSignal.timeout(120000),
      });

      if (!response.ok) {
        throw new Error(`Video download failed: HTTP ${response.status}`);
      }

      const buffer = Buffer.from(await response.arrayBuffer());

      if (buffer.length === 0) {
        throw new Error('Downloaded video is empty.');
      }

      return { requestId, buffer };
    }

    if (['failed', 'nsfw', 'canceled', 'cancelled'].includes(
      result.status ?? '',
    )) {
      throw new Error(`Video generation failed: ${result.status}`);
    }

    await new Promise((resolve) =>
      setTimeout(resolve, POLL_INTERVAL_MS),
    );

    result = await videoStatus(requestId);

    console.log('Higgsfield status:', result.status);
  }

  throw new Error(
    `Video polling timed out. Check request ${requestId} before retrying.`,
  );
}
