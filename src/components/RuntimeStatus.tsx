import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, RefreshCw } from 'lucide-react';

const services = [
  ['worker','Worker','자동 대기 Worker를 실행하고 로그인하세요.'],
  ['comfy','ComfyUI','ComfyUI를 실행하세요. 포트 8188'],
  ['lm','LM Studio','LM Studio의 로컬 서버를 켜세요. 포트 1234'],
] as const;
const names = {
  online:'연결됨', offline:'연결 안 됨', slow:'응답 지연', denied:'접근 거부',
  model:'모델 확인', account:'계정 다름', unexpected:'확인 불가', checking:'확인 중',
};
type Status = keyof typeof names;
type Report = Record<typeof services[number][0],Status>;
function hint(code:Status, offline:string) {
  switch (code) {
    case 'account': return 'STUDIO OS와 같은 계정으로 Worker에 로그인하세요.';
    case 'model': return '서버는 연결됐어요. Qwen3-8B가 모델 목록에 있는지 확인하세요.';
    case 'denied': return '로컬 서버의 접근 권한을 확인하세요.';
    case 'slow': return '응답에 3초 넘게 걸렸어요. 잠시 후 다시 확인하세요.';
    case 'unexpected': return '서버 응답을 확인할 수 없어요. 실행 중인 버전과 포트를 확인하세요.';
    case 'offline': return offline;
    default: return '';
  }
}
function color(code:Status) {
  if (code === 'checking') return 'text-slate-400';
  if (code === 'online') return 'text-accent';
  return code === 'offline' || code === 'account' ? 'text-rose-300' : 'text-amber-300';
}

export default function RuntimeStatus({uid, waiting}:{uid:string; waiting:boolean}) {
  const [report,setReport] = useState<Report|null>(null);
  const [failed,setFailed] = useState(false);
  const [open,setOpen] = useState(false);
  const [refreshing,setRefreshing] = useState(false);
  const active = useRef<AbortController|null>(null);
  const refresh = useCallback(async () => {
    if (document.hidden || active.current) return;
    const request = new AbortController();
    active.current = request;
    setRefreshing(true);
    const timer = window.setTimeout(() => request.abort(), 5500);
    try {
      if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) throw Error();
      const response = await fetch('/studio-local-status',{
        method:'POST', headers:{'X-Studio-User':uid}, signal:request.signal,
        cache:'no-store', redirect:'error', credentials:'omit',
      });
      if (!response.ok) throw Error();
      const body = await response.json();
      if (!services.every(([id]) => typeof body?.[id] === 'string' &&
          Object.prototype.hasOwnProperty.call(names,body[id]))) throw Error();
      if (active.current === request) { setReport(body); setFailed(false); }
    } catch {
      if (active.current === request) { setReport(null); setFailed(true); }
    } finally {
      window.clearTimeout(timer);
      if (active.current === request) { active.current = null; setRefreshing(false); }
    }
  }, [uid]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, waiting ? 8000 : 15000);
    document.addEventListener('visibilitychange',refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',refresh);
      active.current?.abort();
      active.current = null;
    };
  },[refresh,waiting]);
  const state = (id:keyof Report) => report?.[id] ?? (failed ? 'unexpected' : 'checking');
  const issues = services.filter(([id]) => !['online','checking'].includes(state(id)));
  const problem = waiting && (report?.worker === 'offline' || report?.worker === 'account');
  return <section className="mx-3 mb-2 rounded-xl border border-line bg-ink-950 px-3 py-2 text-xs" aria-label="실행 환경">
    <div className="flex gap-1 items-center">
      <button type="button" className="flex flex-1 items-center gap-1 text-left py-1 font-semibold"
        aria-expanded={open} onClick={() => setOpen(v=>!v)}>
        실행 환경
        {issues.length > 0 && <span className="text-amber-300 font-normal text-[11px]">
          {failed ? '확인 불가' : issues.length+'개 확인'}</span>}
        <ChevronDown size={13} className={'text-slate-400 '+(open?'rotate-180':'')}/>
      </button>
      <button type="button" aria-label="연결 상태 새로고침" title="연결 상태 새로고침"
        disabled={refreshing} onClick={refresh} className="p-1 text-slate-400 hover:text-accent">
        <RefreshCw size={13} className={refreshing?'animate-spin':''}/>
      </button>
    </div>
    <button type="button" className="flex items-center justify-between w-full text-[11px] pt-1 pb-0.5"
      aria-expanded={open} onClick={() => setOpen(v=>!v)}>
      {services.map(([id,label]) => <span key={id} title={label+' · '+names[state(id)]}
        className="inline-flex items-center gap-1">
        <span aria-hidden="true" className={'w-1.5 h-1.5 rounded-full bg-current '+color(state(id))}/>
        {label}<span className="sr-only"> {names[state(id)]}</span>
      </span>)}
    </button>
    {problem && <p role="status" className="mt-2 leading-4 text-amber-300">
      {report?.worker === 'account' ? 'Worker 계정이 달라요. 같은 계정으로 다시 로그인하세요.' :
        'Worker를 켜면 대기 중인 요청이 이어져요. 다시 등록할 필요 없어요.'}
    </p>}
    {open && <div className="mt-2 border-t border-line space-y-2 pt-2 overflow-y-auto max-h-[22vh]">
      {failed ? <p className="text-amber-300">상태 조회에 실패했어요. STUDIO OS 개발 서버를 다시 실행해 주세요.</p>
        : services.map(([id,label,help]) => {
          const code = state(id);
          return <div key={id}>
            <div className="flex justify-between"><span>{label}</span><span className={color(code)}>{names[code]}</span></div>
            {hint(code,help) && <p className="mt-1 text-[11px] leading-4 text-slate-400">{hint(code,help)}</p>}
          </div>;
        })}
    </div>}
  </section>;
}
