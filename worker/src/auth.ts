import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase.js';

export async function authenticateWorker(): Promise<Session> {
  const rl = createInterface({ input: stdin, output: stdout });

  let email: string;

  try {
    email = (await rl.question('STUDIO OS 로그인 이메일: ')).trim();
  } finally {
    rl.close();
  }

  const password = process.env.STUDIO_OS_WORKER_PASSWORD;

  if (!email || !password) {
    throw new Error('이메일 또는 보안 비밀번호가 입력되지 않았습니다.');
  }

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (error) {
    throw new Error(`Supabase 로그인 실패: ${error.message}`);
  }

  if (!data.session) {
    throw new Error('인증 세션이 생성되지 않았습니다.');
  }

  return data.session;
}
