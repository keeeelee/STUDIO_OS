import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Film, Pause, Play, RefreshCw, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { adoptCandidate, candidates, pageSize, type Candidate, type Scope } from '@/lib/shotCandidates';
import type { MediaAsset, ScriptShot } from '@/lib/types';

type Props = Omit<Scope,'userId'> & {
  number:number; currentId?:string; currentPath?:string; trim?:ScriptShot['trim'];
  adopt:(asset:MediaAsset)=>void;
};
type Clip = { id:string; label:string; path:string };
const stamp = (c:Candidate) => new Date(c.created_at).toLocaleString('ko-KR',{
  month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',
});

export default function ShotVideoReview(props:Props) {
  const {user}=useAuth();
  const [open,setOpen]=useState(false);
  return <>
    <button type="button" className="btn-ghost text-xs" disabled={!user} onClick={()=>setOpen(true)}>
      <Film size={15}/>영상 비교 · 채택
    </button>
    {open && user && <Review key={user.id+props.shotId} {...props} userId={user.id} close={()=>setOpen(false)}/>}
  </>;
}

function Review(props:Props & Scope & {close:()=>void}) {
  const {userId,projectId,scriptId,sceneId,shotId,currentId,currentPath,trim,close}=props;
  const dialog=useRef<HTMLDialogElement>(null);
  const left=useRef<HTMLVideoElement>(null);
  const right=useRef<HTMLVideoElement>(null);
  const locked=useRef(false);
  const [page,setPage]=useState(0);
  const [more,setMore]=useState(false);
  const [items,setItems]=useState<Candidate[]>([]);
  const [pickedId,pick]=useState('');
  const [pin,setPin]=useState<Clip|null>(null);
  const [reload,refresh]=useState(0);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [mediaError,warn]=useState('');
  const [urls,setUrls]=useState<Record<string,string>>({});
  const [ready,setReady]=useState<Set<string>>(new Set());
  const [broken,setBroken]=useState<Set<string>>(new Set());
  const picked=items.find(o=>o.id===pickedId) ?? items.find(o=>pin ? o.id!==pin.id :
    !currentId || o.media_asset_id!==currentId) ?? items[0];
  const number=(index:number)=>page*pageSize+index+1;
  const same=!!currentId && picked?.media_asset_id===currentId;
  const first=pin?.path || currentPath;
  const second=(same && currentPath) || picked?.storage_path || undefined;
  const pair=!!first && !!second && first!==second && (pin ? pin.id!==picked?.id : !same);
  const valid=(path:string|undefined)=>!!path && !!urls[path] && ready.has(path) && !broken.has(path);
  const both=pair && valid(first) && valid(second);
  const canAdopt=!loading && !saving && !!picked && !same && valid(second);
  const stop=()=>{left.current?.pause();right.current?.pause();};
  const dismiss=()=>{if(!locked.current){stop();close();}};
  const choose=(id:string)=>{stop();warn('');setError('');pick(id);};

  useEffect(()=>{
    const el=dialog.current!;
    el.showModal();
    const prev=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{el.close();document.body.style.overflow=prev;};
  },[]);
  useEffect(()=>{
    const ctrl=new AbortController();
    setLoading(true);setError('');warn('');pick('');setItems([]);setMore(false);
    setReady(new Set());setBroken(new Set());setUrls({});
    async function load(){
      const result=await candidates({userId,projectId,scriptId,sceneId,shotId},page,ctrl.signal,'video');
      if(ctrl.signal.aborted)return;
      const paths=[...new Set([currentPath,pin?.path,...result.items.map(o=>o.storage_path)]
        .filter((path):path is string=>!!path))];
      const links:Record<string,string>={};
      if(paths.length){
        const {data,error}=await supabase.storage.from('studio-assets').createSignedUrls(paths,3600);
        if(error)throw Error('영상 주소를 가져오지 못했어요. 새로고침해 주세요.');
        for(const row of data)if(row.path && row.signedUrl)links[row.path]=row.signedUrl;
      }
      if(ctrl.signal.aborted)return;
      setUrls(links);setItems(result.items);setMore(result.more);
    }
    void load().catch(e=>{
      if(!ctrl.signal.aborted)setError(e instanceof Error?e.message:'영상 조회 실패');
    }).finally(()=>{if(!ctrl.signal.aborted)setLoading(false);});
    return ()=>ctrl.abort();
  },[page,reload,userId,projectId,scriptId,sceneId,shotId,currentPath,pin?.path]);

  async function together(){
    const a=left.current,b=right.current;
    if(!a || !b || !both)return;
    warn('');
    try{
      for(const v of [a,b]){v.pause();v.muted=true;v.playbackRate=1;v.currentTime=0;}
      await Promise.all([a.play(),b.play()]);
    }catch(e){
      if(a!==left.current || b!==right.current || (e instanceof Error && e.name==='AbortError'))return;
      stop();warn('동시 재생이 중단됐어요. 각 영상의 재생 버튼을 이용하세요.');
    }
  }

  async function accept(){
    if(locked.current || !canAdopt || !picked)return;
    stop();
    if(currentId && !window.confirm('이 쇼트의 채택 영상을 교체할까요? 기존 영상 파일은 유지되고 이 쇼트의 편집 구간은 초기화돼요.'))return;
    locked.current=true;setSaving(true);setError('');
    try{
      const asset=await adoptCandidate({userId,projectId,scriptId,sceneId,shotId},picked,'video');
      if(dialog.current?.open){props.adopt(asset);close();}
    }catch(e){setError(e instanceof Error?e.message:'영상 채택 실패');}
    finally{locked.current=false;setSaving(false);}
  }

  function player(path:string,label:string,side:'left'|'right'){
    return <div className="min-w-0 space-y-2">
      <div className={'text-xs font-semibold '+(side==='right'?'text-accent':'text-slate-300')}>{label}</div>
      {urls[path] && !broken.has(path)
        ? <video key={urls[path]} aria-label={label} ref={side==='left'?left:right}
          src={urls[path]} controls playsInline muted preload="metadata"
          className="w-full h-[min(38vh,390px)] rounded-lg bg-black object-contain"
          onLoadedMetadata={e=>{
            if(e.currentTarget.videoWidth>0)setReady(old=>new Set(old).add(path));
            else setBroken(old=>new Set(old).add(path));
          }}
          onError={()=>setBroken(old=>new Set(old).add(path))}/>
        : <p className="flex items-center justify-center rounded-lg bg-black h-40 text-xs text-amber-300">재생할 수 없어요. 새로고침해 주세요.</p>}
    </div>;
  }

  return <dialog ref={dialog} aria-label="쇼트 영상 비교" onCancel={e=>{e.preventDefault();dismiss();}}
    className="m-auto max-w-6xl w-[95vw] max-h-[94vh] rounded-xl border border-line bg-ink-900 text-slate-200 backdrop:bg-black/80">
    <div className="flex max-h-[92vh] flex-col">
      <header className="flex items-center gap-3 px-5 py-3 border-b border-line">
        <h3 className="font-semibold text-sm">쇼트 {props.number} · 영상 비교</h3>
        <button type="button" disabled={saving||loading} className="btn-ghost ml-auto text-xs"
          onClick={()=>{stop();setPage(0);setPin(null);refresh(v=>v+1);}}><RefreshCw size={14}/>새로고침</button>
        <button type="button" disabled={saving} aria-label="닫기" className="p-1" onClick={dismiss}><X size={18}/></button>
      </header>
      <div className="p-5 space-y-4 overflow-y-auto overscroll-contain">
        {loading ? <p role="status">영상 확인 중…</p> : <>
          {currentId && !currentPath && <p className="text-amber-300">현재 채택 영상의 파일을 찾을 수 없어요.</p>}
          {(first || second) && <div className={pair?'grid grid-cols-1 gap-4 sm:grid-cols-2':'max-w-3xl mx-auto'}>
            {first && (pair || !second) && player(first,pin?.label||'현재 채택 영상','left')}
            {second && player(second,same?'현재 채택 영상':'후보 '+number(items.indexOf(picked))+' · '+stamp(picked),'right')}
          </div>}
          {pair && <div className="flex gap-2 flex-wrap items-center">
            <button type="button" disabled={!both||saving} className="btn-ghost text-xs" onClick={together}><Play size={13}/>처음부터 함께 재생</button>
            <button type="button" disabled={saving} className="btn-ghost text-xs" onClick={stop}><Pause size={13}/>둘 다 일시정지</button>
            <span className="text-slate-400 text-xs">함께 재생하면 두 영상 모두 음소거돼요.</span>
          </div>}
          {mediaError && <p role="alert" className="text-amber-300">{mediaError}</p>}
          {items.length>0 && <div className="flex items-center gap-2 flex-wrap">
            {(items.length>1 || more || page>0) && <button type="button" className="btn-ghost text-xs"
              disabled={saving || !valid(second) || pin?.id===picked?.id}
              onClick={()=>{if(!second)return;stop();setPin({id:picked.id,path:second,label:'고정 · '+stamp(picked)});}}>
              왼쪽에 고정
            </button>}
            {pin && <button type="button" className="text-accent" disabled={saving} onClick={()=>{stop();setPin(null);}}>고정 해제</button>}
            <span className="ml-auto text-slate-400">최근순 · {page+1}페이지</span>
            <button type="button" className="btn-ghost px-2" disabled={page===0||saving} aria-label="이전 페이지" onClick={()=>{stop();setPage(page-1);}}><ChevronLeft size={14}/></button>
            <button type="button" className="btn-ghost px-2" disabled={!more||saving} aria-label="다음 페이지" onClick={()=>{stop();setPage(page+1);}}><ChevronRight size={14}/></button>
          </div>}
          {!items.length && !error && <p className="py-4 text-center text-slate-400">이 쇼트에 연결된 생성 영상이 없어요.</p>}
          {items.length===1 && !more && !page && !pair && <p className="text-slate-400">후보가 한 개예요. 다른 결과가 생기면 나란히 비교할 수 있어요.</p>}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {items.map((clip,i)=><button key={clip.id} type="button" className={'p-3 text-left rounded-lg border bg-ink-950 '+
              (picked?.id===clip.id?'border-accent':'border-line hover:border-slate-400')} disabled={saving}
              aria-pressed={picked?.id===clip.id} onClick={()=>choose(clip.id)}>
              <span className="flex items-center gap-2">
                <strong>후보 {number(i)}</strong>
                <span className="text-accent">{clip.media_asset_id && clip.media_asset_id===currentId?'채택 중':clip.media_asset_id?'등록됨':''}</span>
                {clip.id===pin?.id && <span className="text-amber-300">고정</span>}
              </span>
              <span className="block mt-1 text-slate-400">{stamp(clip)}{clip.duration_seconds?' · '+Number(clip.duration_seconds)+'초':''}</span>
            </button>)}
          </div>
        </>}
      </div>
      <footer className="border-t border-line flex flex-wrap gap-3 items-center px-5 py-3">
        {error && <p role="alert" className="w-full text-rose-300">{error}</p>}
        <p className="text-slate-400 flex-1">원본 전체 재생{trim && trim.videoId===currentId?' · 현재 편집 구간 '+trim.start+'–'+trim.end+'초':''}</p>
        {!loading && picked && <button type="button" className="btn-primary" disabled={!canAdopt} onClick={accept}>
          {saving?'저장 중…':same?'현재 채택 영상':picked.media_asset_id?'이 쇼트에 채택':'등록하고 채택'}
        </button>}
      </footer>
    </div>
  </dialog>;
}
