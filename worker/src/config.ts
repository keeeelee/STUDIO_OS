import { config } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../');

config({ path: resolve(projectRoot, '.env.local') });

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY;
const higgsfieldApiKey = process.env.HF_API_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  throw new Error(
    'Supabase 설정을 찾을 수 없습니다. 프로젝트 루트의 .env.local을 확인하세요.',
  );
}

export const workerConfig = {
  supabaseUrl,
  supabaseAnonKey,
  higgsfieldApiKey,
  higgsfieldBaseUrl: 'https://api.higgsfield.ai',
};
