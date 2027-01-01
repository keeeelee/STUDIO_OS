import { draftEnglish, startDraftServer } from './draft.js';

import { authenticateWorker } from './auth.js';
import { supabase } from './supabase.js';
import { generateHiggsfieldVideo, resumeHiggsfieldVideo } from './engines/higgsfield.js';
import { begin, deferLookup, finish, forget, recoverInterrupted, saveOutput, track, type Ticket } from './recovery.js';
import {
  submitImageGeneration,
  getGenerationHistory,
  extractGeneratedImages,
  downloadGeneratedImage,
  uploadReferenceImage,
  type ComfyImage,
} from './engines/comfyui.js';
import {
  resolvePromptForComfy,
  unloadTranslationModel,
} from './engines/lmstudio.js';
const STORAGE_BUCKET = 'studio-assets';
const GENERATION_TIMEOUT_MS = 10 * 60 * 1000;
const POLL_INTERVAL_MS = 2000;

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
async function loadReferenceAsset(
  runId: string,
  projectId: string,
  userId: string,
) {
  const { data: inputs, error: inputError } = await supabase
    .from('ai_generation_inputs')
    .select('media_asset_id, input_role, position')
    .eq('user_id', userId)
    .eq('run_id', runId)
    .eq('input_role', 'reference')
    .order('position', { ascending: true });

  if (inputError) {
    throw new Error(
      `참조 이미지 입력 조회 실패: ${inputError.message}`,
    );
  }

  if (!inputs || inputs.length === 0) {
    console.log('선택된 참조 이미지 없음');
    return undefined;
  }

  if (inputs.length > 1) {
    throw new Error('현재 버전은 참조 이미지 한 장만 지원합니다.');
  }

  const { data: asset, error: assetError } = await supabase
    .from('media_assets')
    .select(
      'id, project_id, media_type, asset_status, bucket_id, storage_path, mime_type',
    )
    .eq('user_id', userId)
    .eq('id', inputs[0].media_asset_id)
    .maybeSingle();

  if (assetError) {
    throw new Error(
      `참조 이미지 조회 실패: ${assetError.message}`,
    );
  }

  if (!asset) {
    throw new Error('참조 이미지 에셋을 찾을 수 없습니다.');
  }

  if (
    asset.project_id !== projectId ||
    asset.media_type !== 'image' ||
    asset.asset_status !== 'active'
  ) {
    throw new Error('사용할 수 없는 참조 이미지입니다.');
  }

  return asset;
}

async function loadReferenceImage(
  runId: string,
  projectId: string,
  userId: string,
): Promise<string | undefined> {
  const asset = await loadReferenceAsset(runId, projectId, userId);
  if (!asset) return undefined;

  const { data: file, error: downloadError } = await supabase.storage
    .from(asset.bucket_id)
    .download(asset.storage_path);

  if (downloadError || !file) {
    throw new Error(
      `참조 이미지 다운로드 실패: ${downloadError?.message ?? '파일을 찾을 수 없습니다.'}`,
    );
  }

  const imageBuffer = Buffer.from(await file.arrayBuffer());
  const extension = asset.storage_path.split('.').pop() || 'png';
  const filename = `reference_${asset.id}.${extension}`;

  const comfyFilename = await uploadReferenceImage(
    imageBuffer,
    filename,
    asset.mime_type || 'image/png',
  );

  console.log('참조 이미지 ComfyUI 업로드 완료:', comfyFilename);

  return comfyFilename;
}
async function waitForGeneratedImages(
  promptId: string,
): Promise<ComfyImage[]> {
  const deadline = Date.now() + GENERATION_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const history = await getGenerationHistory(promptId);

    if (history) {
      const images = extractGeneratedImages(history);

      if (images.length > 0) {
        return images;
      }
    }

    await new Promise((resolve) =>
      setTimeout(resolve, POLL_INTERVAL_MS),
    );
  }

  throw new Error(
    `이미지 생성 시간 초과: ${promptId}`,
  );
}

async function saveGeneratedOutput(
  image: ComfyImage,
  outputIndex: number,
  runId: string,
  generationId: string,
  projectId: string,
  userId: string,
  promptId: string,
  ticket?: Ticket,
): Promise<void> {
  const imageBuffer = await downloadGeneratedImage(image);

  const storagePath =
    `${userId}/${projectId}/generations/` +
    `${generationId}/${runId}/` +
    `output_${String(outputIndex).padStart(3, '0')}.png`;

  await saveOutput(ticket, {
    user_id: userId,
    run_id: runId,
    output_index: outputIndex,
    output_type: 'image',
    status: 'available',
    file_name: image.filename,
    mime_type: 'image/png',
    file_size: imageBuffer.length,
    bucket_id: STORAGE_BUCKET,
    storage_path: storagePath,
    metadata: {
      provider: 'comfyui',
      prompt_id: promptId,
      original_filename: image.filename,
      original_subfolder: image.subfolder,
    },
  }, imageBuffer);

  console.log(`결과 ${outputIndex} 저장 완료`);
  console.log(`Storage: ${storagePath}`);
}

async function processVideoGeneration(
  runId: string,
  generationId: string,
  projectId: string,
  userId: string,
  prompt: string,
  ticket?: Ticket,
): Promise<void> {
  const asset = await loadReferenceAsset(runId, projectId, userId);

  if (!asset) {
    throw new Error('Video generation requires one reference image.');
  }

  const { data: signed, error: signedError } = await supabase.storage
    .from(asset.bucket_id)
    .createSignedUrl(asset.storage_path, 1800);

  if (signedError || !signed?.signedUrl) {
    throw new Error('Failed to create reference image URL.');
  }

  const model = 'kling-video/v2.5-turbo/standard/image-to-video';

  const { error: modelError } = await supabase
    .from('ai_generation_runs')
    .update({ provider: 'higgsfield', model })
    .eq('id', runId)
    .eq('user_id', userId);

  if (modelError) {
    throw new Error(modelError.message);
  }

  console.log('Starting Higgsfield video generation: 5 seconds, 1 output');

  const { requestId, buffer } = await generateHiggsfieldVideo(
    prompt, signed.signedUrl, runId,
    id => track(ticket, { kind: 'video', id, index: 1 }),
  );
  await saveVideo(ticket, runId, generationId, projectId, userId, model, requestId, buffer);
}

async function saveVideo(ticket: Ticket | undefined, runId: string, generationId: string,
  projectId: string, userId: string, model: string, requestId: string, buffer: Buffer) {
  const fileName = 'output_001.mp4';
  const storagePath = [userId, projectId, 'generations', generationId, runId, fileName].join('/');
  await saveOutput(ticket, {
    user_id: userId,
    run_id: runId,
    output_index: 1,
    output_type: 'video',
    status: 'available',
    file_name: fileName,
    mime_type: 'video/mp4',
    file_size: buffer.length,
    duration_seconds: 5,
    bucket_id: STORAGE_BUCKET,
    storage_path: storagePath,
    metadata: {
      provider: 'higgsfield',
      model,
      request_id: requestId,
    },
  }, buffer);
  console.log('Video saved successfully:', storagePath);
}

async function restoreWorker(userId: string, stopping: () => boolean) {
  await recoverInterrupted(userId, stopping, async (ticket, run, projectId, source) => {
    if (source.kind === 'image') {
      const images = await waitForGeneratedImages(source.id);
      await saveGeneratedOutput(images[0], source.index, run.id, run.generation_id,
        projectId, userId, source.id, ticket);
      return;
    }
    const model = 'kling-video/v2.5-turbo/standard/image-to-video';
    if (run.settings.paid_video_run !== run.id || run.settings.paid_video_model !== model ||
        run.settings.paid_video_seconds !== 5 || run.requested_output_count !== 1 || source.index !== 1) {
      throw Error('영상 승인 내역을 확인하세요.');
    }
    const { requestId, buffer } = await resumeHiggsfieldVideo(source.id);
    await saveVideo(ticket, run.id, run.generation_id, projectId, userId, model, requestId, buffer);
  });
}

async function main(): Promise<void> {
  console.log('\n=== STUDIO OS Worker 시작 ===');

  const session = await authenticateWorker();
  const userId = session.user.id;

  console.log('Supabase 인증 성공');

  const watch = process.argv.includes('--watch-queue');
  let stopping = false;
  let processing = false;
  const drafts = watch ? startDraftServer(() => processing || stopping, userId) : undefined;
  if (watch) {
    console.log('자동 대기 중 · Ctrl+C로 현재 작업 완료 후 종료');
    process.once('SIGINT', () => {
      stopping = true;
      drafts?.close();
      console.log('종료 요청됨. 진행 중인 작업은 마무리합니다.');
    });
  }

  let failures = 0;
  let nextRecoveryCheck = 0;
  do {
    try {
      if (!drafts?.writing()) {
        processing = true;
        try {
          if (watch && Date.now() >= nextRecoveryCheck) {
            await restoreWorker(userId, () => stopping);
            nextRecoveryCheck = Date.now() + 60000;
          }
          if (!stopping) await processNext(userId, watch, () => stopping);
        } finally { processing = false; }
      }
      failures = 0;
    } catch (err) {
      if (!watch) throw err;
      console.error('Worker 오류:', getErrorMessage(err));
      failures++;
    }
    if (!watch || stopping) break;
    await new Promise(resolve => setTimeout(resolve, Math.min(30000, 4000 * (1 + failures))));
  } while (!stopping);
}

async function claimReadyRun(userId: string) {
  const { data: next, error } = await supabase.from('ai_generation_runs')
    .select('id,settings').eq('user_id', userId).eq('status', 'queued')
    .contains('settings', { studio_auto: true })
    .order('created_at').order('id').limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  if (!next) return null;

  // Persist a local receipt before the atomic claim, including if its response is lost.
  const ticket = begin(userId, next.id);
  const claim = await supabase.from('ai_generation_runs')
    .update({ status: 'processing', started_at: new Date().toISOString(),
      settings: { ...next.settings, studio_attempt: ticket.token },
      completed_at: null, error_message: null })
    .eq('id', next.id).eq('user_id', userId).eq('status', 'queued')
    .contains('settings', { studio_auto: true }).select('*').maybeSingle();
  if (claim.error) throw new Error(claim.error.message);
  if (!claim.data) { forget(ticket); return null; }
  return { row: claim.data, ticket };
}

async function processNext(userId: string, watch: boolean, stopping: () => boolean) {
  let claimed;
  let ticket: Ticket | undefined;
  let videoStarted = false;
  if (watch) {
    const owned = await claimReadyRun(userId);
    claimed = owned?.row;
    ticket = owned?.ticket;
  } else {
    const { data, error } = await supabase.rpc('claim_next_ai_generation_run');
    if (error) throw new Error(error.message);
    claimed = Array.isArray(data) ? data[0] : data;
  }
  if (!claimed) {
    if (!watch) console.log('선점할 대기 작업이 없습니다.');
    return;
  }

  console.log('\n=== 작업 선점 성공 ===');
  console.log({
    id: claimed.id,
    generation_id: claimed.generation_id,
    run_number: claimed.run_number,
    status: claimed.status,
  });

  try {
    if (stopping()) throw new Error('종료 요청으로 생성 전 중단했습니다.');
    if (claimed.settings?.studio_preparing) throw new Error('참조 이미지 저장 중입니다.');
    const { data: generation, error: generationError } =
      await supabase
        .from('ai_generations')
        .select('id, title, modality, project_id')
        .eq('id', claimed.generation_id)
        .eq('user_id', userId)
        .maybeSingle();

    if (generationError) {
      throw new Error(
        `생성 요청 조회 실패: ${generationError.message}`,
      );
    }

    if (!generation) {
      throw new Error('연결된 생성 요청을 찾을 수 없습니다.');
    }

    if (generation.modality !== 'image' && generation.modality !== 'video') {
      throw new Error('Unsupported generation modality: ' + generation.modality);
    }

    if (!generation.project_id) {
      throw new Error('프로젝트 ID가 없습니다.');
    }

    const outputCount = Number(
      claimed.requested_output_count,
    );

    if (
      !Number.isInteger(outputCount) ||
      outputCount < 1 ||
      outputCount > 100
    ) {
      throw new Error('잘못된 이미지 생성 수량입니다.');
    }

    const prompt = String(claimed.prompt ?? '');

    if (!prompt.trim()) {
      throw new Error('생성 프롬프트가 비어 있습니다.');
    }

    if (generation.modality === 'video') {
      if (claimed.settings?.paid_video_run !== claimed.id ||
          claimed.settings?.paid_video_model !== 'kling-video/v2.5-turbo/standard/image-to-video' ||
          claimed.settings?.paid_video_seconds !== 5) {
        throw new Error('유료 영상 승인이 없습니다. 화면에서 비용을 확인하고 다시 요청하세요.');
      }
      if (outputCount !== 1) {
        throw new Error('Video generation requires exactly one output.');
      }

      videoStarted = true;
      await processVideoGeneration(
        claimed.id,
        generation.id,
        generation.project_id,
        userId,
        prompt,
        ticket,
      );
    } else {
      // 한글 프롬프트는 LM Studio로 영어 변환 → 변환 모델을 내려 VRAM 확보
      console.log('\n=== 프롬프트 준비 ===');
      const editing=claimed.settings?.image_engine==='qwen_edit_2511';
      const brief = claimed.settings?.scene_draft;
      let imagePrompt = prompt;
      if (brief) {
        if (!brief.action || typeof brief.action !== 'string') throw Error('쇼트 연출 내용이 없습니다.');
        try {
          imagePrompt = await draftEnglish({
            mode: editing ? 'edit' : 'image',
            action: brief.action, appearance: brief.appearance, previousAction: brief.previousAction,
            framing: brief.framing, location: brief.location, time: brief.time,
          });
        } catch {
          throw Error('쇼트 영문 초안 작성 실패 · LM Studio와 Qwen3-8B, 연출 내용을 확인하세요.');
        }
        // Retries after rendering errors reuse the English prompt.
        const settings = { ...claimed.settings, source_prompt: prompt };
        delete settings.scene_draft;
        const saved = await supabase.from('ai_generation_runs')
          .update({prompt:imagePrompt, settings}).eq('id',claimed.id).eq('user_id',userId)
          .eq('status','processing').select('id').maybeSingle();
        if (saved.error || !saved.data) throw Error('쇼트 영문 프롬프트 저장 실패');
      }
      const editText = !brief && editing && /[가-힣]/.test(prompt)
        ? await draftEnglish({mode:'edit',notes:prompt}) : imagePrompt;
      const resolvedPrompt = editing || brief
        ? {text:editText,translated:false as const,model:'',removedFillers:[] as string[]}
        : await resolvePromptForComfy(prompt);

      if (resolvedPrompt.translated) {
        console.log(`한글 → 영어 변환 완료 (모델: ${resolvedPrompt.model})`);
        console.log('변환 결과:', resolvedPrompt.text);

        if (resolvedPrompt.removedFillers.length > 0) {
          console.log('자동 제거:', resolvedPrompt.removedFillers.join(', '));
        }

        try {
          const unload = await unloadTranslationModel();
          console.log(unload.message);
        } catch (unloadError) {
          console.warn(
            '변환 모델 내리기 실패 (이미지 생성이 느려질 수 있음):',
            getErrorMessage(unloadError),
          );
        }
      } else {
        console.log('영어 프롬프트를 그대로 사용합니다.');
      }

      const comfyPrompt = resolvedPrompt.text;
      console.log('\n=== 이미지 생성 시작 ===');
      console.log({
        title: generation.title,
        outputCount,
        projectId: generation.project_id,
      });
      const referenceFilename = await loadReferenceImage(
    claimed.id,
    generation.project_id,
    userId,
  );

      for (let index = 1; index <= outputCount; index++) {
        console.log(
          `\n=== 이미지 ${index}/${outputCount} 생성 ===`,
        );

        const promptId = await submitImageGeneration(
    comfyPrompt,
    undefined,
    referenceFilename,
    claimed.settings?.aspect_ratio ?? '1:1',
    editing,
  );

        track(ticket, { kind: 'image', id: promptId, index });
        console.log('ComfyUI 작업 ID:', promptId);

        const images = await waitForGeneratedImages(promptId);

        await saveGeneratedOutput(
          images[0],
          index,
          claimed.id,
          generation.id,
          generation.project_id,
          userId,
          promptId,
          ticket,
        );
      }
    }

  } catch (error) {
    const message = getErrorMessage(error);
    if (deferLookup(ticket, message)) {
      console.warn('일시적 연결 오류 · 기존 요청 결과를 다시 확인합니다.', claimed.id);
      return;
    }
    const note = ticket?.source?.kind === 'video'
      ? ' · Higgsfield 요청 ID ' + ticket.source.id + ' · 재실행 전 처리 내역과 비용을 확인하세요.'
      : videoStarted ? ' · 재실행 전 Higgsfield 처리 내역과 비용을 확인하세요.' : '';
    console.error('Generation failed:', message);
    await finish(userId, claimed.id, ticket, message + note);
    if (!watch) throw error;
    return;
  }
  // Do not mark a successful generation failed if only the final acknowledgement was lost.
  if (await finish(userId, claimed.id, ticket)) {
    console.log('Generation complete:', claimed.id);
  }
}

main().catch((error: unknown) => {
  console.error('\nWorker 실행 실패:', error);
  process.exitCode = 1;
});
