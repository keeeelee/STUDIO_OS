import { editGraph } from './qwenEdit.js';
import { readFile } from 'node:fs/promises';

const COMFYUI_URL = (
  process.env.COMFYUI_URL ?? 'http://127.0.0.1:8188'
).replace(/\/$/, '');

type WorkflowNode = {
  inputs: Record<string, unknown>;
};

type Workflow = Record<string, WorkflowNode>;

export type ComfyImage = {
  filename: string;
  subfolder: string;
  type: string;
};

export type ComfyHistory = {
  outputs?: Record<
    string,
    {
      images?: ComfyImage[];
    }
  >;
};

async function checkResponse(response: Response): Promise<void> {
  if (!response.ok) {
    const message = await response.text();
    throw new Error(
      `ComfyUI API 오류 (${response.status}): ${message}`,
    );
  }
}

export async function checkComfyUI(): Promise<boolean> {
  const response = await fetch(`${COMFYUI_URL}/system_stats`, {
    signal: AbortSignal.timeout(10000),
  });

  await checkResponse(response);
  return true;
}

export async function loadWorkflow(): Promise<Workflow> {
  const workflowUrl = new URL(
    '../../workflows/z_image_turbo.json',
    import.meta.url,
  );

  const content = await readFile(workflowUrl, 'utf8');
  return JSON.parse(content) as Workflow;
}

export async function uploadReferenceImage(
  imageBuffer: Buffer,
  filename: string,
  mimeType = 'image/png',
): Promise<string> {
  if (imageBuffer.length === 0) {
    throw new Error('참조 이미지 파일이 비어 있습니다.');
  }

  const formData = new FormData();
  const blob = new Blob([new Uint8Array(imageBuffer)], {
    type: mimeType,
  });

  formData.append('image', blob, filename);
  formData.append('type', 'input');
  formData.append('overwrite', 'true');

  const response = await fetch(`${COMFYUI_URL}/upload/image`, {
    method: 'POST',
    body: formData,
    signal: AbortSignal.timeout(60000),
  });

  await checkResponse(response);

  const result = (await response.json()) as {
    name?: string;
    subfolder?: string;
    type?: string;
  };

  if (!result.name) {
    throw new Error(
      `ComfyUI 이미지 업로드 응답이 올바르지 않습니다: ${JSON.stringify(result)}`,
    );
  }

  return result.subfolder
    ? `${result.subfolder}/${result.name}`
    : result.name;
}

export async function submitImageGeneration(
  prompt: string,
  seed?: number,
  referenceFilename?: string,
  ratio:string='1:1',
  editing=false,
): Promise<string> {
  if (!prompt.trim()) {
    throw new Error('생성 프롬프트가 비어 있습니다.');
  }

  const workflow = editing ? await editGraph(prompt,referenceFilename,ratio,seed) : await loadWorkflow();
  if(!editing){

  const promptNode = workflow['80:45'];
  const samplerNode = workflow['80:44'];
  const latentNode = workflow['80:41'];

  if (!promptNode || !samplerNode || !latentNode) {
    throw new Error('워크플로에서 필요한 노드를 찾을 수 없습니다.');
  }

  promptNode.inputs.text = prompt;
  samplerNode.inputs.seed =
    seed ?? Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);

  // RTX 4060 8GB 환경을 고려해 초기에는 한 장만 생성
  latentNode.inputs.batch_size = 1;
  const [width,height]=ratio==='16:9'?[1024,576]:ratio==='9:16'?[576,1024]:[512,512];
  latentNode.inputs.width=width;
  latentNode.inputs.height=height;
  const pose=workflow['80:75'];
  if(!pose)throw Error('Missing pose input');
  const scale={class_type:'ImageScale',inputs:{image:pose.inputs.image,width,height,upscale_method:'lanczos',crop:'center'}};
  workflow['9901']=scale;
  pose.inputs.image=['9901',0];

  if (referenceFilename) {
    const cannyImageNode = workflow['58'];
    const poseImageNode = workflow['80:77'];

    if (!cannyImageNode || !poseImageNode) {
      throw new Error(
        '워크플로에서 참조 이미지 LoadImage 노드를 찾을 수 없습니다.',
      );
    }

    cannyImageNode.inputs.image = referenceFilename;
    poseImageNode.inputs.image = referenceFilename;
  }
  }

  const response = await fetch(`${COMFYUI_URL}/prompt`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      prompt: workflow,
    }),
    signal: AbortSignal.timeout(30000),
  });

  await checkResponse(response);

  const result = (await response.json()) as {
    prompt_id?: string;
    error?: unknown;
  };

  if (!result.prompt_id) {
    throw new Error(
      `ComfyUI가 작업 ID를 반환하지 않았습니다: ${JSON.stringify(result)}`,
    );
  }

  return result.prompt_id;
}

export async function getGenerationHistory(
  promptId: string,
): Promise<ComfyHistory | null> {
  const response = await fetch(
    `${COMFYUI_URL}/history/${encodeURIComponent(promptId)}`,
    {
      signal: AbortSignal.timeout(10000),
    },
  );

  await checkResponse(response);

  const result = (await response.json()) as Record<
    string,
    ComfyHistory
  >;

  return result[promptId] ?? null;
}

export function extractGeneratedImages(
  history: ComfyHistory,
): ComfyImage[] {
  const images: ComfyImage[] = [];

  for (const output of Object.values(history.outputs ?? {})) {
    for (const image of output.images ?? []) {
      if (image.type === 'output') {
        images.push(image);
      }
    }
  }

  return images;
}

export async function downloadGeneratedImage(
  image: ComfyImage,
): Promise<Buffer> {
  const params = new URLSearchParams({
    filename: image.filename,
    subfolder: image.subfolder,
    type: image.type,
  });

  const response = await fetch(
    `${COMFYUI_URL}/view?${params.toString()}`,
    {
      signal: AbortSignal.timeout(60000),
    },
  );

  await checkResponse(response);

  return Buffer.from(await response.arrayBuffer());
}
