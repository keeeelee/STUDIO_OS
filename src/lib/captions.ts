import type { ScriptBlock, ScriptShot } from '@/lib/types';

export type Dialogue = Extract<ScriptBlock, { type: 'dialogue' }>;
export type Cue = { from: number; to: number; lines: string[] };
export const fps = 24;
export function sceneFrames(shots: ScriptShot[]) {
  return shots.reduce((n, s) => {
    const trim = s.trim?.videoId && s.trim.videoId === s.videoId ? s.trim : null;
    const t = trim ? trim.end - trim.start : s.seconds && s.seconds > 0 ? s.seconds : 5;
    return n + (Number.isFinite(t) && t > 0 ? Math.round(t * fps) : 0);
  }, 0);
}
export function dialogues(blocks: ScriptBlock[]) {
  return blocks.filter((b): b is Dialogue => b.type === 'dialogue' && !!b.text.trim());
}
export function evenRange(i: number, count: number, frames: number): [number, number] {
  return [Math.round(i * frames / count), Math.round((i + 1) * frames / count)];
}

// Ranges use edited scene time. Resizing a scene preserves the relative positions.
export function placements(blocks: ScriptBlock[], frames: number) {
  const rows = dialogues(blocks).filter(b => !b.caption?.hidden);
  let last = 0;
  const ranges = rows.map((b, i) => {
    const saved = b.caption?.range;
    if (!Array.isArray(saved) || saved.length !== 3 || !saved.every(Number.isSafeInteger) || saved[2] <= 0) return evenRange(i, rows.length, frames);
    const [a, z, span] = saved;
    return [Math.round(a * frames / span), Math.round(z * frames / span)] as [number, number];
  });
  const valid = ranges.every(([a, z]) => {
    const ok = a >= last && a < z && z <= frames;
    last = z;
    return ok;
  });
  return rows.map((block, i) => {
    const [from, to] = valid ? ranges[i] : evenRange(i, rows.length, frames);
    return { block, from, to };
  });
}

function style(ratio: string) {
  const [width, height, strip, size, margin] = ratio === '16:9' ? [1920, 1080, 270, 56, 78]
    : ratio === '9:16' ? [1080, 1920, 384, 53, 208] : [960, 960, 216, 42, 70];
  const font = '700 ' + size + 'px "Malgun Gothic","Apple SD Gothic Neo","Noto Sans CJK KR",sans-serif';
  return { width, height, strip, size, margin, font };
}
let measure: CanvasRenderingContext2D | null = null;
function splitLines(text: string, ratio: string): string[] {
  const { width, font } = style(ratio);
  const ctx = measure ??= document.createElement('canvas').getContext('2d')!;
  ctx.font = font;
  const lines: string[] = [];
  const Segmenter = (Intl as typeof Intl & { Segmenter?: new () => {
    segment: (s: string) => Iterable<{segment: string}> } }).Segmenter;
  const segmenter = Segmenter ? new Segmenter() : null;
  for (const paragraph of text.trim().split(/\r\n?|\n/)) {
    let line = '';
    const clean = paragraph.replace(/\s+/g, ' ').trim();
    const chars = segmenter ? Array.from(segmenter.segment(clean), item => item.segment) : Array.from(clean);
    for (const char of chars) {
      if (line && ctx.measureText(line + char).width > width * 0.86) {
        const space = line.lastIndexOf(' ');
        const at = space >= line.length * 0.48 ? space : line.length;
        lines.push(line.slice(0, at).trimEnd());
        line = line.slice(at).trimStart();
      }
      line += !line && char === ' ' ? '' : char;
    }
    if (line.trim()) lines.push(line.trim());
  }
  return lines;
}

export function sceneCaptions(blocks: ScriptBlock[], frames: number, ratio: string, offset = 0) {
  const cues: Cue[] = [];
  if (frames > 0) for (const { block, from, to } of placements(blocks, frames)) {
    const lines = splitLines(block.text, ratio);
    const pages = Math.ceil(lines.length / 2);
    if (pages > to - from) return { cues: [] as Cue[], error: '대사에 비해 자막 구간이 짧아요. 시간을 늘리거나 대사를 나눠 주세요.' };
    for (let i = 0; i < pages; i++) {
      const [a, z] = evenRange(i, pages, to - from);
      cues.push({ from: offset + from + a, to: offset + from + z, lines: lines.slice(i * 2, i * 2 + 2) });
    }
  }
  return { cues, error: '' };
}

export function cueAt(cues: Cue[], frame: number) {
  let lo = 0, hi = cues.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (cues[mid].to <= frame) lo = mid + 1;
    else hi = mid;
  }
  return cues[lo]?.from <= frame ? cues[lo] : undefined;
}

// Preview and export use the same pixels, including Korean font fallback and line breaks.
export function paintCaption(canvas: HTMLCanvasElement, ratio: string, lines: string[], full = false) {
  const { width, height, strip, font, margin, size } = style(ratio);
  canvas.width = width;
  canvas.height = full ? height : strip;
  if (!lines.length) return;
  const ctx = canvas.getContext('2d')!;
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const step = Math.round(size * 1.36);
  const boxWidth = Math.min(width * 0.94, Math.ceil(Math.max(...lines.map(t => ctx.measureText(t).width)) + size * 0.96));
  const boxHeight = step * lines.length + Math.round(size * 0.38);
  const x = Math.floor((width - boxWidth) / 2), y = canvas.height - margin - boxHeight;
  ctx.fillStyle = 'rgba(0,0,0,0.72)';
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, boxWidth, boxHeight, size * 0.19);
  else ctx.rect(x, y, boxWidth, boxHeight);
  ctx.fill();
  ctx.fillStyle = '#fff';
  lines.forEach((text, i) => ctx.fillText(text, width / 2, y + boxHeight / 2 + (i - (lines.length - 1) / 2) * step, width * 0.86));
}

// Clip the project track at the actual batch edges, even in the middle of a cue.
export async function appendCaptions(body: FormData, cues: Cue[], ratio: string, offset: number, frames: number) {
  const active = cues.filter(c => c.from < offset + frames && c.to > offset);
  if (!active.length) return 0;
  const starts: number[] = [];
  const canvas = document.createElement('canvas');
  let bytes = 0;
  async function add(start: number, lines: string[]) {
    paintCaption(canvas, ratio, lines);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(b => b ? resolve(b) : reject(Error('자막 이미지를 만들 수 없어요.')), 'image/png'));
    starts.push(start);
    body.append('caption', blob, 'subtitle.png');
    bytes += blob.size;
  }
  let cursor = 0;
  for (const c of active) {
    const from = Math.max(0, c.from - offset);
    if (cursor < from) await add(cursor, []);
    await add(from, c.lines);
    cursor = Math.min(frames, c.to - offset);
  }
  if (cursor < frames) await add(cursor, []);
  body.set('captionStarts', JSON.stringify(starts));
  return bytes;
}

export function verifyCaptions(bytes: number, response: Response) {
  if (bytes && response.ok && response.headers.get('X-Studio-Captions') !== '1') {
    throw Error('자막 처리 서버를 확인할 수 없어요. STUDIO OS 개발 서버를 다시 시작해 주세요.');
  }
}
