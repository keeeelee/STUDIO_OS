import { authenticateWorker } from './auth.js';
import { supabase } from './supabase.js';

try {
  await authenticateWorker();

  const { data, error } = await supabase
    .from('ai_generation_runs')
    .select(`
      id,
      generation_id,
      run_number,
      model,
      prompt,
      requested_output_count,
      status,
      created_at
    `)
    .in('status', ['pending', 'queued'])
    .order('created_at', { ascending: true });

  if (error) throw error;

  for (const run of data) {
    const { data: generation, error: generationError } =
      await supabase
        .from('ai_generations')
        .select('id, title, modality, project_id')
        .eq('id', run.generation_id)
        .maybeSingle();

    if (generationError) throw generationError;

    console.log('\n=== 대기 작업 상세 ===');
    console.log({
      ...run,
      generation,
    });
  }
} catch (error) {
  console.error('조회 실패:', error);
  process.exitCode = 1;
}
