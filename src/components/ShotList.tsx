import SceneImages from './SceneImages';
import SceneVideos from './SceneVideos';
import ShotImageReview from './ShotImageReview';
import ShotVideoReview from './ShotVideoReview';
import AIGenerationPage from '../pages/AIGenerationPage';
import { useRef } from 'react';
import SceneBoard from './SceneBoard';
import { useEffect, useState } from 'react';
import { ChevronDown, ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { ScriptScene, ScriptShot } from '@/lib/types';
import { AlertTriangle } from 'lucide-react';
import { trackSelection, useShotVideoChecks, type ShotAsset as Asset } from '@/lib/shotVideoChecks';
import { supabase } from '@/lib/supabase';
import { createMediaSignedUrl } from '@/lib/media';

export function useShotMedia(projectId?: string, scenes:ScriptScene[]=[]) {
  const [pending,setPending]=useState(true);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    setPending(true);setAssets([]);
    setError('');
    if (!projectId) return;
    supabase.from('media_assets')
      .select('id,name,media_type,metadata,storage_path,created_at,source_run_id,width,height')
      .eq('project_id',projectId).eq('asset_status','active')
      .eq('bucket_id','studio-assets').in('media_type',['image','video'])
      .order('created_at',{ascending:false})
      .then(result => {
        if (!current) return;
        setPending(false);if (result.error) setError('미디어 목록을 불러오지 못했습니다.');
        else setAssets(result.data as Asset[]);
      });
    return () => { current = false; };
  }, [projectId]);
  const check=useShotVideoChecks(assets,scenes);
  return { pending, assets, error, projectId, check, include:(asset:Asset)=>setAssets(list=>[asset,...list.filter(a=>a.id!==asset.id)]) };
}

function Preview({asset}: {asset: Asset}) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let current = true;
    createMediaSignedUrl(asset.storage_path).then(value => {
      if (current) setUrl(value);
    }).catch(() => { if (current) setUrl('error'); });
    return () => { current = false; };
  }, [asset.storage_path]);
  if (!url || url === 'error') return <small>{url ? '미리보기 불가' : '불러오는 중…'}</small>;
  // A card can stay open past expiry. Only a different URL warrants a reload.
  function recover() {
    createMediaSignedUrl(asset.storage_path).catch(() => '').then(next => {
      setUrl(current => current !== url ? current : next && next !== url ? next : 'error');
    });
  }
  const style = 'max-h-44 w-full rounded-lg bg-black/30 object-contain';
  return asset.media_type === 'image'
    ? <img alt={asset.name} src={url} className={style} onError={recover}/>
    : <video controls preload="metadata" src={url} className={style} onError={recover}/>;
}

export function ShotProgress({scene,media,ratio}:{scene:ScriptScene;media:ReturnType<typeof useShotMedia>;ratio:string}){
  const shots=scene.shots??[];
  if(!shots.length)return null;
  if(media.pending||media.error)return <span className="ml-3 text-xs text-slate-400">{media.error?'미디어 확인 불가':'미디어 확인 중'}</span>;
  const checks=shots.map(s=>media.check(s,ratio)).filter(c=>!!c);
  const warnings=checks.filter(c=>c?.state==='warning').length;
  const unknown=checks.filter(c=>c?.state==='unknown').length;
  const pending=checks.some(c=>c?.state==='pending');
  const pct=Math.round(100*checks.length/shots.length);
  return <span className="ml-3 inline-flex flex-wrap items-center gap-2 text-xs font-normal text-slate-300">
    <span>영상 채택 {checks.length}/{shots.length}</span>
    {warnings>0 && <span className="inline-flex items-center gap-1 rounded bg-amber-400/10 px-1.5 py-0.5 font-medium text-amber-300">
      <AlertTriangle size={12} aria-hidden="true"/>확인 필요 {warnings}컷
    </span>}
    {unknown>0 && <span className="text-slate-400">미확인 {unknown}컷</span>}
    {pending && <span className="text-slate-400">확인 중</span>}
    {!warnings && !unknown && !pending && <>
      <span className="hidden sm:inline-block w-16 h-1.5 rounded-full bg-ink-700 overflow-hidden">
        <span className="block h-full bg-accent" style={{width:pct+'%'}}/>
      </span><span className="text-accent">{pct}%</span>
    </>}
  </span>;
}

export default function ShotList({scene, media, change, scriptId,ratio,jump,captions}: {
  captions?: boolean;
  jump?: {shotId:string; done:()=>void};
  ratio:string;
  scriptId?:string;
  scene: ScriptScene;
  media: ReturnType<typeof useShotMedia>;
  change: (shots: ScriptShot[]) => void;
}) {
  const shots = scene.shots ?? [];
  const [opened,setOpened]=useState<string[]>([]);
  // This list belongs to the expanded scene that opened the storyboard.
  const [reveal,setReveal]=useState<{id:string}|null>(null);
  const target=useRef<HTMLButtonElement>(null);
  function locateShot(id:string){
    setOpened(prev=>prev.includes(id)?prev:[...prev,id]);
    setReveal({id});
  }
  useEffect(()=>{
    if(!reveal)return;
    // Wait for both modal dialogs to unmount and the page scroll lock to clear.
    const frame=requestAnimationFrame(()=>{
      const button=target.current;
      if(!button)return;
      button.focus({preventScroll:true});
      button.scrollIntoView({
        behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',
        block:'start',inline:'nearest',
      });
    });
    const timer=window.setTimeout(()=>setReveal(null),2200);
    return ()=>{cancelAnimationFrame(frame);window.clearTimeout(timer);};
  },[reveal]);
  useEffect(()=>{
    if(!jump)return;
    locateShot(jump.shotId);
    jump.done();
  },[jump]);
  const allOpen=shots.every(s=>opened.includes(s.id));
  function addShot(){
    const id=crypto.randomUUID();
    setOpened(old=>[...old,id]);
    change([...shots,{id,description:'',framing:'',camera:'',seconds:5}]);
  }
  const [task,setTask]=useState<{id:string;mode:'image'|'video'}|null>(null);
  const panel=useRef<HTMLDialogElement>(null);
  const active=shots.find(s=>s.id===task?.id);
  useEffect(()=>{
    const el=panel.current;
    if(!el||!task)return;
    el.showModal();
    const old=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{el.close();document.body.style.overflow=old};
  },[task]);
  const close=()=>setTask(null);
  function move(index: number, offset: number) {
    const next = [...shots];
    const [item] = next.splice(index, 1);
    next.splice(index + offset, 0, item);
    change(next);
  }
  return <div className="border-t border-line pt-4 space-y-3">
    <div className="flex flex-wrap gap-2 items-center justify-between">
      <h3 className="text-sm font-semibold">쇼트 리스트 · {shots.length}컷</h3>
      {shots.length>1&&<button type="button" className="text-xs text-slate-400 hover:text-accent" onClick={()=>setOpened(allOpen?[]:shots.map(s=>s.id))}>{allOpen?'모두 접기':'모두 펼치기'}</button>}
      {shots.length > 0 && scriptId && media.projectId && <SceneImages
        key={scriptId + scene.id} projectId={media.projectId} scriptId={scriptId}
        scene={scene} assets={media.assets} disabled={media.pending || !!media.error}
      />}
      {shots.length > 0 && scriptId && media.projectId && <SceneVideos
        projectId={media.projectId} scriptId={scriptId} scene={scene} ratio={ratio}
        assets={media.assets} disabled={media.pending || !!media.error}
      />}
      {shots.length > 0 && <SceneBoard captionBlocks={captions ? scene.blocks : undefined} onLocate={locateShot} media={media} ratio={ratio} change={change} shots={shots} assets={media.assets} sceneNumber={scene.scene_number}/>}
      <button type="button" className="btn-secondary flex items-center gap-1" onClick={addShot}><Plus size={14}/>쇼트 추가</button>
    </div>
    {shots.length > 0 && media.error && <p className="text-rose-400">{media.error}</p>}
    {active && task && scriptId && media.projectId && <dialog ref={panel} onCancel={close}
      aria-label="쇼트 제작" className="m-auto w-[95vw] max-w-5xl h-[92vh] overflow-y-auto overscroll-contain rounded-xl bg-ink-950 text-slate-200 backdrop:bg-black/70">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-ink-900 border-b border-line p-4">
        <strong className="truncate text-sm">S{scene.scene_number} · 쇼트 {shots.indexOf(active)+1}　{active.description}</strong>
        <button type="button" className="btn-secondary shrink-0" onClick={close}>쇼트로 돌아가기</button>
      </div>
      <div className="p-4"><AIGenerationPage context={{
        projectId:media.projectId,scriptId,scene,shot:active,mode:task.mode,
        adopt:asset=>{
          media.include(asset);
          change(shots.map(s=>s.id!==active.id?s:trackSelection(s,asset.media_type==='image'
            ? {...s,imageId:asset.id}
            : {...s,videoId:asset.id,trim:s.videoId===asset.id?s.trim:undefined})));
          close();
        }
      }}/></div>
    </dialog>}
    {shots.map((shot, i) => {
      const patch = (fields: Partial<ScriptShot>) => change(shots.map(s => s.id === shot.id ? trackSelection(s,{...s,...fields}) : s));
      const check=media.pending || media.error ? undefined : media.check(shot,ratio);
      const has = (type: string, id?: string) => media.assets.some(a=>a.id === id && a.media_type === type);
      const open=opened.includes(shot.id);
      const trim=shot.videoId&&shot.videoId===shot.trim?.videoId?shot.trim:undefined;
      const seconds=trim?trim.end-trim.start:shot.seconds||5;
      const highlighted=reveal?.id===shot.id;
      return <div key={shot.id} className={'rounded-xl border px-3 text-xs motion-safe:transition-colors motion-safe:duration-300 '+
        (highlighted?'border-accent bg-accent/5 ring-1 ring-inset ring-accent/50':'border-line bg-ink-950')}>
        <div className="flex items-center gap-2">
          <button ref={highlighted?target:undefined} type="button" aria-expanded={open} className="scroll-mt-6 flex min-w-0 flex-1 items-center gap-2 py-3 text-left hover:text-accent"
            onClick={()=>setOpened(old=>old.includes(shot.id)?old.filter(id=>id!==shot.id):[...old,shot.id])}>
            <ChevronDown size={15} className={'shrink-0 '+(open?'rotate-180':'')}/>
            <strong className="text-accent shrink-0">{String(i+1).padStart(2,'0')}</strong>
            <span className="flex-1 min-w-0 truncate text-sm" title={shot.description}>{shot.description.trim()||'연출 내용 입력'}</span>
            <span className="shrink-0 text-slate-400">{media.pending||media.error?'—':has('image',shot.imageId)?'이미지 ✓':'이미지 미지정'}</span>
            <span title={check?.details.join(' ')} className={'inline-flex items-center gap-1 shrink-0 '+(
              check?.state==='warning'?'rounded bg-amber-400/10 px-1.5 py-0.5 text-amber-300':
              check?.state==='ok'?'text-accent':'text-slate-400'
            )}>
              {check?.state==='warning' && <AlertTriangle size={12} aria-hidden="true"/>}
              {media.pending||media.error?'—':check?.label??(shot.videoId?'영상 파일 확인':'영상 미지정')}
            </span>
            <span className="shrink-0 tabular-nums text-right w-12" title={trim?'편집 구간':'예상 길이'}>{+seconds.toFixed(1)}초</span>
          </button>
          <button type="button" aria-label="위로" disabled={!i} className="disabled:opacity-25" onClick={()=>move(i,-1)}><ArrowUp size={16}/></button>
          <button type="button" aria-label="아래로" disabled={i===shots.length-1} className="disabled:opacity-25" onClick={()=>move(i,1)}><ArrowDown size={16}/></button>
          <button type="button" aria-label="쇼트 삭제" onClick={()=>{if(window.confirm('쇼트를 삭제할까요? 미디어 파일은 유지됩니다.')) change(shots.filter(s=>s.id!==shot.id));}}><Trash2 size={15}/></button>
        </div>
        {open && <div className="pb-4 space-y-3 border-t border-line pt-3">
        {check && check.details.length>0 && <div role="status" className={'rounded-lg border px-3 py-2 leading-relaxed break-words '+(
          check.state==='warning'?'border-amber-400/25 bg-amber-400/5 text-amber-200':'border-line text-slate-400'
        )}>
          {check.details.map(text=><p key={text}>{text}</p>)}
        </div>}
        <div className="flex flex-wrap gap-2 items-center">
          <button type="button" disabled={!scriptId||!media.projectId} className="btn-secondary" onClick={()=>setTask({id:shot.id,mode:'image'})}>이미지 생성</button>
          {scriptId && media.projectId && <ShotImageReview
            projectId={media.projectId} scriptId={scriptId} sceneId={scene.id} shotId={shot.id}
            number={i+1} currentId={shot.imageId}
            referencePath={media.assets.find(a=>a.id===shot.imageId && a.media_type==='image')?.storage_path}
            adopt={asset=>{media.include(asset); patch({imageId:asset.id});}}
          />}
          <button type="button" disabled={!scriptId||!media.projectId||!has('image',shot.imageId)} className="btn-secondary disabled:opacity-40" onClick={()=>setTask({id:shot.id,mode:'video'})}>기준 이미지로 영상 생성</button>
          {scriptId && media.projectId && <ShotVideoReview
            projectId={media.projectId} scriptId={scriptId} sceneId={scene.id} shotId={shot.id}
            number={i+1} currentId={shot.videoId} trim={trim}
            currentPath={media.assets.find(a=>a.id===shot.videoId && a.media_type==='video')?.storage_path}
            adopt={asset=>{media.include(asset); patch({videoId:asset.id,trim:shot.videoId===asset.id?shot.trim:undefined});}}
          />}
          {!has('image',shot.imageId)&&<span className="text-slate-400">영상 제작 전 기준 이미지를 선택하세요.</span>}
        </div>
        <label className="block"><span className="label">연출 내용</span>
          <textarea rows={2} className="input" value={shot.description} onChange={e=>patch({description:e.target.value})}/>
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label><span className="label">구도</span><input className="input" placeholder="클로즈업" value={shot.framing} onChange={e=>patch({framing:e.target.value})}/></label>
          <label><span className="label">카메라 움직임</span><input className="input" placeholder="고정" value={shot.camera} onChange={e=>patch({camera:e.target.value})}/></label>
          <label><span className="label">{trim?'구간 적용 중 · '+(+seconds.toFixed(1))+'초 (스토리보드에서 수정)':'편집 예상 길이(초)'}</span><input disabled={!!trim} type="number" min="0.1" step="0.1" className="input" value={trim?+seconds.toFixed(1):shot.seconds ?? ''} onChange={e=>patch({seconds:Number(e.target.value)>0 ? Number(e.target.value) : null})}/></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['image','video'] as const).map(kind=>{
            const field = kind === 'image' ? 'imageId' : 'videoId';
            const options = media.assets.filter(a=>a.media_type===kind);
            const selected = options.find(a=>a.id===shot[field]);
            return <div key={kind} className="min-w-0 space-y-2">
              <label className="block"><span className="label">{kind==='image'?'기준 이미지':'채택 영상'}</span>
                <select className="input" value={shot[field] ?? ''} onChange={e=>patch({...(kind==="video"?{trim:undefined}:{}),[field]:e.target.value || undefined})}>
                  <option value="">미지정</option>
                  {shot[field] && !selected && <option disabled value={shot[field]}>파일 확인 필요</option>}
                  {[true,false].map(matches=><optgroup key={String(matches)} label={matches?'이 쇼트에서 생성':'프로젝트 미디어'}>
                    {options.filter(a=>(a.metadata?.shot_id===shot.id)===matches).map(a=>
                      <option key={a.id} value={a.id}>{a.name} · {new Date(a.created_at).toLocaleString('ko-KR')}</option>)}
                  </optgroup>)}
                </select>
              </label>
              {selected && <Preview key={selected.id} asset={selected}/>}
            </div>;
          })}
        </div>
        </div>}
      </div>;
    })}
  </div>;
}
