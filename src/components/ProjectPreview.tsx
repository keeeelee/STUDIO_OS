import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowUpRight, ChevronLeft, ChevronRight, Film, Loader2, Pause, Play, RotateCcw, X } from 'lucide-react';
import { createMediaSignedUrl } from '@/lib/media';
import { timelineAudio, type ProjectTrack } from '@/lib/projectAudio';
import { CaptionLayer } from './ScriptCaptions';
import { FramePool, TimelineFrame } from './TimelineFrame';
import type { Plan } from './ProjectExport';

type Props = {
  plan: Plan;
  title: string;
  ratio: string;
  close: () => void;
  locate: (sceneId: string, shotId: string) => void;
};
type Cut = Plan['clips'][number] & { offset: number; frames: number };
type View = { index: number; frame: number; playing: boolean; loading: boolean; error: false | 'audio' | 'video' };
const initial: View = { index: 0, frame: 0, playing: false, loading: true, error: false };
const fps = 24;
const pad = (n: number) => String(n).padStart(2, '0');
const seconds = (n: number) => Number(n.toFixed(2)) + '초';
function clock(frame: number) {
  const ticks = Math.round(100 * frame / fps);
  return pad(Math.floor(ticks / 6000)) + ':' + pad(Math.floor(ticks / 100) % 60) + '.' + pad(ticks % 100);
}

// The MP4 renderer rounds each cut independently, then joins the frame counts.
export function timeline(plan: Plan): Cut[] {
  let offset = 0;
  return plan.clips.map(clip => {
    const frames = Math.round(clip.length * fps);
    const cut = { ...clip, offset, frames };
    offset += frames;
    return cut;
  });
}

function player(host: HTMLDivElement, cuts: Cut[], main: { current: HTMLVideoElement | null }, update: (view: View) => void, track: ProjectTrack | null) {
  const total = cuts[cuts.length - 1].offset + cuts[cuts.length - 1].frames;
  let state = initial;
  let elapsed = 0, animation = 0, lastTick = 0, lastMove = 0;
  let disposed = false;
  const newAudio = () => track ? timelineAudio(track, total / fps, () => fail('audio')) : null;
  let sound = newAudio();
  function publish(changes: Partial<View>) {
    if (disposed) return;
    state = { ...state, ...changes };
    update(state);
  }

  // A slot belongs to a cut, even when two adjacent cuts use the same file.
  function load(index: number) {
    const video = document.createElement('video');
    const slot = { index, video, target: cuts[index].start, failed: false };
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.className = 'absolute left-0 top-0 h-full w-full object-contain';
    video.style.opacity = '0';
    host.appendChild(video);
    video.onloadedmetadata = () => align(slot);
    video.onerror = () => {
      slot.failed = true;
      if (main.current === video) fail();
    };
    void createMediaSignedUrl(cuts[index].path).then(url => {
      if (video.parentNode === host) video.src = url;
    }).catch(() => {
      slot.failed = true;
      if (main.current === video) fail();
    });
    return slot;
  }
  type Slot = ReturnType<typeof load>;
  let current: Slot | undefined, next: Slot | undefined;

  function release(slot?: Slot) {
    if (!slot) return;
    const v = slot.video;
    v.onerror = v.onloadedmetadata = null;
    v.pause();
    v.remove();
    v.removeAttribute('src');
    v.load();
  }
  function align(slot: Slot) {
    const v = slot.video;
    if (v.readyState < 1) return;
    if (!Number.isFinite(v.duration) || v.duration <= cuts[slot.index].start) {
      slot.failed = true;
      return;
    }
    const target = Math.min(slot.target, Math.max(0, v.duration - 0.001));
    if (Math.abs(v.currentTime - target) > 0.0001) v.currentTime = target;
  }
  function stop(continuous = false) {
    if (!continuous) sound?.pause();
    cancelAnimationFrame(animation);
    current?.video.pause();
  }
  function fail(reason: 'audio' | 'video' = 'video') {
    stop();
    publish({ error: reason, loading: false, playing: false });
  }
  function tick(now: number) {
    if (!current || disposed) return;
    const { video: v, index } = current;
    const cut = cuts[index];
    const at = cut.offset / fps + elapsed;
    if (current.failed || v.error) { fail(); return; }
    const audioReady = !sound || sound.ready(at);
    if (state.error) return;
    if (now - lastMove > 20000 && !document.hidden) { fail(audioReady ? 'video' : 'audio'); return; }
    const buffering = sound && state.playing && !v.ended && v.readyState < 3 && v.currentTime + 0.05 < v.duration;
    if (v.readyState < 2 || v.seeking || !audioReady || buffering) {
      if (sound && state.playing) {
        sound.pause();
        if (!audioReady) v.pause();
        if (!state.loading) publish({ loading: true });
      }
      lastTick = now;
      animation = requestAnimationFrame(tick);
      return;
    }
    if (state.loading) {
      v.style.opacity = '1';
      publish({ loading: false });
      lastTick = lastMove = now;
      if (!state.playing) return;
      if (cut.start + elapsed < v.duration) {
        const active = current;
        v.play().catch(e => {
          if (!disposed && current === active && state.playing && e.name !== 'AbortError') fail();
        });
      }
    }
    if (!state.playing) return;
    const before = elapsed;
    // Media time stops during buffering. Only extend the last image after the source ends.
    if (v.ended || cut.start + elapsed >= v.duration) {
      elapsed = Math.max(elapsed, v.duration - cut.start) + (now - lastTick) / 1000;
    } else {
      elapsed = Math.max(elapsed, v.currentTime - cut.start);
    }
    lastTick = now;
    if (elapsed > before) lastMove = now;
    const local = Math.floor(elapsed * fps + 1e-5);
    if (local >= cut.frames) {
      if (index + 1 < cuts.length) cue(index + 1, 0, true, false, true);
      else cue(index, cut.frames, false);
      return;
    }
    sound?.playAt(cut.offset / fps + elapsed);
    if (cut.offset + local !== state.frame) publish({ frame: cut.offset + local });
    animation = requestAnimationFrame(tick);
  }
  function cue(index: number, frame = 0, playing = false, reload = false, continuous = false) {
    if (disposed || !cuts[index]) return;
    stop(continuous);
    if (state.error === 'audio') {
      sound?.dispose();
      sound = newAudio();
    }
    const cut = cuts[index];
    if (!continuous) sound?.seek((cut.offset + frame) / fps);
    if (reload || current?.index !== index || current.failed) {
      release(current);
      if (next?.index === index && !next.failed) current = next;
      else { release(next); current = load(index); }
      next = cuts[index + 1] ? load(index + 1) : undefined;
    }
    main.current = current.video;
    elapsed = Math.min(frame, cut.frames - 1) / fps;
    current.target = cut.start + elapsed;
    align(current);
    publish({ index, frame: cut.offset + frame, playing, loading: true, error: false });
    lastMove = performance.now();
    tick(lastMove);
  }
  function seek(frame: number) {
    const target = Math.max(0, Math.min(total, Math.round(frame)));
    const i = cuts.findIndex(c => target < c.offset + c.frames);
    const index = i < 0 ? cuts.length - 1 : i;
    cue(index, target - cuts[index].offset);
  }
  function toggle() {
    if (state.error) { cue(state.index, state.frame - cuts[state.index].offset, false, true); return; }
    if (state.playing) {
      sound?.pause();
      current?.video.pause();
      publish({ playing: false });
      return;
    }
    if (state.frame === total) { cue(0, 0, true); return; }
    cancelAnimationFrame(animation);
    publish({ playing: true, loading: true });
    lastMove = performance.now();
    tick(lastMove);
  }
  function pauseHidden() {
    if (document.hidden && state.playing) toggle();
  }
  document.addEventListener('visibilitychange', pauseHidden);
  cue(0);
  return {
    toggle, seek,
    jump: (index: number) => cue(index, 0, state.playing),
    destroy() {
      disposed = true;
      document.removeEventListener('visibilitychange', pauseHidden);
      stop();
      sound?.dispose();
      main.current = null;
      release(current);
      release(next);
    },
  };
}

const Tile = memo(function Tile({ cut, selected, pool, go }: {
  cut: Cut; selected: boolean; pool: FramePool; go: (frame: number) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let active = true;
    const read = () => {
      void createMediaSignedUrl(cut.path).catch(() => '').then(link => { if (active) setUrl(link); });
    };
    if (!window.IntersectionObserver) { read(); return () => { active = false; }; }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { observer.disconnect(); read(); }
    }, { rootMargin: '150px' });
    observer.observe(ref.current!);
    return () => { active = false; observer.disconnect(); };
  }, [cut.path]);
  const caption = cut.label + ' · ' + seconds(cut.frames / fps);
  return <button ref={ref} type="button" title={caption} aria-label={caption} aria-current={selected}
    className="relative h-[76px] min-w-0 overflow-hidden rounded-lg text-left focus-visible:outline-white -outline-offset-4"
    style={{ flex: cut.frames + ' 1 0%' }} onClick={() => go(cut.offset)}>
    <TimelineFrame pool={pool} src={url} start={cut.start}/>
    <span className="absolute left-0 top-0 h-full w-full bg-gradient-to-t from-black/90 via-transparent to-black/30"/>
    <span className={'absolute top-1.5 left-1.5 max-w-[94%] truncate rounded px-1.5 py-0.5 text-[11px] font-semibold ' +
      (selected ? 'bg-accent text-ink-950' : 'bg-black/70 text-slate-100')}>{cut.label}</span>
    <span className="absolute bottom-1 left-2 font-semibold text-white">{seconds(cut.frames / fps)}</span>
    <span className={'absolute left-0 top-0 h-full w-full rounded-lg ring-inset ring-2 ' + (selected ? 'ring-accent' : 'ring-ink-950 hover:ring-slate-500')}/>
  </button>;
});

const control = 'inline-flex bg-transparent h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-ink-800 hover:text-accent disabled:opacity-30 disabled:cursor-not-allowed';
export default function ProjectPreview({ plan, title, ratio, close, locate }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const playButton = useRef<HTMLButtonElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLVideoElement | null>(null);
  const rail = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const engine = useRef<ReturnType<typeof player> | null>(null);
  const pool = useMemo(() => new FramePool(main), []);
  const cuts = useMemo(() => timeline(plan), [plan]);
  const go = useMemo(() => (frame: number) => engine.current?.seek(frame), []);
  const [view, setView] = useState(initial);
  const { index, frame, playing, loading, error } = view;
  const cut = cuts[index];
  const total = plan.frames;
  const finished = frame === total;
  const [w, h] = ratio.split(':').map(Number);
  const width = w / h;
  const checks = useMemo(() => new Map(plan.groups.flatMap(group => group.issues.map(
    issue => [group.id + '/' + issue.shotId, issue] as const))), [plan]);
  const marks = Math.min(8, Math.max(1, Math.ceil(total / fps / 2)));
  const fraction = frame / total;

  useLayoutEffect(() => {
    const el = dialog.current!;
    const previous = document.body.style.overflow;
    el.showModal();
    playButton.current?.focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    const p = engine.current = player(host.current!, cuts, main, setView, plan.track);
    return () => {
      engine.current = null;
      p.destroy();
      pool.clear();
      el.close();
      document.body.style.overflow = previous;
    };
  }, [cuts, pool, plan.track]);

  useEffect(() => {
    const container = list.current;
    const item = container?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!container || !item) return;
    const top = item.offsetTop, bottom = top + item.offsetHeight;
    if (top < container.scrollTop) container.scrollTop = top;
    else if (bottom > container.scrollTop + container.clientHeight) container.scrollTop = bottom - container.clientHeight;
  }, [index]);

  useEffect(() => {
    const track = rail.current;
    if (!track || track.scrollWidth <= track.clientWidth) return;
    const x = (track.scrollWidth - 12) * fraction + 6;
    if (x < track.scrollLeft || x > track.scrollLeft + track.clientWidth)
      track.scrollLeft = Math.max(0, x - track.clientWidth / 4);
  }, [fraction]);

  // The playhead moves every frame. Lists only change at cut boundaries.
  const tiles = useMemo(() => cuts.map((item, i) =>
    <Tile key={i} cut={item} selected={i === index} pool={pool} go={go}/>), [cuts, index, pool, go]);
  const rows = useMemo(() => cuts.map((item, i) => {
    const issue = checks.get(item.sceneId + '/' + item.shotId);
    return <button key={i} type="button" aria-current={index === i} onClick={() => go(item.offset)}
      title={item.description} className={'block w-full rounded-lg border px-2.5 py-2 text-left ' +
      (index === i ? 'border-accent/50 bg-accent/10' : 'border-transparent hover:bg-ink-800')}>
      <span className="flex items-center">
        <strong className={index === i ? 'text-accent' : 'text-slate-200'}>{item.label}</strong>
        {issue && !issue.waiting && <span className="ml-2 text-amber-300" title={issue.details.join(' ') || issue.label}>
          <AlertTriangle size={13} aria-label={issue.label}/></span>}
        <span className="ml-auto font-mono text-[11px] text-slate-400">{clock(item.offset)}</span>
      </span>
      <span className="mt-1 block truncate text-slate-300">{item.description || '연출 내용 미입력'}</span>
    </button>;
  }), [cuts, index, checks, go]);

  const toggle = () => engine.current?.toggle();
  const jump = (i: number) => engine.current?.jump(i);
  const edit = () => locate(cut.sceneId, cut.shotId);
  return <dialog ref={dialog} aria-labelledby="full-preview-title"
    className="m-auto w-[96vw] max-w-6xl max-h-[96vh] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-ink-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/80"
    onCancel={e => { e.preventDefault(); close(); }}
    onKeyDown={e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (!e.repeat) toggle();
      } else if (!(e.target instanceof HTMLInputElement) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        go(frame + (e.key === 'ArrowRight' ? 1 : -1));
      }
    }}>
    <header className="flex items-center border-b border-line px-4 py-3 sm:px-5">
      <Film className="mr-2.5 shrink-0 text-accent" size={18}/>
      <h2 id="full-preview-title" className="shrink-0 text-sm font-semibold">프로젝트 전체 미리보기</h2>
      <span className="ml-3 mr-2 min-w-0 truncate text-xs text-slate-400">{title}</span>
      {!!plan.cues.length && <span className="shrink-0 text-xs text-accent">대본 자막</span>}
      <span className="ml-auto mr-3 hidden shrink-0 text-xs text-slate-400 sm:inline">{ratio}　24fps　{plan.track?'오디오 '+plan.track.volume+'%':'무음'}</span>
      <button type="button" className={control + ' ml-auto sm:ml-0'} aria-label="미리보기 닫기" onClick={close}><X size={18}/></button>
    </header>
    <div className="space-y-4 p-3 text-xs sm:p-5">
      <div className="grid items-stretch gap-4 md:grid-cols-[minmax(0,1fr)_284px]">
        <div className="min-w-0">
          <div className="flex items-center justify-center overflow-hidden rounded-xl bg-ink-950 p-px">
            <div className="relative w-full overflow-hidden rounded-lg bg-black ring-1 ring-line"
              style={{ maxWidth: 'min(' + 52 * width + 'vh, ' + 510 * width + 'px)' }}>
              <div style={{ paddingTop: 100 / width + '%' }}/>
              <div ref={host} className="absolute left-0 top-0 h-full w-full" aria-hidden="true"/>
              {!loading && !error && <CaptionLayer cues={plan.cues} frame={Math.min(frame,total-1)} ratio={ratio}/>}
              <button type="button" className="absolute left-0 top-0 h-full w-full focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                aria-label={error ? '다시 불러오기' : playing ? '화면에서 일시정지' : '화면에서 재생'} onClick={toggle}/>
              {loading && !error && <span role="status" className="pointer-events-none absolute left-0 top-0 h-full w-full grid place-items-center">
                <Loader2 size={22} className="animate-spin text-accent"/><span className="sr-only">영상 준비 중</span>
              </span>}
              {error && <div role="alert" className="absolute left-0 top-0 h-full w-full flex flex-col items-center justify-center gap-3 bg-black/85 p-3 text-center">
                <AlertTriangle className="text-amber-300" size={21}/>
                <p>{error==='audio'?'프로젝트 음원을 재생할 수 없어요. 오디오 설정에서 원본을 확인해 주세요.':cut.label+' 영상을 재생할 수 없어요.'}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button type="button" className="btn-ghost" onClick={toggle}>다시 시도</button>
                  <button type="button" className="btn-ghost" onClick={error==='audio'?close:edit}>{error==='audio'?'닫기':'쇼트 확인'}</button>
                </div>
              </div>}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center space-x-1 sm:space-x-2">
            <button type="button" aria-label="처음으로" className={control} onClick={() => go(0)}><RotateCcw size={15}/></button>
            <button type="button" aria-label="이전 쇼트" className={control} disabled={!index} onClick={() => jump(index - 1)}><ChevronLeft size={18}/></button>
            <button type="button" ref={playButton} disabled={!!error} onClick={toggle}
              className="inline-flex h-8 items-center justify-center rounded-lg bg-accent px-3 font-semibold text-ink-950 hover:bg-accent-dim disabled:opacity-40">
              {playing ? <Pause className="mr-1.5" size={14}/> : <Play className="mr-1.5" size={14}/>}
              {playing ? '일시정지' : finished ? '다시 재생' : '연속 재생'}
            </button>
            <button type="button" aria-label="다음 쇼트" className={control} disabled={index === cuts.length - 1} onClick={() => jump(index + 1)}><ChevronRight size={18}/></button>
            <strong className="hidden pl-1 text-slate-300 lg:inline">{cut.label}</strong>
            <span className="flex-1 whitespace-nowrap text-right font-mono tabular-nums text-slate-400"><span className="text-accent">{clock(frame)}</span> / {clock(total)}</span>
          </div>
        </div>
        <aside className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-ink-850">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3.5 py-3">
            <strong className="text-sm">재생 순서</strong>
            <span className="text-accent">{plan.groups.length}개 씬 · {cuts.length}컷</span>
          </div>
          <div ref={list} className="relative min-h-[112px] max-h-[185px] flex-1 overflow-y-auto overscroll-contain p-2 md:h-0 md:basis-0 md:max-h-none">
            {rows}
          </div>
          <div className="space-y-2 border-t border-line px-3.5 py-3">
            <div className="flex flex-wrap justify-between gap-1">
              <span className="tabular-nums text-slate-300">원본 구간　{seconds(cut.start)} – {seconds(cut.start + cut.length)}</span>
              <button type="button" className="inline-flex items-center gap-1 font-semibold text-accent hover:underline" onClick={edit}>쇼트로 이동<ArrowUpRight size={13}/></button>
            </div>
            {plan.track && <p className="truncate text-accent" title={plan.track.name}>오디오 {plan.track.volume}% · {plan.track.name}</p>}
            {!!plan.empty.length && <p className="break-words text-[11px] text-slate-400">쇼트가 없어 건너뛴 씬 · {plan.empty.join(', ')}</p>}
          </div>
        </aside>
      </div>
      <section aria-label="프로젝트 타임라인" className="border-t border-line pt-3">
        <div className="mb-1.5 flex flex-wrap items-center">
          <strong className="text-sm">전체 타임라인</strong>
          <span className="mx-3 font-semibold tabular-nums text-accent">{seconds(total / fps)}</span>
          <span className="ml-auto text-[11px] text-slate-400">눈금 드래그로 이동 · 쇼트 클릭으로 선택</span>
        </div>
        <div ref={rail} className="overflow-x-auto pb-1">
          <div className="relative mx-1.5" style={{ minWidth: Math.max(270, cuts.length * 122, marks * 50) }}>
            <div className="relative h-9 font-mono text-[11px] text-slate-400">
              {Array.from({ length: marks + 1 }, (_, i) =>
                <span key={i} className="absolute top-0" style={{ left: i * 100 / marks + '%',
                  transform: 'translateX(-' + (i === 0 ? 0 : i === marks ? 100 : 50) + '%)' }}>
                  {Number((total * i / fps / marks).toFixed(2))}s
                </span>)}
              <div className="absolute bottom-2 h-2 w-full border-r border-slate-600"
                style={{ background: 'repeating-linear-gradient(to right,#64748b 0px,#64748b 1px,transparent 1px,transparent ' + 100 / marks + '%)' }}/>
              <input type="range" min="0" max={total} step="1" value={frame} aria-label="프로젝트 재생 위치" aria-valuetext={clock(frame)}
                onChange={e => go(e.currentTarget.valueAsNumber)}
                className="absolute left-0 top-0 h-full w-full cursor-ew-resize appearance-none opacity-0 accent-teal-400 focus-visible:opacity-30 [&::-webkit-slider-thumb]:h-9 [&::-webkit-slider-thumb]:w-px [&::-webkit-slider-thumb]:appearance-none"/>
            </div>
            <div className="flex rounded-lg bg-ink-950">
              {tiles}
            </div>
            <div aria-hidden="true" className="pointer-events-none absolute bottom-0 top-5 w-0.5 -translate-x-1/2 bg-white shadow" style={{ left: fraction * 100 + '%' }}>
              <div className="absolute -top-0.5 left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 rounded-sm bg-white"/>
            </div>
          </div>
        </div>
      </section>
    </div>
  </dialog>;
}
