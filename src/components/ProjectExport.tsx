import { useEffect, useMemo, useRef, useState } from 'react';
import { appendCaptions, sceneCaptions, verifyCaptions, type Cue } from '@/lib/captions';
import ProjectPreview from './ProjectPreview';
import { AlertTriangle, ArrowRight, Check, Clapperboard, Download, Loader2, Play, X } from 'lucide-react';
import { createMediaSignedUrl } from '@/lib/media';
import type { Script, ScriptScene } from '@/lib/types';
import { projectTrack, audioBlob, type ProjectTrack } from '@/lib/projectAudio';
import { exportReport, type ExportMedia } from './ExportCheck';

type Sound = { track: ProjectTrack | null; error?: string };
type Props = {
  script: Script;
  captions?: boolean;
  title: string;
  ratio: string;
  scenes: ScriptScene[];
  media: ExportMedia & { assets: { id:string; media_type:string; storage_path:string }[] };
  locate: (sceneId:string, shotId:string)=>void;
};
type Clip = { label:string; path:string; start:number; length:number; sceneId:string; shotId:string; description:string };
type Status = { message:string; done:number; count:number };
const seconds=(frames:number)=>Number((frames/24).toFixed(2))+'초';
const number=(value:number)=>String(value).padStart(2,'0');

// The script arrays are the edit order, including collapsed scenes.
export function projectPlan({ scenes, media, ratio, captions }:Pick<Props,'scenes'|'media'|'ratio'|'captions'>, sound:Sound={track:null}) {
  const cues:Cue[]=[];
  let offset=0, captionError='';
  const paths=new Map(media.assets.filter(a=>a.media_type==='video' && a.storage_path).map(a=>[a.id,a.storage_path]));
  const clips:Clip[]=[];
  const empty:number[]=[];
  const groups=scenes.flatMap(scene=>{
    const shots=scene.shots??[];
    if(!shots.length){empty.push(scene.scene_number);return [];}
    const missing=shots.flatMap((s,i)=>s.videoId && paths.has(s.videoId)?[]:[i+1]);
    const {issues}=exportReport({shots,media,ratio,missing});
    let frames=0;
    shots.forEach((s,i)=>{
      const trim=s.trim && s.trim.videoId===s.videoId ? s.trim : undefined;
      const start=trim?.start??0;
      const length=trim ? trim.end-trim.start : s.seconds && s.seconds>0 ? s.seconds : 5;
      const label='씬 '+scene.scene_number+' · 쇼트 '+number(i+1);
      const path=paths.get(s.videoId??'');
      if(!Number.isFinite(start)||start<0||start>3600||!Number.isFinite(length)||length<0.1-1e-6||length>120){
        if(path)issues.push({shotId:s.id,number:i+1,required:true,waiting:false,label:'재생 구간 확인',
          details:['스토리보드에서 시작 지점과 길이(0.1~120초)를 확인해 주세요.']});
        return;
      }
      frames+=Math.round(length*24);
      if(path)clips.push({label,path,start,length,sceneId:scene.id,shotId:s.id,description:s.description});
    });
    if(captions && frames>0){
      const track=sceneCaptions(scene.blocks??[],frames,ratio,offset);
      if(track.error&&!captionError)captionError='씬 '+scene.scene_number+' · '+track.error;
      for(const cue of track.cues)cues.push(cue);
    }
    offset+=frames;
    return [{id:scene.id,number:scene.scene_number,count:shots.length,frames,issues}];
  });
  const issues=groups.flatMap(g=>g.issues);
  return {clips,groups,empty,cues,captionError,track:sound.track,audioError:sound.error,frames:groups.reduce((sum,g)=>sum+g.frames,0),
    count:groups.reduce((sum,g)=>sum+g.count,0),
    blocked:!!sound.error || !!captionError || !!media.error || !clips.length || issues.some(i=>i.required),
    waiting:media.pending || issues.some(i=>i.waiting),
    review:!!(sound.track||issues.length||empty.length||cues.length)};
}
export type Plan=ReturnType<typeof projectPlan>;

function saveFile(blob:Blob,title:string){
  const base=title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').trim().slice(0,100) || 'STUDIO_OS';
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=base+'_전체.mp4';
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

const endpoint='/studio-project-export';
const headers={'X-Studio':'export'};
const maxBytes=255*1024**2;
async function render(clips:Clip[],ratio:string,signal:AbortSignal,progress:(s:Status)=>void,cues:Cue[],track:ProjectTrack|null){
  let frameOffset=0;
  const job=crypto.randomUUID();
  let part=0,bytes=0,done=0;
  const count=clips.length;
  const batch:{clip:Clip;blob:Blob}[]=[];
  const cache=new Map<string,Blob>();
  async function send(last:boolean):Promise<Blob|undefined>{
    const body=new FormData();
    body.set('job',job); body.set('ratio',ratio);
    body.set('part',String(part)); body.set('last',last?'1':'0');
    body.set('cuts',JSON.stringify(batch.map(({clip})=>[clip.start,clip.length])));
    batch.forEach(({blob},i)=>body.append('clip',blob,i+'.mp4'));
    const first=batch[0].clip.label,end=batch[batch.length-1].clip.label;
    const span=first===end ? first : first+' ~ '+end;
    progress({message:last?'최종 MP4 만드는 중':'영상 변환 중 · '+span,done:done+batch.length,count});
    const partFrames=batch.reduce((n,it)=>n+Math.round(it.clip.length*24),0);
    const subtitleBytes=await appendCaptions(body,cues,ratio,frameOffset,partFrames);
    if(bytes+subtitleBytes>maxBytes){
      if(batch.length<2)throw Error(span+' 자막 포함 용량이 255MB를 넘어요.');
      const rest=batch.splice(Math.floor(batch.length/2));
      bytes=batch.reduce((n,item)=>n+item.blob.size,0);
      await send(false);
      batch.push(...rest);
      bytes=rest.reduce((n,item)=>n+item.blob.size,0);
      return send(last);
    }
    const r=await fetch(endpoint,{method:'POST',headers,body,
      signal:AbortSignal.any([signal,AbortSignal.timeout(720000)])});
    const type=r.headers.get('content-type')?.split(';')[0];
    if(!r.ok || type!==(last?'video/mp4':'application/json')){
      if(r.status===409)throw Error('다른 내보내기가 진행 중이에요. 잠시 후 다시 시도해 주세요.');
      if(r.status===500)throw Error(span+' 처리 실패. 채택 영상과 편집 구간, FFmpeg 설치를 확인해 주세요.');
      throw Error('STUDIO OS 개발 서버를 다시 실행하고 시도해 주세요.');
    }
    verifyCaptions(subtitleBytes,r);
    frameOffset+=partFrames;
    done+=batch.length;
    batch.length=0; bytes=0; cache.clear();
    if(last){
      const result=await r.blob();
      if(!result.size)throw Error('완성된 MP4가 비어 있어요.');
      return result;
    }
    if((await r.json()).next!==part+1)throw Error('영상 순서를 확인하지 못했어요. 다시 시도해 주세요.');
    part++;
  }
  try{
    for(const [i,clip] of clips.entries()){
      signal.throwIfAborted();
      progress({message:clip.label+' 불러오는 중',done:i,count});
      let blob=cache.get(clip.path);
      if(!blob){
        try{
          const url=await createMediaSignedUrl(clip.path);
          const r=await fetch(url,{signal:AbortSignal.any([signal,AbortSignal.timeout(120000)])});
          if(!r.ok)throw Error();
          if(Number(r.headers.get('content-length'))>maxBytes)throw RangeError();
          blob=await r.blob();
          if(!blob.size)throw Error();
          if(blob.size>maxBytes)throw RangeError();
        }catch(e){
          if(e instanceof RangeError)throw Error(clip.label+' 원본이 255MB를 넘어요. 더 작은 파일을 선택해 주세요.');
          throw Error(clip.label+' 영상을 불러오지 못했어요. 미디어 라이브러리에서 원본을 확인해 주세요.');
        }
      }
      if(bytes+blob.size>maxBytes)await send(false);
      cache.set(clip.path,blob);
      batch.push({clip,blob}); bytes+=blob.size;
      // Limit decoder memory and command length on Windows, independent of total project length.
      if(batch.length===8 && i<count-1)await send(false);
    }
    if(!track)return (await send(true))!;
    // Finish video first. The audio has its own request and never repeats at a batch boundary.
    await send(false);
    progress({message:'프로젝트 음원 불러오는 중',done:count,count});
    const body=new FormData();
    body.set('job',job); body.set('ratio',ratio);
    body.set('part',String(part)); body.set('last','1');
    body.set('volume',String(track.volume));
    if(track.fadeIn)body.set('fadeIn',String(track.fadeIn));
    if(track.fadeOut)body.set('fadeOut',String(track.fadeOut));
    body.set('audio',await audioBlob(track,signal),'track.bin');
    progress({message:'오디오를 포함한 MP4 만드는 중',done:count,count});
    const response=await fetch(endpoint,{method:'POST',headers,body,
      signal:AbortSignal.any([signal,AbortSignal.timeout(720000)])});
    if(response.status===409)throw Error('다른 내보내기가 진행 중이에요. 잠시 후 다시 시도해 주세요.');
    if(!response.ok || response.headers.get('X-Studio-Audio')!=='1' ||
      response.headers.get('content-type')?.split(';')[0]!=='video/mp4')
      throw Error('오디오를 합치지 못했어요. 개발 서버를 다시 시작하고 MP3 또는 WAV 파일로 시도해 주세요.');
    if((track.fadeIn || track.fadeOut) && response.headers.get('X-Studio-Fades')!=='1')
      throw Error('페이드 적용을 위해 개발 서버를 다시 시작한 뒤 내보내 주세요.');
    const result=await response.blob();
    if(!result.size)throw Error('완성된 MP4가 비어 있어요.');
    return result;
  }catch(e){
    if(part>0){
      const body=new FormData();
      body.set('job',job); body.set('ratio',ratio); body.set('cancel','1');
      void fetch(endpoint,{method:'POST',headers,body,keepalive:true}).catch(()=>{});
    }
    throw e;
  }
}

export default function ProjectExport(props:Props){
  const {title,ratio,scenes,media,locate}=props;
  const [preview,setPreview]=useState<Plan|null>(null);
  const [sound,setSound]=useState<Sound>({track:null});
  const [checking,setChecking]=useState(false);
  const lookup=useRef<AbortController|null>(null);
  useEffect(()=>()=>{lookup.current?.abort();lookup.current=null;setChecking(false);},[props.script]);
  const [open,setOpen]=useState(false);
  const [status,setStatus]=useState<Status|null>(null);
  const [error,setError]=useState('');
  const dialog=useRef<HTMLDialogElement>(null);
  const running=useRef<AbortController|null>(null);
  useEffect(()=>()=>running.current?.abort(),[]);
  useEffect(()=>{
    if(!open)return;
    const el=dialog.current!;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    el.showModal();
    return ()=>{el.close();document.body.style.overflow=previous;};
  },[open]);
  function close(){if(!running.current){setOpen(false);setPreview(null);}}
  async function start(plan:Plan){
    if(running.current||plan.blocked||plan.waiting)return;
    const controller=new AbortController();
    running.current=controller;
    setError('');
    try{
      const file=await render(plan.clips,ratio,controller.signal,setStatus,plan.cues,plan.track);
      if(!controller.signal.aborted){saveFile(file,title);setOpen(false);}
    }catch(e){
      if(!controller.signal.aborted)setError(e instanceof DOMException && e.name==='TimeoutError' ?
        '영상 내보내기 시간이 초과됐어요. 개발 서버를 확인해 주세요.' :
        e instanceof Error && !(e instanceof TypeError) ? e.message :
        '내보내기 연결이 끊겼어요. STUDIO OS 개발 서버를 확인해 주세요.');
    }finally{
      running.current=null;
      if(!controller.signal.aborted)setStatus(null);
    }
  }
  async function request(previewing:boolean){
    if(open||preview||running.current||lookup.current||media.pending)return;
    setError('');
    let selected:Sound={track:null};
    if(props.script.content.projectAudio && props.script.content.projectAudio.volume!==0){
      const controller=new AbortController();
      lookup.current=controller;
      setChecking(true);
      try{
        selected={track:await projectTrack(props.script,controller.signal)};
      }catch(e){
        selected.error=e instanceof Error && !(e instanceof TypeError)?e.message:'음원 연결을 확인해 주세요.';
      }
      if(controller.signal.aborted)return;
      lookup.current=null;
      setChecking(false);
    }
    setSound(selected);
    const p=projectPlan(props,selected);
    if(previewing){
      setPreview(p);
      if(p.blocked)setOpen(true);
    }else{
      setOpen(true);
      if(!p.review && !p.blocked && !p.waiting)void start(p);
    }
  }
  const plan=useMemo(()=>open?(preview??projectPlan(props,sound)):null,[open,preview,props,sound]);
  const hasShots=scenes.some(s=>s.shots?.length);
  return <>
    <button type="button" className="btn-ghost" onClick={()=>void request(true)} aria-haspopup="dialog"
      disabled={!hasShots || media.pending || checking || !!status}
      title={hasShots?'채택한 영상을 대본 순서대로 연속 재생':'쇼트를 추가하면 미리 볼 수 있어요.'}>
      {checking?<Loader2 size={15} className="animate-spin"/>:<Play size={15}/>}전체 미리보기
    </button>
    {preview && !preview.blocked && <ProjectPreview plan={preview} title={title} ratio={ratio} close={close}
      locate={(sceneId,shotId)=>{close();locate(sceneId,shotId);}}/>}
    <button type="button" className="btn-ghost" onClick={()=>void request(false)} aria-haspopup="dialog"
      disabled={!hasShots || media.pending || checking || !!status}
      title={!hasShots?'쇼트를 추가하면 프로젝트를 내보낼 수 있어요.':'대본 순서대로 전체 쇼트를 MP4로 저장'}>
      <Download size={15}/>프로젝트 MP4 내보내기
    </button>
    {plan && <dialog ref={dialog} aria-labelledby="project-export-title"
      className="m-auto w-[calc(100%-2rem)] max-w-xl rounded-2xl overflow-hidden border border-line bg-ink-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/75"
      onCancel={e=>{e.preventDefault();close();}}>
      <div className="flex max-h-[85vh] flex-col">
        <header className="flex items-start space-x-3 border-b border-line px-5 py-4">
          <Clapperboard size={18} className="mt-0.5 shrink-0 text-accent"/>
          <div className="min-w-0 flex-1">
            <h2 id="project-export-title" className="text-sm font-semibold">{preview?'프로젝트 미리보기 전 점검':status?'프로젝트 MP4 내보내는 중':'프로젝트 MP4 내보내기 전 점검'}</h2>
            <p className="mt-1 truncate text-xs text-slate-400">{title}</p>
          </div>
          {!status && <button type="button" aria-label="닫기" onClick={close} className="p-1 text-slate-400 hover:text-white"><X size={17}/></button>}
        </header>
        <div className="flex flex-wrap items-center gap-y-1 bg-ink-850 px-5 py-3 text-xs text-slate-300">
          <b className="mr-3 text-accent">{plan.groups.length}개 씬 · {plan.count}컷</b>
          <span className="mr-2">예상 {seconds(plan.frames)}</span>
          {!!plan.cues.length && <span className="mr-2 text-accent">대본 자막 포함 · {plan.cues.length}개</span>}
          <span className="ml-auto">{ratio} · 24fps · {plan.audioError?'오디오 확인 필요':plan.track?'오디오 포함':'무음'}</span>
          {plan.track && <p className="mt-2 w-full truncate text-accent" title={plan.track.name}>오디오 {plan.track.volume}% · {plan.track.name}</p>}
        </div>
        {status ? <div role="status" className="space-y-3 p-5">
          <div className="flex items-center gap-2 text-sm"><Loader2 size={16} className="shrink-0 animate-spin text-accent"/>
            {status.message}<span className="ml-auto shrink-0 text-xs text-slate-400">{status.done} / {status.count}컷 준비</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-ink-700">
            <div className="h-full rounded-full bg-accent transition-all" style={{width:100*status.done/status.count+'%'}}/>
          </div>
          <p className="text-xs text-slate-400">다운로드가 시작될 때까지 이 창을 열어 두세요.</p>
        </div> : <>
          <div className="min-h-0 overflow-y-auto overscroll-contain px-5 text-xs">
            {!!plan.empty.length && <p className="border-b border-line py-3 leading-relaxed text-slate-300">
              쇼트가 없어 건너뛰는 씬 · {plan.empty.join(', ')}</p>}
            {!media.error && plan.groups.map(g=><div key={g.id} className="space-y-2 border-b border-line py-3 last:border-0">
              <div className="flex items-center">
                <strong className="mr-3 text-sm">씬 {number(g.number)}</strong>
                <span className="text-slate-400">{g.count}컷 · {seconds(g.frames)}</span>
                {!g.issues.length && <span className="ml-auto flex items-center gap-1 text-accent"><Check size={14}/>준비 완료</span>}
              </div>
              {g.issues.map((issue,i)=><button key={issue.shotId+i} type="button"
                className="block w-full space-y-1 rounded-lg border border-line bg-ink-950 px-3 py-2.5 text-left hover:border-accent/50"
                onClick={()=>{close();locate(g.id,issue.shotId);}}>
                <span className="flex flex-wrap items-center gap-y-2">
                  <strong className="mr-2">쇼트 {number(issue.number)}</strong>
                  <span className={'inline-flex items-center '+(issue.required?'text-rose-300':issue.waiting?'text-slate-300':'text-amber-300')}>
                    <AlertTriangle size={13} className="mr-1"/>{issue.label}
                  </span>
                  <span className="ml-auto inline-flex items-center gap-1 text-accent">이동<ArrowRight size={13}/></span>
                </span>
                {issue.details.map((text,j)=><span key={j} className="block break-words leading-relaxed text-slate-400">{text}</span>)}
              </button>)}
            </div>)}
          </div>
          <footer className="space-y-3 border-t border-line bg-ink-850 px-5 py-4">
            <p role={error||media.error||plan.audioError||plan.captionError?'alert':'status'} className={'text-xs leading-relaxed '+(error||media.error||plan.audioError||plan.captionError?'text-rose-300':'text-slate-300')}>
              {error || media.error || plan.audioError || plan.captionError || (plan.blocked?'표시된 쇼트의 채택 영상과 재생 구간을 확인해 주세요.':
                plan.waiting?'영상 정보를 확인하고 있어요.':plan.groups.some(g=>g.issues.length)?
                '현재 채택 영상과 편집 구간을 사용합니다. 화면비가 다르면 검은 여백이 생길 수 있어요.':
                '위 순서대로 한 개의 MP4 파일을 만듭니다.')}
            </p>
            <div className="flex justify-end space-x-2">
              <button type="button" className="btn-ghost" onClick={close}>{plan.blocked?'닫기':'취소'}</button>
              {!plan.blocked && <button type="button" className="btn-primary" disabled={plan.waiting} onClick={()=>void start(plan)}>
                <Download size={15}/>{plan.waiting?'점검 중…':error?'다시 시도':plan.groups.some(g=>g.issues.length)?'그대로 내보내기':'MP4 내보내기'}
              </button>}
            </div>
          </footer>
        </>}
      </div>
    </dialog>}
  </>;
}
