import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Plus,
  Search,
  TrendingUp,
  Pencil,
  Trash2,
  Loader2,
  ExternalLink,
  Brain,
  Eye,
  ThumbsUp,
  MessageSquare,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Trend, TrendAnalysis, AnalysisStatus } from '@/lib/types';
import {
  TREND_PLATFORMS,
  SOURCE_TYPES,
  ANALYSIS_STATUSES,
  TREND_STAGES,
} from '@/lib/types';
import { formatDate, formatNumber, formatNumberFull } from '@/lib/format';
import Modal from '@/components/Modal';
import ConfirmDialog from '@/components/ConfirmDialog';
import { Spinner, EmptyState, ErrorState, Toast } from '@/components/States';
import { Field, StatusChip, ANALYSIS_STATUS_CHIP } from '@/components/Field';

interface TrendForm {
  platform: string;
  source_url: string;
  title: string;
  description: string;
  published_date: string;
  category: string;
  keywords: string;
  views: string;
  likes: string;
  comments: string;
  source_type: string;
}

interface AnalysisForm {
  summary: string;
  content_format: string;
  opening_hook: string;
  humor_type: string;
  emotional_trigger: string;
  target_audience: string;
  trend_stage: string;
  originality_notes: string;
}

const EMPTY_TREND: TrendForm = {
  platform: TREND_PLATFORMS[0],
  source_url: '',
  title: '',
  description: '',
  published_date: '',
  category: '',
  keywords: '',
  views: '',
  likes: '',
  comments: '',
  source_type: 'Manual',
};

const EMPTY_ANALYSIS: AnalysisForm = {
  summary: '',
  content_format: '',
  opening_hook: '',
  humor_type: '',
  emotional_trigger: '',
  target_audience: '',
  trend_stage: '',
  originality_notes: '',
};

export default function TrendsPage() {
  const [trends, setTrends] = useState<Trend[]>([]);
  const [analyses, setAnalyses] = useState<TrendAnalysis[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState('All');

  const [trendModalOpen, setTrendModalOpen] = useState(false);
  const [editingTrend, setEditingTrend] = useState<Trend | null>(null);
  const [trendForm, setTrendForm] = useState<TrendForm>(EMPTY_TREND);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Trend | null>(null);

  const [analysisTrend, setAnalysisTrend] = useState<Trend | null>(null);
  const [analysisForm, setAnalysisForm] = useState<AnalysisForm>(EMPTY_ANALYSIS);
  const [analysisSaving, setAnalysisSaving] = useState(false);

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
    const [trendRes, analysisRes] = await Promise.all([
      supabase.from('trends').select('*').order('collected_date', { ascending: false }),
      supabase.from('trend_analyses').select('*'),
    ]);
    if (trendRes.error || analysisRes.error) {
      setError('데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
    } else {
      setTrends(trendRes.data ?? []);
      setAnalyses(analysisRes.data ?? []);
    }
    setLoading(false);
  }

  const platformStats = useMemo(() => {
    const map = new Map<string, { count: number; views: number }>();
    for (const t of trends) {
      const cur = map.get(t.platform) ?? { count: 0, views: 0 };
      cur.count += 1;
      cur.views += t.views;
      map.set(t.platform, cur);
    }
    return [...map.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [trends]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trends.filter((t) => {
      if (platformFilter !== 'All' && t.platform !== platformFilter) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [trends, search, platformFilter]);

  function openTrendCreate() {
    setEditingTrend(null);
    setTrendForm(EMPTY_TREND);
    setFormError(null);
    setTrendModalOpen(true);
  }

  function openTrendEdit(t: Trend) {
    setEditingTrend(t);
    setTrendForm({
      platform: t.platform,
      source_url: t.source_url,
      title: t.title,
      description: t.description,
      published_date: t.published_date ?? '',
      category: t.category,
      keywords: t.keywords.join(', '),
      views: String(t.views),
      likes: String(t.likes),
      comments: String(t.comments),
      source_type: t.source_type,
    });
    setFormError(null);
    setTrendModalOpen(true);
  }

  async function handleTrendSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trendForm.title.trim()) {
      setFormError('트렌드 제목을 입력해주세요.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const payload = {
      platform: trendForm.platform,
      source_url: trendForm.source_url,
      title: trendForm.title.trim(),
      description: trendForm.description,
      published_date: trendForm.published_date || null,
      category: trendForm.category,
      keywords: trendForm.keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean),
      views: Number(trendForm.views) || 0,
      likes: Number(trendForm.likes) || 0,
      comments: Number(trendForm.comments) || 0,
      source_type: trendForm.source_type,
    };
    const { error } = editingTrend
      ? await supabase.from('trends').update(payload).eq('id', editingTrend.id)
      : await supabase.from('trends').insert(payload);
    setSaving(false);
    if (error) {
      setFormError('저장하지 못했습니다. 다시 시도해주세요.');
      return;
    }
    setTrendModalOpen(false);
    showToast(editingTrend ? '트렌드가 수정되었습니다.' : '트렌드가 등록되었습니다.');
    fetchData();
  }

  async function handleDelete() {
    if (!deleting) return;
    const { error } = await supabase.from('trends').delete().eq('id', deleting.id);
    setDeleting(null);
    if (error) {
      showToast('삭제하지 못했습니다.');
      return;
    }
    showToast('트렌드가 삭제되었습니다.');
    fetchData();
  }

  function openAnalysis(t: Trend) {
    setAnalysisTrend(t);
    const existing = analyses.find((a) => a.trend_id === t.id);
    if (existing) {
      setAnalysisForm({
        summary: existing.summary,
        content_format: existing.content_format,
        opening_hook: existing.opening_hook,
        humor_type: existing.humor_type,
        emotional_trigger: existing.emotional_trigger,
        target_audience: existing.target_audience,
        trend_stage: existing.trend_stage,
        originality_notes: existing.originality_notes,
      });
    } else {
      setAnalysisForm(EMPTY_ANALYSIS);
    }
  }

  async function handleAnalysisSubmit(e: FormEvent) {
    e.preventDefault();
    if (!analysisTrend) return;
    if (!analysisForm.summary.trim()) {
      showToast('분석 요약을 입력해주세요.');
      return;
    }
    setAnalysisSaving(true);
    const existing = analyses.find((a) => a.trend_id === analysisTrend.id);
    const payload = { ...analysisForm, trend_id: analysisTrend.id };
    const { error } = existing
      ? await supabase.from('trend_analyses').update(payload).eq('id', existing.id)
      : await supabase.from('trend_analyses').insert(payload);
    if (!error) {
      await supabase
        .from('trends')
        .update({ analysis_status: 'Analyzed' })
        .eq('id', analysisTrend.id);
    }
    setAnalysisSaving(false);
    if (error) {
      showToast('분석을 저장하지 못했습니다.');
      return;
    }
    setAnalysisTrend(null);
    showToast('분석이 저장되었습니다.');
    fetchData();
  }

  const analysisFor = (trendId: string) =>
    analyses.find((a) => a.trend_id === trendId);

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">트렌드 인텔리전스</h1>
          <p className="mt-1 text-sm text-slate-500">
            외부 트렌드를 수동으로 등록하고 분석해 콘텐츠 아이디어로 연결하세요.
          </p>
        </div>
        <button className="btn-primary" onClick={openTrendCreate}>
          <Plus size={15} />트렌드 등록
        </button>
      </div>

      {platformStats.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
          {platformStats.slice(0, 5).map(([platform, stat]) => (
            <div key={platform} className="card p-4">
              <p className="text-[11px] font-medium text-slate-500 truncate">{platform}</p>
              <p className="mt-1 text-lg font-bold text-slate-100">{stat.count}</p>
              <p className="text-[11px] text-slate-600">누적 조회 {formatNumber(stat.views)}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-2 mb-5">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="제목, 설명, 키워드 검색..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="input w-44"
          value={platformFilter}
          onChange={(e) => setPlatformFilter(e.target.value)}
        >
          <option value="All">전체 플랫폼</option>
          {TREND_PLATFORMS.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </div>

      {error && <div className="mb-4"><ErrorState message={error} /></div>}

      {loading ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<TrendingUp size={24} />}
            title={trends.length === 0 ? '등록된 트렌드가 없습니다' : '검색 결과가 없습니다'}
            description={
              trends.length === 0
                ? 'YouTube, TikTok 등에서 발견한 트렌드를 직접 등록하고 분석해보세요. 외부 API 연동은 추후 지원될 예정입니다.'
                : '검색어나 필터를 변경해보세요.'
            }
            action={
              trends.length === 0 ? (
                <button className="btn-primary" onClick={openTrendCreate}>
                  <Plus size={15} />트렌드 등록
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line bg-ink-900">
                <tr>
                  <th className="th">제목</th>
                  <th className="th">플랫폼</th>
                  <th className="th">카테고리</th>
                  <th className="th">지표</th>
                  <th className="th">분석</th>
                  <th className="th">수집일</th>
                  <th className="th text-right">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((t) => (
                  <tr key={t.id} className="hover:bg-ink-800/60 transition-colors">
                    <td className="td max-w-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-slate-100 truncate">{t.title}</span>
                        {t.source_url && (
                          <a
                            href={t.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-500 hover:text-accent shrink-0"
                            title="원본 열기"
                          >
                            <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                      {t.keywords.length > 0 && (
                        <span className="text-[11px] text-slate-600">{t.keywords.join(' · ')}</span>
                      )}
                    </td>
                    <td className="td">
                      <span className="chip border-line bg-ink-800 text-slate-400">{t.platform}</span>
                    </td>
                    <td className="td">{t.category || '-'}</td>
                    <td className="td">
                      <div className="flex items-center gap-2.5 text-[11px] text-slate-500">
                        <span className="flex items-center gap-1"><Eye size={11} />{formatNumber(t.views)}</span>
                        <span className="flex items-center gap-1"><ThumbsUp size={11} />{formatNumber(t.likes)}</span>
                        <span className="flex items-center gap-1"><MessageSquare size={11} />{formatNumber(t.comments)}</span>
                      </div>
                    </td>
                    <td className="td">
                      <StatusChip
                        status={t.analysis_status}
                        map={ANALYSIS_STATUS_CHIP}
                      />
                    </td>
                    <td className="td">{formatDate(t.collected_date)}</td>
                    <td className="td text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          className="p-1.5 rounded-md text-slate-500 hover:text-accent hover:bg-ink-700 transition-colors"
                          onClick={() => openAnalysis(t)}
                          title="분석"
                        >
                          <Brain size={13} />
                        </button>
                        <button
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-ink-700 transition-colors"
                          onClick={() => openTrendEdit(t)}
                          title="수정"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-ink-700 transition-colors"
                          onClick={() => setDeleting(t)}
                          title="삭제"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Trend create/edit modal */}
      <Modal
        open={trendModalOpen}
        onClose={() => setTrendModalOpen(false)}
        title={editingTrend ? '트렌드 수정' : '트렌드 등록'}
        wide
      >
        <form onSubmit={handleTrendSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="제목" required error={formError ?? undefined}>
              <input
                className="input"
                value={trendForm.title}
                onChange={(e) => setTrendForm({ ...trendForm, title: e.target.value })}
                placeholder="트렌드 제목"
              />
            </Field>
            <Field label="플랫폼">
              <select
                className="input"
                value={trendForm.platform}
                onChange={(e) => setTrendForm({ ...trendForm, platform: e.target.value })}
              >
                {TREND_PLATFORMS.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="원본 콘텐츠 URL">
            <input
              className="input"
              type="url"
              value={trendForm.source_url}
              onChange={(e) => setTrendForm({ ...trendForm, source_url: e.target.value })}
              placeholder="https://..."
            />
          </Field>
          <Field label="설명">
            <textarea
              className="input min-h-[64px]"
              value={trendForm.description}
              onChange={(e) => setTrendForm({ ...trendForm, description: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label="카테고리">
              <input
                className="input"
                value={trendForm.category}
                onChange={(e) => setTrendForm({ ...trendForm, category: e.target.value })}
                placeholder="예: 밈, 챌린지, 포맷"
              />
            </Field>
            <Field label="게시일">
              <input
                className="input"
                type="date"
                value={trendForm.published_date}
                onChange={(e) => setTrendForm({ ...trendForm, published_date: e.target.value })}
              />
            </Field>
            <Field label="소스 유형">
              <select
                className="input"
                value={trendForm.source_type}
                onChange={(e) => setTrendForm({ ...trendForm, source_type: e.target.value })}
              >
                {SOURCE_TYPES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="키워드">
            <input
              className="input"
              value={trendForm.keywords}
              onChange={(e) => setTrendForm({ ...trendForm, keywords: e.target.value })}
              placeholder="쉼표로 구분"
            />
          </Field>
          <div className="grid grid-cols-3 gap-4">
            <Field label="조회수">
              <input
                className="input"
                type="number"
                min="0"
                value={trendForm.views}
                onChange={(e) => setTrendForm({ ...trendForm, views: e.target.value })}
              />
            </Field>
            <Field label="좋아요">
              <input
                className="input"
                type="number"
                min="0"
                value={trendForm.likes}
                onChange={(e) => setTrendForm({ ...trendForm, likes: e.target.value })}
              />
            </Field>
            <Field label="댓글">
              <input
                className="input"
                type="number"
                min="0"
                value={trendForm.comments}
                onChange={(e) => setTrendForm({ ...trendForm, comments: e.target.value })}
              />
            </Field>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setTrendModalOpen(false)}>
              취소
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Loader2 size={14} className="animate-spin" />}
              {editingTrend ? '저장' : '등록'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Analysis modal */}
      <Modal
        open={!!analysisTrend}
        onClose={() => setAnalysisTrend(null)}
        title={`트렌드 분석 — ${analysisTrend?.title ?? ''}`}
        wide
      >
        <form onSubmit={handleAnalysisSubmit} className="space-y-4">
          <Field label="분석 요약" required>
            <textarea
              className="input min-h-[80px]"
              value={analysisForm.summary}
              onChange={(e) => setAnalysisForm({ ...analysisForm, summary: e.target.value })}
              placeholder="이 트렌드가 왜 작동하는지 요약하세요"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="콘텐츠 포맷">
              <input
                className="input"
                value={analysisForm.content_format}
                onChange={(e) => setAnalysisForm({ ...analysisForm, content_format: e.target.value })}
              />
            </Field>
            <Field label="트렌드 단계">
              <select
                className="input"
                value={analysisForm.trend_stage}
                onChange={(e) => setAnalysisForm({ ...analysisForm, trend_stage: e.target.value })}
              >
                <option value="">선택...</option>
                {TREND_STAGES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="오프닝 훅">
            <textarea
              className="input min-h-[64px]"
              value={analysisForm.opening_hook}
              onChange={(e) => setAnalysisForm({ ...analysisForm, opening_hook: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="유머 유형 (선택)">
              <input
                className="input"
                value={analysisForm.humor_type}
                onChange={(e) => setAnalysisForm({ ...analysisForm, humor_type: e.target.value })}
                placeholder="예: 상황 코미디, 풍자"
              />
            </Field>
            <Field label="감정 트리거">
              <input
                className="input"
                value={analysisForm.emotional_trigger}
                onChange={(e) => setAnalysisForm({ ...analysisForm, emotional_trigger: e.target.value })}
                placeholder="예: 공감, 호기심, 분노"
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="타겟 시청자">
              <input
                className="input"
                value={analysisForm.target_audience}
                onChange={(e) => setAnalysisForm({ ...analysisForm, target_audience: e.target.value })}
              />
            </Field>
            <Field label="독창성 노트">
              <input
                className="input"
                value={analysisForm.originality_notes}
                onChange={(e) => setAnalysisForm({ ...analysisForm, originality_notes: e.target.value })}
                placeholder="차별화 포인트"
              />
            </Field>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setAnalysisTrend(null)}>
              취소
            </button>
            <button type="submit" className="btn-primary" disabled={analysisSaving}>
              {analysisSaving && <Loader2 size={14} className="animate-spin" />}
              저장
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="트렌드 삭제"
        message={`'${deleting?.title}' 트렌드를 삭제할까요? 연결된 분석 기록도 함께 삭제되며, 되돌릴 수 없습니다.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />

      <Toast message={toast} />
    </div>
  );
}
