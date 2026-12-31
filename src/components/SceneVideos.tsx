import { useEffect, useRef, useState } from 'react';
import { Video, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import type { MediaAsset, ScriptScene } from '@/lib/types';
import {
  approveBatch, budget, draftVideo, fits, history, isEnglish, usd,
  type Budget, type Item, type Plan,
} from '@/lib/sceneVideos';

type Props={
  projectId:string; scriptId:string; scene:ScriptScene; ratio:string;
  assets:Pick<MediaAsset,'id'|'media_type'|'storage_path'>[]; disabled:boolean;
};
type Row=Item & { url:string; checked:boolean; block:string; dimensions:string };
const message=(e:unknown)=>e instanceof Error?e.message:'연결 상태를 확인하세요.';

export default function SceneVideos(props:Props){
  const {user}=useAuth();
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="btn-ghost text-xs" disabled={!user || props.disabled} onClick={()=>setOpen(true)}>
      <Video size={15}/>씬 영상 일괄 생성
    </button>
    {user && open && <VideoDialog key={user.id+props.scene.id} {...props} uid={user.id} close={()=>setOpen(false)}/>}
  </>;
}

function VideoDialog(props:Props & {uid:string;close:()=>void}){
  const [plan]=useState<Plan>({uid:props.uid,projectId:props.projectId,scriptId:props.scriptId,
    sceneId:props.scene.id,scene:props.scene,ratio:props.ratio});
  const [assets]=useState(props.assets);
  const [rows,setRows]=useState<Row[]>([]);
  const [quote,setQuote]=useState<Budget>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState('');
  const [sent,setSent]=useState<number[]>([]);
  const [finished,setFinished]=useState(false);
  const [review,setReview]=useState(false);
  const dialog=useRef<HTMLDialogElement>(null);
  const scroll=useRef<HTMLDivElement>(null);
  const lock=useRef(false);
  const cancel=useRef(new AbortController());
  const patch=(id:string,fields:Partial<Row>)=>setRows(old=>old.map(r=>r.shot.id===id?{...r,...fields}:r));
  const selected=rows.filter(r=>r.checked);
  const cost=quote ? selected.length*quote.price : 0;
  const next=quote ? quote.used+cost : 0;
  const over=!!quote && next>quote.cap;
  const blocked=!quote || !selected.length || over || !!busy || selected.some(r=>r.block || !r.dimensions || (review && !isEnglish(r.prompt)));
  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    const controller=new AbortController();
    cancel.current=controller;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    async function load(){
      const [b,runs]=await Promise.all([budget(plan.projectId),history(plan)]);
      const items=(plan.scene.shots??[]).map((shot,i)=>{
        const path=assets.find(a=>a.id===shot.imageId && a.media_type==='image')?.storage_path || '';
        const past=runs.get(shot.id);
        const block=past?.active?'대기 또는 진행 중':!path?'기준 이미지 필요':!shot.description.trim()?'연출 내용 필요':'';
        return {shot,number:i+1,path,past,block,prompt:'',url:'',dimensions:'',checked:!block && !shot.videoId && !past};
      });
      const paths=[...new Set(items.map(r=>r.path).filter(Boolean))];
      if(paths.length){
        const links=await supabase.storage.from('studio-assets').createSignedUrls(paths,3600);
        if(links.error)throw Error('기준 이미지를 불러올 수 없어요.');
        for(const r of items){
          r.url=links.data.find(l=>l.path===r.path)?.signedUrl || '';
          if(!r.url && !r.block){r.block='이미지 확인 실패';r.checked=false;}
        }
      }
      if(controller.signal.aborted)return;
      setRows(items);setQuote(b);
    }
    void load().catch(e=>{if(!controller.signal.aborted)setError(message(e));});
    return ()=>{controller.abort();el.close();document.body.style.overflow=previous;};
  },[plan,assets]);

  async function prepare(){
    if(blocked || lock.current)return;
    lock.current=true;setError('');
    const signal=cancel.current.signal;
    let current=0;
    try{
      for(const r of selected){
        if(signal.aborted)return;
        if(r.prompt)continue;
        current=r.number;
        setBusy('쇼트 '+current+' · 영문 작성 중…');
        const prompt=await draftVideo(plan,r,signal);
        if(signal.aborted)return;
        patch(r.shot.id,{prompt});
      }
      setReview(true); scroll.current?.scrollTo(0,0);
    }catch(e){setError('쇼트 '+current+' · '+message(e)+' 아직 유료 등록은 없어요.');}
    finally{setBusy('');lock.current=false;}
  }

  async function submit(){
    if(blocked || lock.current || !review || !quote || finished)return;
    lock.current=true;setError('');setBusy('예산과 쇼트 확인 중…');
    let count=0;
    try{
      const approved=await approveBatch(plan,selected,quote,n=>{
        count++;
        setSent(prev=>[...prev,n]);
        setBusy(count+' / '+selected.length+'컷 등록');
      },cancel.current.signal);
      if(approved)setFinished(true);
    }catch(e){
      setError(message(e));
      setFinished(true);
    }finally{
      lock.current=false;
      setBusy('');
      if(count>0)window.dispatchEvent(new Event('studio-queue-changed'));
    }
  }

  return <dialog ref={dialog} aria-label="씬 영상 일괄 생성" onCancel={e=>{
    e.preventDefault();if(!lock.current || !review)props.close();
  }} className="m-auto w-[95vw] max-w-3xl rounded-xl border border-line bg-ink-900 text-slate-200 backdrop:bg-black/70">
    <div className="flex max-h-[90vh] flex-col text-sm">
      <header className="border-b border-line p-5">
        <div className="flex items-center justify-between">
          <strong className="text-base">씬 {plan.scene.scene_number} · 영상 일괄 생성</strong>
          <button type="button" aria-label="닫기" disabled={!!busy && review} onClick={props.close}><X size={18}/></button>
        </div>
        <p className="mt-1 text-xs text-slate-400">Higgsfield · Kling 2.5 Turbo Standard · {plan.ratio} · 쇼트당 5초 영상 1개</p>
      </header>
      {!finished && <div ref={scroll} className="overflow-y-auto overscroll-contain px-5">
        {!quote && !error && <p className="py-5">예산과 쇼트 확인 중…</p>}
        {quote && <p className="py-3 text-xs text-slate-300">{review?
          '전송할 영문 프롬프트를 확인하고 필요하면 수정하세요. 아직 등록되지 않았어요.':
          '기준 이미지가 필요해요. 채택 영상이나 이전 영상 요청이 있는 쇼트는 기본 선택에서 빠져요.'}</p>}
        {(review?selected:rows).map(r=><div key={r.shot.id} className="flex items-start gap-3 border-t border-line py-3">
          {!review && <input type="checkbox" className="mt-1 accent-teal-400" aria-label={'쇼트 '+r.number}
            disabled={!!r.block || !!busy || !r.dimensions} checked={r.checked}
            onChange={e=>patch(r.shot.id,{checked:e.target.checked})}/>}
          {r.url ? <img className="w-24 sm:w-32 shrink-0 aspect-video rounded bg-black object-contain"
            src={r.url} alt={'쇼트 '+r.number+' 기준 이미지'} onLoad={e=>{
              const {naturalWidth:w,naturalHeight:h}=e.currentTarget;
              patch(r.shot.id,{dimensions:w+'×'+h,...(!fits(w,h,plan.ratio)?{block:'화면비 불일치',checked:false}:{})});
            }} onError={()=>patch(r.shot.id,{block:'이미지 로드 실패',checked:false})}/>
          : <span className="w-24 sm:w-32 shrink-0 rounded bg-ink-950 py-4 text-center text-xs text-slate-500">미지정</span>}
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <strong className="text-accent">쇼트 {r.number}</strong>
              <span className="text-slate-400">{r.dimensions}</span>
              <span className="text-amber-300">{r.block || (r.shot.videoId?'영상 채택됨 · 새 요청은 유료':r.past?'이전 요청 있음 · 과금 내역 확인':'')}</span>
            </div>
            <p className="break-words">{r.shot.description}</p>
            {review && <textarea aria-label={'쇼트 '+r.number+' 영문 프롬프트'} rows={4} disabled={!!busy}
              className="input" value={r.prompt} onChange={e=>patch(r.shot.id,{prompt:e.target.value})}/>}
            {review && !isEnglish(r.prompt) && <p className="text-xs text-amber-300">영문 프롬프트를 입력하세요.</p>}
          </div>
        </div>)}
      </div>}
      <footer className="space-y-3 border-t border-line p-5">
        {error && <p role="alert" className="text-rose-300">{error}</p>}
        {finished ? <>
          <p role="status">대기열 등록 확인 {sent.length}건{sent.length>0?' · 쇼트 '+sent.join(', '):''}</p>
          <p className="text-xs text-slate-400">이미 등록된 요청은 계속 처리돼요. 기존 채택 영상은 유지됩니다.</p>
          <button type="button" className="btn-primary" onClick={props.close}>쇼트로 돌아가기</button>
        </> : quote && <>
          <div className="flex flex-wrap justify-between gap-2">
            <strong>예상 {usd(cost)} <span className="text-xs font-normal text-slate-400">({selected.length}컷 × {usd(quote.price)})</span></strong>
            <span className={over?'text-rose-300':next>=quote.cap*.8?'text-amber-300':'text-slate-300'}>
              {over?'월 예산 초과':'승인 후 월 예상'} {usd(next)} / {usd(quote.cap)}
            </span>
          </div>
          <p className="text-xs text-slate-400">앱 설정 단가 기준이며 실제 요금과 다를 수 있어요. 최종 승인 후 Worker가 기준 이미지와 영문 프롬프트를 Higgsfield에 전송해요.</p>
          <div className="flex flex-wrap gap-2 justify-end">
            {review && <button type="button" disabled={!!busy} className="btn-ghost" onClick={()=>{setError('');setReview(false);}}>선택 변경</button>}
            <button type="button" className="btn-primary" disabled={blocked} onClick={review?submit:prepare}>
              {busy || (review?'유료 승인 확인 · '+usd(cost):'영문 초안 작성 · 무료')}
            </button>
          </div>
        </>}
      </footer>
    </div>
  </dialog>;
}
