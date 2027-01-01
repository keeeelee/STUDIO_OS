import { useEffect, useRef, useState } from 'react';
import { Check, Music2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import type { Script, ScriptContent } from '@/lib/types';
import { createMediaSignedUrl } from '@/lib/media';
import { audioAssets, audioLimit, sizeMessage, fitFades, trackVolume, validFade } from '@/lib/projectAudio';
import { fps, sceneFrames } from '@/lib/captions';

type Props = { script: Script; apply: (content: ScriptContent) => void };
type Files = Awaited<ReturnType<typeof audioAssets>>;
const seconds = (n:number) => Number(n.toFixed(2)) + '초';

function FadeField({ label, value, change }: { label:string; value:string; change:(value:string)=>void }) {
  return <label className="block min-w-0 font-medium text-slate-300">
    {label} (초)
    <input type="number" min="0" step="0.1" inputMode="decimal" value={value}
      className="input mt-1.5 w-full tabular-nums" aria-invalid={!value || !validFade(Number(value))}
      onFocus={e=>e.currentTarget.select()} onChange={e=>change(e.target.value)}/>
  </label>;
}

function Editor({script,apply,close}: Props & {close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLAudioElement>(null);
  const saved = script.content.projectAudio;
  const [id,setId] = useState(saved?.assetId ?? '');
  const oldVolume = saved?.volume ?? 100;
  const [volume,setVolume] = useState(Number.isInteger(oldVolume) && oldVolume >= 0 && oldVolume <= 100 ? oldVolume : 100);
  const [inText,setInText] = useState(String(saved?.fadeIn ?? 0));
  const [outText,setOutText] = useState(String(saved?.fadeOut ?? 0));
  const valid = !!inText && !!outText && validFade(Number(inText)) && validFade(Number(outText));
  const fadeIn = valid ? Number(inText) : 0;
  const fadeOut = valid ? Number(outText) : 0;
  const [files,setFiles] = useState<Files>();
  const [error,setError] = useState('');
  const [failed,setFailed] = useState(false);
  const [playing,setPlaying] = useState(false);
  const [time,setTime] = useState(0);
  const [duration,setDuration] = useState(0);
  const length = script.content.scenes.reduce((sum,s)=>sum+sceneFrames(s.shots ?? []),0)/fps;
  const end = Math.min(duration, length || duration);
  const fitted = fitFades({fadeIn,fadeOut},end);
  const fading = fadeIn + fadeOut > 0;
  const listenEnd = fading ? end : duration;
  const chosen = files?.find(file=>file.id===id);
  const large = (chosen?.file_size ?? 0) > audioLimit;
  const path = large ? undefined : chosen?.storage_path;
  const { project_id, user_id } = script;
  useEffect(()=>{
    const el=dialog.current!;
    const old=document.body.style.overflow;
    el.showModal();
    document.body.style.overflow='hidden';
    const controller=new AbortController();
    audioAssets({project_id,user_id},controller.signal).then(list=>{
      if(!controller.signal.aborted)setFiles(list);
    }).catch(()=>{
      if(!controller.signal.aborted)setError('목록을 불러오지 못했어요. 창을 닫고 다시 열어 주세요.');
    });
    return ()=>{controller.abort();el.close();document.body.style.overflow=old;};
  },[project_id,user_id]);
  useEffect(()=>{
    const a=player.current!;
    let live=true;
    if(!path)return;
    const fail=()=>{if(live)setFailed(true);};
    const timer=window.setTimeout(fail,25000);
    a.onloadedmetadata=()=>{
      window.clearTimeout(timer);
      if(!Number.isFinite(a.duration) || a.duration<=0){fail();return;}
      setDuration(a.duration);
      setFailed(false);
    };
    a.onerror=fail;
    void createMediaSignedUrl(path).then(url=>{if(live)a.src=url;}).catch(fail);
    return ()=>{
      live=false;window.clearTimeout(timer);
      a.onloadedmetadata=a.onerror=null;
      a.pause();a.removeAttribute('src');a.load();
    };
  },[path,id]);
  useEffect(()=>{
    const a=player.current!;
    let frame=0;
    function tick() {
      const at=a.currentTime;
      a.volume=trackVolume(volume,{fadeIn,fadeOut},listenEnd,at);
      if (!listenEnd || !(fadeIn || fadeOut)) return;
      if (at>=listenEnd) {
        a.pause();
        if(at>listenEnd) a.currentTime=listenEnd;
        setTime(listenEnd);
      } else if(playing && !a.paused) {
        frame=requestAnimationFrame(tick);
      }
    }
    tick();
    return ()=>cancelAnimationFrame(frame);
  },[volume,fadeIn,fadeOut,listenEnd,playing]);
  function select(value:string){
    if(value===id)return;
    player.current?.pause();
    setPlaying(false);setFailed(false);setTime(0);setDuration(0);setId(value);
    if(!id && value && volume===0)setVolume(100);
  }
  function listen(){
    const a=player.current!;
    if(!a.paused){a.pause();return;}
    if(a.ended || a.currentTime>=listenEnd) a.currentTime=0;
    a.volume=trackVolume(volume,{fadeIn,fadeOut},listenEnd,a.currentTime);
    void a.play().catch(e=>{if(e.name!=='AbortError')setFailed(true);});
  }
  const issue=error || (large?sizeMessage:failed?'이 음원을 재생할 수 없어요. MP3 또는 WAV 파일을 확인해 주세요.':
    files && id && !chosen?'기존 음원이 없어요. 다른 음원이나 무음을 선택해 주세요.':'');
  function save(){
    const content={...script.content};
    if(id) {
      if(!valid || issue || !duration)return;
      content.projectAudio={assetId:id,volume,...(fadeIn?{fadeIn}:{}),...(fadeOut?{fadeOut}:{})};
    }
    else delete content.projectAudio;
    apply(content);close();
  }
  const options=(project:boolean)=>files?.filter(f=>!!f.project_id===project).map(f=>
    <option key={f.id} value={f.id}>{f.name}</option>);
  return <dialog ref={dialog} aria-labelledby="project-audio-title" onCancel={e=>{e.preventDefault();close();}}
    className="fixed inset-x-0 top-1/2 bottom-auto mx-auto my-0 -translate-y-1/2 h-fit max-h-[92vh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-line bg-ink-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/75">
    <header className="flex items-center border-b border-line px-5 py-4">
      <Music2 size={17} className="mr-2.5 text-accent"/>
      <h2 id="project-audio-title" className="text-sm font-semibold">프로젝트 오디오</h2>
      <span className="ml-2.5 text-xs text-slate-400">1트랙</span>
      <button type="button" aria-label="오디오 닫기" className="ml-auto p-1 text-slate-400 hover:text-white" onClick={close}><X size={17}/></button>
    </header>
    <div className="space-y-4 p-5 text-xs">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <label className="font-semibold" htmlFor="project-audio-file">미디어 라이브러리</label>
          {id && <button type="button" className="text-accent hover:underline" onClick={()=>select('')}>선택 해제</button>}
        </div>
        <select id="project-audio-file" value={id} disabled={!files} className="input w-full" onChange={e=>select(e.target.value)}>
          <option value="">{files||error?'무음':'불러오는 중…'}</option>
          {id&&!chosen&&<option disabled value={id}>{files?'기존 음원 없음':'기존 음원'}</option>}
          {files?.some(f=>f.project_id)&&<optgroup label="현재 프로젝트">{options(true)}</optgroup>}
          {files?.some(f=>!f.project_id)&&<optgroup label="프로젝트 미지정">{options(false)}</optgroup>}
        </select>
        {issue && <p role="alert" className="mt-2 text-rose-300">{issue}</p>}
        {files && !files.length && <p className="mt-2 leading-relaxed text-slate-300">미디어 라이브러리에 녹음 파일이나 음악을 먼저 올려 주세요. 현재 프로젝트 또는 프로젝트 미지정으로 올린 파일을 사용할 수 있어요.</p>}
      </div>
      <audio ref={player} preload="metadata" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}
        onTimeUpdate={e=>setTime(e.currentTarget.currentTime)}/>
      {chosen && !issue && <div className="space-y-4 rounded-xl border border-line bg-ink-850 p-4">
        <div className="flex items-center space-x-3">
          <button type="button" disabled={!duration} className="btn-ghost shrink-0" onClick={listen}>
            {playing?<Pause size={14}/>:<Play size={14}/>}{playing?'일시정지':'미리 듣기'}
          </button>
          <input aria-label="음원 재생 위치" className="min-w-0 flex-1 cursor-pointer accent-teal-400" type="range"
            min={0} max={listenEnd} step={0.01} value={Math.min(time,listenEnd)} disabled={!duration}
            onChange={e=>{
              const a=player.current!, at=e.target.valueAsNumber;
              a.volume=trackVolume(volume,{fadeIn,fadeOut},listenEnd,at);
              a.currentTime=at;setTime(at);
            }}/>
          <span className="shrink-0 tabular-nums text-slate-300">{duration?Math.floor(Math.min(time,listenEnd))+' / '+seconds(listenEnd):'준비 중'}</span>
        </div>
        <div className="flex items-center space-x-3 border-t border-line pt-4">
          <label htmlFor="project-audio-volume" className="flex shrink-0 items-center font-medium">
            {volume?<Volume2 className="mr-1.5" size={15}/>:<VolumeX className="mr-1.5" size={15}/>}볼륨
          </label>
          <input id="project-audio-volume" className="min-w-0 flex-1 cursor-pointer accent-teal-400"
            type="range" min={0} max={100} step={1} value={volume} onChange={e=>setVolume(e.target.valueAsNumber)}/>
          <strong className="w-10 text-right tabular-nums text-accent">{volume}%</strong>
        </div>
        <div className="space-y-2 border-t border-line pt-4">
          <div className="grid grid-cols-2 gap-3">
            <FadeField label="페이드인" value={inText} change={setInText}/>
            <FadeField label="페이드아웃" value={outText} change={setOutText}/>
          </div>
          {!valid ? <p role="alert" className="text-rose-300">0 이상의 값을 0.1초 단위로 입력해 주세요.</p>
            : !fading || !end ? <p className="text-slate-400">0초로 설정한 효과는 꺼져요.</p>
            : <div className="space-y-2 pt-1">
                <svg aria-hidden="true" className="h-6 w-full rounded bg-ink-950" viewBox="0 0 100 24" preserveAspectRatio="none">
                  <path d={`M0 23 L${100*fitted.fadeIn/end} 3 H${100*(1-fitted.fadeOut/end)} L100 23`}
                    fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke" className="text-accent"/>
                  <path d={`M${100*Math.min(time/end,1)} 0 v24`} stroke="white" vectorEffect="non-scaling-stroke"/>
                </svg>
                <p className="leading-relaxed text-slate-300" aria-live="polite">
                  {fadeIn+fadeOut>end+1e-6 && <span className="block text-amber-300">재생 길이에 맞춰 페이드 시간을 비례 조정해요.</span>}
                  {[fadeIn ? '처음 '+seconds(fitted.fadeIn)+' 동안 커져요' : '',
                    fadeOut ? seconds(end-fitted.fadeOut)+'부터 '+seconds(end)+'까지 작아져요' : ''].filter(Boolean).join(' · ')}
                </p>
              </div>}
        </div>
        {duration>0 && length>0 && <p className="leading-relaxed text-slate-300">
          영상 {seconds(length)} · 음원 {seconds(duration)}<br/>
          {!volume?'볼륨이 0%라서 무음으로 내보내요.':duration<length-0.01?'음원이 끝나면 남은 '+seconds(length-duration)+'는 무음이에요.':
            '영상이 끝날 때까지 재생해요.'}
        </p>}
      </div>}
      <p className="leading-relaxed text-slate-400">전체 미리보기와 프로젝트 MP4에서 0초부터 한 번 재생해요.</p>
    </div>
    <footer className="flex justify-end space-x-2 border-t border-line bg-ink-850 px-5 py-4">
      <button type="button" className="btn-ghost" onClick={close}>취소</button>
      <button type="button" className="btn-primary" disabled={!!id && (!!issue || !duration || !valid)} onClick={save}>
        <Check size={15}/>{id?'오디오 적용':'무음 적용'}
      </button>
    </footer>
  </dialog>;
}

export default function ProjectAudio(props:Props) {
  const [open,setOpen]=useState(false);
  const setting=props.script.content.projectAudio;
  return <>
    <button type="button" className="btn-ghost" onClick={()=>setOpen(true)} aria-haspopup="dialog">
      <Music2 size={15}/>프로젝트 오디오
      {setting && <span className="text-xs text-accent">{setting.volume?setting.volume+'%':'무음'}</span>}
    </button>
    {open && <Editor {...props} close={()=>setOpen(false)}/>}
  </>;
}
