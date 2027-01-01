import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { supabase } from './supabase.js';

type Source = { kind: 'image' | 'video'; id: string; index: number };
export type SavedOutput = {
  user_id: string;
  run_id: string;
  output_index: number;
  output_type: 'image' | 'video';
  status: 'available';
  file_name: string;
  mime_type: string;
  file_size: number;
  duration_seconds?: number;
  bucket_id: string;
  storage_path: string;
  metadata: Record<string, string>;
};

export type Ticket = {
  userId: string;
  runId: string;
  token: string;
  source?: Source;
  upload?: { row: SavedOutput; digest: string };
  readFailures?: number;
};

export type Run = {
  id: string;
  generation_id: string;
  requested_output_count: number;
  settings: Record<string, unknown>;
};
type Target = { modality: 'image' | 'video'; project_id: string };

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
function folder(userId: string) {
  if (!uuid.test(userId)) throw Error('Worker 사용자 ID를 확인하세요.');
  return join(process.env.LOCALAPPDATA || homedir(), '.studio-os', 'recovery', userId);
}
function filename(t: Ticket) {
  return join(folder(t.userId), process.pid + '-' + t.token + '.json');
}

// Local, per-user journal. Never write API keys, signed URLs or prompt text.
function persist(t: Ticket) {
  const path = filename(t);
  const temp = path + '.tmp';
  writeFileSync(temp, JSON.stringify(t), { mode: 0o600, flush: true });
  renameSync(temp, path);
}

export function begin(userId: string, runId: string): Ticket {
  if (!uuid.test(runId)) throw Error('생성 요청 ID를 확인하세요.');
  mkdirSync(folder(userId), { recursive: true, mode: 0o700 });
  const t = { userId, runId, token: randomUUID() };
  persist(t);
  return t;
}
export function forget(t: Ticket) {
  rmSync(filename(t), { force: true });
}
export function track(t: Ticket | undefined, source: Source) {
  if (!t) return;
  t.source = source;
  delete t.upload;
  persist(t);
}

// Only retry reads for a known request. The scan never creates another provider job.
export function deferLookup(t: Ticket | undefined, message: string) {
  if (!t?.source || (t.readFailures ?? 0) >= 2) return false;
  const temporary = /fetch failed|ECONN|ETIMEDOUT|due to timeout|network|(?:HTTP |API 오류 \()(?:408|429|5\d\d)|연결 실패/i.test(message);
  if (!temporary) return false;
  t.readFailures = (t.readFailures ?? 0) + 1;
  persist(t);
  return true;
}

async function outputs(userId: string, runId: string) {
  const { data, error } = await supabase.from('ai_generation_outputs')
    .select('output_index,output_type,status,storage_path,bucket_id')
    .eq('user_id', userId).eq('run_id', runId);
  if (error) throw Error(error.message);
  return data ?? [];
}

// An insert can commit even if its response is lost. Never delete the uploaded file.
async function register(row: SavedOutput) {
  const { error } = await supabase.from('ai_generation_outputs').insert(row);
  if (!error) return;
  const found = await outputs(row.user_id, row.run_id);
  if (!found.some(r => r.output_index === row.output_index && r.status === 'available' &&
    r.output_type === row.output_type && r.bucket_id === row.bucket_id && r.storage_path === row.storage_path)) {
    throw Error('결과 등록 실패 · 원본 파일을 유지했습니다. ' + error.message);
  }
}

function digestOf(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex');
}
async function uploaded(row: SavedOutput, digest: string) {
  const { data, error } = await supabase.storage.from(row.bucket_id).download(row.storage_path);
  return !error && !!data && data.size > 0 && data.size === row.file_size &&
    digestOf(Buffer.from(await data.arrayBuffer())) === digest;
}

export async function saveOutput(t: Ticket | undefined, row: SavedOutput, bytes: Buffer) {
  const digest = digestOf(bytes);
  if (t) {
    t.upload = { row, digest };
    persist(t);
  }
  const { error } = await supabase.storage.from(row.bucket_id).upload(
    row.storage_path, bytes, { contentType: row.mime_type, upsert: false });
  if (error && !(await uploaded(row, digest))) throw Error('Storage 업로드 실패: ' + error.message);
  await register(row);
  if (t) {
    // The disk record still protects us until the next accepted ID or successful finish.
    delete t.upload;
    delete t.source;
  }
}

export async function finish(userId: string, runId: string, t: Ticket | undefined, reason?: string) {
  const status = reason === undefined ? 'succeeded' : 'failed';
  const query = supabase.from('ai_generation_runs').update({
    status, completed_at: new Date().toISOString(), error_message: reason ?? null,
  }).eq('id', runId).eq('user_id', userId).eq('status', 'processing');
  if (t) query.contains('settings', { studio_attempt: t.token });
  const { data, error } = await query.select('id').maybeSingle();
  if (error) throw Error(error.message);
  if (t) forget(t);
  if (!data) console.warn('이미 처리된 상태를 유지했습니다.', runId);
  return !!data;
}

function alive(pid: number) {
  // Scans only run between jobs. A receipt with our own PID can be from a previous boot.
  if (pid === process.pid) return false;
  try { process.kill(pid, 0); return true; }
  catch (e) { return (e as NodeJS.ErrnoException).code !== 'ESRCH'; }
}

function objectPath(t: Ticket, run: Run, target: Target, index: number) {
  const file = target.modality === 'video' ? 'output_001.mp4' :
    'output_' + String(index).padStart(3, '0') + '.png';
  return [t.userId, target.project_id, 'generations', run.generation_id, t.runId, file].join('/');
}

async function reconcile(t: Ticket, run: Run, target: Target,
  collect: (t: Ticket, run: Run, project: string, source: Source) => Promise<void>) {
  const count = Number(run.requested_output_count);
  if (!Number.isInteger(count) || count < 1 || count > 100 ||
      !['image','video'].includes(target.modality) || !target.project_id) throw Error('작업 설정 확인 필요');
  const video = target.modality === 'video';
  const rows = await outputs(t.userId, t.runId);
  const complete = new Set(rows.filter(r => r.status === 'available' && r.output_type === target.modality &&
    r.output_index >= 1 && r.output_index <= count && r.bucket_id === 'studio-assets' &&
    r.storage_path === objectPath(t, run, target, r.output_index)).map(r => r.output_index));
  const s = t.source;
  let note = '';
  if (s && s.kind === target.modality && Number.isInteger(s.index) && s.index >= 1 &&
      s.index <= count && typeof s.id === 'string' && s.id.length > 0 && s.id.length <= 256 &&
      !rows.some(r => r.output_index === s.index)) {
    const upload = t.upload?.row;
    try {
      let linked = false;
      // If the crash followed an upload but preceded DB registration, reuse the exact object.
      if (upload && upload.user_id === t.userId && upload.run_id === t.runId &&
          upload.output_type === s.kind && upload.output_index === s.index &&
          upload.status === 'available' && upload.bucket_id === 'studio-assets' &&
          upload.storage_path === objectPath(t, run, target, s.index)) {
        if (t.upload && await uploaded(upload, t.upload.digest)) {
          await register(upload);
          linked = true;
        }
      }
      if (!linked) await collect(t, run, target.project_id, s);
      complete.add(s.index);
    } catch (e) {
      const message = e instanceof Error ? e.message : '연결 확인';
      if (deferLookup(t, message)) throw e;
      console.warn('기존 결과 확인 실패', t.runId, message);
      note = ' 기존 결과를 가져올 수 없습니다.';
    }
  }
  const warning = video ? ' 유료 영상은 다시 전송하지 않았습니다. 재실행 전 Higgsfield 기록과 비용을 확인하세요.' : '';
  const ref = s?.id ? ' 기존 요청 ID ' + s.id : '';
  const reason = complete.size === count ? undefined :
    'Worker 중단 · ' + count + '개 중 ' + complete.size + '개 보존.' + note + warning + ref;
  if (await finish(t.userId, t.runId, t, reason)) console.log('중단 작업 정리', t.runId, reason ?? '완료');
}

export async function recoverInterrupted(userId: string, stopping: () => boolean,
  collect: Parameters<typeof reconcile>[3]) {
  const dir = folder(userId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(dir)) {
    if (stopping()) break;
    const match = /^(\d+)-([0-9a-f-]+)\.json$/i.exec(name);
    if (!match || !uuid.test(match[2]) || !Number.isInteger(Number(match[1])) || Number(match[1]) <= 0 ||
        Number(match[1]) > 2147483647 || alive(Number(match[1]))) continue;
    try {
      const path = join(dir, name);
      const t: Ticket = JSON.parse(readFileSync(path, 'utf8'));
      if (t.userId !== userId || t.token !== match[2] || !uuid.test(t.runId)) throw Error('복구 기록 불일치');
      // A rename gives only one restarting local worker ownership of the old receipt.
      if (path !== filename(t)) renameSync(path, filename(t));
      const row = await supabase.from('ai_generation_runs')
        .select('id,generation_id,settings,requested_output_count')
        .eq('id', t.runId).eq('user_id', userId).eq('status', 'processing')
        .contains('settings', { studio_attempt: t.token }).maybeSingle();
      if (row.error) throw Error(row.error.message);
      if (!row.data) { forget(t); continue; }
      const target = await supabase.from('ai_generations').select('modality,project_id')
        .eq('user_id', userId).eq('id', row.data.generation_id).single();
      if (target.error || !target.data) throw Error('생성 요청 확인 실패');
      await reconcile(t, row.data as Run, target.data as Target, collect);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
        console.warn('복구 기록 유지 · 다음 점검에서 다시 확인합니다.', e instanceof Error ? e.message : '오류');
    }
  }
}
