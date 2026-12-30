import { supabase } from '@/lib/supabase';
import type { ScriptScene, ScriptShot } from '@/lib/types';
import { readScene, type SceneKey } from '@/lib/sceneImages';

export const model = 'kling-video/v2.5-turbo/standard/image-to-video';
export type Budget = { used:number; cap:number; price:number };
export type Plan = SceneKey & { scene:ScriptScene; ratio:string };
export type Past = { latest:string; active:boolean; status:string };
export type Item = {
  shot:ScriptShot; number:number; path:string; past?:Past; prompt:string;
};
export const usd = (units:number) => '$'+(units/10000).toFixed(4);

export async function budget(projectId:string):Promise<Budget>{
  const {data,error}=await supabase.rpc('studio_video_budget',{p_project:projectId});
  const units=(n:number)=>Math.round(n*10000);
  if(error || !data || ![data.used,data.cap,data.price].every(n=>Number.isFinite(n) &&
    n>=0 && Number.isSafeInteger(units(n)) && Math.abs(units(n)-n*10000)<0.001) || units(data.price)<1) {
    throw Error('예산과 단가를 확인하지 못해 등록을 차단했어요.');
  }
  return {used:units(data.used),cap:units(data.cap),price:units(data.price)};
}

export async function history(p:Plan) {
  const runs = new Map<string,Past>();
  for(let i=0; ;i+=200){
    const {data,error}=await supabase.from('ai_generation_runs')
      .select('id,status,settings,ai_generations!inner(project_id,script_id,scene_id,modality)')
      .eq('user_id',p.uid).eq('ai_generations.project_id',p.projectId)
      .eq('ai_generations.script_id',p.scriptId).eq('ai_generations.scene_id',p.sceneId)
      .eq('ai_generations.modality','video').order('created_at',{ascending:false})
      .order('id',{ascending:false}).range(i,i+199);
    if(error || !data)throw Error('영상 요청 기록을 불러오지 못했어요.');
    for(const r of data){
      const id=r.settings?.shot_id;
      if(typeof id!=='string')continue;
      const past=runs.get(id) ?? {latest:r.id,status:r.status,active:false};
      if(['pending','queued','processing'].includes(r.status))past.active=true;
      runs.set(id,past);
    }
    if(data.length<200)return runs;
  }
}

export function fits(width:number,height:number,ratio:string){
  const [w,h]=ratio.split(':').map(Number);
  return width>0 && height>0 && Math.abs(width*h/(height*w)-1)<0.001;
}

// Scope the appearance lookup to a single open batch. Never guess a character.
const batchAppearance=new WeakMap<Plan,Promise<string>>();
function appearanceFor(p:Plan){
  const names=p.scene.characters;
  if(names?.length!==1 || !names[0].trim())return Promise.resolve('');
  let appearance=batchAppearance.get(p);
  if(!appearance){
    appearance=readScene(p).then(({people})=>{
      const matches=people.filter(person=>person.name.trim()===names[0].trim());
      return matches.length===1 ? matches[0].visual_reference?.trim()??'' : '';
    }).catch(()=>{batchAppearance.delete(p);return '';});
    batchAppearance.set(p,appearance);
  }
  return appearance;
}

export async function draftVideo(p:Plan, item:Item, signal:AbortSignal) {
  const shots=p.scene.shots??[];
  const appearance=await appearanceFor(p);
  const previousAction=(p.scene.characters?.length??0)>1 ? undefined
    : shots[shots.findIndex(s=>s.id===item.shot.id)-1]?.description?.slice(-480);
  const body=JSON.stringify({userId:p.uid,mode:'video',action:item.shot.description,
    appearance,previousAction,
    framing:item.shot.framing,camera:item.shot.camera,location:p.scene.location,time:p.scene.time});
  let res:Response;
  // A queue poll briefly marks the draft server busy. Only repeat a local 409, never a paid request.
  for(let attempt=0;;attempt++){
    try{
      res=await fetch('http://127.0.0.1:48731/draft',{method:'POST',redirect:'error',
        headers:{'Content-Type':'application/json'},body,signal:AbortSignal.any([signal,AbortSignal.timeout(105000)])});
    }catch{throw Error('자동 대기 Worker와 LM Studio 연결을 확인하세요.');}
    if(res.status!==409 || attempt>=2)break;
    await new Promise(resolve=>setTimeout(resolve,800));
  }
  const data=await res.json();
  if(!res.ok || typeof data.text!=='string' || !isEnglish(data.text))
    throw Error(data.error || '영문 초안을 만들지 못했어요.');
  return data.text.trim() as string;
}
export function isEnglish(prompt:string){
  return /[a-z]{2}/i.test(prompt) && !/[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(prompt);
}

function changed(a:ScriptShot,b:ScriptShot|undefined){
  return !b || a.id!==b.id || a.imageId!==b.imageId || a.videoId!==b.videoId ||
    a.description!==b.description || a.framing!==b.framing || a.camera!==b.camera;
}
async function preflight(p:Plan, rows:Item[], quote:Budget){
  const [fresh,old,script,project]=await Promise.all([
    budget(p.projectId),history(p),
    supabase.from('scripts').select('content').eq('user_id',p.uid).eq('project_id',p.projectId).eq('id',p.scriptId).single(),
    supabase.from('projects').select('aspect_ratio').eq('user_id',p.uid).eq('id',p.projectId).single(),
  ]);
  if(fresh.price!==quote.price || fresh.cap!==quote.cap || fresh.used!==quote.used)
    throw Error('단가 또는 예산이 변경됐어요. 창을 다시 열어 확인하세요.');
  if(fresh.used + fresh.price*rows.length>fresh.cap)throw Error('월 예산을 초과해 차단했어요.');
  const scene=(script.data?.content?.scenes as ScriptScene[]|undefined)?.find(s=>s.id===p.sceneId);
  if(script.error || project.error || !scene || scene.location!==p.scene.location || scene.time!==p.scene.time ||
      scene.scene_number!==p.scene.scene_number || project.data?.aspect_ratio!==p.ratio ||
      rows.some(r=>changed(r.shot,scene.shots?.[r.number-1])))
    throw Error('저장한 대본이나 화면비가 달라요. 대본 저장 후 다시 열어 주세요.');
  for(const row of rows){
    const latest=old.get(row.shot.id);
    if(latest?.active || latest?.latest!==row.past?.latest)
      throw Error('쇼트 '+row.number+'의 요청 기록이 바뀌었어요. 창을 다시 열어 확인하세요.');
  }
  const ids=[...new Set(rows.map(r=>r.shot.imageId!))];
  const images=await supabase.from('media_assets').select('id,storage_path').in('id',ids)
    .eq('user_id',p.uid).eq('project_id',p.projectId).eq('media_type','image')
    .eq('asset_status','active').eq('bucket_id','studio-assets');
  if(images.error || rows.some(r=>!images.data?.some(a=>a.id===r.shot.imageId && a.storage_path===r.path)))
    throw Error('기준 이미지가 변경됐거나 사용할 수 없어요.');
}

async function enqueue(p:Plan,row:Item,price:number,batch:string){
  const id=crypto.randomUUID(), generation=crypto.randomUUID();
  const request=await supabase.from('ai_generations').insert({
    id:generation,user_id:p.uid,project_id:p.projectId,script_id:p.scriptId,scene_id:p.sceneId,
    title:`씬 ${p.scene.scene_number} · 쇼트 ${row.number} · video`,modality:'video',
  });
  if(request.error)throw Error('영상 요청을 저장하지 못했어요.');
  try{
    const run=await supabase.from('ai_generation_runs').insert({
      id,user_id:p.uid,generation_id:generation,run_number:1,status:'pending',prompt:row.prompt.trim(),
      requested_output_count:1,settings:{studio_preparing:true,shot_id:row.shot.id},
    });
    if(run.error)throw run.error;
    const input=await supabase.from('ai_generation_inputs').insert({
      user_id:p.uid,run_id:id,media_asset_id:row.shot.imageId,input_role:'reference',position:0,
    });
    if(input.error)throw input.error;
  }catch{
    // No approval fields have been published yet.
    const cleanup=await supabase.from('ai_generations').delete().eq('user_id',p.uid).eq('id',generation);
    throw Error(cleanup.error?'미완성 요청이 있어요. 요청 목록을 확인하세요.':'기준 이미지 연결 전에 등록이 중단됐어요.');
  }
  const ready=await supabase.from('ai_generation_runs').update({status:'queued', settings:{
    studio_auto:true,shot_id:row.shot.id,aspect_ratio:p.ratio,video_batch_id:batch,
    paid_video_run:id,paid_video_model:model,paid_video_seconds:5,estimated_usd:price/10000,
  }}).eq('user_id',p.uid).eq('id',id).eq('status','pending').contains('settings',{studio_preparing:true})
    .select('id').maybeSingle();
  if(ready.error || ready.data?.id!==id){
    // A lost response can mean the job was already claimed. Never release a second time.
    await supabase.from('ai_generation_runs').update({status:'cancelled'})
      .eq('user_id',p.uid).eq('id',id).eq('status','pending').contains('settings',{studio_preparing:true});
    if(ready.error?.message.includes('STUDIO_VIDEO_BUDGET_LIMIT'))throw Error('월 예산 한도에 도달했어요.');
    throw Error('등록 여부가 불확실해요. 재등록 전 생성 요청 목록과 Higgsfield 기록을 확인하세요.');
  }
}

export async function approveBatch(p:Plan,rows:Item[],quote:Budget,onSent:(n:number)=>void,signal:AbortSignal){
  if(!rows.length || new Set(rows.map(r=>r.shot.id)).size!==rows.length ||
    rows.some(r=>!r.shot.imageId || !r.path || !r.shot.description.trim() || !isEnglish(r.prompt) || r.past?.active))
    throw Error('선택한 쇼트와 영문 프롬프트를 다시 확인하세요.');
  const submit=async()=>{
    await preflight(p,rows,quote);
    const total=quote.price*rows.length;
    const summary=[
      '씬 '+p.scene.scene_number+' · 쇼트 '+rows.map(r=>r.number).join(', '),
      'Kling 2.5 Turbo Standard · 5초 영상 '+rows.length+'개',
      '이번 요청 예상 '+usd(total)+' · 승인 후 월 예상 '+usd(quote.used+total)+' / '+usd(quote.cap),
      '기준 이미지와 영문 프롬프트를 Higgsfield에 전송합니다.',
      rows.some(r=>r.past || r.shot.videoId)?'기존 영상 또는 요청이 있는 쇼트도 새로 과금될 수 있어요.':'',
      '실제 요금은 달라질 수 있어요. Worker가 실행할 위 유료 요청을 승인할까요?',
    ].filter(Boolean).join('\n');
    if(signal.aborted || !window.confirm(summary))return false;
    const batch=crypto.randomUUID();
    try{
      for(const row of rows){
        if(signal.aborted)throw Error('창이 닫혀 남은 쇼트 등록을 중지했어요.');
        try{await enqueue(p,row,quote.price,batch);}
        catch(e){throw Error('쇼트 '+row.number+'에서 중단 · '+(e instanceof Error?e.message:'요청 목록을 확인하세요.'));}
        onSent(row.number);
      }
      return true;
    }finally{window.dispatchEvent(new Event('studio-budget'));}
  };
  return navigator.locks ? navigator.locks.request('studio-videos:'+p.uid, {ifAvailable:true}, lock=>{
    if(!lock)throw Error('다른 창에서 영상 등록을 진행 중이에요.');
    return submit();
  }) : submit();
}
