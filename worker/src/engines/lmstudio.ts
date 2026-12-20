// LM Studio(로컬 LLM)로 한글 이미지 요청을 ComfyUI용 영어 프롬프트로 변환한다.
// - 한글이 없으면 변환하지 않고 그대로 사용한다.
// - 변환 후에는 VRAM 확보를 위해 변환에 쓴 모델을 메모리에서 내린다.

// 설정값은 호출할 때마다 읽는다 (.env.local을 나중에 불러와도 반영되도록)
function lmStudioUrl(): string {
  return (process.env.LMSTUDIO_URL ?? 'http://127.0.0.1:1234').replace(/\/$/, '');
}

// 비워 두면 서버 모델 목록에서 이름에 'qwen3-8b'가 들어간 모델을 자동으로 고른다.
function modelHint(): string {
  return (process.env.LMSTUDIO_MODEL ?? '').trim();
}
const DEFAULT_MODEL_KEYWORD = 'qwen3-8b';

// LM Studio에서 인증을 켠 경우에만 사용 (.env.local에만 저장)
function apiToken(): string {
  return (process.env.LMSTUDIO_API_TOKEN ?? '').trim();
}

const REQUEST_TIMEOUT_MS = 120_000; // 첫 호출은 모델 로딩 때문에 오래 걸릴 수 있음
const MAX_OUTPUT_WORDS = 120;

export const PROMPT_ENDING = 'photorealistic, sharp focus, high detail';

// 지시문 v3 (LM Studio 채팅 테스트 v2 결과를 반영)
export const TRANSLATION_SYSTEM_PROMPT = `You convert a short Korean image request into one English prompt for a photorealistic image model.

RULES
- Output only the English prompt. No explanations, no quotes, no Korean, no markdown.
- One paragraph, under 60 words.
- Start with the shot size and camera angle if the request gives them.
- Include ONLY what the request mentions. If the request does not mention clothing, expression, pose, direction, lighting, or background, leave that element out completely.
- Keep every place, time, and weather word from the request.
- Never add filler such as "default clothing", "neutral expression", "plain background", "standing still", "casual clothing" unless the request asks for it.
- Do not invent gender, age, ethnicity, or hairstyle. If the subject is unspecified, write "a person".
- Avoid negative phrases such as "no", "without", "do not".
- Do not mention a reference image.
- Always end with: ${PROMPT_ENDING}.

TERM GLOSSARY (always use these exact translations)
- 풀샷, 전신 -> full-body shot, entire body visible from head to toe
- 니샷, 무릎샷 -> knee-up shot
- 미디엄샷, 웨이스트샷, 허리샷 -> medium shot, from the waist up
- 바스트샷, 상반신 -> bust shot, from the chest up
- 클로즈업 -> close-up of the face
- 정면 -> front view, facing the camera directly
- 측면, 옆모습 -> side profile view
- 반측면 -> three-quarter view
- 뒷모습 -> back view, facing away from the camera
- 로우앵글 -> low-angle shot, camera looking up
- 하이앵글 -> high-angle shot, camera looking down
- 탑뷰, 부감 -> overhead top-down view
- 1인칭 시점, POV -> first-person POV shot
- 10대 -> teenage
- 20대, 30대, 40대, 50대 -> in her twenties / in his thirties / in their forties (match the gender)
- 단색 배경 -> plain solid-color background
- 흰 배경 -> white background

EXAMPLES
Request: 여자의 옆모습 클로즈업
Prompt: Close-up of the face, side profile view of a woman, ${PROMPT_ENDING}.

Request: 공원 벤치에 앉아 책 읽는 30대 남자, 하이앵글, 해질녘
Prompt: High-angle shot, camera looking down, a man in his thirties sitting on a park bench reading a book at sunset, ${PROMPT_ENDING}.

Request: 1인칭 시점, 손에 든 스마트폰
Prompt: First-person POV shot, a hand holding a smartphone, ${PROMPT_ENDING}.

/no_think`;

// 작은 모델이 빈칸을 채우려고 넣는 의미 없는 표현 (코드에서 항상 제거)
const FILLER_PHRASES = [
  'default clothing',
  'default outfit',
  'default attire',
  'neutral expression',
  'standing still',
  'mid-air view',
];

const HANGUL_PATTERN = /[\u1100-\u11FF\u3130-\u318F\uAC00-\uD7AF]/;

export type ResolvedPrompt = {
  text: string;
  translated: boolean;
  model: string | null;
  removedFillers: string[];
};

export type UnloadResult = {
  unloaded: string[];
  message: string;
};

let cachedModelId: string | null = null;

export function containsHangul(text: string): boolean {
  return HANGUL_PATTERN.test(text);
}

export function getLmStudioUrl(): string {
  return lmStudioUrl();
}

function buildHeaders(json = false): Record<string, string> {
  const headers: Record<string, string> = {};

  if (json) headers['Content-Type'] = 'application/json';
  const token = apiToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  return headers;
}

async function requestJson(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: unknown }> {
  let response: Response;

  try {
    response = await fetch(`${lmStudioUrl()}${path}`, {
      ...init,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      `LM Studio 서버에 연결할 수 없습니다 (${lmStudioUrl()}). ` +
        `LM Studio를 켜고 로컬 서버를 시작했는지 확인하세요. 원인: ${reason}`,
    );
  }

  const text = await response.text();
  let body: unknown = text;

  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // JSON이 아니면 원문 그대로 둔다
  }

  return { status: response.status, body };
}

function describeError(status: number, body: unknown): string {
  const detail = typeof body === 'string' ? body : JSON.stringify(body);
  return `LM Studio API 오류 (${status}): ${detail.slice(0, 300)}`;
}

/** 서버가 알려주는 모델 ID 목록 (OpenAI 호환 API) */
export async function listModelIds(): Promise<string[]> {
  const { status, body } = await requestJson('/v1/models', {
    headers: buildHeaders(),
  });

  if (status !== 200) throw new Error(describeError(status, body));

  const data = (body as { data?: Array<{ id?: unknown }> } | null)?.data;

  return Array.isArray(data)
    ? data
        .map((item) => item.id)
        .filter((id): id is string => typeof id === 'string')
    : [];
}

/** 변환에 쓸 모델 ID를 정한다 (LMSTUDIO_MODEL 우선, 없으면 qwen3-8b 자동 선택) */
export async function resolveModelId(): Promise<string> {
  if (cachedModelId) return cachedModelId;

  const ids = await listModelIds();
  const wanted = (modelHint() || DEFAULT_MODEL_KEYWORD).toLowerCase();

  const exact = ids.find((id) => id.toLowerCase() === wanted);
  const partial = ids.find((id) => id.toLowerCase().includes(wanted));
  const chosen = exact ?? partial;

  if (!chosen) {
    throw new Error(
      `LM Studio에서 '${wanted}' 모델을 찾지 못했습니다. ` +
        `.env.local의 LMSTUDIO_MODEL에 아래 목록 중 하나를 적어 주세요.\n` +
        `사용 가능한 모델: ${ids.length ? ids.join(', ') : '(없음)'}`,
    );
  }

  cachedModelId = chosen;
  return chosen;
}

/** 모델 응답을 정리한다: 생각 과정 제거, 따옴표/접두어 제거, 군더더기 제거, 끝맺음 보장 */
export function cleanModelOutput(raw: string): {
  text: string;
  removedFillers: string[];
} {
  let text = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, ' ')
    .replace(/<\/?think>/gi, ' ')
    .replace(/```[a-z]*|```/gi, ' ')
    .trim();

  // 여러 줄이면 "Prompt:"가 붙은 줄 또는 첫 번째 내용 줄만 사용
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const promptLine = lines.find((line) => /^prompt\s*:/i.test(line));
  text = promptLine ?? lines[0] ?? '';

  text = text
    .replace(/^prompt\s*:\s*/i, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();

  const removedFillers: string[] = [];

  for (const phrase of FILLER_PHRASES) {
    const pattern = new RegExp(`\\b${phrase.replace(/[-]/g, '\\-')}\\b`, 'gi');

    if (pattern.test(text)) {
      removedFillers.push(phrase);
      text = text.replace(pattern, ' ');
    }
  }

  // 표현을 지운 자리에 남은 쉼표와 공백 정리
  text = text
    .replace(/\s+/g, ' ')
    .replace(/\s+,/g, ',')
    .replace(/,(\s*,)+/g, ',')
    .replace(/^[\s,]+|[\s,.]+$/g, '')
    .trim();

  // 끝맺음 문구 보장: 모델이 어디에 넣었든 끝맺음 단어를 모두 빼고 맨 끝에 한 번만 붙인다
  const endingTerms = PROMPT_ENDING.split(',').map((term) => term.trim().toLowerCase());
  text = text
    .split(',')
    .map((segment) => segment.trim())
    .filter((segment) => segment && !endingTerms.includes(segment.toLowerCase()))
    .join(', ')
    .replace(/[\s,.]+$/g, '');
  text = text ? `${text}, ${PROMPT_ENDING}.` : '';

  return { text, removedFillers };
}

function validateOutput(text: string): string | null {
  if (!text) return '변환 결과가 비어 있습니다.';
  if (containsHangul(text)) return '변환 결과에 한글이 남아 있습니다.';

  const words = text.split(/\s+/).length;
  if (words > MAX_OUTPUT_WORDS) {
    return `변환 결과가 너무 깁니다 (${words}단어).`;
  }

  return null;
}

async function requestTranslation(
  koreanPrompt: string,
  modelId: string,
): Promise<string> {
  const { status, body } = await requestJson('/v1/chat/completions', {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify({
      model: modelId,
      messages: [
        { role: 'system', content: TRANSLATION_SYSTEM_PROMPT },
        { role: 'user', content: koreanPrompt },
      ],
      temperature: 0.2,
      max_tokens: 300,
      stream: false,
    }),
  });

  if (status !== 200) throw new Error(describeError(status, body));

  const content = (
    body as { choices?: Array<{ message?: { content?: unknown } }> } | null
  )?.choices?.[0]?.message?.content;

  if (typeof content !== 'string') {
    throw new Error(
      `LM Studio 응답 형식이 올바르지 않습니다: ${JSON.stringify(body).slice(0, 300)}`,
    );
  }

  return content;
}

/**
 * ComfyUI에 보낼 프롬프트를 준비한다.
 * 한글이 있으면 영어로 변환하고, 없으면 그대로 돌려준다.
 * 결과가 올바르지 않으면 한 번 다시 시도하고, 그래도 실패하면 오류를 낸다.
 */
export async function resolvePromptForComfy(
  prompt: string,
): Promise<ResolvedPrompt> {
  const trimmed = prompt.trim();

  if (!trimmed) throw new Error('생성 프롬프트가 비어 있습니다.');

  if (!containsHangul(trimmed)) {
    return {
      text: trimmed,
      translated: false,
      model: null,
      removedFillers: [],
    };
  }

  const modelId = await resolveModelId();
  let lastProblem = '';

  for (let attempt = 1; attempt <= 2; attempt++) {
    const raw = await requestTranslation(trimmed, modelId);
    const { text, removedFillers } = cleanModelOutput(raw);
    const problem = validateOutput(text);

    if (!problem) {
      return { text, translated: true, model: modelId, removedFillers };
    }

    lastProblem = problem;
  }

  throw new Error(`프롬프트 변환 실패: ${lastProblem}`);
}

type LoadedModelEntry = {
  key?: unknown;
  loaded_instances?: Array<{ id?: unknown }>;
};

/**
 * 변환에 쓴 모델을 메모리(VRAM)에서 내린다.
 * LM Studio REST API(/api/v1/models)를 지원하는 버전에서만 동작한다.
 */
export async function unloadTranslationModel(): Promise<UnloadResult> {
  const modelId = cachedModelId ?? (await resolveModelId());

  const list = await requestJson('/api/v1/models', {
    headers: buildHeaders(),
  });

  if (list.status === 404) {
    throw new Error(
      '이 LM Studio 버전은 REST API로 모델 내리기를 지원하지 않습니다. ' +
        'LM Studio를 최신 버전으로 업데이트하거나 다른 방법을 사용해야 합니다.',
    );
  }

  if (list.status !== 200) {
    throw new Error(describeError(list.status, list.body));
  }

  const body = list.body as {
    models?: LoadedModelEntry[];
    data?: LoadedModelEntry[];
  } | null;
  const entries = body?.models ?? body?.data ?? [];

  // 'qwen/qwen3-8b', 'qwen3-8b', 'qwen3-8b:2'를 같은 모델로 본다
  const baseName = (value: string) =>
    value.toLowerCase().split('/').pop()!.replace(/:\d+$/, '');
  const target = baseName(modelId);

  const instanceIds = entries
    .flatMap((entry) => {
      const keyMatches =
        typeof entry.key === 'string' && baseName(entry.key) === target;

      return (entry.loaded_instances ?? [])
        .map((instance) => instance.id)
        .filter((id): id is string => typeof id === 'string')
        .filter((id) => keyMatches || baseName(id) === target);
    });

  if (instanceIds.length === 0) {
    return {
      unloaded: [],
      message: `메모리에 올라가 있는 '${modelId}' 모델이 없습니다 (이미 내려가 있음).`,
    };
  }

  const unloaded: string[] = [];

  for (const instanceId of instanceIds) {
    const result = await requestJson('/api/v1/models/unload', {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ instance_id: instanceId }),
    });

    if (result.status !== 200) {
      throw new Error(describeError(result.status, result.body));
    }

    unloaded.push(instanceId);
  }

  return {
    unloaded,
    message: `모델을 메모리에서 내렸습니다: ${unloaded.join(', ')}`,
  };
}