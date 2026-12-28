import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Search, Clapperboard, Pencil, Trash2, Loader2, LayoutList, Columns3, CalendarDays } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Ip, Project, ProductionStatus, ScriptStatus } from '@/lib/types';
import {
  PLATFORMS,
  CONTENT_FORMATS,
  PRODUCTION_STATUSES,
  SCRIPT_STATUSES,
} from '@/lib/types';
import { formatDate } from '@/lib/format';
import Modal from '@/components/Modal';
import ConfirmDialog from '@/components/ConfirmDialog';
import { Spinner, EmptyState, ErrorState, Toast } from '@/components/States';
import { Field, StatusChip, PRODUCTION_STATUS_CHIP, SCRIPT_STATUS_CHIP } from '@/components/Field';
import { useNavigate } from 'react-router-dom';

interface ProjectForm {
  aspect_ratio:string;
  title: string;
  ip_id: string;
  content_format: string;
  platform: string;
  concept: string;
  script_status: ScriptStatus;
  production_status: ProductionStatus;
  planned_publish_date: string;
  production_notes: string;
  related_assets: string;
  final_output_url: string;
}

const EMPTY_FORM: ProjectForm = {
  aspect_ratio:'1:1',
  title: '',
  ip_id: '',
  content_format: CONTENT_FORMATS[0],
  platform: PLATFORMS[0],
  concept: '',
  script_status: 'Not Started',
  production_status: 'Idea',
  planned_publish_date: '',
  production_notes: '',
  related_assets: '',
  final_output_url: '',
};

export default function ProjectsPage() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<Project[]>([]);
  const [ips, setIps] = useState<Pick<Ip, 'id' | 'name'>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [view, setView] = useState<'list' | 'board'>('board');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [form, setForm] = useState<ProjectForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Project | null>(null);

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
    const [projectRes, ipRes] = await Promise.all([
      supabase.from('projects').select('*').order('updated_at', { ascending: false }),
      supabase.from('ips').select('id, name').order('name'),
    ]);
    if (projectRes.error || ipRes.error) {
      setError('데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
    } else {
      setProjects(projectRes.data ?? []);
      setIps(ipRes.data ?? []);
    }
    setLoading(false);
  }

  const ipName = (id: string | null) => (id ? ips.find((ip) => ip.id === id)?.name ?? '-' : null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.concept.toLowerCase().includes(q) ||
        (ipName(p.ip_id) ?? '').toLowerCase().includes(q)
    );
  }, [projects, search, ips]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(p: Project) {
    setEditing(p);
    setForm({
      title: p.title,
      ip_id: p.ip_id ?? '',
      content_format: p.content_format || CONTENT_FORMATS[0],
      platform: p.platform || PLATFORMS[0],
      concept: p.concept,
      aspect_ratio:p.aspect_ratio??'1:1', script_status: p.script_status,
      production_status: p.production_status,
      planned_publish_date: p.planned_publish_date ?? '',
      production_notes: p.production_notes,
      related_assets: p.related_assets,
      final_output_url: p.final_output_url,
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) {
      setFormError('프로젝트 제목을 입력해주세요.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const payload = {
      title: form.title.trim(),
      ip_id: form.ip_id || null,
      content_format: form.content_format,
      platform: form.platform,
      concept: form.concept,
      aspect_ratio:form.aspect_ratio, script_status: form.script_status,
      production_status: form.production_status,
      planned_publish_date: form.planned_publish_date || null,
      production_notes: form.production_notes,
      related_assets: form.related_assets,
      final_output_url: form.final_output_url,
    };
    const { error } = editing
      ? await supabase.from('projects').update(payload).eq('id', editing.id)
      : await supabase.from('projects').insert(payload);
    setSaving(false);
    if (error) {
      setFormError('저장하지 못했습니다. 다시 시도해주세요.');
      return;
    }
    setModalOpen(false);
    showToast(editing ? '프로젝트가 수정되었습니다.' : '프로젝트가 생성되었습니다.');
    fetchData();
  }

  async function updateStatus(project: Project, production_status: ProductionStatus) {
    const { error } = await supabase
      .from('projects')
      .update({ production_status })
      .eq('id', project.id);
    if (error) {
      showToast('상태를 변경하지 못했습니다.');
      return;
    }
    setProjects((prev) =>
      prev.map((p) => (p.id === project.id ? { ...p, production_status } : p))
    );
  }

  async function handleDelete() {
    if (!deleting) return;
    const { error } = await supabase.from('projects').delete().eq('id', deleting.id);
    setDeleting(null);
    if (error) {
      showToast('삭제하지 못했습니다.');
      return;
    }
    showToast('프로젝트가 삭제되었습니다.');
    fetchData();
  }

  const hasProjects = projects.length > 0;

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">콘텐츠 프로덕션</h1>
          <p className="mt-1 text-sm text-slate-500">
            아이디어부터 Publishing까지 콘텐츠 프로젝트를 관리하세요.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-line bg-ink-800 p-0.5">
            <button
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                view === 'board' ? 'bg-ink-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
              onClick={() => setView('board')}
            >
              <Columns3 size={13} />보드
            </button>
            <button
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                view === 'list' ? 'bg-ink-600 text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
              onClick={() => setView('list')}
            >
              <LayoutList size={13} />리스트
            </button>
          </div>
          <button className="btn-primary" onClick={openCreate}>
            <Plus size={15} />새 프로젝트
          </button>
        </div>
      </div>

      <div className="flex gap-2 mb-5">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="제목, 컨셉, IP 검색..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {error && <div className="mb-4"><ErrorState message={error} /></div>}

      {loading ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Clapperboard size={24} />}
            title={hasProjects ? '검색 결과가 없습니다' : '아직 프로젝트가 없습니다'}
            description={
              hasProjects
                ? '검색어를 변경해보세요.'
                : '첫 콘텐츠 프로젝트를 만들어 프로덕션 파이프라인을 시작하세요.'
            }
            action={
              hasProjects ? undefined : (
                <button className="btn-primary" onClick={openCreate}>
                  <Plus size={15} />새 프로젝트
                </button>
              )
            }
          />
        </div>
      ) : view === 'board' ? (
        <div className="overflow-x-auto pb-4 -mx-8 px-8">
          <div className="flex gap-3 min-w-max">
            {PRODUCTION_STATUSES.map((status) => {
              const items = filtered.filter((p) => p.production_status === status);
              return (
                <div key={status} className="w-64 shrink-0">
                  <div className="flex items-center justify-between px-1 mb-2">
                    <StatusChip status={status} map={PRODUCTION_STATUS_CHIP} />
                    <span className="text-[11px] text-slate-600">{items.length}</span>
                  </div>
                  <div className="space-y-2">
                    {items.map((p) => (
                      <div key={p.id} className="card p-3.5">
                        <button
  onClick={() => navigate(`/projects/${p.id}`)}
  className="text-left text-sm font-medium text-slate-100 leading-snug hover:text-accent transition-colors"
>
  {p.title}
</button>
                        {(p.ip_id || p.platform) && (
                          <p className="mt-1 text-[11px] text-slate-500">
                            {[ipName(p.ip_id), p.platform].filter(Boolean).join(' · ')}
                          </p>
                        )}
                        {p.planned_publish_date && (
                          <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-600">
                            <CalendarDays size={11} />
                            {formatDate(p.planned_publish_date)}
                          </p>
                        )}
                        <div className="mt-2.5 flex items-center gap-1.5">
                          <select
                            className="flex-1 bg-ink-900 border border-line rounded-md px-2 py-1 text-[11px] text-slate-400 focus:outline-none focus:border-accent/50 cursor-pointer"
                            value={p.production_status}
                            onChange={(e) =>
                              updateStatus(p, e.target.value as ProductionStatus)
                            }
                          >
                            {PRODUCTION_STATUSES.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                          <button
                            className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-ink-700 transition-colors"
                            onClick={() => openEdit(p)}
                            title="수정"
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-ink-700 transition-colors"
                            onClick={() => setDeleting(p)}
                            title="삭제"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                    {items.length === 0 && (
                      <div className="rounded-lg border border-dashed border-line py-6 text-center text-[11px] text-slate-600">
                        없음
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="border-b border-line bg-ink-900">
                <tr>
                  <th className="th">제목</th>
                  <th className="th">IP</th>
                  <th className="th">포맷 / 플랫폼</th>
                  <th className="th">스크립트</th>
                  <th className="th">상태</th>
                  <th className="th">출시 예정일</th>
                  <th className="th text-right">작업</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-ink-800/60 transition-colors">
                    <td className="td">
  <button
    onClick={() => navigate(`/projects/${p.id}`)}
    className="font-medium text-slate-100 hover:text-accent transition-colors"
  >
    {p.title}
  </button>
</td>
                    <td className="td">{ipName(p.ip_id) ?? '-'}</td>
                    <td className="td">
                      {[p.content_format, p.platform].filter(Boolean).join(' · ') || '-'}
                    </td>
                    <td className="td">
                      <StatusChip status={p.script_status} map={SCRIPT_STATUS_CHIP} />
                    </td>
                    <td className="td">
                      <select
                        className="bg-ink-900 border border-line rounded-md px-2 py-1 text-xs text-slate-300 focus:outline-none focus:border-accent/50 cursor-pointer"
                        value={p.production_status}
                        onChange={(e) => updateStatus(p, e.target.value as ProductionStatus)}
                      >
                        {PRODUCTION_STATUSES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    <td className="td">{formatDate(p.planned_publish_date)}</td>
                    <td className="td text-right">
                      <div className="flex justify-end gap-1">
                        <button
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-ink-700 transition-colors"
                          onClick={() => openEdit(p)}
                          title="수정"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-ink-700 transition-colors"
                          onClick={() => setDeleting(p)}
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? '프로젝트 수정' : '새 프로젝트'}
        wide
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="프로젝트 제목" required error={formError ?? undefined}>
              <input
                className="input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="예: ep.1 첫 출근"
              />
            </Field>
            <Field label="연결된 IP">
              <select
                className="input"
                value={form.ip_id}
                onChange={(e) => setForm({ ...form, ip_id: e.target.value })}
              >
                <option value="">없음</option>
                {ips.map((ip) => (
                  <option key={ip.id} value={ip.id}>{ip.name}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-4">
            <Field label="화면비">
              <select className="input" value={form.aspect_ratio} onChange={e=>setForm({...form,aspect_ratio:e.target.value})}>
                <option value="1:1">1:1 · 정사각형</option>
                <option value="16:9">16:9 · 가로</option>
                <option value="9:16">9:16 · 세로</option>
              </select>
            </Field>
            <Field label="콘텐츠 포맷">
              <select
                className="input"
                value={form.content_format}
                onChange={(e) => setForm({ ...form, content_format: e.target.value })}
              >
                {CONTENT_FORMATS.map((f) => (
                  <option key={f} value={f}>{f}</option>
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
            <Field label="출시 예정일">
              <input
                className="input"
                type="date"
                value={form.planned_publish_date}
                onChange={(e) => setForm({ ...form, planned_publish_date: e.target.value })}
              />
            </Field>
          </div>
          <Field label="컨셉 / 요약">
            <textarea
              className="input min-h-[72px]"
              value={form.concept}
              onChange={(e) => setForm({ ...form, concept: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="스크립트 상태">
              <select
                className="input"
                value={form.script_status}
                onChange={(e) => setForm({ ...form, script_status: e.target.value as ScriptStatus })}
              >
                {SCRIPT_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
            <Field label="프로덕션 상태">
              <select
                className="input"
                value={form.production_status}
                onChange={(e) =>
                  setForm({ ...form, production_status: e.target.value as ProductionStatus })
                }
              >
                {PRODUCTION_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="프로덕션 노트">
            <textarea
              className="input min-h-[64px]"
              value={form.production_notes}
              onChange={(e) => setForm({ ...form, production_notes: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="관련 에셋">
              <input
                className="input"
                value={form.related_assets}
                onChange={(e) => setForm({ ...form, related_assets: e.target.value })}
                placeholder="파일 위치나 링크"
              />
            </Field>
            <Field label="최종 결과물 위치">
              <input
                className="input"
                value={form.final_output_url}
                onChange={(e) => setForm({ ...form, final_output_url: e.target.value })}
                placeholder="게시 URL 또는 파일 경로"
              />
            </Field>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-ghost" onClick={() => setModalOpen(false)}>
              취소
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
              {saving && <Loader2 size={14} className="animate-spin" />}
              {editing ? '저장' : '생성'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={!!deleting}
        title="프로젝트 삭제"
        message={`'${deleting?.title}' 프로젝트를 삭제할까요? 연결된 성과 기록도 함께 삭제되며, 되돌릴 수 없습니다.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />

      <Toast message={toast} />
    </div>
  );
}
