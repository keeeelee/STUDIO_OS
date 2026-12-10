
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
