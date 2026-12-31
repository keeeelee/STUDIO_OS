import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, Clapperboard, Download, X } from 'lucide-react';
import type { ScriptShot } from '@/lib/types';
import type { useShotVideoChecks } from '@/lib/shotVideoChecks';

export type ExportMedia = {
  pending:boolean;
  error:string;
  check:ReturnType<typeof useShotVideoChecks>;
};
type Props = {
  shots:ScriptShot[]; ratio:string; media:ExportMedia; missing:number[];
  sceneNumber:number; total:number; disabled:boolean; exporting:boolean;
  pause:()=>void; back:()=>void; onLocate:(shotId:string)=>void; exportMovie:()=>Promise<void>;
};
type Issue = {
  shotId:string; number:number; label:string; details:string[]; required:boolean; waiting:boolean;
};

// Use the board's own missing-file list and the existing shot checks. No extra video reads.
export function exportReport({shots,ratio,media,missing}:Pick<Props,'shots'|'ratio'|'media'|'missing'>){
  const issues:Issue[]=[];
  if(media.pending || media.error)return {issues,waiting:media.pending,blocked:true};
  const absent=new Set(missing);
  shots.forEach((shot,index)=>{
    const number=index+1;
    if(!shot.videoId || absent.has(number)){
      issues.push({shotId:shot.id,number,required:true,waiting:false,
        label:shot.videoId?'채택 영상 파일 없음':'채택 영상 미지정',
        details:[shot.videoId?'프로젝트에서 선택한 파일을 찾을 수 없어요. 다른 영상을 선택해 주세요.':'쇼트 목록에서 영상을 선택해 주세요.']});
      return;
    }
    const check=media.check(shot,ratio);
    if(check?.state==='ok')return;
    const waiting=check?.state==='pending' || !!check?.checking;
    issues.push({shotId:shot.id,number,required:false,waiting,
      label:check?.label??'영상 미확인',
      details:check?.details.length ? check.details : waiting ? [] : ['기준 이미지와 화면비를 확인하지 못했어요.']});
  });
  return {issues,waiting:issues.some(row=>row.waiting),blocked:issues.some(row=>row.required)};
}

function Review({report,sceneNumber,shots,ratio,total,cancel,back,onLocate,confirm,disabled}:{
  report:ReturnType<typeof exportReport>; cancel:()=>void; confirm:()=>void;
} & Pick<Props,'sceneNumber'|'shots'|'ratio'|'total'|'back'|'onLocate'|'disabled'>) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el=ref.current!;
    el.showModal();
    return ()=>el.close();
  },[]);
  const {issues,waiting,blocked}=report;
  const absent=issues.filter(row=>row.required).length;
  const summary=blocked
    ? '영상이 없는 '+absent+'컷을 채워야 전체 씬을 내보낼 수 있어요.'
    : waiting?'점검이 끝나면 내보낼 수 있어요.'
    : issues.length?'현재 채택 영상과 편집 구간을 그대로 사용해요. 화면비가 다르면 검은 여백이 생길 수 있어요.'
    :'모든 쇼트의 점검이 끝났어요.';
  return <dialog ref={ref} aria-label="MP4 내보내기 전 점검"
    onCancel={e=>{e.preventDefault();e.stopPropagation();cancel();}}
    onKeyDown={e=>e.stopPropagation()}
    className="m-auto w-[94vw] max-w-xl max-h-[90vh] overflow-hidden rounded-2xl border border-line bg-ink-900 text-slate-100 shadow-2xl backdrop:bg-black/70">
    <div className="flex max-h-[89vh] flex-col text-sm">
      <header className="flex items-start gap-3 border-b border-line p-4 sm:px-5">
        <Clapperboard size={18} className="mt-0.5 shrink-0 text-accent" aria-hidden="true"/>
        <div className="min-w-0 flex-1">
          <h4 className="font-semibold">MP4 내보내기 전 점검</h4>
          <p className="mt-1 text-xs text-slate-400">씬 {sceneNumber} · {ratio} · {shots.length}컷 · {+total.toFixed(1)}초</p>
        </div>
        <button className="rounded p-1 text-slate-400 hover:text-white" type="button" onClick={cancel} aria-label="점검 닫기"><X size={17}/></button>
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5">
        {issues.length>0 && <ul className="divide-y divide-line" aria-label="확인할 쇼트">
          {issues.map(row=><li key={row.shotId} className="py-3">
            <button type="button" onClick={()=>onLocate(row.shotId)}
              aria-label={'쇼트 '+String(row.number).padStart(2,'0')+'로 이동'}
              className="group flex w-full flex-wrap items-center gap-2 rounded-md py-1 text-left text-xs focus-visible:outline-accent">
              <strong className="text-sm tabular-nums group-hover:text-accent">쇼트 {String(row.number).padStart(2,'0')}</strong>
              <span className={'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium '+
                (row.required?'bg-rose-400/10 text-rose-300':row.waiting?'bg-ink-800 text-slate-300':'bg-amber-400/10 text-amber-300')}>
                {!row.waiting && <AlertTriangle size={12} aria-hidden="true"/>}{row.label}
              </span>
              <span className="ml-auto inline-flex items-center gap-1 font-medium text-accent group-hover:underline">
                이동 <ArrowRight size={14} aria-hidden="true"/>
              </span>
            </button>
            {row.details.map((text,i)=><p key={i} className="mt-1.5 break-words text-xs leading-relaxed text-slate-300">{text}</p>)}
          </li>)}
        </ul>}
      </div>
      <footer className="space-y-3 border-t border-line bg-ink-850 px-4 py-4 sm:px-5">
        <p role="status" className="text-xs leading-relaxed text-slate-300">{summary}</p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={cancel}>취소</button>
          {blocked
            ? <button type="button" className="btn-primary" onClick={back}>쇼트 목록으로</button>
            : <button type="button" disabled={waiting||disabled} className="btn-primary" onClick={confirm}>
                <Download size={15}/>{waiting?'점검 중…':issues.length?'그대로 내보내기':'MP4 내보내기'}
              </button>}
        </div>
      </footer>
    </div>
  </dialog>;
}

export default function ExportCheck(props:Props){
  const {shots,ratio,media,missing,sceneNumber,total,disabled,exporting,pause,back,exportMovie}=props;
  const [open,setOpen]=useState(false);
  const running=useRef(false);
  const report=useMemo(()=>exportReport({shots,ratio,media,missing}),[shots,ratio,media,missing]);
  const locked=disabled||exporting||media.pending||!!media.error;
  async function start(){
    if(locked||report.blocked||report.waiting||running.current)return;
    running.current=true;
    setOpen(false);
    try{await exportMovie();}finally{running.current=false;}
  }
  function request(){
    if(locked||open||running.current)return;
    if(report.issues.length){
      pause();
      setOpen(true);
    }else void start();
  }
  return <>
    <button type="button" className="btn-primary ml-auto" disabled={locked} onClick={request}
      title={media.error||undefined} aria-haspopup={report.issues.length?'dialog':undefined}>
      <Download size={15}/>{exporting?'내보내는 중…':'MP4 내보내기'}
    </button>
    {open && <Review report={report} sceneNumber={sceneNumber} shots={shots} ratio={ratio} total={total}
      disabled={locked} cancel={()=>setOpen(false)} back={back} onLocate={props.onLocate} confirm={()=>void start()}/>}
  </>;
}
