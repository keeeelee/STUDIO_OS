import {useEffect,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {ChevronDown,Layers} from 'lucide-react';
import RuntimeStatus from './RuntimeStatus';

type Row={id:string;status:string;created_at:string;ai_generations:{title:string;modality:string}|null};
const label:Record<string,string>={queued:'대기',processing:'진행 중',failed:'실패',succeeded:'완료',cancelled:'취소'};
export default function GenerationQueue({uid}:{uid:string}){
 const [rows,setRows]=useState<Row[]|null>(null);
 const [failed,setFailed]=useState(false);
 const [open,setOpen]=useState(false);
 useEffect(()=>{
  let timer=0;
  let pending:AbortController|undefined;
  let stopped=false;
  function cancelRead(){
   window.clearTimeout(timer);
   pending?.abort();
   pending=undefined;
  }
  // A confirmed change supersedes any snapshot taken before the write.
  function refreshSoon(){
   cancelRead();
   if(!stopped&&!document.hidden)timer=window.setTimeout(refresh,0);
  }
  async function refresh(){
   if(stopped||document.hidden||pending)return;
   const read=new AbortController();
   pending=read;
   let delay=20000;
   try{
    const signal=AbortSignal.any([read.signal,AbortSignal.timeout(12000)]);
    const query=()=>supabase.from('ai_generation_runs')
     .select('id,status,created_at,ai_generations(title,modality)').eq('user_id',uid);
    const [active,recent]=await Promise.all([
     query().in('status',['processing','queued']).order('created_at').abortSignal(signal),
     open ? query().in('status',['failed','succeeded','cancelled'])
      .order('created_at',{ascending:false}).limit(5).abortSignal(signal) : null,
    ]);
    if(read.signal.aborted)return;
    if(active.error||recent?.error)throw active.error||recent?.error;
    const finished=(recent?.data??[]) as unknown as Row[];
    // A job can finish between the two reads. Show its final state only once.
    const done=new Set(finished.map(row=>row.id));
    const live=((active.data??[]) as unknown as Row[]).filter(row=>!done.has(row.id));
    if(live.length)delay=6000;
    setRows([...live,...finished]);
    setFailed(false);
   }catch{
    if(!read.signal.aborted)setFailed(true);
   }finally{
    if(pending===read){
     pending=undefined;
     if(!stopped&&!document.hidden)timer=window.setTimeout(refresh,delay);
    }
   }
  }
  window.addEventListener('studio-queue-changed',refreshSoon);
  document.addEventListener('visibilitychange',refreshSoon);
  refreshSoon();
  return ()=>{
   stopped=true;
   window.removeEventListener('studio-queue-changed',refreshSoon);
   document.removeEventListener('visibilitychange',refreshSoon);
   cancelRead();
  };
 },[uid,open]);
 const count=(status:string)=>rows?.filter(r=>r.status===status).length??0;
 return <>
 <RuntimeStatus uid={uid} waiting={!failed && count('queued')>0}/>
 <section className="mx-3 mb-3 rounded-xl border border-line bg-ink-950 text-xs">
  <button type="button" className="p-3 text-left w-full" aria-expanded={open} onClick={()=>setOpen(!open)}>
   <span className="flex gap-2 items-center font-semibold"><Layers size={15} className="text-accent"/>생성 대기열<ChevronDown size={14} className={'ml-auto '+(open?'rotate-180':'')}/></span>
   <span role="status" className="block mt-2 text-slate-400">{failed?'조회 실패 · 재시도 중':!rows?'확인 중…':<>진행 중 <b className="text-accent">{count('processing')}</b>　대기 {count('queued')}</>}</span>
  </button>
  {open&&!failed&&rows&&<div className="max-h-[32vh] overflow-y-auto px-3 pb-2">
   {!rows.length&&<p>생성 기록이 없습니다.</p>}
   {rows.map(r=><div key={r.id} className="border-t border-line py-2">
    <div className="truncate" title={r.ai_generations?.title}>{r.ai_generations?.title||'생성 요청'}</div>
    <div className="flex justify-between mt-1 text-slate-400"><span>{r.ai_generations?.modality==='video'?'영상':'이미지'} · {new Date(r.created_at).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</span>
    <span className={r.status==='failed'?'text-rose-300':r.status==='succeeded'?'text-accent':'text-slate-300'}>{label[r.status]}</span></div>
   </div>)}
  </div>}
 </section></>;
}
