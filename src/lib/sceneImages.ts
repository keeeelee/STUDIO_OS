import { supabase } from '@/lib/supabase';
import type { ScriptScene, ScriptShot } from '@/lib/types';

export type SceneKey = { uid: string; projectId: string; scriptId: string; sceneId: string };
export type Person = { id: string; name: string; visual_reference: string | null; reference_asset_id: string | null };
export type Choice = { personId: string; referenceId: string; checked: boolean };
type Run = { status: string; settings: {shot_id?: string} | null };
const live = new Set(['queued', 'pending', 'processing']);

export async function readScene(key: SceneKey) {
  const project = await supabase.from('projects').select('ip_id,aspect_ratio')
    .eq('user_id', key.uid).eq('id', key.projectId).single();
  if (project.error) throw project.error;
  const ip = project.data.ip_id;
  const people = ip ? await supabase.from('characters')
    .select('id,name,visual_reference,reference_asset_id')
    .eq('user_id', key.uid).eq('ip_id', ip).order('name') : {data: [], error: null};
  if (people.error) throw people.error;
  return { people: (people.data ?? []) as Person[], ratio: project.data.aspect_ratio ?? '1:1' };
}

// Scope by script and scene as well as shot so copied scenes cannot share a queue.
export async function readRuns(key: SceneKey) {
  const active = new Set<string>();
  const ready = new Set<string>();
  const size = 200;
  for (let start = 0; ; start += size) {
    const {data, error} = await supabase.from('ai_generation_runs')
      .select('status,settings,ai_generations!inner(project_id,script_id,scene_id,modality)')
      .eq('user_id', key.uid).eq('ai_generations.project_id', key.projectId)
      .eq('ai_generations.script_id', key.scriptId).eq('ai_generations.scene_id', key.sceneId)
      .eq('ai_generations.modality', 'image').in('status', [...live, 'succeeded'])
      .order('created_at', {ascending:false}).order('id').range(start, start + size - 1);
    if (error) throw error;
    for (const run of (data ?? []) as Run[]) {
      const id = run.settings?.shot_id;
      if (id) (live.has(run.status) ? active : ready).add(id);
    }
    if (!data || data.length < size) break;
  }
  return {active, ready};
}

export function initialChoice(scene: ScriptScene, shot: ScriptShot, people: Person[], hasResult: boolean): Choice {
  const matches = people.filter(p => scene.characters.length === 1 && p.name.trim() === scene.characters[0].trim());
  const person = matches.length === 1 ? matches[0] : undefined;
  return {
    personId: person?.id ?? '',
    referenceId: shot.imageId || person?.reference_asset_id || '',
    checked: !!shot.description.trim() && !shot.imageId && !shot.videoId && !hasResult,
  };
}

export type Job = {
  shot: ScriptShot; number: number; person?: Person; referenceId: string;
};
export async function enqueueImage(key: SceneKey, scene: ScriptScene, ratio: string, job: Job) {
  const { shot, number, person, referenceId } = job;
  const action = shot.description.trim();
  if (!action || !['1:1','16:9','9:16'].includes(ratio)) throw Error('연출 내용과 화면비를 확인하세요.');
  const draft = {
    action, framing: shot.framing, location: scene.location, time: scene.time,
    previousAction: (scene.characters?.length??0)>1 ? undefined
      : scene.shots?.[scene.shots.findIndex(s=>s.id===shot.id)-1]?.description?.slice(-480),
    appearance: person?.visual_reference?.trim() || '',
  };
  const prompt = [draft.location, draft.time, draft.framing, action, draft.appearance].filter(Boolean).join(' · ');
  const settings = {
    studio_auto: true, shot_id: shot.id, aspect_ratio: ratio, scene_draft: draft,
    ...(person ? {character_id: person.id} : {}),
    ...(referenceId ? {image_engine:'qwen_edit_2511'} : {}),
  };
  const request = await supabase.from('ai_generations').insert({
    user_id:key.uid, project_id:key.projectId, script_id:key.scriptId, scene_id:key.sceneId,
    modality:'image', title:`씬 ${scene.scene_number} · 쇼트 ${number} · image`,
  }).select('id').single();
  if (request.error) throw request.error;
  const generationId = request.data.id;
  let runId: string;
  try {
    const run = await supabase.from('ai_generation_runs').insert({
      user_id:key.uid, generation_id:generationId, run_number:1, provider:'', model:'',
      status:'pending', prompt, requested_output_count:1,
      settings:{studio_preparing:true, shot_id:shot.id},
    }).select('id').single();
    if (run.error) throw run.error;
    runId = run.data.id;
    if (referenceId) {
      const input = await supabase.from('ai_generation_inputs').insert({
        user_id:key.uid, run_id:runId, media_asset_id:referenceId, input_role:'reference', position:0,
      });
      if (input.error) throw input.error;
    }
  } catch (error) {
    // Nothing has been released to the automatic worker yet.
    const cleanup = await supabase.from('ai_generations').delete()
      .eq('user_id',key.uid).eq('id',generationId).select('id').maybeSingle();
    if (cleanup.error || !cleanup.data) throw Error('입력 저장 실패 · 생성 요청 목록에서 대기 상태를 확인하세요.');
    throw error;
  }
  // Never delete or resubmit after a lost acknowledgement. The worker may already be running.
  const result = await supabase.from('ai_generation_runs').update({status:'queued', settings})
    .eq('user_id',key.uid).eq('id',runId).eq('status','pending')
    .contains('settings',{studio_preparing:true}).select('id').maybeSingle();
  if (result.error || !result.data) {
    // Only cancel a still-unpublished row. A queued/claimed job must be left alone.
    await supabase.from('ai_generation_runs').update({status:'cancelled'})
      .eq('user_id',key.uid).eq('id',runId).eq('status','pending').contains('settings',{studio_preparing:true});
    throw Error('등록 확인 실패 · 생성 요청 목록에서 상태를 확인하세요.');
  }
}
