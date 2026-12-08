import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Search, Boxes, Pencil, Trash2, Copy, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Ip, IpStatus } from '@/lib/types';
import { IP_STATUSES } from '@/lib/types';
import { formatDate } from '@/lib/format';
import Modal from '@/components/Modal';
import ConfirmDialog from '@/components/ConfirmDialog';
import { Spinner, EmptyState, ErrorState, Toast } from '@/components/States';
import { Field, StatusChip, IP_STATUS_CHIP } from '@/components/Field';

interface IpForm {
  name: string;
  description: string;
  genre: string;
  target_audience: string;
  core_premise: string;
  tone_style: string;
  worldbuilding: string;
  recurring_format: string;
  status: IpStatus;
}

const EMPTY_FORM: IpForm = {
  name: '',
  description: '',
  genre: '',
  target_audience: '',
  core_premise: '',
  tone_style: '',
  worldbuilding: '',
  recurring_format: '',
  status: 'Planning',
};

export default function IpLibraryPage() {
  const [ips, setIps] = useState<Ip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Ip | null>(null);
  const [form, setForm] = useState<IpForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<Ip | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2500);
  }

  useEffect(() => {
    fetchIps();
  }, []);

  async function fetchIps() {
    setLoading(true);
    setError(null);
    const { data, error } = await supabase
      .from('ips')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) {
      setError('데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
    } else {
      setIps(data ?? []);
    }
    setLoading(false);
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ips.filter((ip) => {
      if (statusFilter !== 'All' && ip.status !== statusFilter) return false;
      if (!q) return true;
      return (
        ip.name.toLowerCase().includes(q) ||
        ip.description.toLowerCase().includes(q) ||
        ip.genre.toLowerCase().includes(q)
      );
    });
  }, [ips, search, statusFilter]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(ip: Ip) {
    setEditing(ip);
    setForm({
      name: ip.name,
      description: ip.description,
      genre: ip.genre,
      target_audience: ip.target_audience,
      core_premise: ip.core_premise,
      tone_style: ip.tone_style,
      worldbuilding: ip.worldbuilding,
      recurring_format: ip.recurring_format,
      status: ip.status,
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError('IP 이름을 입력해주세요.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const payload = { ...form, name: form.name.trim() };
    const { error } = editing
      ? await supabase.from('ips').update(payload).eq('id', editing.id)
      : await supabase.from('ips').insert(payload);
    setSaving(false);
    if (error) {
      setFormError('저장하지 못했습니다. 다시 시도해주세요.');
      return;
    }
    setModalOpen(false);
    showToast(editing ? 'IP가 수정되었습니다.' : 'IP가 생성되었습니다.');
    fetchIps();
  }

  async function handleDelete() {
    if (!deleting) return;
    const { error } = await supabase.from('ips').delete().eq('id', deleting.id);
    setDeleting(null);
    if (error) {
      showToast('삭제하지 못했습니다.');
      return;
    }
    showToast('IP가 삭제되었습니다.');
    fetchIps();
  }

  async function handleDuplicate(ip: Ip) {
    const { error } = await supabase.from('ips').insert({
      name: `${ip.name} (사본)`,
      description: ip.description,
      genre: ip.genre,
      target_audience: ip.target_audience,
      core_premise: ip.core_premise,
      tone_style: ip.tone_style,
      worldbuilding: ip.worldbuilding,
      recurring_format: ip.recurring_format,
      status: 'Planning',
    });
    if (error) {
      showToast('복제하지 못했습니다.');
      return;
    }
    showToast('IP가 복제되었습니다.');
    fetchIps();
  }

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">IP 라이브러리</h1>
          <p className="mt-1 text-sm text-slate-500">
            원본 콘텐츠 IP 자산을 관리하세요.
          </p>
        </div>
        <button className="btn-primary" onClick={openCreate}>
          <Plus size={15} />새 IP
        </button>
      </div>

      <div className="flex gap-2 mb-5">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="IP 이름, 설명, 장르 검색..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="input w-36"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="All">전체 상태</option>
          {IP_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {error && <div className="mb-4"><ErrorState message={error} /></div>}

      {loading ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Boxes size={24} />}
            title={ips.length === 0 ? '아직 IP가 없습니다' : '검색 결과가 없습니다'}
            description={
              ips.length === 0
                ? '첫 번째 콘텐츠 IP를 만들어 세계관과 캐릭터를 축적하기 시작하세요.'
                : '검색어나 필터를 변경해보세요.'
            }
            action={
              ips.length === 0 ? (
                <button className="btn-primary" onClick={openCreate}>
                  <Plus size={15} />새 IP 만들기
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((ip) => (
            <div key={ip.id} className="card p-5 flex flex-col hover:border-line-strong transition-colors">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100 leading-snug">{ip.name}</h3>
                <StatusChip status={ip.status} map={IP_STATUS_CHIP} />
              </div>
              <p className="mt-2 text-sm text-slate-400 leading-relaxed line-clamp-2 flex-1">
                {ip.description || '설명이 없습니다.'}
              </p>
              {ip.genre && (
                <div className="mt-3">
                  <span className="chip border-line bg-ink-800 text-slate-400">{ip.genre}</span>
                </div>
              )}
              <div className="mt-3 pt-3 border-t border-line flex items-center justify-between">
                <span className="text-[11px] text-slate-600">{formatDate(ip.updated_at)}</span>
                <div className="flex gap-1">
                  <button
                    className="p-1.5 rounded-md text-slate-500 hover:text-accent hover:bg-ink-700 transition-colors"
                    onClick={() => handleDuplicate(ip)}
                    title="복제"
                  >
                    <Copy size={14} />
                  </button>
                  <button
                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-ink-700 transition-colors"
                    onClick={() => openEdit(ip)}
                    title="수정"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-ink-700 transition-colors"
                    onClick={() => setDeleting(ip)}
                    title="삭제"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'IP 수정' : '새 IP 만들기'}
        wide
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="IP 이름" required error={formError ?? undefined}>
              <input
                className="input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="예: 오피스 좀비"
              />
            </Field>
            <Field label="상태">
              <select
                className="input"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as IpStatus })}
              >
                {IP_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="설명 / 컨셉">
            <textarea
              className="input min-h-[72px]"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="IP의 핵심 컨셉을 설명하세요"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="장르">
              <input
                className="input"
                value={form.genre}
                onChange={(e) => setForm({ ...form, genre: e.target.value })}
                placeholder="예: 스케치 코미디"
              />
            </Field>
            <Field label="타겟 시청자">
              <input
                className="input"
                value={form.target_audience}
                onChange={(e) => setForm({ ...form, target_audience: e.target.value })}
                placeholder="예: 20대 직장인"
              />
            </Field>
          </div>
          <Field label="핵심 설정 (Premise)">
            <textarea
              className="input min-h-[72px]"
              value={form.core_premise}
              onChange={(e) => setForm({ ...form, core_premise: e.target.value })}
            />
          </Field>
          <Field label="톤 & 스타일">
            <input
              className="input"
              value={form.tone_style}
              onChange={(e) => setForm({ ...form, tone_style: e.target.value })}
              placeholder="예: 건조한 유머, 빠른 템포"
            />
          </Field>
          <Field label="세계관 / 설정">
            <textarea
              className="input min-h-[72px]"
              value={form.worldbuilding}
              onChange={(e) => setForm({ ...form, worldbuilding: e.target.value })}
            />
          </Field>
          <Field label="반복 콘텐츠 포맷">
            <input
              className="input"
              value={form.recurring_format}
              onChange={(e) => setForm({ ...form, recurring_format: e.target.value })}
              placeholder="예: 시즌별 에피소드 시리즈"
            />
          </Field>

          {formError && editing && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {formError}
            </div>
          )}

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
        title="IP 삭제"
        message={`'${deleting?.name}' IP를 삭제할까요? 이 IP에 연결된 캐릭터도 함께 삭제되며, 되돌릴 수 없습니다.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />

      <Toast message={toast} />
    </div>
  );
}
