import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, BarChart3, Trash2, Loader2, Eye, ThumbsUp, MessageSquare, Share2, Lightbulb } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { PerformanceRecord, Project } from '@/lib/types';
import { PLATFORMS } from '@/lib/types';
import { formatDate, formatNumber, formatNumberFull } from '@/lib/format';
import Modal from '@/components/Modal';
import ConfirmDialog from '@/components/ConfirmDialog';
import { Spinner, EmptyState, ErrorState, Toast } from '@/components/States';
import { Field } from '@/components/Field';

interface RecordForm {
  project_id: string;
  platform: string;
  views: string;
  likes: string;
  comments: string;
  shares: string;
  recorded_date: string;
  notes: string;
}

function emptyForm(projectId = ''): RecordForm {
  return {
    project_id: projectId,
    platform: PLATFORMS[0],
    views: '',
    likes: '',
    comments: '',
    shares: '',
    recorded_date: new Date().toISOString().slice(0, 10),
    notes: '',
  };
}

export default function InsightsPage() {
  const [records, setRecords] = useState<PerformanceRecord[]>([]);
  const [projects, setProjects] = useState<Pick<Project, 'id' | 'title' | 'platform'>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<RecordForm>(emptyForm());
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<PerformanceRecord | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2500);
  }

  useEffect(() => {
    fetchData();
  }, []);

  async function fetchData() {
    setLoading(true);
    setError(null);
    const [recordRes, projectRes] = await Promise.all([
      supabase.from('performance_records').select('*').order('recorded_date', { ascending: false }),
      supabase.from('projects').select('id, title, platform').order('title'),
    ]);
    if (recordRes.error || projectRes.error) {
      setError('데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
    } else {
      setRecords(recordRes.data ?? []);
      setProjects(projectRes.data ?? []);
    }
    setLoading(false);
  }

  const projectName = (id: string) => projects.find((p) => p.id === id)?.title ?? '삭제된 프로젝트';

  const totals = useMemo(() => {
    return records.reduce(
      (acc, r) => ({
        views: acc.views + r.views,
        likes: acc.likes + r.likes,
        comments: acc.comments + r.comments,
        shares: acc.shares + r.shares,
      }),
      { views: 0, likes: 0, comments: 0, shares: 0 }
    );
  }, [records]);

  const engagementRate = useMemo(() => {
    if (totals.views === 0) return 0;
    return ((totals.likes + totals.comments + totals.shares) / totals.views) * 100;
  }, [totals]);

  const byPlatform = useMemo(() => {
    const map = new Map<string, { views: number; likes: number; comments: number; shares: number; count: number }>();
    for (const r of records) {
      const cur = map.get(r.platform) ?? { views: 0, likes: 0, comments: 0, shares: 0, count: 0 };
      cur.views += r.views;
      cur.likes += r.likes;
      cur.comments += r.comments;
      cur.shares += r.shares;
      cur.count += 1;
      map.set(r.platform, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].views - a[1].views);
  }, [records]);

  const topProjects = useMemo(() => {
    const map = new Map<string, { views: number; likes: number; comments: number; shares: number }>();
    for (const r of records) {
      const cur = map.get(r.project_id) ?? { views: 0, likes: 0, comments: 0, shares: 0 };
      cur.views += r.views;
      cur.likes += r.likes;
      cur.comments += r.comments;
      cur.shares += r.shares;
      map.set(r.project_id, cur);
    }
    return [...map.entries()]
      .map(([id, v]) => ({ id, ...v, eng: v.views > 0 ? ((v.likes + v.comments + v.shares) / v.views) * 100 : 0 }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 5);
  }, [records]);

  const maxPlatformViews = Math.max(...byPlatform.map(([, v]) => v.views), 1);

  const recommendations = useMemo(() => {
    const recs: string[] = [];
    if (records.length === 0) return recs;
    const bestPlatform = byPlatform[0];
    if (bestPlatform && byPlatform.length > 1) {
      recs.push(
        `${bestPlatform[0]}에서 평균 대비 높은 조회 성과를 보이고 있습니다. 이 플랫폼에 맞는 포맷을 우선 제작해보세요.`
      );
    }
    if (engagementRate > 0 && engagementRate < 3) {
      recs.push(
        `평균 참여율이 ${engagementRate.toFixed(1)}%입니다. 오프닝 훅을 강화하거나 댓글을 유도하는 요소를 추가해보세요.`
      );
    } else if (engagementRate >= 5) {
      recs.push(
        `평균 참여율이 ${engagementRate.toFixed(1)}%로 우수합니다. 이 포맷을 시리즈로 확장할 여지가 있습니다.`
      );
    }
    const bestEng = [...topProjects].sort((a, b) => b.eng - a.eng)[0];
    if (bestEng && bestEng.views > 0) {
      recs.push(
        `'${projectName(bestEng.id)}' 프로젝트의 참여율(${bestEng.eng.toFixed(1)}%)이 가장 높습니다. 유사 컨셉의 후속 작품을 기획해보세요.`
      );
    }
    return recs;
  }, [records, byPlatform, engagementRate, topProjects]);

  function openCreate() {
    setForm(emptyForm(projects[0]?.id ?? ''));
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.project_id) {
      setFormError('프로젝트를 선택해주세요. 먼저 콘텐츠 프로덕션에서 프로젝트를 만드세요.');
      return;
    }
    if (!form.views && !form.likes && !form.comments && !form.shares) {
      setFormError('최소 하나 이상의 지표를 입력해주세요.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const project = projects.find((p) => p.id === form.project_id);
    const { error } = await supabase.from('performance_records').insert({
      project_id: form.project_id,
      platform: form.platform || project?.platform || PLATFORMS[0],
      views: Number(form.views) || 0,
      likes: Number(form.likes) || 0,
      comments: Number(form.comments) || 0,
      shares: Number(form.shares) || 0,
      recorded_date: form.recorded_date || new Date().toISOString().slice(0, 10),
      notes: form.notes,
    });
    setSaving(false);
    if (error) {
      setFormError('저장하지 못했습니다. 다시 시도해주세요.');
      return;
    }
    setModalOpen(false);
    showToast('성과 기록이 저장되었습니다.');
    fetchData();
  }

  async function handleDelete() {
    if (!deleting) return;
    const { error } = await supabase.from('performance_records').delete().eq('id', deleting.id);
    setDeleting(null);
    if (error) {
      showToast('삭제하지 못했습니다.');
      return;
    }
    showToast('기록이 삭제되었습니다.');
    fetchData();
  }

  const hasProjects = projects.length > 0;

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">인사이트</h1>
          <p className="mt-1 text-sm text-slate-500">
            실제 입력된 성과 데이터를 기반으로 콘텐츠 전략을 개선하세요.
          </p>
        </div>
        <button className="btn-primary" onClick={openCreate}>
          <Plus size={15} />성과 기록 추가
        </button>
      </div>

      {!hasProjects && !loading && (
        <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          성과를 기록하려면 먼저 콘텐츠 프로덕션에서 프로젝트를 만들어야 합니다.
        </div>
      )}

      {error && <div className="mb-4"><ErrorState message={error} /></div>}

      {loading ? (
        <Spinner />
      ) : records.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<BarChart3 size={24} />}
            title="성과 기록이 없습니다"
            description="게시된 콘텐츠의 조회수, 좋아요, 댓글 등을 직접 입력하면 플랫폼별 통계와 인사이트가 자동으로 생성됩니다. 가짜 데이터는 생성되지 않습니다."
            action={
              hasProjects ? (
                <button className="btn-primary" onClick={openCreate}>
                  <Plus size={15} />성과 기록 추가
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Summary cards */}
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              { label: '총 조회수', value: formatNumber(totals.views), icon: <Eye size={13} /> },
              { label: '총 좋아요', value: formatNumber(totals.likes), icon: <ThumbsUp size={13} /> },
              { label: '총 댓글', value: formatNumber(totals.comments), icon: <MessageSquare size={13} /> },
              { label: '총 공유', value: formatNumber(totals.shares), icon: <Share2 size={13} /> },
              { label: '평균 참여율', value: `${engagementRate.toFixed(1)}%`, icon: <BarChart3 size={13} /> },
            ].map((c) => (
              <div key={c.label} className="card p-4">
                <p className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                  {c.icon}
                  {c.label}
                </p>
                <p className="mt-1.5 text-lg font-bold text-slate-100">{c.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Platform stats */}
            <div className="card p-5">
              <h3 className="text-sm font-semibold text-slate-100 mb-4">플랫폼별 성과</h3>
              <div className="space-y-3">
                {byPlatform.map(([platform, v]) => {
                  const eng = v.views > 0 ? ((v.likes + v.comments + v.shares) / v.views) * 100 : 0;
                  return (
                    <div key={platform}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-slate-300 font-medium">{platform}</span>
                        <span className="text-slate-500">
                          조회 {formatNumber(v.views)} · 참여율 {eng.toFixed(1)}% · {v.count}건
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-ink-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-accent/70 transition-all"
                          style={{ width: `${Math.max((v.views / maxPlatformViews) * 100, 2)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Top projects */}
            <div className="card p-5">
              <h3 className="text-sm font-semibold text-slate-100 mb-4">성과 상위 프로젝트</h3>
              {topProjects.length === 0 ? (
                <p className="text-sm text-slate-500">데이터가 없습니다.</p>
              ) : (
                <div className="space-y-2.5">
                  {topProjects.map((p, i) => (
                    <div key={p.id} className="flex items-center gap-3 rounded-lg border border-line bg-ink-900 px-3.5 py-2.5">
                      <span className="text-xs font-bold text-accent w-4">{i + 1}</span>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-slate-200 truncate">{projectName(p.id)}</p>
                        <p className="text-[11px] text-slate-500">
                          조회 {formatNumber(p.views)} · 좋아요 {formatNumber(p.likes)} · 참여율 {p.eng.toFixed(1)}%
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recommendations */}
          {recommendations.length > 0 && (
            <div className="card p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100 mb-3">
                <Lightbulb size={15} className="text-amber2" />
                인사이트 & 제안
              </h3>
              <ul className="space-y-2">
                {recommendations.map((r, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm text-slate-400 leading-relaxed">
                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-accent/60 shrink-0" />
                    {r}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Records table */}
          <div className="card overflow-hidden">
            <div className="px-5 py-4 border-b border-line">
              <h3 className="text-sm font-semibold text-slate-100">성과 기록</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="border-b border-line bg-ink-900">
                  <tr>
                    <th className="th">프로젝트</th>
                    <th className="th">플랫폼</th>
                    <th className="th">조회수</th>
                    <th className="th">좋아요</th>
                    <th className="th">댓글</th>
                    <th className="th">공유</th>
                    <th className="th">기록일</th>
                    <th className="th text-right">작업</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {records.map((r) => (
                    <tr key={r.id} className="hover:bg-ink-800/60 transition-colors">
                      <td className="td font-medium text-slate-100 max-w-[200px] truncate">
                        {projectName(r.project_id)}
                      </td>
                      <td className="td">{r.platform}</td>
                      <td className="td" title={formatNumberFull(r.views)}>{formatNumberFull(r.views)}</td>
                      <td className="td">{formatNumberFull(r.likes)}</td>
                      <td className="td">{formatNumberFull(r.comments)}</td>
                      <td className="td">{formatNumberFull(r.shares)}</td>
                      <td className="td">{formatDate(r.recorded_date)}</td>
                      <td className="td text-right">
                        <button
                          className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-ink-700 transition-colors"
                          onClick={() => setDeleting(r)}
                          title="삭제"
                        >
                          <Trash2 size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="성과 기록 추가">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="프로젝트" required error={formError ?? undefined}>
              <select
                className="input"
                value={form.project_id}
                onChange={(e) => setForm({ ...form, project_id: e.target.value })}
              >
                <option value="">선택...</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
            </Field>
            <Field label="플랫폼">
              <select
                className="input"
                value={form.platform}
                onChange={(e) => setForm({ ...form, platform: e.target.value })}
              >
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-4 gap-3">
            <Field label="조회수">
              <input className="input" type="number" min="0" value={form.views}
                onChange={(e) => setForm({ ...form, views: e.target.value })} />
            </Field>
            <Field label="좋아요">
              <input className="input" type="number" min="0" value={form.likes}
                onChange={(e) => setForm({ ...form, likes: e.target.value })} />
            </Field>
            <Field label="댓글">
              <input className="input" type="number" min="0" value={form.comments}
                onChange={(e) => setForm({ ...form, comments: e.target.value })} />
            </Field>
            <Field label="공유">
              <input className="input" type="number" min="0" value={form.shares}
                onChange={(e) => setForm({ ...form, shares: e.target.value })} />
            </Field>
          </div>
          <Field label="기록일">
            <input className="input" type="date" value={form.recorded_date}
              onChange={(e) => setForm({ ...form, recorded_date: e.target.value })} />
          </Field>
          <Field label="노트">
            <textarea
              className="input min-h-[56px]"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="이 기록에 대한 맥락 (예: 썸네일 변경 후 재측정)"
            />
          </Field>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setModalOpen(false)}>
              취소
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Loader2 size={14} className="animate-spin" />}
              저장
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="기록 삭제"
        message="이 성과 기록을 삭제할까요? 되돌릴 수 없습니다."
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />

      <Toast message={toast} />
    </div>
  );
}
