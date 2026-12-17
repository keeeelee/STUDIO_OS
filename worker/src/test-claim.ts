
import { authenticateWorker } from './auth.js';
import { supabase } from './supabase.js';

try {
  await authenticateWorker();

  console.log('\n=== 작업 선점 테스트 ===');

  const { data, error } = await supabase.rpc(
    'claim_next_ai_generation_run',
  );

  if (error) throw error;

  const claimed = Array.isArray(data) ? data[0] : data;

  if (!claimed) {
    console.log('선점할 대기 작업이 없습니다.');
    process.exitCode = 1;
  } else {
    console.log('선점 성공:', {
      id: claimed.id,
      status: claimed.status,
      run_number: claimed.run_number,
    });

    const { data: restored, error: restoreError } = await supabase
      .from('ai_generation_runs')
      .update({
        status: 'pending',
        started_at: null,
        completed_at: null,
        error_message: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', claimed.id)
      .eq('status', 'processing')
      .select('id, status')
      .maybeSingle();

    if (restoreError) throw restoreError;
    if (!restored) {
      throw new Error('작업 상태 복구를 확인하지 못했습니다.');
    }

    console.log('상태 복구 성공:', restored);
  }
} catch (error) {
  console.error('\n테스트 실패:', error);
  process.exitCode = 1;
}
