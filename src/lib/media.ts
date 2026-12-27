
import { Upload } from 'tus-js-client';

import { supabase } from '@/lib/supabase';
import type { MediaAsset, MediaType } from '@/lib/types';

const STORAGE_BUCKET = 'studio-assets';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

interface UploadMediaOptions {
  userId: string;
  file: File;
  projectId?: string | null;
  scriptId?: string | null;
  sceneId?: string | null;
  mediaType?: MediaType;
  name?: string;
  description?: string;
  onProgress?: (uploadedBytes: number, totalBytes: number) => void;
}

function detectMediaType(file: File): MediaType {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return 'other';
}

function getStorageFolder(mediaType: MediaType): string {
  return mediaType === 'other' ? 'references' : `${mediaType}s`;
}

function sanitizeFileName(fileName: string): string {
  const sanitized = fileName
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(-120);

  return sanitized || 'file';
}

async function uploadWithProgress(
  file: File,
  storagePath: string,
  onProgress?: (uploadedBytes: number, totalBytes: number) => void,
): Promise<void> {
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError) throw sessionError;

  if (!session?.access_token) {
    throw new Error('로그인이 필요합니다.');
  }

  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: `${SUPABASE_URL.replace(/\/$/, '')}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: {
        authorization: `Bearer ${session.access_token}`,
        apikey: SUPABASE_ANON_KEY,
        'x-upsert': 'false',
      },
      metadata: {
        bucketName: STORAGE_BUCKET,
        objectName: storagePath,
        contentType: file.type || 'application/octet-stream',
        cacheControl: '3600',
      },
      chunkSize: 6 * 1024 * 1024,
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,

      onError(error) {
        reject(error);
      },

      onProgress(bytesUploaded, bytesTotal) {
        onProgress?.(bytesUploaded, bytesTotal);
      },

      onSuccess() {
        onProgress?.(file.size, file.size);
        resolve();
      },
    });

    upload.start();
  });
}

export async function uploadMedia({
  userId,
  file,
  projectId = null,
  scriptId = null,
  sceneId = null,
  mediaType,
  name,
  description = '',
  onProgress,
}: UploadMediaOptions): Promise<MediaAsset> {
  if (!userId) {
    throw new Error('로그인이 필요합니다.');
  }

  if (scriptId && !projectId) {
    throw new Error('스크립트에 연결하려면 프로젝트를 먼저 선택해야 합니다.');
  }

  const resolvedType = mediaType ?? detectMediaType(file);
  const folder = getStorageFolder(resolvedType);
  const safeName = sanitizeFileName(file.name);
  const uniqueName = `${crypto.randomUUID()}-${safeName}`;

  const storagePath = projectId
    ? `${userId}/${projectId}/${folder}/${uniqueName}`
    : `${userId}/references/${folder}/${uniqueName}`;

  await uploadWithProgress(file, storagePath, onProgress);

  const { data, error: insertError } = await supabase
    .from('media_assets')
    .insert({
      user_id: userId,
      project_id: projectId,
      script_id: scriptId,
      scene_id: sceneId,
      source_type: 'uploaded',
      media_type: resolvedType,
      name: name?.trim() || file.name,
      description,
      bucket_id: STORAGE_BUCKET,
      storage_path: storagePath,
      mime_type: file.type || 'application/octet-stream',
      file_size: file.size,
      metadata: {},
    })
    .select('*')
    .single();

  if (insertError) {
    await supabase.storage
      .from(STORAGE_BUCKET)
      .remove([storagePath]);

    throw new Error(`파일 정보 등록 실패: ${insertError.message}`);
  }

  return data as MediaAsset;
}

interface RegisterGeneratedOutputOptions {
  userId: string;
  projectId: string;
  scriptId?: string | null;
  sceneId?: string | null;
  runId: string;
  shotId?: string;
  output: {
    id: string;
    output_type: 'image' | 'video' | 'audio' | 'music';
    status: 'available' | 'failed';
    is_selected: boolean;
    file_name: string;
    mime_type: string;
    file_size: number | null;
    width: number | null;
    height: number | null;
    duration_seconds: number | null;
    bucket_id: string | null;
    storage_path: string | null;
    media_asset_id: string | null;
  };
}

export async function registerGeneratedOutput({
  userId,
  projectId,
  scriptId = null,
  sceneId = null,
  runId,
  shotId,
  output,
}: RegisterGeneratedOutputOptions): Promise<MediaAsset> {
  if (!userId || !projectId || !runId) {
    throw new Error('필수 연결 정보가 없습니다.');
  }

  if (output.status !== 'available' || !output.is_selected) {
    throw new Error('선택된 사용 가능한 출력만 등록할 수 있습니다.');
  }

  if (!output.bucket_id || !output.storage_path) {
    throw new Error('원본 출력 파일 경로가 없습니다.');
  }

  if (output.media_asset_id) {
    throw new Error('이미 Media Library에 등록된 출력입니다.');
  }

  const { data: sourceFile, error: downloadError } = await supabase.storage
    .from(output.bucket_id)
    .download(output.storage_path);

  if (downloadError) {
    throw new Error(`원본 파일 다운로드 실패: ${downloadError.message}`);
  }

  const mimeType = output.mime_type || 'application/octet-stream';
  const safeName = sanitizeFileName(output.file_name);
  const uniqueName = `${crypto.randomUUID()}-${safeName}`;
  const folder = getStorageFolder(output.output_type);
  const storagePath = `${userId}/${projectId}/${folder}/${uniqueName}`;

  const { error: uploadError } = await supabase.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, sourceFile, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`Media Library 파일 복사 실패: ${uploadError.message}`);
  }

  try {
    const { data: asset, error: insertError } = await supabase
      .from('media_assets')
      .insert({
        user_id: userId,
        project_id: projectId,
        script_id: scriptId,
        scene_id: sceneId,
        source_run_id: runId,
        source_type: 'generated',
        media_type: output.output_type,
        name: output.file_name,
        bucket_id: STORAGE_BUCKET,
        storage_path: storagePath,
        mime_type: mimeType,
        file_size: output.file_size ?? sourceFile.size,
        width: output.width,
        height: output.height,
        duration_seconds: output.duration_seconds,
        metadata: {
          source_output_id: output.id,
          ...(shotId ? { shot_id: shotId } : {}),
        },
      })
      .select('*')
      .single();

    if (insertError) throw insertError;

    const { data: linkedOutput, error: linkError } = await supabase
      .from('ai_generation_outputs')
      .update({
        media_asset_id: asset.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', output.id)
      .eq('user_id', userId)
      .eq('run_id', runId)
      .is('media_asset_id', null)
      .select('id')
      .maybeSingle();

    if (linkError) throw linkError;

    if (!linkedOutput) {
      throw new Error('출력 연결에 실패했습니다. 이미 등록됐거나 출력 기록이 변경됐을 수 있습니다.');
    }

    return asset as MediaAsset;
  } catch (error) {
    await supabase
      .from('media_assets')
      .delete()
      .eq('user_id', userId)
      .eq('storage_path', storagePath);

    await supabase.storage
      .from(STORAGE_BUCKET)
      .remove([storagePath]);

    throw error;
  }
}

export async function createMediaSignedUrl(
  storagePath: string,
  expiresIn = 3600,
): Promise<string> {
  const { data, error } = await supabase.storage
    .from(STORAGE_BUCKET)
    .createSignedUrl(storagePath, expiresIn);

  if (error) {
    throw new Error(`파일 URL 생성 실패: ${error.message}`);
  }

  return data.signedUrl;
}
