import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { createMediaSignedUrl } from '@/lib/media';
import type { MediaAsset, ScriptScene, ScriptShot } from '@/lib/types';

export type ShotAsset = Pick<MediaAsset,
  'id'|'name'|'media_type'|'metadata'|'storage_path'|'created_at'|'source_run_id'|'width'|'height'>;
type Size = {width:number; height:number};
type Reference = {run_id:string; media_asset_id:string};
type State = 'ok'|'pending'|'unknown'|'warning';
type Check = {state:State; label:string; details:string[]; checking?:boolean};

// Only record an observed pairing on a deliberate selection. Never modify a trim here.
export function trackSelection(before:ScriptShot, next:ScriptShot):ScriptShot {
  if(before.imageId===next.imageId && before.videoId===next.videoId)return next;
  if(!next.videoId)return {...next,videoPair:undefined};
  const sameClip=before.videoId===next.videoId;
  if(sameClip && before.videoPair?.videoId===next.videoId)return next;
  return {...next,videoPair:{videoId:next.videoId,imageId:(sameClip?before.imageId:next.imageId)??null}};
}

function size(width:number|null, height:number|null):Size|null {
  return width && height && width>0 && height>0 && Number.isFinite(width+height)
    ? {width,height} : null;
}

export function ratioMismatch(frame:Size, target:string) {
  const [w,h]=target.split(':').map(Number);
  // Allow a pixel of rounding and small codec alignment differences.
  return Math.abs(frame.width*h-frame.height*w)>Math.max(w,h,frame.height*w*0.005);
}

function describe(frame:Size) {
  const ratio=['16:9','9:16','1:1'].find(r=>!ratioMismatch(frame,r));
  const pixels=frame.width+'×'+frame.height;
  return ratio ? ratio+' ('+pixels+')' : pixels;
}

// undefined means in progress, null means unavailable. Only an explicit mismatch is a warning.
export function inspect(shot:ScriptShot, target:string, video:ShotAsset, source:string|null|undefined,
  frame:Size|null|undefined, images:Map<string,ShotAsset>):Check {
  const warnings:string[]=[], notes:string[]=[];
  let label='';
  const pair=shot.videoPair?.videoId===video.id ? shot.videoPair : undefined;
  if(source && source!==shot.imageId){
    const original=images.get(source)?.name;
    label=shot.imageId?'기준 이미지 다름':'기준 이미지 미지정';
    warnings.push((shot.imageId?'현재 기준 이미지와 영상 생성에 쓴 이미지가 달라요.':'영상 생성에 쓴 기준 이미지가 해제됐어요.')
      +(original?' 생성 당시 · '+original:''));
  }else if(source===null && pair && pair.imageId!==(shot.imageId??null)){
    label='기준 이미지 변경';
    warnings.push('이 영상이 선택된 상태에서 기준 이미지가 바뀌었어요. 영상과 편집 구간은 유지돼요.');
  }else if(shot.imageId && !images.has(shot.imageId)){
    label='이미지 확인';
    warnings.push('선택한 기준 이미지를 프로젝트에서 찾을 수 없어요.');
  }
  if(source===null && video.source_run_id)notes.push('영상 생성에 쓴 기준 이미지를 확인할 수 없어요.');
  if(frame && ratioMismatch(frame,target)){
    label=label?'기준·화면비 확인':'화면비 불일치';
    warnings.push('채택 영상 '+describe(frame)+' · 프로젝트 '+target);
  }
  if(frame===null)notes.push('영상의 화면비를 읽지 못했어요.');
  const details=[...warnings,...notes];
  if(warnings.length)return {state:'warning',label,details,checking:source===undefined||frame===undefined};
  if(source===undefined || frame===undefined)return {state:'pending',label:'영상 확인 중',details};
  if(notes.length)return {state:'unknown',label:'영상 미확인',details};
  return {state:'ok',label:'영상 ✓',details};
}

function readSize(path:string, signal:AbortSignal):Promise<Size|null> {
  return new Promise(resolve=>{
    const video=document.createElement('video');
    let active=true;
    const stop=()=>finish(null);
    const timer=window.setTimeout(stop,12000);
    function finish(value:Size|null){
      if(!active)return;
      active=false;
      window.clearTimeout(timer);
      signal.removeEventListener('abort',stop);
      video.onloadedmetadata=video.onerror=null;
      video.removeAttribute('src');
      video.load();
      resolve(value);
    }
    if(signal.aborted){stop();return;}
    signal.addEventListener('abort',stop,{once:true});
    video.preload='metadata';
    video.muted=true;
    video.onloadedmetadata=()=>finish(size(video.videoWidth,video.videoHeight));
    video.onerror=stop;
    createMediaSignedUrl(path).then(url=>{if(active)video.src=url;}).catch(stop);
  });
}

// A run must have exactly one reference. Never infer it from timestamps or filenames.
export function oneReference(rows:Reference[], run:string) {
  const matches=rows.filter(r=>r.run_id===run);
  return matches.length===1 ? matches[0].media_asset_id||null : null;
}

export function useShotVideoChecks(assets:ShotAsset[], scenes:ScriptScene[]) {
  const index=useMemo(()=>{
    const images=new Map<string,ShotAsset>(), videos=new Map<string,ShotAsset>();
    for(const a of assets)(a.media_type==='video'?videos:images).set(a.id,a);
    return {images,videos};
  },[assets]);
  const current=new Set<string>();
  for(const scene of scenes)for(const s of scene.shots??[])if(s.videoId)current.add(s.videoId);
  const runs=new Set<string>(), paths=new Set<string>();
  for(const id of current){
    const video=index.videos.get(id);
    if(!video)continue;
    if(video.source_run_id)runs.add(video.source_run_id);
    if(!size(video.width,video.height))paths.add(video.storage_path);
  }
  // Stable keys avoid repeating I/O when a description, image, order or trim changes.
  const runKey=JSON.stringify([...runs].sort()), pathKey=JSON.stringify([...paths].sort());
  const [refs,setRefs]=useState(new Map<string,string|null>());
  const [sizes,setSizes]=useState(new Map<string,Size|null>());

  useEffect(()=>{
    const controller=new AbortController();
    const ids:string[]=JSON.parse(runKey);
    async function read(){
      for(let i=0;i<ids.length;i+=40){
        const batch=ids.slice(i,i+40);
        let rows:Reference[]=[];
        try{
          const result=await supabase.from('ai_generation_inputs').select('run_id,media_asset_id')
            .eq('input_role','reference').in('run_id',batch)
            .abortSignal(AbortSignal.any([controller.signal,AbortSignal.timeout(12000)]));
          if(!result.error)rows=result.data??[];
        }catch{ /* Missing data never confirms a match. */ }
        if(controller.signal.aborted)return;
        setRefs(prev=>{
          const next=new Map(prev);
          for(const id of batch)next.set(id,oneReference(rows,id));
          return next;
        });
      }
    }
    void read();
    return ()=>controller.abort();
  },[runKey]);

  // Only inspect selected clips with missing dimensions. Share the result across shots.
  const measuredPaths=useRef(new Set<string>());
  useEffect(()=>{
    const controller=new AbortController();
    const queue=(JSON.parse(pathKey) as string[]).filter(path=>!measuredPaths.current.has(path));
    async function probe(){
      while(queue.length && !controller.signal.aborted){
        const path=queue.shift()!;
        const measured=await readSize(path,controller.signal);
        if(controller.signal.aborted)return;
        if(measured)measuredPaths.current.add(path);
        setSizes(prev=>new Map(prev).set(path,measured));
      }
    }
    void probe();
    void probe();
    return ()=>controller.abort();
  },[pathKey]);

  return (shot:ScriptShot, ratio:string)=>{
    const video=shot.videoId && index.videos.get(shot.videoId);
    if(!video)return;
    const source=video.source_run_id ? refs.get(video.source_run_id) : null;
    const frame=size(video.width,video.height)??sizes.get(video.storage_path);
    return inspect(shot,ratio,video,source,frame,index.images);
  };
}
