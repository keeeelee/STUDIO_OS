import GenerationQueue from './GenerationQueue';
import {
  NavLink,
  Outlet,
  useNavigate,
  useLocation,
} from 'react-router-dom';
import { useEffect, useRef } from 'react';
import {
  LayoutDashboard,
  Boxes,
  Users,
  FileCode2,
  Clapperboard,
  TrendingUp,
  BarChart3,
  Settings,
  LogOut,
  Clapperboard as Logo,
  Images,
  WandSparkles,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useUnsavedChanges } from '@/context/UnsavedChangesContext';
const SECTIONS:Record<string,string>={'/ips':'창작 자산','/projects':'제작','/trends':'분석','/settings':'시스템'};
const NAV = [
  { to: '/', label: '대시보드', icon: LayoutDashboard, end: true },
  { to: '/ips', label: 'IP 라이브러리', icon: Boxes },
  { to: '/characters', label: '캐릭터', icon: Users },
  { to: '/prompts', label: '프롬프트', icon: FileCode2 },
  { to: '/projects', label: '콘텐츠 프로덕션', icon: Clapperboard },
  { to: '/media', label: '미디어 라이브러리', icon: Images },
  { to: '/ai-generation', label: 'AI 생성 스튜디오', icon: WandSparkles },
  { to: '/trends', label: '트렌드 인텔리전스', icon: TrendingUp },
  { to: '/insights', label: '인사이트', icon: BarChart3 },
  { to: '/settings', label: '설정', icon: Settings },
];

export default function AppShell() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
const {
  hasUnsavedChanges,
  confirmNavigation,
} = useUnsavedChanges();
const location = useLocation();
useEffect(()=>{
  const parts=location.pathname.split('/').filter(Boolean);
  if(user?.id && parts.length===2 && parts[0]==='projects'){
    try{localStorage.setItem('studio:last-project:'+user.id,parts[1])}catch{ /* storage unavailable */ }
  }
},[location.pathname,user?.id]);

const currentUrl = useRef(
  `${location.pathname}${location.search}${location.hash}`
);
useEffect(() => {
  currentUrl.current =
    `${location.pathname}${location.search}${location.hash}`;
}, [location.pathname, location.search, location.hash]);

useEffect(() => {
  if (!hasUnsavedChanges) return;

  const handlePopState = () => {
    if (!confirmNavigation()) {
      window.history.pushState(
        window.history.state,
        '',
        currentUrl.current
      );
    }
  };

  window.history.pushState(
    window.history.state,
    '',
    currentUrl.current
  );

  window.addEventListener('popstate', handlePopState);

  return () => {
    window.removeEventListener('popstate', handlePopState);
  };
}, [hasUnsavedChanges, location.key, confirmNavigation]);
  return (
    <div className="min-h-screen flex bg-ink-950">
      <aside className="w-60 shrink-0 border-r border-line bg-ink-900 flex flex-col sticky top-0 h-screen">
        <div className="flex items-center gap-2.5 px-5 h-16 border-b border-line">
          <div className="p-1.5 rounded-lg bg-accent/10 border border-accent/20">
            <Logo size={16} className="text-accent" />
          </div>
          <span className="text-sm font-bold tracking-tight text-slate-100">
            STUDIO <span className="text-accent">OS</span>
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <div key={to}>
              {SECTIONS[to] && <h2 className="px-3 pt-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-500">{SECTIONS[to]}</h2>}
            <NavLink
              to={to}
              end={end}
              onClick={(event) => {
  if (!confirmNavigation()) {
    event.preventDefault();
  }
}}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                  isActive
                    ? 'bg-accent/10 text-accent font-medium'
                    : 'text-slate-400 hover:bg-ink-800 hover:text-slate-200'
                }`
              }
            >
              <Icon size={16} />
              {label}
            </NavLink></div>
          ))}
        </nav>
        {user && <GenerationQueue key={user.id} uid={user.id}/> }

        <div className="border-t border-line p-3">
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <div className="w-7 h-7 rounded-full bg-ink-700 flex items-center justify-center text-xs font-semibold text-slate-300">
              {(user?.email ?? '?')[0].toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-slate-300 truncate">
                {user?.email}
              </p>
            </div>
            <button
              onClick={async () => {
  if (!confirmNavigation()) return;

  await signOut();
  navigate('/signin', { replace: true });
}}
              className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-ink-800 transition-colors"
              title="로그아웃"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main className="flex-1 min-w-0">
        <Outlet />
      </main>
    </div>
  );
}
