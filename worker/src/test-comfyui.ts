import { checkComfyUI } from './engines/comfyui.js';

try {
  await checkComfyUI();
  console.log('ComfyUI 연결 성공');
} catch (error) {
  console.error('ComfyUI 연결 실패:', error);
  process.exitCode = 1;
}
