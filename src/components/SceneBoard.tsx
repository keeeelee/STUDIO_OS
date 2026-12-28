import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Clapperboard, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { ScriptShot, MediaAsset } from '@/lib/types';
import { createMediaSignedUrl } from '@/lib/media';

type Asset = Pick<MediaAsset, 'id' | 'storage_path' | 'media_type'>;
type Props = { ratio:string; change:(shots:ScriptShot[])=>void; shots: ScriptShot[]; assets: Asset[]; sceneNumber: number };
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

function Player({ ratio, change, shots, assets, sceneNumber, total, close }: Props & {total: number; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [urls, setUrls] = useState<Record<string,string>>({});
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [finished, setFinished] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [take, setTake] = useState(0);
  const [ready, setReady] = useState(false);
  const shot = shots[index];
  const duration = lengthOf(shot);
  const start=cut(shot)?.start??0;
  const [max,setMax]=useState(0);
  const [draft,setDraft]=useState<[number,number]|null>(null);
  const a=draft?.[0]??start;
  const b=draft?.[1]??Math.min(max,+(start+duration).toFixed(1));

  function apply(trim?:ScriptShot['trim']){
    change(shots.map(s=>s.id===shot.id?{...s,trim}:s));
    jump(index,false);
  }
  const offset = shots.slice(0,index).reduce((sum,s) => sum + lengthOf(s),0);
  const files = assets.filter(a => shots.some(s => s.videoId === a.id || s.imageId === a.id));
  const paths = JSON.stringify(files.map(a => [a.id,a.storage_path]));
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let active = true;
    const entries: [string,string][] = JSON.parse(paths);
    for (const [id,path] of entries) {
      createMediaSignedUrl(path).catch(() => '').then(url => {
        if (active) setUrls(prev => ({...prev,[id]:url}));
      });
    }
    return () => { active = false; };
  }, [paths]);
  function source(id?: string) {
    return id && files.some(a => a.id === id) ? urls[id] : '';
  }
  const clip = source(shot.videoId);
  const still = source(shot.imageId);
  const url = clip === '' ? still : clip;
  const loading = url === undefined || (!!url && !ready);
  function jump(i: number, run: boolean) {
    setDraft(null); setMax(0); setIndex(i);
    setTake(t => t+1);
    setElapsed(0);
    setReady(false);
    setFinished(false);
    setPlaying(run);
  }
  function fail(id: string) { setDraft(null);
    setUrls(prev => ({...prev,[id]:''}));
    setReady(false);
  }
  useEffect(() => {
    dialog.current?.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }, [index]);
  useEffect(() => {
    const el = video.current;
    if (!playing || loading) { el?.pause(); return; }
    let active = true;
    let frame = 0;
    let last = performance.now();
    let time = elapsed;
    if (el && !el.ended) el.play().catch(() => {
      if (active) fail(shot.videoId!);
    });
    function tick(now: number) {
      if (!active) return;
      if (el && !el.ended) time = el.currentTime-start;
      else time = Math.max(time, el ? el.currentTime-start : 0) + (now-last)/1000;
      last = now;
      if (time >= duration) {
        el?.pause();
        if (index+1 < shots.length) jump(index+1,true);
        else { setElapsed(duration); setPlaying(false); setFinished(true); }
        return;
      }
      setElapsed(time);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => { active = false; cancelAnimationFrame(frame); el?.pause(); };
    // Elapsed is sampled on resume. The frame loop owns time while playing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, loading, take, url, index, start, duration, shots.length, shot.videoId]);
  const [exporting,setExporting]=useState(false);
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
      const result=await fetch('/studio-export',{method:'POST',headers:{'X-Studio':'export'},body:form});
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
  const missing=shots.flatMap((s,i)=>assets.some(a=>a.id===s.videoId&&a.media_type==='video')?[]:[i+1]);
  const control = 'p-2 hover:text-accent disabled:opacity-30';
  return <dialog ref={dialog} onCancel={close}
    aria-label="장면 스토리보드"
    className="m-auto w-[94vw] max-w-4xl max-h-[94vh] overflow-auto rounded-xl border border-line bg-ink-900 text-slate-100 p-4 backdrop:bg-black/80">
    <header className="flex items-center gap-3 mb-3">
      <strong className="text-sm">Scene {sceneNumber} · 쇼트 {index+1}/{shots.length}</strong>
      <span className="flex-1 text-xs text-slate-400">예상 {seconds(total)}</span>
      <button type="button" className="btn-primary disabled:opacity-50" disabled={exporting||!!draft||missing.length>0||shots.length>30} onClick={exportMovie}>
        {exporting?'내보내는 중…':'MP4 내보내기'}
      </button>
      <button type="button" className={control} onClick={close} aria-label="닫기"><X size={18}/></button>
    </header>
    {missing.length>0 && <p className="mb-3 text-xs text-amber-300">MP4 내보내기 전 쇼트 {missing.join(', ')}에 채택 영상을 지정하세요.</p>}
    {shots.length>30 && <p className="mb-3 text-xs text-amber-300">MP4는 최대 30쇼트까지 내보낼 수 있습니다.</p>}
    {draft && <p className="mb-3 text-xs text-amber-300">재생하거나 내보내려면 구간을 적용하거나 취소하세요.</p>}
    <div className="relative grid place-items-center bg-black h-[45vh] rounded-lg overflow-hidden">
      {clip ? <video key={take} ref={video} className="absolute w-full h-full object-contain" muted playsInline preload="auto"
        src={clip} onLoadedMetadata={e=>{
          const v=e.currentTarget;
          setMax(Math.floor(v.duration*10)/10);
          if(start) v.currentTime=start;
        }} onLoadedData={()=>setReady(true)} onError={()=>fail(shot.videoId!)}/>
        : url ? <img key={take} src={url} className="absolute w-full h-full object-contain" alt={shot.description}
            onLoad={()=>setReady(true)} onError={()=>fail(shot.imageId!)}/>
        : !loading && <span className="text-slate-400">{shot.imageId || shot.videoId ? '미디어를 불러올 수 없습니다' : '미디어 미지정'}</span>}
      {loading && <span className="relative text-sm">불러오는 중…</span>}
      {shot.videoId && clip === '' && still && <span className="absolute bottom-2 bg-black/80 p-1 text-xs">영상 재생 불가 · 기준 이미지로 대체</span>}
    </div>
    <div className="flex items-center gap-2 py-2">
      <button type="button" aria-label="이전 쇼트" className={control} disabled={!index} onClick={()=>jump(index-1,playing)}><ChevronLeft size={18}/></button>
      <button type="button" className="flex gap-2 items-center text-sm text-accent"
        disabled={!!draft} onClick={()=>finished ? jump(0,true) : setPlaying(!playing)}>
        {finished ? <RotateCcw size={16}/> : playing ? <Pause size={16}/> : <Play size={16}/>}
        {finished ? '다시 재생' : playing ? '일시정지' : '연속 재생'}
      </button>
      <button type="button" aria-label="다음 쇼트" className={control} disabled={index===shots.length-1} onClick={()=>jump(index+1,playing)}><ChevronRight size={18}/></button>
      <progress className="flex-1 min-w-0 h-1 accent-teal-400" max={total} value={offset+elapsed}/>
      <span className="text-xs tabular-nums">{seconds(offset+elapsed)} / {seconds(total)}</span>
    </div>
    {clip && ready && max>=0.1 && <div className="space-y-2 p-3 border border-line rounded-lg mb-3 text-xs">
      <div className="flex items-center gap-3">
        <strong className="flex-1">재생 구간 {seconds(b-a)}</strong>
        {cut(shot)&&<button type="button" onClick={()=>apply()}>구간 초기화</button>}
        {draft&&<>
          <button type="button" onClick={()=>jump(index,false)}>취소</button>
          <button type="button" className="btn-primary" onClick={()=>apply({start:a,end:b,videoId:shot.videoId!})}>구간 적용</button>
        </>}
      </div>
      {[0,1].map(i=><label key={i} className="flex gap-3 items-center">
        {i?'종료':'시작'}
        <input className="flex-1 accent-teal-400" type="range" min={0} max={max} step={0.1} value={i?b:a}
          onChange={e=>{
            const n=e.target.valueAsNumber;
            const t=+(i?Math.max(n,a+0.1):Math.min(n,b-0.1)).toFixed(1);
            setPlaying(false);
            setDraft(i?[a,t]:[t,b]);
            if(video.current) video.current.currentTime=i?t-0.04:t;
          }}/>
        <span className="w-14">{seconds(i?b:a)}</span>
      </label>)}
    </div>}
    <p className="text-sm break-words mb-3">{[shot.description,shot.framing,shot.camera].filter(Boolean).join(' · ')}</p>
    <div className="flex gap-2 overflow-x-auto pb-2">
      {shots.map((s,i)=>{
        const image = source(s.imageId);
        const film = source(s.videoId);
        return <button type="button" key={s.id} aria-current={index===i} onClick={()=>jump(i,playing)}
          className={'shrink-0 w-32 rounded-lg overflow-hidden border text-left text-xs '+(index===i?'border-accent text-accent':'border-line text-slate-400')}>
          <span className="grid place-items-center bg-black aspect-video">
            {image ? <img src={image} alt="" className="w-full h-full object-cover max-h-20"/>
              : film ? <video muted playsInline preload="metadata" src={film} className="w-full max-h-20"/> : '—'}
          </span>
          <span className="block p-2">{i+1} · {film?'영상':image?'이미지':'미지정'} · {seconds(lengthOf(s))}</span>
        </button>;
      })}
    </div>
    <p className="mt-2 text-xs text-slate-400">무음 미리보기 · 길이 미입력 시 5초 · 짧은 영상은 마지막 화면을 유지합니다.</p>
  </dialog>;
}
