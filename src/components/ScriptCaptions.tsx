import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Captions, Check, RotateCcw, X } from 'lucide-react';
import type { ScriptBlock, ScriptContent } from '@/lib/types';
import { cueAt, dialogues, evenRange, fps, paintCaption, placements, sceneCaptions, sceneFrames, type Cue, type Dialogue } from '@/lib/captions';

export function CaptionLayer({ cues, frame, ratio }: { cues: Cue[]; frame: number; ratio: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const cue = cueAt(cues, frame);
  useLayoutEffect(() => {
    if (ref.current && cue) paintCaption(ref.current, ratio, cue.lines, true);
  }, [cue, ratio]);
  return cue ? <canvas ref={ref} className="pointer-events-none absolute left-0 top-0 h-full w-full object-contain"
    role="img" aria-label={cue.lines.join(' ')}/> : null;
}

type Props = { content: ScriptContent; ratio: string; apply: (next: ScriptContent) => void };
type Row = { block: Dialogue; from: string; to: string; show: boolean };
const time = (f: number) => String(Number((f / fps).toFixed(3)));
function load(content: ScriptContent) {
  return content.scenes.map(scene => {
    const frames = sceneFrames(scene.shots ?? []);
    const current = new Map(placements(scene.blocks ?? [], frames).map(p => [p.block.id, p]));
    const rows = dialogues(scene.blocks ?? []).map(block => {
      const place = current.get(block.id);
      const saved = block.caption?.range;
      const prev = saved && saved[2] > 0 ? [Math.round(saved[0] * frames / saved[2]), Math.round(saved[1] * frames / saved[2])] : [0, frames];
      return { block, from: time(place?.from ?? prev[0]), to: time(place?.to ?? prev[1]), show: !!place };
    });
    return { scene, frames, rows };
  }).filter(g => g.rows.length && g.frames);
}
function distribute(rows: Row[], frames: number) {
  let index = 0;
  const count = rows.filter(r => r.show).length;
  return rows.map(row => {
    if (!row.show) return row;
    const [a, b] = evenRange(index++, count, frames);
    return { ...row, from: time(a), to: time(b) };
  });
}
function compile(content: ScriptContent, groups: ReturnType<typeof load>, ratio: string) {
  const changes = new Map<string, ScriptBlock[]>();
  const errors = new Map<string, string>();
  let visible = 0;
  for (const { scene, frames, rows } of groups) {
    const edits = new Map<string, Dialogue['caption']>();
    let end = 0, i = 0;
    const count = rows.filter(row => row.show).length;
    for (const row of rows) {
      const a = Math.round(Number(row.from) * fps), b = Math.round(Number(row.to) * fps);
      if (!row.show) {
        edits.set(row.block.id, { hidden: true, range: a >= 0 && a < b && b <= frames ? [a, b, frames] : undefined });
        continue;
      }
      if (!row.from.trim() || !row.to.trim() || !(a >= 0 && a < b && b <= frames) || Number(row.from) < 0) {
        errors.set(scene.id, '씬 길이 안에서 시작보다 종료 시간을 늦게 지정해 주세요.');
      } else if (a < end) errors.set(scene.id, '대본 순서대로 자막 시간이 겹치지 않게 조정해 주세요.');
      end = b;
      const [x, y] = evenRange(i++, count, frames);
      edits.set(row.block.id, a === x && b === y ? undefined : { range: [a, b, frames] });
      visible++;
    }
    const blocks = scene.blocks.map(block => block.type === 'dialogue' && edits.has(block.id)
      ? { ...block, caption: edits.get(block.id) } : block);
    if (!errors.has(scene.id)) {
      const { error } = sceneCaptions(blocks, frames, ratio);
      if (error) errors.set(scene.id, error);
    }
    changes.set(scene.id, blocks);
  }
  const scenes = content.scenes.map(s => changes.has(s.id) ? { ...s, blocks: changes.get(s.id)! } : s);
  return { next: { ...content, scenes, captions: true }, errors, visible };
}

function Editor({ content, ratio, apply, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [groups, setGroups] = useState(() => load(content));
  const { next, visible, errors } = useMemo(() => compile(content, groups, ratio), [content, groups, ratio]);
  const skipped = content.scenes.filter(s => !s.shots?.length && dialogues(s.blocks ?? []).length).map(s => s.scene_number);
  useEffect(() => {
    const el = dialog.current!;
    const overflow = document.body.style.overflow;
    el.showModal();
    document.body.style.overflow = 'hidden';
    return () => { el.close(); document.body.style.overflow = overflow; };
  }, []);
  function change(i: number, rows: Row[]) {
    setGroups(prev => prev.map((g, j) => j === i ? { ...g, rows } : g));
  }
  function confirm() {
    if (errors.size || !visible) return;
    apply(next);
    close();
  }
  return <dialog ref={dialog} aria-labelledby="caption-title" onCancel={e => { e.preventDefault(); close(); }}
    className="m-auto w-[94vw] max-w-3xl overflow-hidden rounded-2xl border border-line bg-ink-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/75">
    <div className="flex max-h-[88vh] flex-col text-xs">
      <header className="flex items-center border-b border-line px-5 py-4">
        <Captions size={19} className="mr-2 text-accent"/>
        <h2 id="caption-title" className="text-sm font-semibold">대본 자막</h2>
        <span className="ml-3 text-accent">대사 {visible}개</span>
        <button type="button" onClick={close} aria-label="자막 편집 닫기" className="ml-auto p-1 text-slate-400 hover:text-white"><X size={17}/></button>
      </header>
      <div className="bg-ink-850 px-5 py-3 leading-relaxed text-slate-300">
        각 씬의 시작은 0초예요. 씬 길이가 바뀌면 자막 시간도 같은 비율로 바뀌어요.
        <p className="mt-1 text-slate-400">체크를 해제하면 그 대사를 숨겨요. 대사 내용은 대본에서 수정하세요.</p>
        {!!skipped.length && <p className="mt-1 text-amber-300">쇼트가 없어 제외한 씬 · {skipped.join(', ')}</p>}
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-5">
        {!groups.length && <p className="py-10 text-center text-sm text-slate-300">
          쇼트가 있는 씬에 ‘대사 추가’로 대사를 입력해 주세요.</p>}
        {groups.map(({ scene, frames, rows }, i) => <section key={scene.id} className="border-b border-line py-4 last:border-0">
          <div className="mb-2 flex items-center">
            <strong className="text-sm">씬 {String(scene.scene_number).padStart(2, '0')}</strong>
            <span className="ml-3 text-slate-400">{scene.shots?.length}컷 · {time(frames)}초</span>
            <button type="button" onClick={() => change(i, distribute(rows, frames))}
              className="ml-auto inline-flex items-center py-1 text-accent hover:underline">
              <RotateCcw size={12} className="mr-1"/>균등 배치
            </button>
          </div>
          {rows.map((row, j) => {
            const label = '씬 ' + scene.scene_number + ' 대사 ' + (j + 1);
            const edit = (values: Partial<Row>) => change(i, rows.map((r, k) => k === j ? { ...r, ...values } : r));
            return <div key={row.block.id} className="mt-2 flex flex-wrap items-center justify-between rounded-xl border border-line bg-ink-850 p-3">
              <label className="my-1 mr-3 flex min-w-0 flex-1 cursor-pointer items-center" style={{ flexBasis: '210px' }}>
                <input type="checkbox" className="mr-3 h-4 w-4 shrink-0 accent-teal-400" checked={row.show}
                  onChange={e => edit({ show: e.target.checked })} aria-label={label + ' 표시'}/>
                <span className={'min-w-0 ' + (row.show ? '' : 'opacity-50')}>
                  <span className="mb-1 block break-words text-xs font-medium text-accent">{row.block.character?.trim() || '대사 ' + (j + 1)}</span>
                  <span className="block whitespace-pre-wrap break-words text-sm leading-relaxed">{row.block.text}</span>
                </span>
              </label>
              <div className="my-1 flex space-x-2 text-slate-400">
                {(['from', 'to'] as const).map(key => {
                  const name = key === 'from' ? '시작' : '종료';
                  return <label key={key} className="block">{name} (초)
                    <input disabled={!row.show} aria-label={label + ' ' + name} className="input mt-1 block w-[94px] px-2 py-1.5 tabular-nums disabled:opacity-40"
                      type="number" min={0} max={time(frames)} step="any" value={row[key]}
                      onChange={e => edit({ [key]: e.target.value })}/>
                  </label>;
                })}
              </div>
            </div>;
          })}
          {errors.has(scene.id) && <p role="alert" className="mt-2 text-rose-300">{errors.get(scene.id)}</p>}
        </section>)}
      </div>
      <footer className="space-y-3 border-t border-line bg-ink-850 px-5 py-4">
        <p className={errors.size ? 'text-rose-300' : 'text-slate-300'}>{errors.size ? '시간을 확인할 씬이 ' + errors.size + '개 있어요.'
          : '24fps 기준으로 미리보기와 MP4에 표시해요. 내보낸 영상에는 자막이 고정됩니다.'}</p>
        <div className="flex flex-wrap items-center">
          {content.captions && <button type="button" className="text-slate-300 hover:text-white"
            onClick={() => { apply({ ...content, captions: false }); close(); }}>자막 끄기</button>}
          <div className="ml-auto flex space-x-2">
            <button type="button" className="btn-ghost" onClick={close}>취소</button>
            <button type="button" className="btn-primary" disabled={!visible || !!errors.size} onClick={confirm}>
              <Check size={15}/>자막 적용
            </button>
          </div>
        </div>
      </footer>
    </div>
  </dialog>;
}

export default function ScriptCaptions(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="btn-ghost" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Captions size={16}/>대본 자막{props.content.captions && <span className="text-xs text-accent">켜짐</span>}
    </button>
    {open && <Editor {...props} close={() => setOpen(false)}/>}
  </>;
}
