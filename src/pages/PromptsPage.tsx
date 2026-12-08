import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Search, FileCode2, Pencil, Trash2, Copy, Loader2, Tag } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Ip, Prompt } from '@/lib/types';
import { PROMPT_CATEGORIES } from '@/lib/types';
import { formatDate } from '@/lib/format';
import Modal from '@/components/Modal';
import ConfirmDialog from '@/components/ConfirmDialog';
import { Spinner, EmptyState, ErrorState, Toast } from '@/components/States';
import { Field } from '@/components/Field';

interface PromptForm {
  title: string;
  category: string;
  content: string;
  target_model: string;
  tags: string;
  ip_id: string;
}

const EMPTY_FORM: PromptForm = {
  title: '',
  category: PROMPT_CATEGORIES[0],
  content: '',
  target_model: '',
  tags: '',
  ip_id: '',
};

export default function PromptsPage() {
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [ips, setIps] = useState<Pick<Ip, 'id' | 'name'>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Prompt | null>(null);
  const [form, setForm] = useState<PromptForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Prompt | null>(null);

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
    const [promptRes, ipRes] = await Promise.all([
      supabase.from('prompts').select('*').order('updated_at', { ascending: false }),
      supabase.from('ips').select('id, name').order('name'),
    ]);
    if (promptRes.error || ipRes.error) {
      setError('데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
    } else {
      setPrompts(promptRes.data ?? []);
      setIps(ipRes.data ?? []);
    }
    setLoading(false);
  }

  const ipName = (id: string | null) => (id ? ips.find((ip) => ip.id === id)?.name ?? '-' : null);

  const categories = useMemo(() => {
    const used = new Set(prompts.map((p) => p.category).filter(Boolean));
    return [...new Set([...PROMPT_CATEGORIES, ...used])];
  }, [prompts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return prompts.filter((p) => {
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.content.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [prompts, search, categoryFilter]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(p: Prompt) {
    setEditing(p);
    setForm({
      title: p.title,
      category: p.category || PROMPT_CATEGORIES[0],
      content: p.content,
      target_model: p.target_model,
      tags: p.tags.join(', '),
      ip_id: p.ip_id ?? '',
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.title.trim()) {
      setFormError('프롬프트 제목을 입력해주세요.');
      return;
    }
    if (!form.content.trim()) {
      setFormError('프롬프트 내용을 입력해주세요.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const payload = {
      title: form.title.trim(),
      category: form.category,
      content: form.content,
      target_model: form.target_model,
      tags: form.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      ip_id: form.ip_id || null,
    };
    const { error } = editing
      ? await supabase.from('prompts').update(payload).eq('id', editing.id)
      : await supabase.from('prompts').insert(payload);
    setSaving(false);
    if (error) {
      setFormError('저장하지 못했습니다. 다시 시도해주세요.');
      return;
    }
    setModalOpen(false);
    showToast(editing ? '프롬프트가 수정되었습니다.' : '프롬프트가 저장되었습니다.');
    fetchData();
  }

  async function handleDuplicate(p: Prompt) {
    const { error } = await supabase.from('prompts').insert({
      title: `${p.title} (사본)`,
      category: p.category,
      content: p.content,
      target_model: p.target_model,
      tags: p.tags,
      ip_id: p.ip_id,
    });
    if (error) {
      showToast('복제하지 못했습니다.');
      return;
    }
    showToast('프롬프트가 복제되었습니다.');
    fetchData();
  }

  async function handleDelete() {
    if (!deleting) return;
    const { error } = await supabase.from('prompts').delete().eq('id', deleting.id);
    setDeleting(null);
    if (error) {
      showToast('삭제하지 못했습니다.');
      return;
    }
    showToast('프롬프트가 삭제되었습니다.');
    fetchData();
  }

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">프롬프트 라이브러리</h1>
          <p className="mt-1 text-sm text-slate-500">
            AI 프롬프트를 체계적으로 축적하고 재사용하세요.
          </p>
        </div>
        <button className="btn-primary" onClick={openCreate}>
          <Plus size={15} />새 프롬프트
        </button>
      </div>

      <div className="flex gap-2 mb-5">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="제목, 내용, 태그 검색..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="input w-44"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="All">전체 카테고리</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      {error && <div className="mb-4"><ErrorState message={error} /></div>}

      {loading ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<FileCode2 size={24} />}
            title={prompts.length === 0 ? '아직 프롬프트가 없습니다' : '검색 결과가 없습니다'}
            description={
              prompts.length === 0
                ? '자주 쓰는 AI 프롬프트를 저장해두면 다음 작업이 훨씬 빨라집니다.'
                : '검색어나 필터를 변경해보세요.'
            }
            action={
              prompts.length === 0 ? (
                <button className="btn-primary" onClick={openCreate}>
                  <Plus size={15} />새 프롬프트
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((p) => (
            <div key={p.id} className="card p-5 flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-100 truncate">{p.title}</h3>
                  <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                    {p.category && (
                      <span className="chip border-sky-500/30 bg-sky-500/10 text-sky-300">{p.category}</span>
                    )}
                    {p.target_model && (
                      <span className="chip border-line bg-ink-800 text-slate-400">{p.target_model}</span>
                    )}
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button
                    className="p-1.5 rounded-md text-slate-500 hover:text-accent hover:bg-ink-700 transition-colors"
                    onClick={() => handleDuplicate(p)}
                    title="복제"
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-ink-700 transition-colors"
                    onClick={() => openEdit(p)}
                    title="수정"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-ink-700 transition-colors"
                    onClick={() => setDeleting(p)}
                    title="삭제"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              <pre className="mt-3 flex-1 whitespace-pre-wrap break-words text-xs text-slate-400 leading-relaxed bg-ink-900 rounded-lg p-3 border border-line max-h-24 overflow-hidden">
                {p.content}
              </pre>
              <div className="mt-3 pt-3 border-t border-line flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {p.tags.length > 0 && <Tag size={11} className="text-slate-600 shrink-0" />}
                  <span className="text-[11px] text-slate-500 truncate">
                    {p.tags.join(' · ')}
                    {ipName(p.ip_id) ? `${p.tags.length > 0 ? ' · ' : ''}${ipName(p.ip_id)}` : ''}
                  </span>
                </div>
                <span className="text-[11px] text-slate-600 shrink-0">{formatDate(p.updated_at)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? '프롬프트 수정' : '새 프롬프트'}
        wide
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="제목" required error={formError ?? undefined}>
              <input
                className="input"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="예: 숏폼 훅 생성기"
              />
            </Field>
            <Field label="카테고리">
              <select
                className="input"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                {categories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="프롬프트 내용" required>
            <textarea
              className="input min-h-[160px] font-mono text-xs"
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              placeholder="AI에게 전달할 프롬프트를 작성하세요"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="대상 모드 / 작업">
              <input
                className="input"
                value={form.target_model}
                onChange={(e) => setForm({ ...form, target_model: e.target.value })}
                placeholder="예: Qwen, GPT, 이미지 생성"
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
          <Field label="태그">
            <input
              className="input"
              value={form.tags}
              onChange={(e) => setForm({ ...form, tags: e.target.value })}
              placeholder="쉼표로 구분, 예: 유튜브, 훅, 코미디"
            />
          </Field>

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
        title="프롬프트 삭제"
        message={`'${deleting?.title}' 프롬프트를 삭제할까요? 되돌릴 수 없습니다.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />

      <Toast message={toast} />
    </div>
  );
}
