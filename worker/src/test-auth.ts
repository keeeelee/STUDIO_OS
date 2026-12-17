import { authenticateWorker } from './auth.js';

try {
  const session = await authenticateWorker();

  console.log('\nSupabase 로그인 성공');
  console.log('사용자 ID:', session.user.id);
  console.log('세션 만료:', new Date(session.expires_at! * 1000).toLocaleString());
} catch (error) {
  console.error('\n로그인 실패:', error);
  process.exitCode = 1;
}
