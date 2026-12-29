import { supabase } from '@/lib/supabase';
import { registerGeneratedOutput } from '@/lib/media';
import type { MediaAsset } from '@/lib/types';

export type Scope = {
  userId: string; projectId: string; scriptId: string; sceneId: string; shotId: string;
};
type Output = Parameters<typeof registerGeneratedOutput>[0]['output'];
export type Candidate = Output & { run_id: string; created_at: string; output_index: number };
export const pageSize = 12;

function query(scope: Scope, kind: 'image'|'video') {
  return supabase.from('ai_generation_outputs').select(`
    id, run_id, output_index, created_at, output_type, status, is_selected, file_name,
    mime_type, file_size, width, height, duration_seconds, bucket_id, storage_path, media_asset_id,
    ai_generation_runs!inner(id, ai_generations!inner(id))
  `).eq('user_id',scope.userId).eq('output_type',kind).eq('status','available')
    .eq('bucket_id','studio-assets').not('storage_path','is',null)
    .contains('ai_generation_runs.settings',{shot_id:scope.shotId})
    .eq('ai_generation_runs.ai_generations.project_id',scope.projectId)
    .eq('ai_generation_runs.ai_generations.script_id',scope.scriptId)
    .eq('ai_generation_runs.ai_generations.scene_id',scope.sceneId)
    .eq('ai_generation_runs.ai_generations.modality',kind);
}

export async function candidates(scope: Scope, page: number, signal: AbortSignal, kind: 'image'|'video'='image') {
  const start = page * pageSize;
  const {data,error} = await query(scope,kind).order('created_at',{ascending:false})
    .order('id',{ascending:false}).range(start,start+pageSize).abortSignal(signal);
  if (error) throw Error('후보를 불러오지 못했어요. ' + error.message);
  return {items:data.slice(0,pageSize) as Candidate[], more:data.length>pageSize};
}

export async function adoptCandidate(scope: Scope, picked: Candidate, kind: 'image'|'video'='image'): Promise<MediaAsset> {
  // Recheck ownership, shot and the library link after the user confirms.
  const current = await query(scope,kind).eq('id',picked.id).eq('run_id',picked.run_id).maybeSingle();
  const row = current.data as Candidate|null;
  if (current.error || !row || row.output_type!==kind || picked.output_type!==kind || row.storage_path !== picked.storage_path ||
      (picked.media_asset_id && picked.media_asset_id !== row.media_asset_id)) {
    throw Error('후보 정보가 변경됐어요. 새로고침해 주세요.');
  }
  if (row.media_asset_id) {
    const asset = await supabase.from('media_assets').select('*')
      .eq('id',row.media_asset_id).eq('user_id',scope.userId).eq('project_id',scope.projectId)
      .eq('source_run_id',row.run_id).eq('asset_status','active')
      .eq('bucket_id','studio-assets').eq('media_type',kind).maybeSingle();
    if (asset.error || !asset.data) throw Error('등록한 미디어를 사용할 수 없어요. 미디어 라이브러리를 확인하세요.');
    return asset.data as MediaAsset;
  }
  const mark = (value:boolean) => supabase.from('ai_generation_outputs')
    .update({is_selected:value, updated_at:new Date().toISOString()})
    .eq('id',row.id).eq('user_id',scope.userId).eq('run_id',row.run_id)
    .eq('status','available').is('media_asset_id',null).eq('is_selected',!value)
    .select('id').maybeSingle();
  if (!row.is_selected) {
    const saved = await mark(true);
    if (saved.error || !saved.data) throw Error('선택 상태가 바뀌었어요. 새로고침해 주세요.');
  }
  try {
    return await registerGeneratedOutput({...scope,runId:row.run_id,output:{...row,is_selected:true}});
  } catch (error) {
    if (!row.is_selected) await mark(false);
    throw error;
  }
}
