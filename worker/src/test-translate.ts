// 한글 → 영어 프롬프트 변환 테스트 (DB, ComfyUI는 사용하지 않음)
// 실행: worker 폴더에서  npx tsx src/test-translate.ts
import { config } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getLmStudioUrl,
  resolveModelId,
  resolvePromptForComfy,
  unloadTranslationModel,
} from './engines/lmstudio.js';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../');
config({ path: resolve(projectRoot, '.env.local') });

const SAMPLES = [
  '인물의 정면 풀샷',
  '카페 창가에 앉아 있는 20대 여성, 미디엄샷, 오후 햇살',
  '로우앵글로 찍은 남자의 뒷모습, 비 오는 밤거리',
  '1인칭 시점, 책상 위 노트북과 커피',
  '놀란 표정의 바스트샷',
  '웃고 있는 남자의 반측면 바스트샷',
  '단색 배경 앞에 서 있는 여자, 전신',
  'Close-up of the face, a smiling woman', // 영어는 변환 없이 그대로 통과해야 함
];

try {
  console.log('LM Studio 주소:', getLmStudioUrl());

  const modelId = await resolveModelId();
  console.log('변환 모델:', modelId);

  for (const [index, sample] of SAMPLES.entries()) {
    const started = Date.now();
    const result = await resolvePromptForComfy(sample);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);

    console.log(`\n[${index + 1}] 입력: ${sample}`);
    console.log(`    출력: ${result.text}`);
    console.log(
      `    ${result.translated ? '변환함' : '변환 안 함(영어)'} · ${seconds}초` +
        (result.removedFillers.length
          ? ` · 자동 제거: ${result.removedFillers.join(', ')}`
          : ''),
    );
  }

  console.log('\n=== 모델 내리기 테스트 ===');
  const unload = await unloadTranslationModel();
  console.log(unload.message);
  console.log('\n테스트 완료');
} catch (error) {
  console.error('\n테스트 실패:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
