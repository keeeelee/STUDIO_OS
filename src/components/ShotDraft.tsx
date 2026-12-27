import { useState } from 'react';

export default function ShotDraft({ context, apply }: {
  context: { mode: string; action: string; [key: string]: unknown };
  apply: (text: string) => void;
}) {
  const [notes, setNotes] = useState('');
  const [draft, setDraft] = useState('');
  const [source, setSource] = useState('');
  const fingerprint = JSON.stringify(context);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function write() {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('http://127.0.0.1:48731/draft', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...context, notes, action: [
          context.action, context.appearance ? 'Main character appearance, include in English: ' + context.appearance : ''
        ].filter(Boolean).join('\n') }), signal: AbortSignal.timeout(105000),
      });
      const data = await response.json();
      if (!response.ok || !data.text) setError(data.error || '초안 작성 실패');
      else { setSource(fingerprint); setDraft(data.text); }
    } catch {
      setError('자동 대기 Worker가 실행 중인지 확인하세요. 로컬 주소와 포트도 확인해 주세요.');
    } finally { setBusy(false); }
  }
  return <section className="space-y-2 rounded-lg border border-line p-3">
    <label className="label" htmlFor="direction">한글 연출 메모 · {context.mode === 'image' ? '정지 이미지' : '5초 영상'}</label>
    <textarea id="direction" className="input" rows={2} maxLength={2000} disabled={busy}
      placeholder="쇼트에 없는 감정이나 분위기만 더해도 돼요. 예) 반갑지만 어색한 미소, 차분한 분위기"
      value={notes} onChange={e => { setNotes(e.target.value); setDraft(''); }} />
    <button type="button" className="btn-primary disabled:opacity-50" disabled={busy || !(notes.trim() || context.action.trim())}
      onClick={write}>{busy ? '작성 중…' : '영문 초안 작성'}</button>
    <p className="text-xs text-slate-400">LM Studio · 생성 요청 없이 초안만 작성합니다. 메모와 초안은 쇼트 전환 시 초기화됩니다.</p>
    {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
    {draft && source === fingerprint && <><p className="text-sm whitespace-pre-wrap">{draft}</p>
      <button type="button" disabled={busy} className="btn-primary" onClick={() => apply(draft)}>프롬프트에 적용</button></>}
  </section>;
}
