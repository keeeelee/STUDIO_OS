import { useEffect, useRef, useState } from 'react';
import { Check, Music2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import type { Script, ScriptContent } from '@/lib/types';
import { createMediaSignedUrl } from '@/lib/media';
import { audioAssets, audioLimit, sizeMessage } from '@/lib/projectAudio';
import { fps, sceneFrames } from '@/lib/captions';

type Props = { script: Script; apply: (content: ScriptContent) => void };
type Files = Awaited<ReturnType<typeof audioAssets>>;
const seconds = (n:number) => Number(n.toFixed(2)) + '초';

function Editor({script,apply,close}: Props & {close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLAudioElement>(null);
  const saved = script.content.projectAudio;
  const [id,setId] = useState(saved?.assetId ?? '');
  const oldVolume = saved?.volume ?? 100;
  const [volume,setVolume] = useState(Number.isInteger(oldVolume) && oldVolume >= 0 && oldVolume <= 100 ? oldVolume : 100);
  const [files,setFiles] = useState<Files>();
  const [error,setError] = useState('');
  const [failed,setFailed] = useState(false);
  const [playing,setPlaying] = useState(false);
  const [time,setTime] = useState(0);
  const [duration,setDuration] = useState(0);
  const length = script.content.scenes.reduce((sum,s)=>sum+sceneFrames(s.shots ?? []),0)/fps;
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
  useEffect(()=>{player.current!.volume=volume/100;},[volume]);
  function select(value:string){
    if(value===id)return;
    player.current?.pause();
    setPlaying(false);setFailed(false);setTime(0);setDuration(0);setId(value);
    if(!id && value && volume===0)setVolume(100);
  }
  function listen(){
    const a=player.current!;
    if(!a.paused){a.pause();return;}
    void a.play().catch(e=>{if(e.name!=='AbortError')setFailed(true);});
  }
  const issue=error || (large?sizeMessage:failed?'이 음원을 재생할 수 없어요. MP3 또는 WAV 파일을 확인해 주세요.':
    files && id && !chosen?'기존 음원이 없어요. 다른 음원이나 무음을 선택해 주세요.':'');
  function save(){
    const content={...script.content};
    if(id)content.projectAudio={assetId:id,volume};
    else delete content.projectAudio;
    apply(content);close();
  }
  const options=(project:boolean)=>files?.filter(f=>!!f.project_id===project).map(f=>
    <option key={f.id} value={f.id}>{f.name}</option>);
  return <dialog ref={dialog} aria-labelledby="project-audio-title" onCancel={e=>{e.preventDefault();close();}}
    className="m-auto max-h-[92vh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl border border-line bg-ink-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/75">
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
            min={0} max={duration} step={0.01} value={time} disabled={!duration}
            onChange={e=>{player.current!.currentTime=e.target.valueAsNumber;setTime(e.target.valueAsNumber);}}/>
          <span className="shrink-0 tabular-nums text-slate-300">{duration?Math.floor(time)+' / '+Math.ceil(duration)+'초':'준비 중'}</span>
        </div>
        <div className="flex items-center space-x-3 border-t border-line pt-4">
          <label htmlFor="project-audio-volume" className="flex shrink-0 items-center font-medium">
            {volume?<Volume2 className="mr-1.5" size={15}/>:<VolumeX className="mr-1.5" size={15}/>}볼륨
          </label>
          <input id="project-audio-volume" className="min-w-0 flex-1 cursor-pointer accent-teal-400"
            type="range" min={0} max={100} step={1} value={volume} onChange={e=>setVolume(e.target.valueAsNumber)}/>
          <strong className="w-10 text-right tabular-nums text-accent">{volume}%</strong>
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
      <button type="button" className="btn-primary" disabled={!!id && (!!issue || !duration)} onClick={save}>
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
