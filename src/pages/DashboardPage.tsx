import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Boxes,
  Users,
  Clapperboard,
  TrendingUp,
  FileCode2,
  Plus,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Ip, Project, Trend, PerformanceRecord } from '@/lib/types';
import { PRODUCTION_STATUSES } from '@/lib/types';
import { formatDate, formatNumber } from '@/lib/format';
import { useAuth } from '@/context/AuthContext';
import { Spinner, ErrorState } from '@/components/States';
import { StatusChip, PRODUCTION_STATUS_CHIP } from '@/components/Field';

interface DashboardData {
  ips: Ip[];
  projects: Project[];
  trends: Trend[];
  promptCount: number;
  characterCount: number;
  records: PerformanceRecord[];
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchData();
  }, []);

  async function fetchData() {
    setLoading(true);
    setError(null);
    const [ipRes, projectRes, trendRes, promptRes, charRes, recordRes] = await Promise.all([
      supabase.from('ips').select('*').order('updated_at', { ascending: false }),
      supabase.from('projects').select('*').order('updated_at', { ascending: false }),
      supabase.from('trends').select('*').order('collected_date', { ascending: false }),
      supabase.from('prompts').select('id', { count: 'exact', head: true }),
      supabase.from('characters').select('id', { count: 'exact', head: true }),
      supabase.from('performance_records').select('*').order('recorded_date', { ascending: false }),
    ]);
    if (ipRes.error || projectRes.error || trendRes.error || promptRes.error || charRes.error || recordRes.error) {
      setError('대시보드 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
      setLoading(false);
      return;
    }
    setData({
      ips: ipRes.data ?? [],
      projects: projectRes.data ?? [],
      trends: trendRes.data ?? [],
      promptCount: promptRes.count ?? 0,
      characterCount: charRes.count ?? 0,
      records: recordRes.data ?? [],
    });

    setLoading(false);
  }

  if (loading) return <Spinner label="대시보드를 불러오는 중..." />;
  if (error)
    return (
      <div className="p-8 max-w-6xl mx-auto">
        <ErrorState message={error} />
        <button className="btn-ghost mt-4" onClick={fetchData}>다시 시도</button>
      </div>
    );
  if (!data) return null;

  const activeProjects = data.projects.filter((p) => p.production_status !== 'Published' && p.production_status !== 'Completed');
  const publishedCount = data.projects.filter((p) => p.production_status === 'Published').length;
  const analyzedTrends = data.trends.filter((t) => t.analysis_status === 'Analyzed').length;
  const totalViews = data.records.reduce((acc, r) => acc + r.views, 0);

  const statusCounts = PRODUCTION_STATUSES.map((status) => ({
    status,
    count: data.projects.filter((p) => p.production_status === status).length,
  }));
  const maxStatus = Math.max(...statusCounts.map((s) => s.count), 1);

  let lastId:string|null=null;
  try{if(user)lastId=localStorage.getItem('studio:last-project:'+user.id)}catch{ /* storage unavailable */ }
  const last=data.projects.find(p=>p.id===lastId);
  const resume=last??activeProjects[0]??data.projects[0];
  const recentProjects = data.projects.slice(0, 5);
  const recentTrends = data.trends.slice(0, 4);

  const insight =
    data.trends.length > 0
      ? `분석 완료된 트렌드 ${analyzedTrends}건 중 최근 수집된 트렌드는 '${recentTrends[0]?.title}'입니다. 참고할 만한 신호를 확인해보세요.`
      : null;

  const stats = [
    { label: '총 IP', value: String(data.ips.length), icon: <Boxes size={16} />, to: '/ips' },
    { label: '진행 중 프로젝트', value: String(activeProjects.length), icon: <Clapperboard size={16} />, to: '/projects' },
    { label: '캐릭터', value: String(data.characterCount), icon: <Users size={16} />, to: '/characters' },
    { label: '프롬프트', value: String(data.promptCount), icon: <FileCode2 size={16} />, to: '/prompts' },
    { label: '등록된 트렌드', value: String(data.trends.length), icon: <TrendingUp size={16} />, to: '/trends' },
  ];

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="mb-8">
        <h1 className="text-xl font-bold text-slate-100">
          안녕하세요, {user?.email?.split('@')[0] ?? '크리에이터'}님
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          스튜디오 전체 운영 현황을 한눈에 확인하세요.
        </p>
      </div>

      {resume && <Link to={'/projects/'+resume.id}
        className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-accent/20 bg-accent/5 p-5 hover:border-accent/50">
        <div className="min-w-0 flex-1">
          <p className="text-xs text-accent">{last?'마지막으로 연 프로젝트':'최근 프로젝트'}</p>
          <h2 className="mt-1 truncate text-lg font-semibold text-slate-100">{resume.title}</h2>
          <p className="mt-1 text-xs text-slate-400">{resume.aspect_ratio||'1:1'} · {resume.production_status}</p>
        </div>
        <span className="btn-primary">{last?'작업 이어가기':'프로젝트 열기'} <ArrowRight size={15}/></span>
      </Link>}
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
        {stats.map((s) => (
          <Link key={s.label} to={s.to} className="card p-4 hover:border-accent/40 transition-colors group">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-medium text-slate-500">{s.label}</p>
              <span className="text-slate-600 group-hover:text-accent transition-colors">{s.icon}</span>
            </div>
            <p className="mt-1.5 text-2xl font-bold text-slate-100">{s.value}</p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        {/* Production pipeline */}
        <div className="card p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-100">프로덕션 파이프라인</h3>
            <Link to="/projects" className="text-xs text-accent hover:underline flex items-center gap-1">
              전체 보기 <ArrowRight size={11} />
            </Link>
          </div>
          {data.projects.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">
              아직 프로젝트가 없습니다. 첫 콘텐츠 프로젝트를 시작해보세요.
            </p>
          ) : (
            <div className="space-y-2.5">
              {statusCounts.map(({ status, count }) => (
                <div key={status} className="flex items-center gap-3">
                  <span className="w-28 shrink-0 text-[11px] text-slate-500 text-right">{status}</span>
                  <div className="flex-1 h-5 rounded-md bg-ink-900 overflow-hidden">
                    <div
                      className="h-full bg-accent/25 border-r border-accent/60 transition-all"
                      style={{ width: `${Math.max((count / maxStatus) * 100, count > 0 ? 4 : 0)}%` }}
                    />
                  </div>
                  <span className="w-6 text-xs text-slate-400">{count}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Trend intelligence summary */}
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-100">
              <Sparkles size={14} className="text-accent" />
              트렌드 요약
            </h3>
            <Link to="/trends" className="text-xs text-accent hover:underline">보기</Link>
          </div>
          {data.trends.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">
              등록된 트렌드가 없습니다.
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500">분석 완료</span>
                <span className="font-semibold text-slate-200">
                  {analyzedTrends} / {data.trends.length}
                </span>
              </div>
              {recentTrends.map((t) => (
                <div key={t.id} className="rounded-lg border border-line bg-ink-900 px-3 py-2">
                  <p className="text-xs text-slate-300 truncate">{t.title}</p>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {t.platform} · 조회 {formatNumber(t.views)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recent projects */}
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-100">최근 업데이트된 프로젝트</h3>
            <Link to="/projects" className="text-xs text-accent hover:underline">보기</Link>
          </div>
          {recentProjects.length === 0 ? (
            <div className="py-4 text-center">
              <p className="text-sm text-slate-500 mb-3">프로젝트가 없습니다.</p>
              <Link to="/projects" className="btn-ghost text-xs">
                <Plus size={13} />프로젝트 만들기
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              {recentProjects.map((p) => (
                <Link
                  key={p.id}
                  to={'/projects/'+p.id}
                  className="flex items-center justify-between rounded-lg border border-line bg-ink-900 px-3.5 py-2.5 hover:border-line-strong transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm text-slate-200 truncate">{p.title}</p>
                    <p className="text-[11px] text-slate-600">{formatDate(p.updated_at)}</p>
                  </div>
                  <StatusChip status={p.production_status} map={PRODUCTION_STATUS_CHIP} />
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Performance + IP status */}
        <div className="card p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-100">성과 & IP 현황</h3>
            <Link to="/insights" className="text-xs text-accent hover:underline">인사이트</Link>
          </div>
          <div className="grid grid-cols-3 gap-3 mb-4">
            <div className="rounded-lg border border-line bg-ink-900 px-3 py-2.5">
              <p className="text-[11px] text-slate-500">게시 완료</p>
              <p className="text-base font-bold text-slate-100">{publishedCount}</p>
            </div>
            <div className="rounded-lg border border-line bg-ink-900 px-3 py-2.5">
              <p className="text-[11px] text-slate-500">누적 조회</p>
              <p className="text-base font-bold text-slate-100">{formatNumber(totalViews)}</p>
            </div>
            <div className="rounded-lg border border-line bg-ink-900 px-3 py-2.5">
              <p className="text-[11px] text-slate-500">활성 IP</p>
              <p className="text-base font-bold text-slate-100">
                {data.ips.filter((ip) => ip.status === 'Active').length}
              </p>
            </div>
          </div>
          {data.ips.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {data.ips.slice(0, 6).map((ip) => (
                <span key={ip.id} className="chip border-line bg-ink-800 text-slate-400">
                  {ip.name}
                  <span
                    className={`ml-1 h-1.5 w-1.5 rounded-full ${
                      ip.status === 'Active'
                        ? 'bg-emerald-400'
                        : ip.status === 'Planning'
                          ? 'bg-sky-400'
                          : 'bg-slate-600'
                    }`}
                  />
                </span>
              ))}
            </div>
          )}
          {insight && (
            <p className="mt-4 text-xs text-slate-500 leading-relaxed border-t border-line pt-3">
              {insight}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
