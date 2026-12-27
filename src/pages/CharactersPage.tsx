import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Search, Users, Pencil, Trash2, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Character, Ip } from '@/lib/types';
import { formatDate } from '@/lib/format';
import { ReferencePicker } from '../components/CharacterReference';
import Modal from '@/components/Modal';
import ConfirmDialog from '@/components/ConfirmDialog';
import { Spinner, EmptyState, ErrorState, Toast } from '@/components/States';
import { Field } from '@/components/Field';

interface CharacterForm {
  ip_id: string;
  name: string;
  description: string;
  personality: string;
  speech_style: string;
  relationships: string;
  background: string;
  visual_reference: string;
  reference_asset_id: string | null;
}

const EMPTY_FORM: CharacterForm = {
  ip_id: '',
  name: '',
  description: '',
  personality: '',
  speech_style: '',
  relationships: '',
  background: '',
  visual_reference: '',
  reference_asset_id: null,
};

export default function CharactersPage() {
  const [characters, setCharacters] = useState<Character[]>([]);
  const [ips, setIps] = useState<Pick<Ip, 'id' | 'name'>[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [ipFilter, setIpFilter] = useState('All');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Character | null>(null);
  const [form, setForm] = useState<CharacterForm>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<Character | null>(null);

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
    const [charRes, ipRes] = await Promise.all([
      supabase.from('characters').select('*').order('updated_at', { ascending: false }),
      supabase.from('ips').select('id, name').order('name'),
    ]);
    if (charRes.error || ipRes.error) {
      setError('데이터를 불러오지 못했습니다. 잠시 후 다시 시도해주세요.');
    } else {
      setCharacters(charRes.data ?? []);
      setIps(ipRes.data ?? []);
    }
    setLoading(false);
  }

  const ipName = (id: string) => ips.find((ip) => ip.id === id)?.name ?? '삭제된 IP';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return characters.filter((c) => {
      if (ipFilter !== 'All' && c.ip_id !== ipFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        c.personality.toLowerCase().includes(q)
      );
    });
  }, [characters, search, ipFilter]);

  function openCreate() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, ip_id: ips[0]?.id ?? '' });
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(c: Character) {
    setEditing(c);
    setForm({
      ip_id: c.ip_id,
      name: c.name,
      description: c.description,
      personality: c.personality,
      speech_style: c.speech_style,
      relationships: c.relationships,
      background: c.background,
      visual_reference: c.visual_reference ?? '',
      reference_asset_id: (c as Character & {reference_asset_id?:string|null}).reference_asset_id ?? null,
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) {
      setFormError('캐릭터 이름을 입력해주세요.');
      return;
    }
    if (!form.ip_id) {
      setFormError('연결할 IP를 선택해주세요. 먼저 IP 라이브러리에서 IP를 만드세요.');
      return;
    }
    setSaving(true);
    setFormError(null);
    const payload = { ...form, name: form.name.trim() };
    const { error } = editing
      ? await supabase.from('characters').update(payload).eq('id', editing.id)
      : await supabase.from('characters').insert(payload);
    setSaving(false);
    if (error) {
      setFormError('저장하지 못했습니다. 다시 시도해주세요.');
      return;
    }
    setModalOpen(false);
    showToast(editing ? '캐릭터가 수정되었습니다.' : '캐릭터가 생성되었습니다.');
    fetchData();
  }

  async function handleDelete() {
    if (!deleting) return;
    const { error } = await supabase.from('characters').delete().eq('id', deleting.id);
    setDeleting(null);
    if (error) {
      showToast('삭제하지 못했습니다.');
      return;
    }
    showToast('캐릭터가 삭제되었습니다.');
    fetchData();
  }

  const hasIps = ips.length > 0;

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-slate-100">캐릭터 관리</h1>
          <p className="mt-1 text-sm text-slate-500">
            IP에 속한 캐릭터의 성격, 말투, 관계를 관리하세요.
          </p>
        </div>
        <button className="btn-primary" onClick={openCreate} disabled={!hasIps}>
          <Plus size={15} />새 캐릭터
        </button>
      </div>

      {!hasIps && !loading && (
        <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          캐릭터를 만들려면 먼저 IP 라이브러리에서 IP를 생성해야 합니다.
        </div>
      )}

      <div className="flex gap-2 mb-5">
        <div className="relative flex-1 max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="이름, 설명, 성격 검색..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="input w-44"
          value={ipFilter}
          onChange={(e) => setIpFilter(e.target.value)}
        >
          <option value="All">전체 IP</option>
          {ips.map((ip) => (
            <option key={ip.id} value={ip.id}>{ip.name}</option>
          ))}
        </select>
      </div>

      {error && <div className="mb-4"><ErrorState message={error} /></div>}

      {loading ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Users size={24} />}
            title={characters.length === 0 ? '아직 캐릭터가 없습니다' : '검색 결과가 없습니다'}
            description={
              characters.length === 0
                ? 'IP 세계관에 살아갈 캐릭터를 만들어보세요.'
                : '검색어나 필터를 변경해보세요.'
            }
            action={
              characters.length === 0 && hasIps ? (
                <button className="btn-primary" onClick={openCreate}>
                  <Plus size={15} />새 캐릭터
                </button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((c) => (
            <div key={c.id} className="card p-5 flex flex-col">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 shrink-0 rounded-full bg-ink-700 flex items-center justify-center text-sm font-semibold text-slate-300">
                    {c.name[0]}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-slate-100 truncate">{c.name}</h3>
                    <p className="text-[11px] text-slate-500 truncate">{ipName(c.ip_id)}</p>
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button
                    className="p-1.5 rounded-md text-slate-500 hover:text-slate-200 hover:bg-ink-700 transition-colors"
                    onClick={() => openEdit(c)}
                    title="수정"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-ink-700 transition-colors"
                    onClick={() => setDeleting(c)}
                    title="삭제"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              {c.description && (
                <p className="mt-3 text-sm text-slate-400 leading-relaxed line-clamp-2">
                  {c.description}
                </p>
              )}
              {c.personality && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {c.personality
                    .split(/[,·|]/)
                    .map((t) => t.trim())
                    .filter(Boolean)
                    .slice(0, 4)
                    .map((t) => (
                      <span key={t} className="chip border-line bg-ink-800 text-slate-400">{t}</span>
                    ))}
                </div>
              )}
              <div className="mt-auto pt-3">
                <span className="text-[11px] text-slate-600">{formatDate(c.updated_at)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? '캐릭터 수정' : '새 캐릭터'}
        wide
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <Field label="연결된 IP" required>
              <select
                className="input"
                value={form.ip_id}
                onChange={(e) => setForm({ ...form, ip_id: e.target.value, reference_asset_id: null })}
              >
                <option value="">선택...</option>
                {ips.map((ip) => (
                  <option key={ip.id} value={ip.id}>{ip.name}</option>
                ))}
              </select>
            </Field>
            <Field label="캐릭터 이름" required>
              <input
                className="input"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="예: 김대리"
              />
            </Field>
          </div>
          <Field label="캐릭터 설명">
            <textarea
              className="input min-h-[64px]"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="성격 특성">
              <input
                className="input"
                value={form.personality}
                onChange={(e) => setForm({ ...form, personality: e.target.value })}
                placeholder="쉼표로 구분, 예: 신중함, 짠돌이"
              />
            </Field>
            <Field label="말투 / 스피치 스타일">
              <input
                className="input"
                value={form.speech_style}
                onChange={(e) => setForm({ ...form, speech_style: e.target.value })}
                placeholder="예: 존댓말, 건조한 한마디"
              />
            </Field>
          </div>
          <Field label="관계">
            <textarea
              className="input min-h-[64px]"
              value={form.relationships}
              onChange={(e) => setForm({ ...form, relationships: e.target.value })}
              placeholder="다른 캐릭터와의 관계"
            />
          </Field>
          <Field label="배경 스토리">
            <textarea
              className="input min-h-[64px]"
              value={form.background}
              onChange={(e) => setForm({ ...form, background: e.target.value })}
            />
          </Field>
          <Field label="비주얼 레퍼런스 설명">
            <textarea
              className="input min-h-[64px]"
              value={form.visual_reference}
              onChange={(e) => setForm({ ...form, visual_reference: e.target.value })}
              placeholder="얼굴 특징, 헤어스타일, 체형, 평소 의상"
            />
          </Field>

          <ReferencePicker key={form.ip_id} ip={form.ip_id} value={form.reference_asset_id}
            change={id => setForm(prev => ({...prev, reference_asset_id:id}))} />
          {formError && (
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
        title="캐릭터 삭제"
        message={`'${deleting?.name}' 캐릭터를 삭제할까요? 되돌릴 수 없습니다.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />

      <Toast message={toast} />
    </div>
  );
}
