import type { MediaAsset, Script } from './types';
import { supabase } from './supabase';
import { createMediaSignedUrl } from './media';

type Asset = Pick<MediaAsset, 'id' | 'name' | 'project_id' | 'storage_path' | 'file_size'>;
export type ProjectTrack = { name: string; path: string; volume: number };
export const audioLimit = 255 * 1024 ** 2;
export const sizeMessage = '255MB 이하의 오디오 파일을 선택해 주세요.';

// Only the asset id and volume live in the script. Resolve the current, active file each time.
export async function audioAssets(scope: Pick<Script,'project_id'|'user_id'>, signal: AbortSignal, id?: string) {
  let query = supabase.from('media_assets')
    .select('id,name,project_id,storage_path,file_size')
    .eq('user_id', scope.user_id).eq('asset_status','active').eq('bucket_id','studio-assets')
    .in('media_type',['audio','music']).or('project_id.eq.'+scope.project_id+',project_id.is.null');
  if (id) query = query.eq('id', id);
  const { data, error } = await query.order('created_at',{ ascending:false })
    .abortSignal(AbortSignal.any([signal,AbortSignal.timeout(20000)]));
  if (error || !data) throw Error('오디오 목록을 불러오지 못했어요. 연결을 확인하고 다시 시도해 주세요.');
  return (data as Asset[]).filter(a => a.storage_path && (a.project_id === null || a.project_id === scope.project_id));
}

export async function projectTrack(script: Script, signal: AbortSignal): Promise<ProjectTrack | null> {
  const setting = script.content.projectAudio;
  if (!setting || setting.volume === 0) return null;
  const { assetId, volume } = setting;
  if (!assetId || !Number.isInteger(volume) || volume < 1 || volume > 100)
    throw Error('프로젝트 오디오에서 파일과 볼륨을 다시 설정해 주세요.');
  const file = (await audioAssets(script, signal, assetId)).find(a => a.id === assetId);
  if (!file) throw Error('저장한 음원을 찾을 수 없어요. 프로젝트 오디오에서 다른 파일이나 무음을 선택해 주세요.');
  if ((file.file_size ?? 0) > audioLimit) throw Error(sizeMessage);
  return { name:file.name, path:file.storage_path, volume };
}

export async function audioBlob(track: ProjectTrack, signal: AbortSignal) {
  try {
    const url = await createMediaSignedUrl(track.path);
    const response = await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])});
    if (!response.ok) throw Error();
    if (Number(response.headers.get('content-length')) > audioLimit) throw RangeError();
    const file = await response.blob();
    if (file.size > audioLimit) throw RangeError();
    if (!file.size) throw Error();
    return file;
  } catch (error) {
    signal.throwIfAborted();
    throw Error(error instanceof RangeError ? sizeMessage : '음원을 불러오지 못했어요. 미디어 라이브러리에서 원본을 확인해 주세요.');
  }
}

// One player for the whole project. Use the edit clock, never a source clip's trim offset.
export function timelineAudio(track: ProjectTrack, failed: () => void) {
  const audio = new Audio();
  audio.volume = track.volume / 100;
  audio.preload = 'auto';
  let active = true, broken = false;
  let target: number | null = 0;
  function fail() {
    if (!active || broken) return;
    broken = true;
    audio.pause();
    failed();
  }
  audio.onerror = fail;
  void createMediaSignedUrl(track.path).then(url => {
    if (active) audio.src = url;
  }).catch(fail);
  return {
    seek(seconds: number) { target = seconds; },
    pause() { audio.pause(); },
    ready(seconds: number) {
      if (broken || audio.readyState < 1) return false;
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) { fail(); return false; }
      if (target !== null) {
        const to = Math.min(target, audio.duration);
        target = null;
        if (Math.abs(audio.currentTime - to) > 0.001) audio.currentTime = to;
      }
      return seconds >= audio.duration || (!audio.seeking && audio.readyState >= 2);
    },
    playAt(seconds: number) {
      if (!active || broken) return;
      if (seconds >= audio.duration) { audio.pause(); return; }
      // Keep normal cut transitions continuous. Only seek after a stall or perceptible drift.
      if (Math.abs(audio.currentTime - seconds) > 0.10) audio.currentTime = seconds;
      if (audio.paused && !audio.ended) {
        void audio.play().catch(error => { if (error.name !== 'AbortError') fail(); });
      }
    },
    dispose() {
      active = false;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    },
  };
}
