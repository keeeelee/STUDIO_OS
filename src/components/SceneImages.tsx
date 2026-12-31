import { useEffect, useRef, useState } from 'react';
import { Images, X } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import type { MediaAsset, ScriptScene } from '@/lib/types';
import { enqueueImage, initialChoice, readRuns, readScene, type Choice, type Person, type SceneKey } from '@/lib/sceneImages';

type Props = {
  projectId: string; scriptId: string; scene: ScriptScene; disabled: boolean;
  assets: Pick<MediaAsset, 'id'|'name'|'media_type'>[];
};
type Row = Choice & {id:string; label:string; locked:boolean; hadResult:boolean};

export default function SceneImages(props: Props) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="btn-ghost text-xs" disabled={!user || props.disabled}
      onClick={() => setOpen(true)}><Images size={15}/>씬 이미지 일괄 생성</button>
    {open && user && <BatchDialog {...props} uid={user.id} close={() => setOpen(false)}/>}
  </>;
}

function BatchDialog({uid, projectId, scriptId, scene:initialScene, assets, close}: Props & {uid:string; close:()=>void}) {
  const [scene] = useState(initialScene);
  const dialog = useRef<HTMLDialogElement>(null);
  const running = useRef(false);
  const [key] = useState<SceneKey>({uid, projectId, scriptId, sceneId:scene.id});
  const [people, setPeople] = useState<Person[]>([]);
  const [ratio, setRatio] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const images = assets.filter(a => a.media_type === 'image');
  const shots = scene.shots ?? [];
  const missing = (row: Row) => !!row.referenceId && !images.some(a => a.id === row.referenceId);
  const available = rows.filter(r => !r.locked);
  const chosen = available.filter(r => r.checked);
  const all = available.length > 0 && available.every(r => r.checked);
  const edits = chosen.filter(r => r.referenceId).length;
  const change = (id:string, patch:Partial<Choice>) =>
    setRows(old => old.map(r => r.id === id ? {...r, ...patch} : r));

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let ignore = false;
    Promise.all([readScene(key), readRuns(key)]).then(([project, runs]) => {
      if (ignore) return;
      setPeople(project.people);
      setRatio(project.ratio);
      setRows((scene.shots ?? []).map(shot => {
        const choice = initialChoice(scene, shot, project.people, runs.ready.has(shot.id));
        const blocked = runs.active.has(shot.id) ? '대기 또는 진행 중' : !shot.description.trim() ? '연출 내용 필요' : '';
        const label = blocked || (shot.videoId ? '영상 채택됨' : shot.imageId ? '기준 이미지 있음' :
          runs.ready.has(shot.id) ? '생성 기록 있음' : '');
        return {...choice, id:shot.id, label, hadResult:runs.ready.has(shot.id), locked:!!blocked, checked:choice.checked && !blocked};
      }));
    }).catch(() => { if (!ignore) setError('프로젝트와 생성 기록을 불러오지 못했어요. 창을 닫고 다시 시도하세요.'); });
    return () => { ignore = true; };
  }, [key, scene]);

  async function start() {
    if (running.current || !chosen.length || chosen.some(missing) || done) return;
    running.current = true;
    setBusy(true);
    setError('');
    let sent = 0, skipped = 0, current = 0;
    const submit = async () => {
      const runs = await readRuns(key);
      for (const row of chosen) {
        current = shots.findIndex(s => s.id === row.id) + 1;
        if (!current) throw Error('쇼트 목록이 변경됐어요.');
        if (runs.active.has(row.id) || (runs.ready.has(row.id) && !row.hadResult)) {
          skipped++;
          continue;
        }
        setProgress(`쇼트 ${current} 등록 중 · ${sent + skipped + 1} / ${chosen.length}`);
        await enqueueImage(key, scene, ratio, {
          shot:shots[current - 1], number:current, referenceId:row.referenceId,
          person:people.find(p => p.id === row.personId),
        });
        sent++;
      }
      setProgress(`${sent}컷 등록 완료${skipped ? ' · 기존 요청 ' + skipped + '컷 건너뜀' : ''}`);
    };
    try {
      if (navigator.locks) await navigator.locks.request('studio-images:' + uid + ':' + scene.id, submit);
      else await submit();
    } catch (e) {
      const reason = e instanceof Error ? e.message : '연결과 생성 요청 목록을 확인하세요.';
      setProgress(`등록 확인 ${sent}컷 · ${skipped}컷 건너뜀`);
      setError((current ? '쇼트 ' + current + '에서 등록 중단. ' : '') + reason);
    } finally {
      running.current = false;
      setBusy(false);
      setDone(true);
      if (sent > 0) window.dispatchEvent(new Event('studio-queue-changed'));
    }
  }

  return <dialog ref={dialog} aria-label="씬 이미지 일괄 생성"
    onCancel={e => {e.preventDefault(); if (!running.current) close();}}
    className="m-auto w-[94vw] max-w-3xl rounded-xl border border-line bg-ink-900 text-slate-200 backdrop:bg-black/70">
    <div className="flex flex-col max-h-[86vh] text-sm">
      <header className="border-b border-line p-5">
        <div className="flex justify-between items-center">
          <h3 className="font-semibold text-base">씬 {scene.scene_number} · 이미지 일괄 생성</h3>
          <button type="button" aria-label="닫기" disabled={busy} onClick={close}><X size={18}/></button>
        </div>
        <p className="mt-2 text-xs text-slate-400">쇼트당 1장 · 영문 프롬프트 자동 작성 · 기존 이미지와 영상은 유지돼요.</p>
      </header>
      {!done && <div className="overflow-y-auto overscroll-contain px-5">
        {!ratio && !error && <p className="py-5">쇼트 확인 중…</p>}
        {ratio && <div className="flex items-center justify-between gap-2 py-4 text-xs">
          <label className="flex items-center gap-2"><input type="checkbox" className="accent-teal-400"
            disabled={busy || !available.length} checked={all} onChange={e => {
              const checked = e.target.checked;
              setRows(old => old.map(r => r.locked ? r : {...r, checked}));
            }}/>전체 선택</label>
          <span>{ratio} · 참조 이미지가 있으면 Qwen Edit를 사용해요.</span>
        </div>}
        {rows.map((row, i) => <div key={row.id} className="space-y-3 border-t border-line py-4">
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1 shrink-0 accent-teal-400" checked={row.checked}
              disabled={row.locked || busy} onChange={e => change(row.id, {checked:e.target.checked})}/>
            <span className="shrink-0 text-accent">쇼트 {i+1}</span>
            <span className="min-w-0 flex-1 break-words">{shots[i]?.description || '—'}</span>
            {row.label && <span className="text-xs text-slate-400">{row.label}</span>}
          </label>
          {row.checked && <div className="pl-5 grid sm:grid-cols-2 gap-3">
            <label><span className="label">주인공</span>
              <select className="input" disabled={busy} value={row.personId} onChange={e => {
                const p = people.find(person => person.id === e.target.value);
                change(row.id, {personId:e.target.value, referenceId:p?.reference_asset_id || ''});
              }}>
                <option value="">지정 안 함</option>
                {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label><span className="label">참조 이미지 · {row.referenceId ? 'Qwen Edit' : 'Z-Image Turbo'}</span>
              <select className="input" disabled={busy} value={row.referenceId}
                onChange={e => change(row.id,{referenceId:e.target.value})}>
                <option value="">없음 · 텍스트로 생성</option>
                {missing(row) && <option value={row.referenceId} disabled>현재 프로젝트에 없음 · 다시 선택</option>}
                {images.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </label>
          </div>}
        </div>)}
      </div>}
      <footer className="border-t border-line p-5 space-y-3">
        {error && <p role="alert" className="text-rose-300">{error}</p>}
        {chosen.some(missing) && <p className="text-amber-300">현재 프로젝트에서 쓸 수 있는 참조 이미지를 선택하거나 ‘없음’을 선택하세요.</p>}
        <div className="flex flex-wrap gap-3 justify-between items-center">
          <span role="status" className="text-xs text-slate-300">{progress ||
            `선택 ${chosen.length}컷 · Qwen Edit ${edits}장 · Z-Image Turbo ${chosen.length - edits}장`}</span>
          {done ? <button type="button" className="btn-primary" onClick={close}>쇼트로 돌아가기</button>
            : <button type="button" className="btn-primary" disabled={busy || !chosen.length || chosen.some(missing)}
              onClick={start}>{busy ? '등록 중…' : chosen.length + '컷 대기열 등록'}</button>}
        </div>
        {done && <p className="text-xs text-slate-400">왼쪽 생성 대기열에서 진행 상황을 확인하세요. 각 쇼트의 ‘이미지 생성’에서 결과를 채택할 수 있어요.</p>}
      </footer>
    </div>
  </dialog>;
}
