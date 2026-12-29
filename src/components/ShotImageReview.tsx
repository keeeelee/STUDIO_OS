import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Images, Maximize2, RefreshCw, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { adoptCandidate, candidates, pageSize, type Candidate, type Scope } from '@/lib/shotCandidates';
import type { MediaAsset } from '@/lib/types';

type Props = Omit<Scope,'userId'> & {
  number:number; currentId?:string; referencePath?:string;
  adopt:(asset:MediaAsset)=>void;
};
const when = (value:string) => new Date(value).toLocaleString('ko-KR',{
  month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',
});

export default function ShotImageReview(props:Props) {
  const {user} = useAuth();
  const [open,setOpen] = useState(false);
  return <>
    <button type="button" disabled={!user} onClick={()=>setOpen(true)} className="btn-ghost text-xs">
      <Images size={15}/>이미지 비교 · 채택
    </button>
    {open && user && <ReviewDialog key={user.id+props.shotId} {...props} userId={user.id} close={()=>setOpen(false)}/>}
  </>;
}

function ReviewDialog(props:Props & Scope & {close:()=>void}) {
  const {userId,projectId,scriptId,sceneId,shotId,currentId,referencePath,close} = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [page,setPage] = useState(0);
  const [revision,reload] = useState(0);
  const [items,setItems] = useState<Candidate[]>([]);
  const [more,setMore] = useState(false);
  const [urls,setUrls] = useState<Record<string,string>>({});
  const [index,setIndex] = useState(0);
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState(false);
  const [error,setError] = useState('');
  const [zoom,setZoom] = useState('');
  const [loaded,setLoaded] = useState('');
  const [unavailable,setUnavailable] = useState<Set<string>>(new Set());
  const [pin,setPin] = useState<{id:string; path:string; label:string}|null>(null);
  const picked = items[index];
  const chosenPath = picked?.storage_path || '';
  const adopted = !!currentId && picked?.media_asset_id === currentId;
  const canAdopt = !!picked && !adopted && loaded===chosenPath && !!urls[chosenPath] && !unavailable.has(chosenPath);
  const scope = {userId,projectId,scriptId,sceneId,shotId};

  useEffect(()=>{
    const el=dialog.current!;
    const old = document.body.style.overflow;
    el.showModal();
    document.body.style.overflow='hidden';
    return ()=>{el.close(); document.body.style.overflow=old;};
  },[]);

  const pinnedPath = useRef<string>();
  useEffect(()=>{
    const abort = new AbortController();
    setLoading(true); setError(''); setItems([]); setMore(false); setLoaded('');
    setUnavailable(new Set()); setZoom('');
    async function load() {
      const result = await candidates({userId,projectId,scriptId,sceneId,shotId},page,abort.signal);
      if (abort.signal.aborted) return;
      const paths = [...new Set([referencePath, pinnedPath.current, ...result.items.map(o=>o.storage_path)]
        .filter((v):v is string=>!!v))];
      const signed:Record<string,string> = {};
      if (paths.length) {
        const links=await supabase.storage.from('studio-assets').createSignedUrls(paths,3600);
        if (links.error) throw Error('미리보기 주소를 가져오지 못했어요. 새로고침해 주세요.');
        for (const link of links.data) if (link.path && link.signedUrl) signed[link.path]=link.signedUrl;
      }
      if (abort.signal.aborted) return;
      setUrls(signed); setItems(result.items); setMore(result.more);
      const first=result.items.findIndex(o=>(!currentId || o.media_asset_id!==currentId) && o.storage_path!==pinnedPath.current);
      setIndex(Math.max(0,first));
    }
    void load().catch(e=>{
      if(!abort.signal.aborted) setError(e instanceof Error?e.message:'미리보기 로딩 실패');
    }).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return ()=>abort.abort();
  },[userId,projectId,scriptId,sceneId,shotId,currentId,referencePath,page,revision]);

  async function accept(){
    if(lock.current || !canAdopt) return;
    if(currentId && !window.confirm('이 쇼트의 기준 이미지를 교체할까요? 기존 파일과 채택 영상은 유지돼요.')) return;
    lock.current=true; setSaving(true); setError('');
    try{
      const asset=await adoptCandidate(scope,picked);
      if(dialog.current?.open){props.adopt(asset); close();}
    }catch(e){setError(e instanceof Error?e.message:'이미지를 채택하지 못했어요.');}
    finally{lock.current=false;setSaving(false);}
  }
  const failed = (path:string)=>setUnavailable(prev=>new Set(prev).add(path));
  function imagePanel(path:string|undefined,label:string,candidate=false){
    const ok=path && urls[path] && !unavailable.has(path);
    return <div className="min-w-0">
      <div className="mb-2 flex justify-between gap-2 text-xs">
        <strong className={candidate?'text-accent':'text-slate-300'}>{label}</strong>
        {ok && <span className="text-slate-400">클릭해서 원본 보기</span>}
      </div>
      <button type="button" aria-label={label+' 확대'} disabled={!ok||saving} onClick={()=>setZoom(path!)}
        className="relative grid w-full place-items-center rounded-lg border border-line bg-black/60 overflow-hidden h-[min(37vh,420px)] enabled:cursor-zoom-in">
        {ok ? <>
          <img src={urls[path!]} key={path} alt={label} onError={()=>failed(path!)}
            onLoad={()=>{if(candidate)setLoaded(path!);}}
            className="absolute inset-0 h-full w-full object-contain"/>
          <Maximize2 size={16} className="absolute bottom-3 right-3 text-white drop-shadow"/>
        </> : <span className="px-4 text-xs text-slate-400">{!path && !currentId
          ? '아래에서 후보를 고른 뒤 비교 기준으로 고정할 수 있어요.' : '미리보기 불가 · 새로고침해 주세요.'}</span>}
      </button>
    </div>;
  }
  return <dialog ref={dialog} aria-label="쇼트 이미지 비교" onCancel={e=>{
      e.preventDefault(); if(zoom)setZoom(''); else if(!lock.current)close();
    }} className="m-auto max-w-6xl w-[95vw] max-h-[94vh] rounded-xl border border-line bg-ink-900 text-slate-200 backdrop:bg-black/80">
    <div className={zoom?'hidden':'flex max-h-[92vh] flex-col'}>
      <header className="flex items-center gap-3 px-5 py-3 border-b border-line">
        <h3 className="font-semibold text-sm">쇼트 {props.number} · 이미지 비교</h3>
        <button type="button" className="ml-auto btn-ghost text-xs" disabled={loading||saving}
          onClick={()=>{setPage(0); reload(r=>r+1);}}><RefreshCw size={13}/>새로고침</button>
        <button type="button" disabled={saving} aria-label="닫기" className="p-1" onClick={close}><X size={18}/></button>
      </header>
      <div className="p-5 space-y-4 overflow-y-auto overscroll-contain">
        {loading ? <p role="status">이미지 확인 중…</p> : !picked ? !error &&
          <p className="py-8 text-center text-sm text-slate-400">아직 이 쇼트에 연결된 이미지 결과가 없어요.</p>
        : <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {imagePanel(pin?.path||referencePath,pin?.label||(currentId?'현재 기준 이미지':'기준 이미지 미지정'))}
            {imagePanel(chosenPath,'후보 '+(page*pageSize+index+1),true)}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button type="button" className="btn-ghost text-xs" disabled={saving || !urls[chosenPath] || unavailable.has(chosenPath) || (items.length<2 && page===0 && !more)}
              onClick={()=>{
                pinnedPath.current=chosenPath;
                setPin({id:picked.id,path:chosenPath,label:'비교 기준 · 후보 '+(page*pageSize+index+1)});
                setIndex((index+1)%items.length);
              }}>
              왼쪽에 고정
            </button>
            {pin && <button type="button" disabled={saving} className="text-accent" onClick={()=>{pinnedPath.current=undefined;setPin(null);}}>고정 해제</button>}
            <span className="ml-auto text-slate-400">최근순 · {page+1}페이지</span>
            <button type="button" aria-label="이전 페이지" className="btn-ghost px-2" disabled={saving||page===0}
              onClick={()=>setPage(p=>p-1)}><ChevronLeft size={14}/></button>
            <button type="button" aria-label="다음 페이지" className="btn-ghost px-2" disabled={saving||!more}
              onClick={()=>setPage(p=>p+1)}><ChevronRight size={14}/></button>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-2">
            {items.map((o,i)=>{
              const path=o.storage_path!;
              const tag=o.media_asset_id && o.media_asset_id===currentId?'채택 중':pin?.id===o.id?'고정':o.media_asset_id?'등록됨':'';
              return <button type="button" key={o.id} disabled={saving} aria-pressed={index===i}
                aria-label={'후보 '+(page*pageSize+i+1)+' '+tag} onClick={()=>setIndex(i)}
                className={'overflow-hidden rounded-lg border bg-ink-950 text-left '+(index===i?'border-accent ring-1 ring-accent':'border-line hover:border-slate-400')}>
                <span className="relative grid place-items-center aspect-video bg-black/40">
                  {urls[path] && !unavailable.has(path) ? <img src={urls[path]} loading="lazy" alt={o.file_name}
                    onError={()=>failed(path)} className="absolute inset-0 w-full h-full object-contain"/>:'미리보기 불가'}
                  {tag && <span className="absolute top-1 left-1 rounded bg-black/80 text-accent text-[10px] px-1">{tag}</span>}
                </span>
                <span className="block px-2 py-1 truncate text-[11px] text-slate-300">{page*pageSize+i+1} · {when(o.created_at)}</span>
              </button>;
            })}
          </div>
        </>}
      </div>
      <footer className="border-t border-line px-5 py-3 flex flex-wrap items-center gap-3">
        {error && <p role="alert" className="w-full text-rose-300">{error}</p>}
        {picked && !loading && <>
          <span className="min-w-0 flex-1 truncate text-slate-400">{picked.file_name}</span>
          <button type="button" className="btn-primary" disabled={!canAdopt || saving} onClick={accept}>
            {saving?'저장 중…':adopted?'현재 기준 이미지':picked.media_asset_id?'이 쇼트에 채택':'등록하고 채택'}
          </button>
        </>}
      </footer>
    </div>
    {zoom && <div className="flex flex-col h-[90vh] bg-black">
      <div className="flex justify-between items-center px-4 py-2"><span>원본 크기 · 100%</span>
        <button type="button" className="btn-ghost" autoFocus onClick={()=>setZoom('')}>비교로 돌아가기</button>
      </div>
      <div className="overflow-auto flex-1 overscroll-contain">
        <button type="button" aria-label="확대 닫기" onClick={()=>setZoom('')} className="min-w-full min-h-full grid place-items-center cursor-zoom-out">
          <img alt="원본 이미지" className="max-w-none w-auto h-auto" src={urls[zoom]}/>
        </button>
      </div>
    </div>}
  </dialog>;
}
