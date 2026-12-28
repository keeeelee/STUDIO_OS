import VideoBudget from '@/components/VideoBudget';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, User, Database, Plug, LogOut } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Profile } from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { Spinner, Toast } from '@/components/States';
import { Field } from '@/components/Field';

export default function SettingsPage() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [roleLine, setRoleLine] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2500);
  }

  useEffect(() => {
    if (!user) return;
    fetchProfile();
  }, [user]);

  async function fetchProfile() {
    if (!user) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();
    if (!error && data) {
      setProfile(data);
      setDisplayName(data.display_name);
      setRoleLine(data.role_line);
    } else if (error || !data) {
      // create if missing
      const { data: created } = await supabase
        .from('profiles')
        .insert({ id: user.id, display_name: user.email?.split('@')[0] ?? '' })
        .select()
        .maybeSingle();
      if (created) {
        setProfile(created);
        setDisplayName(created.display_name);
      }
    }
    setLoading(false);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({ display_name: displayName.trim(), role_line: roleLine.trim() })
      .eq('id', user.id);
    setSaving(false);
    showToast(error ? '저장하지 못했습니다.' : '프로필이 저장되었습니다.');
  }

  async function handleExport() {
    if (!user) return;
    showToast('데이터 내보내기를 준비 중...');
    const uid = user.id;
    const [profile, ips, projects, characters, prompts, trends, trendAnalyses, records] =
      await Promise.all([
        supabase.from('profiles').select('*').eq('id', uid),
        supabase.from('ips').select('*').eq('user_id', uid),
        supabase.from('projects').select('*').eq('user_id', uid),
        supabase.from('characters').select('*').eq('user_id', uid),
        supabase.from('prompts').select('*').eq('user_id', uid),
        supabase.from('trends').select('*').eq('user_id', uid),
        supabase.from('trend_analyses').select('*').eq('user_id', uid),
        supabase.from('performance_records').select('*').eq('user_id', uid),
      ]);

    const failed = [profile, ips, projects, characters, prompts, trends, trendAnalyses, records].find(
      (r) => r.error
    );
    if (failed) {
      showToast('내보내기 중 오류가 발생했습니다. 다시 시도해주세요.');
      return;
    }

    const dump = {
      exported_at: new Date().toISOString(),
      profile: profile.data?.[0] ?? null,
      ips: ips.data,
      projects: projects.data,
      characters: characters.data,
      prompts: prompts.data,
      trends: trends.data,
      trend_analyses: trendAnalyses.data,
      performance_records: records.data,
    };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `studio-os-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('내보내기가 완료되었습니다.');
  }

  if (loading) return <Spinner label="설정을 불러오는 중..." />;

  return (
    <div className="p-8 max-w-3xl mx-auto">
      <h1 className="text-xl font-bold text-slate-100 mb-1">설정</h1><VideoBudget edit/>
      <p className="text-sm text-slate-500 mb-8">계정과 앱 환경을 관리하세요.</p>

      <div className="space-y-4">
        {/* Profile */}
        <div className="card p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100 mb-4">
            <User size={15} className="text-accent" />
            프로필
          </h2>
          <form onSubmit={handleSave} className="space-y-4">
            <Field label="이메일">
              <input className="input opacity-60" value={user?.email ?? ''} disabled />
            </Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label="표시 이름">
                <input
                  className="input"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="크리에이터 이름"
                />
              </Field>
              <Field label="한 줄 소개">
                <input
                  className="input"
                  value={roleLine}
                  onChange={(e) => setRoleLine(e.target.value)}
                  placeholder="예: 1인 AI 콘텐츠 스튜디오 운영"
                />
              </Field>
            </div>
            <div className="flex justify-end">
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving && <Loader2 size={14} className="animate-spin" />}
                저장
              </button>
            </div>
          </form>
        </div>

        {/* Data management */}
        <div className="card p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100 mb-2">
            <Database size={15} className="text-accent" />
            데이터 관리
          </h2>
          <p className="text-sm text-slate-500 mb-4">
            모든 데이터는 안전하게 클라우드에 저장되며 브라우저를 새로고침해도 유지됩니다.
            전체 데이터를 JSON 파일로 내보낼 수 있습니다.
          </p>
          <button className="btn-ghost" onClick={handleExport}>
            <Database size={14} />
            전체 데이터 내보내기 (JSON)
          </button>
        </div>

        {/* Future integrations */}
        <div className="card p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-100 mb-2">
            <Plug size={15} className="text-accent" />
            외부 연동 (준비 중)
          </h2>
          <ul className="text-sm text-slate-500 space-y-1.5">
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
              YouTube / TikTok / Instagram 트렌드 API 연동 — 추후 개발 단계에서 지원
            </li>
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
              AI 에이전트 (Bionic) 연동 — 준비 중
            </li>
            <li className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
              로컬 AI 추천 엔진 (LM Studio) 연동 — 준비 중
            </li>
          </ul>
        </div>

        {/* Account */}
        <div className="card p-6">
          <h2 className="text-sm font-semibold text-slate-100 mb-2">계정</h2>
          <p className="text-sm text-slate-500 mb-4">
            로그아웃하면 이 브라우저에서 세션이 종료됩니다.
          </p>
          <button
            className="btn-danger"
            onClick={async () => {
              await signOut();
              navigate('/signin', { replace: true });
            }}
          >
            <LogOut size={14} />
            로그아웃
          </button>
        </div>
      </div>

      <Toast message={toast} />
    </div>
  );
}
