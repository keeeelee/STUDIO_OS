import { CaptionLayer } from './ScriptCaptions';
import { appendCaptions, sceneCaptions, verifyCaptions } from '@/lib/captions';
import type { ScriptBlock } from '@/lib/types';
import ExportCheck, { type ExportMedia } from './ExportCheck';
import { FramePool, TimelineFrame } from './TimelineFrame';
import { memo, useCallback, useMemo, useEffect, useRef, useState } from 'react';
import { Film, Minus, Plus, ChevronLeft, ChevronRight, Clapperboard, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { ScriptShot, MediaAsset } from '@/lib/types';
import { createMediaSignedUrl } from '@/lib/media';

type Asset = Pick<MediaAsset, 'id' | 'storage_path' | 'media_type'>;
type Props = { captionBlocks?:ScriptBlock[]; media:ExportMedia; onLocate:(shotId:string)=>void; ratio:string; change:(shots:ScriptShot[])=>void; shots: ScriptShot[]; assets: Asset[]; sceneNumber: number };
const cut=(s:ScriptShot)=>s.trim && s.trim.videoId===s.videoId?s.trim:undefined;
const lengthOf = (shot: ScriptShot) => cut(shot)?cut(shot)!.end-cut(shot)!.start: shot.seconds && shot.seconds > 0 ? shot.seconds : 5;
const seconds = (n: number) => Number(n.toFixed(1)) + '초';

export default function SceneBoard(props: Props) {
  const [open, setOpen] = useState(false);
  const total = props.shots.reduce((sum, shot) => sum + lengthOf(shot), 0);
  return <>
    <button type="button" className="btn-secondary flex items-center gap-2" onClick={() => setOpen(true)}>
      <Clapperboard size={15}/>스토리보드 · {props.ratio} · 예상 {seconds(total)}
    </button>
    {open && <Player {...props} total={total} close={() => setOpen(false)}/>}
  </>;
}

const round = (n:number) => Math.round(n * 10) / 10;
const clamp = (n:number, low:number, high:number) => Math.max(low, Math.min(high,n));
const pad = (n:number) => String(n).padStart(2,'0');
function clock(n:number) {
  const ticks = Math.round(n*10);
  return pad(Math.floor(ticks/600))+':'+pad(Math.floor(ticks/10)%60)+'.'+ticks%10;
}

function positionAt(lengths:number[], value:number) {
  let time=Math.max(0,value);
  for(let i=0;i<lengths.length;i++){
    if(time<lengths[i]-1e-7 || i===lengths.length-1) return {index:i,elapsed:Math.min(time,lengths[i])};
    time=Math.max(0,time-lengths[i]);
  }
  return {index:0,elapsed:0};
}

function moveVideo(v:HTMLVideoElement|null,t:number) {
  if(v && v.readyState>=1 && Number.isFinite(v.duration)){
    v.currentTime=clamp(t,0,Math.max(0,v.duration-0.001));
  }
}

function Player({ captionBlocks, ratio, change, shots, assets, sceneNumber, total, close, media, onLocate }: Props & {total:number; close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const frames=useMemo(()=>new FramePool(video),[]);
  useEffect(()=>()=>frames.clear(),[frames]);
  const [urls,setUrls]=useState<Record<string,string>>({});
  const [index,setIndex]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [finished,setFinished]=useState(false);
  const [elapsed,setElapsed]=useState(0);
  const [ready,setReady]=useState(false);
  const [max,setMax]=useState(0);
  const [draft,setDraft]=useState<[number,number]|null>(null);
  const [playError,setPlayError]=useState(false);
  const shot=shots[index];
  const start=cut(shot)?.start??0;
  const saved=lengthOf(shot);
  const a=draft?.[0]??start;
  const b=draft?.[1]??Math.min(max,round(start+saved));
  const duration=draft?b-a:saved;
  const lengths=shots.map((s,i)=>i===index?duration:lengthOf(s));
  const offset=lengths.slice(0,index).reduce((sum,n)=>sum+n,0);
  const span=Number((total-saved+duration).toFixed(6));
  const position=clamp(offset+elapsed,0,span);
  const sceneTotal=lengths.reduce((n,t)=>n+Math.round(t*24),0);
  const trackText=useMemo(()=>sceneCaptions(captionBlocks??[],sceneTotal,ratio),[captionBlocks,sceneTotal,ratio]);
  const captionFrame=lengths.slice(0,index).reduce((n,t)=>n+Math.round(t*24),0)
    + Math.min(Math.round(duration*24)-1,Math.floor(elapsed*24+1e-5));
  const screen=ratio==='16:9'?16/9:ratio==='9:16'?9/16:1;
  const {paths,ids,missing}=useMemo(()=>{
    const used=new Set(shots.flatMap(s=>[s.videoId,s.imageId]));
    const entries=assets.filter(f=>used.has(f.id));
    const ids=new Map(entries.map(f=>[f.id,f.media_type]));
    return {
      ids,
      paths:JSON.stringify(entries.map(f=>[f.id,f.storage_path])),
      missing:shots.flatMap((s,i)=>s.videoId&&ids.get(s.videoId)==='video'?[]:[i+1]),
    };
  },[assets,shots]);
  const source=(id?:string)=>id && ids.has(id)?urls[id]:'';
  const clip=source(shot.videoId);
  const still=source(shot.imageId);
  const url=clip===''?still:clip;
  const loading=url===undefined || (!!url&&!ready);
  const editable=!!clip&&ready&&max>=0.1&&a<max&&b>a;
  const [exporting,setExporting]=useState(false);
  const lock=!!draft||exporting;

  useEffect(()=>{
    const el=dialog.current!;
    const overflow=document.body.style.overflow;
    el.showModal();
    document.body.style.overflow='hidden';
    return ()=>{el.close();document.body.style.overflow=overflow;};
  },[]);
  useEffect(()=>{
    let active=true;
    const entries:[string,string][]=JSON.parse(paths);
    for(const [id,path] of entries) {
      createMediaSignedUrl(path).catch(()=>'').then(link=>{
        if(active)setUrls(prev=>({...prev,[id]:link}));
      });
    }
    return ()=>{active=false;};
  },[paths]);
  useEffect(()=>{
    const rail=track.current;
    if(!rail||rail.scrollWidth<=rail.clientWidth)return;
    const x=rail.scrollWidth*position/span;
    if(x<rail.scrollLeft || x>rail.scrollLeft+rail.clientWidth)
      rail.scrollLeft=Math.max(0,x-rail.clientWidth*0.25);
  },[index,position,span]);

  // If this player outlives its link, resume the current cut with a fresh one.
  async function recover(id:string, element:HTMLVideoElement|HTMLImageElement) {
    const prev=urls[id];
    const path=assets.find(asset=>asset.id===id)?.storage_path;
    if(!path){fail(id);return;}
    setReady(false);
    const next=await createMediaSignedUrl(path).catch(()=>'');
    if(!element.isConnected || element.getAttribute('src')!==prev)return;
    if(!next || next===prev){fail(id);return;}
    setUrls(old=>old[id]===prev?{...old,[id]:next}:old);
  }
  function fail(id:string) {
    setDraft(null);setReady(false);setMax(0);
    setUrls(prev=>({...prev,[id]:''}));
  }
  const jump=useCallback((i:number,run:boolean,local=0)=>{
    const v=video.current;
    v?.pause();
    if(i!==index){setReady(false);setMax(0);}
    else moveVideo(v,(cut(shots[i])?.start??0)+local);
    setIndex(i);setElapsed(local);setPlayError(false);
    setFinished(i===shots.length-1 && local>=lengthOf(shots[i])-1e-7);
    setPlaying(run);
  },[index,shots]);
  function seek(value:number){
    if(lock)return;
    const to=positionAt(lengths,value);
    jump(to.index,false,to.elapsed);
  }
  function toggle(){
    if(exporting)return;
    setPlayError(false);
    if(playing){setPlaying(false);return;}
    if(draft){
      if(finished || elapsed>=duration-0.001){
        moveVideo(video.current,a);setElapsed(0);setFinished(false);
      }
      setPlaying(true);
    }else if(finished)jump(0,true);
    else setPlaying(true);
  }
  function edit(edge:number,n:number){
    if(!editable||exporting)return;
    const next:[number,number]=edge===0?[round(clamp(n,0,b-0.1)),b]:[a,round(clamp(n,a+0.1,max))];
    const [from,to]=next;
    const v=video.current;
    v?.pause();
    setPlaying(false);setDraft(next);setPlayError(false);
    setElapsed(edge?to-from:0);setFinished(!!edge);
    moveVideo(v,edge?to-0.04:from);
  }
  function apply(trim?:ScriptShot['trim']){
    change(shots.map(s=>s.id===shot.id?{...s,trim}:s));
    setDraft(null);setPlaying(false);setFinished(false);setElapsed(0);
    moveVideo(video.current,trim?.start??0);
  }
  function dismiss(){
    if(exporting || (draft&&!window.confirm('적용하지 않은 구간 변경을 취소하고 닫을까요?')))return;
    video.current?.pause();close();
  }
  useEffect(()=>{
    const el=video.current;
    if(!playing||loading){el?.pause();return;}
    let active=true,frame=0,last=performance.now(),time=elapsed;
    if(el && a+time<el.duration)el.play().catch(()=>{
      if(active){setPlaying(false);setPlayError(true);}
    });
    function tick(now:number){
      if(!active)return;
      if(el && a+time<el.duration && (!el.ended||el.seeking)){
        if(!el.seeking) time=Math.max(0,el.currentTime-a);
      }else time=Math.max(time,el?el.duration-a:0)+(now-last)/1000;
      last=now;
      if(time>=duration-0.00001){
        el?.pause();
        if(!draft && index+1<shots.length)jump(index+1,true);
        else {
          setElapsed(duration);setPlaying(false);setFinished(true);
          moveVideo(el,a+duration-0.04);
        }
        return;
      }
      setElapsed(time);frame=requestAnimationFrame(tick);
    }
    frame=requestAnimationFrame(tick);
    return ()=>{active=false;cancelAnimationFrame(frame);el?.pause();};
    // Sample elapsed once on resume. The animation loop owns time during playback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[playing,loading,url,index,a,duration,shots.length,draft]);

  async function exportMovie(){
    if(exporting||draft)return;
    setPlaying(false);
    setExporting(true);
    try{
      const form=new FormData(); form.append('ratio',ratio);
      if(shots.length>30)throw Error('한 번에 30쇼트까지 가능합니다.');
      form.append('cuts',JSON.stringify(shots.map(s=>[cut(s)?.start??0,lengthOf(s)])));
      let size=0;
      for(const [i,s] of shots.entries()){
        const asset=assets.find(f=>f.id===s.videoId&&f.media_type==='video');
        if(!asset)throw Error('쇼트 '+(i+1)+'의 채택 영상을 지정해 주세요.');
        const r=await fetch(await createMediaSignedUrl(asset.storage_path));
        if(!r.ok)throw Error('쇼트 '+(i+1)+' 영상 다운로드 실패');
        const blob=await r.blob();
        size+=blob.size;
        if(size>255*1024**2)throw Error('합계 255MB 이하만 가능합니다.');
        form.append('clip',blob,i+'.mp4');
      }
      const subtitleBytes=await appendCaptions(form,trackText.cues,ratio,0,sceneTotal);
      if(size+subtitleBytes>255*1024**2)throw Error('자막을 포함한 용량이 255MB를 넘어요. 프로젝트 MP4 내보내기를 이용해 주세요.');
      const result=await fetch('/studio-export',{method:'POST',headers:{'X-Studio':'export'},body:form});
      verifyCaptions(subtitleBytes,result);
      if(!result.ok||result.headers.get('content-type')!=='video/mp4')
        throw Error(result.status===500||result.status===409?await result.text():'로컬 개발 서버를 다시 실행하세요.');
      const link=document.createElement('a');
      link.href=URL.createObjectURL(await result.blob());
      link.download='Scene_'+sceneNumber+'.mp4';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    }catch(e){window.alert(e instanceof Error?e.message:'내보내기 실패');}
    finally{setExporting(false);}
  }
  const icon='inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-ink-800 hover:text-accent disabled:opacity-30 disabled:cursor-not-allowed';
  const notes=[shot.framing,shot.camera].filter(Boolean).join(' · ');
  const marks=Math.max(1,Math.min(10,Math.ceil(span)));
  const minWidth=Math.max(280,shots.length*120,marks*(span>=100?54:38));
  return <dialog ref={dialog} aria-label="장면 스토리보드" onCancel={e=>{e.preventDefault();dismiss();}}
    onKeyDown={e=>{
      if(e.code==='Space' && e.target instanceof HTMLElement && !['BUTTON','INPUT'].includes(e.target.tagName)){
        e.preventDefault();if(!e.repeat)toggle();
      }
    }}
    className="m-auto max-w-6xl w-[96vw] max-h-[95vh] overflow-y-auto overscroll-contain rounded-2xl bg-ink-900 text-slate-100 border border-line backdrop:bg-black/80">
    <header className="flex items-center gap-3 px-4 sm:px-5 py-3 border-b border-line">
      <Clapperboard size={18} className="text-accent hidden sm:block"/>
      <h3 className="font-semibold text-sm">씬 {sceneNumber} · 스토리보드</h3>
      <span className="text-xs text-slate-400 hidden sm:inline">{ratio}　{shots.length}쇼트</span>
      {!!trackText.cues.length && <span className="text-xs text-accent">대본 자막</span>}
      <ExportCheck shots={shots} ratio={ratio} sceneNumber={sceneNumber} total={total}
        media={media} missing={missing} disabled={lock||!!trackText.error||shots.length>30} exporting={exporting}
        onLocate={id=>{
          if(lock || !shots.some(s=>s.id===id))return;
          dismiss();
          onLocate(id);
        }}
        pause={()=>{video.current?.pause();setPlaying(false);}} back={dismiss} exportMovie={exportMovie}/>
      <button type="button" className={icon} onClick={dismiss} disabled={exporting} aria-label="닫기"><X size={18}/></button>
    </header>
    <div className="p-3 sm:p-5 space-y-4 text-xs">
      {media.error ? <p className="text-rose-300">{media.error}</p>
        : !media.pending && missing.length>0 && <p className="text-amber-300">영상이 필요한 쇼트 {missing.join(', ')} · MP4 내보내기에서 확인할 수 있어요.</p>}
      {trackText.error && <p role="alert" className="text-rose-300">{trackText.error}</p>}
      {shots.length>30 && <p className="text-amber-300">MP4는 최대 30쇼트까지 내보낼 수 있습니다.</p>}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 flex flex-col">
          <div className="relative flex-1 min-h-[clamp(230px,38vh,460px)] grid place-items-center rounded-xl bg-black overflow-hidden"
            style={trackText.cues.length?{containerType:'size'}:undefined}>
            <div className="absolute h-full w-full grid place-items-center" style={trackText.cues.length ? {
              width:'min(100%, '+(screen*100)+'cqh)',height:'min(100%, '+(100/screen)+'cqw)'
            }:{width:'100%',height:'100%'}}>
            {clip ? <video key={shot.id} ref={video} className="absolute w-full h-full object-contain" muted playsInline preload="auto"
              src={clip} onLoadedMetadata={e=>{
                const v=e.currentTarget;
                if(!Number.isFinite(v.duration)||v.duration<=0){fail(shot.videoId!);return;}
                setMax(Math.floor(v.duration*10)/10);
                if(a+elapsed>0)moveVideo(v,a+elapsed);
              }} onLoadedData={()=>setReady(true)} onError={e=>void recover(shot.videoId!,e.currentTarget)}/>
              : url ? <img key={shot.id} src={url} className="absolute w-full h-full object-contain" alt={shot.description}
                  onLoad={()=>setReady(true)} onError={e=>void recover(shot.imageId!,e.currentTarget)}/>
              : !loading && <span className="text-slate-400">{shot.imageId || shot.videoId ? '미디어를 불러올 수 없습니다' : '미디어 미지정'}</span>}
            {!loading && !!url && <CaptionLayer cues={trackText.cues} frame={captionFrame} ratio={ratio}/>}
            </div>
            {loading && <span className="relative text-sm">불러오는 중…</span>}
            {shot.videoId && clip==='' && still && <span className="absolute bottom-2 bg-black/80 p-1">영상 재생 불가 · 기준 이미지로 대체</span>}
            {playError && <span className="absolute bottom-2 bg-black/80 p-1 text-amber-300">재생을 다시 눌러 주세요.</span>}
          </div>
          <div className="flex gap-1 sm:gap-2 items-center pt-3">
            <button type="button" aria-label="처음으로" className={icon} onClick={()=>jump(0,false)} disabled={lock}><RotateCcw size={15}/></button>
            <button type="button" aria-label="이전 쇼트" className={icon} disabled={!index||lock} onClick={()=>jump(index-1,playing)}><ChevronLeft size={18}/></button>
            <button type="button" className="flex gap-1.5 items-center justify-center rounded-lg px-3 h-8 font-semibold bg-accent text-ink-950 disabled:opacity-40"
              disabled={exporting} onClick={toggle}>
              {playing?<Pause size={14}/>:<Play size={14}/>}
              {playing?'일시정지':draft?'구간 재생':finished?'다시 재생':'연속 재생'}
            </button>
            <button type="button" aria-label="다음 쇼트" className={icon} disabled={index===shots.length-1||lock} onClick={()=>jump(index+1,playing)}><ChevronRight size={18}/></button>
            <span className="ml-auto font-mono text-xs tabular-nums text-slate-400"><span className="text-accent">{clock(position)}</span> / {clock(span)}</span>
          </div>
        </div>
        <section className="bg-ink-850 border border-line rounded-xl p-4 flex flex-col gap-3 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-accent text-sm">쇼트 {pad(index+1)}</strong>
            <span className="text-slate-400">{notes}</span>
          </div>
          <p className="leading-relaxed text-slate-200 break-words line-clamp-3" title={shot.description}>{shot.description||'연출 내용 미입력'}</p>
          <div className="border-t border-line pt-3 flex items-center justify-between">
            <strong>재생 구간</strong>
            <span className="tabular-nums text-accent font-semibold">{seconds(duration)}</span>
          </div>
          {editable ? <>
            <div className="relative h-2 rounded-sm bg-ink-950 overflow-hidden" aria-hidden="true">
              <div className="absolute h-full bg-accent/40 border-x-2 border-accent" style={{left:a/max*100+'%',width:(b-a)/max*100+'%'}}/>
              <div className="absolute h-full w-px bg-white" style={{left:Math.min(99.6,(a+elapsed)/max*100)+'%'}}/>
            </div>
            {[a,b].map((value,i)=>{
              const name=i?'종료':'시작';
              const low=i?round(a+0.1):0, high=i?max:round(b-0.1);
              return <div key={i} className="flex gap-2 items-center">
                <span>{name}</span>
                <input aria-label={name+' 시간'} aria-valuetext={seconds(value)} className="min-w-0 w-0 flex-1 accent-teal-400 cursor-pointer" type="range"
                  min={0} max={max} step={0.1} value={value} disabled={exporting} onChange={e=>edit(i,e.target.valueAsNumber)}/>
                <div className="flex items-center border border-line bg-ink-950 rounded-lg">
                  <button type="button" className={icon} aria-label={name+' 0.1초 감소'} disabled={value<=low||exporting} onClick={()=>edit(i,value-0.1)}><Minus size={12}/></button>
                  <span className="min-w-[40px] text-center tabular-nums">{value.toFixed(1)}초</span>
                  <button type="button" className={icon} aria-label={name+' 0.1초 증가'} disabled={value>=high||exporting} onClick={()=>edit(i,value+0.1)}><Plus size={12}/></button>
                </div>
              </div>;
            })}
            <div className="flex items-center gap-2 mt-auto">
              {draft?<>
                <span className="text-amber-300 mr-auto">적용 전</span>
                <button type="button" className="btn-ghost" onClick={()=>{setDraft(null);jump(index,false);}}>취소</button>
                <button type="button" className="btn-primary" onClick={()=>apply({start:a,end:b,videoId:shot.videoId!})}>구간 적용</button>
              </>:<>
                <span className="text-slate-400 mr-auto">{duration>max-a+0.01?'남은 시간은 마지막 화면 유지':'원본 '+seconds(max)}</span>
                {cut(shot)&&<button type="button" disabled={exporting} className="text-slate-300 hover:text-accent" onClick={()=>apply()}>구간 초기화</button>}
              </>}
            </div>
          </> : <div className="text-slate-400 flex items-center gap-2"><Film size={15}/>
            {loading?'영상을 확인하고 있어요.':!clip?'구간 편집에는 채택 영상이 필요해요.':'재생 구간을 확인해 주세요.'}
            {!loading && cut(shot)&&<button type="button" className="text-accent" disabled={exporting} onClick={()=>apply()}>구간 초기화</button>}
          </div>}
        </section>
      </div>
      <section className="pt-3 border-t border-line" aria-label="씬 타임라인">
        <div className="flex items-center gap-3 mb-1.5">
          <strong className="text-sm">타임라인</strong>
          <span className="text-accent tabular-nums">{seconds(span)}</span>
          <span className="text-slate-400 ml-auto">{draft?'구간을 적용하거나 취소하면 다른 쇼트로 이동할 수 있어요.':'눈금 드래그로 이동 · 쇼트 클릭으로 선택'}</span>
        </div>
        <div ref={track} className="overflow-x-auto pb-1">
          <div className="relative mx-1.5" style={{minWidth:minWidth+'px'}}>
            <div className="relative h-9 flex justify-between items-start text-[11px] text-slate-400 font-mono tabular-nums">
              {Array.from({length:marks+1},(_,i)=><span key={i} className="absolute top-0" style={{left:i/marks*100+'%',transform:'translateX(-'+(i===0?0:i===marks?100:50)+'%)'}}>{round(i*span/marks)}s</span>)}
              <div className="absolute bottom-2 h-2 w-full border-r border-slate-600" style={{background:'repeating-linear-gradient(to right,#64748b 0px,#64748b 1px,transparent 1px,transparent '+100/marks+'%)'}}/>
              <input type="range" aria-label="씬 재생 위치" aria-valuetext={seconds(position)} min={0} max={span} step="0.01" value={position}
                disabled={lock} onChange={e=>seek(e.target.valueAsNumber)}
                className="absolute inset-0 w-full h-full cursor-ew-resize disabled:cursor-not-allowed opacity-0 focus-visible:opacity-30 accent-teal-400 [&::-webkit-slider-thumb]:h-9 [&::-webkit-slider-thumb]:w-px [&::-webkit-slider-thumb]:appearance-none appearance-none"/>
            </div>
            <div className="flex overflow-hidden rounded-lg bg-ink-950">
              {shots.map((s,i)=><Segment key={s.id} shot={s} image={s.videoId?undefined:source(s.imageId)}
                pool={frames} start={i===index?a:(cut(s)?.start??0)}
                film={s.videoId && ids.get(s.videoId)==='video'?source(s.videoId):''} current={i===index}
                length={lengths[i]} index={i} disabled={lock} select={jump}/>)}
            </div>
            <div aria-hidden="true" style={{left:position/span*100+'%'}} className="absolute top-5 bottom-0 -translate-x-1/2 pointer-events-none w-0.5 bg-white shadow">
              <div className="absolute -top-0.5 left-1/2 -translate-x-1/2 bg-white h-2.5 w-2.5 rounded-sm rotate-45"/>
            </div>
          </div>
        </div>
      </section>
    </div>
  </dialog>;
}

const Segment=memo(function Segment({shot,index,length,image,film,current,disabled,select,pool,start}:{
  pool:FramePool;start:number;
  shot:ScriptShot;index:number;length:number;image?:string;film?:string;current:boolean;disabled:boolean;
  select:(i:number,run:boolean)=>void;
}){
  const title='쇼트 '+pad(index+1)+' · '+seconds(length);
  return <button type="button" aria-label={title} aria-current={current} title={title+(shot.videoId?' · 시작 '+seconds(start):'')+' '+shot.description}
    style={{flex:length+' 1 0%'}} disabled={disabled} onClick={()=>select(index,false)}
    className={'relative min-w-0 h-20 text-left overflow-hidden rounded-lg group focus-visible:outline-white -outline-offset-4 '+
      (current?'bg-teal-950':'bg-ink-800')}>
    {shot.videoId
      ? <TimelineFrame key={shot.videoId} pool={pool} src={film} start={start}/>
      : image?<img src={image} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-contain bg-black/40"/>:null}
    <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent"/>
    <span className={'absolute top-1.5 left-2 px-1.5 py-0.5 rounded font-semibold '+(current?'bg-accent text-ink-950':'bg-black/70 text-white')}>{pad(index+1)}</span>
    <span className="absolute bottom-1.5 left-2.5 right-2 flex gap-2 items-center whitespace-nowrap overflow-hidden">
      <strong>{seconds(length)}</strong>
      <span className="text-slate-200">{shot.videoId?'영상':image?'이미지':'미지정'}</span>
    </span>
    <span className={'absolute inset-0 rounded-lg ring-2 ring-inset '+(current?'ring-accent':'ring-ink-950 group-hover:ring-slate-500')}/>
  </button>;
});
