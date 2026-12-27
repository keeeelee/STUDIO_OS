
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Image,
  Video,
  AudioLines,
  Music,
  WandSparkles,
  AlertCircle,
  Loader2,
} from 'lucide-react';

import { supabase } from '@/lib/supabase';
import { registerGeneratedOutput } from '@/lib/media';
import type { MediaAsset, Project, Script } from '@/lib/types';
import { ShotCharacter } from '../components/CharacterReference';
import ShotDraft from '../components/ShotDraft';
import { useAuth } from '@/context/AuthContext';

type Modality = 'image' | 'video' | 'audio' | 'music';

type GenerationOutput = {
  id: string;
  output_index: number;
  output_type: Modality;
  status: 'available' | 'failed';
  is_selected: boolean;
  file_name: string;
  mime_type: string;
  file_size: number | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  bucket_id: string | null;
  storage_path: string | null;
  media_asset_id: string | null;
  error_message: string | null;
};

type GenerationRun = {
  id: string;
  generation_id: string;
  run_number: number;
  status: string;
  requested_output_count: number;
  prompt: string;
  provider: string;
  model: string;
  error_message: string | null;
    settings: Record<string, unknown> | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
    outputs: GenerationOutput[];
};

type GenerationRequest = {
  id: string;
  title: string;
  modality: Modality;
  project_id: string;
  script_id: string | null;
  scene_id: string | null;
  created_at: string;
  runs: GenerationRun[];
};

const MODALITIES: {
  id: Modality;
  label: string;
  description: string;
  icon: typeof Image;
}[] = [
  {
    id: 'image',
    label: '이미지',
    description: '이미지 및 비주얼 에셋',
    icon: Image,
  },
  {
    id: 'video',
    label: '영상',
    description: '영상 및 모션 콘텐츠',
    icon: Video,
  },
  {
    id: 'audio',
    label: '오디오',
    description: '음성 및 사운드',
    icon: AudioLines,
  },
  {
    id: 'music',
    label: '음악',
    description: '배경음악 및 음악 제작',
    icon: Music,
  },
];

function approveVideo(retry = false) {
  return window.confirm(
    (retry ? '재실행은 별도 과금될 수 있습니다. 이전 작업의 완료 여부를 먼저 확인하세요.\n' : '') +
    'Kling 2.5 Turbo Standard · 5초 영상 1개\n' +
    '예상 비용 $0.1575 (기존 조회 단가 기준, 실제 요금은 달라질 수 있음)\n' +
    '참조 이미지와 프롬프트가 Higgsfield에 전송됩니다.\n' +
    '저장 후 Worker가 실행될 때 이 요청 1건의 결제를 승인할까요?'
  );
}

async function queueReadyRun(id: string, modality: Modality, settings: Record<string, unknown>) {
  const { data, error } = await supabase.from('ai_generation_runs')
    .update({
      status: 'queued',
      settings: {
        ...settings, studio_auto: true,
        ...(modality === 'video' ? {
          paid_video_run: id, paid_video_seconds: 5,
          paid_video_model: 'kling-video/v2.5-turbo/standard/image-to-video',
        } : {}),
      },
    }).eq('id', id).eq('status', 'pending').contains('settings', { studio_preparing: true })
    .select('id').maybeSingle();
  if (error || !data) throw new Error('대기열 등록을 확인하지 못했습니다. 목록을 새로고침해 상태를 확인하세요.');
}

export default function AIGenerationPage() {
    const [searchParams] = useSearchParams();
  const targetRunId = searchParams.get('runId');
  const { user } = useAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [script, setScript] = useState<Script | null>(null);

  const [projectId, setProjectId] = useState('');
  const [shotId, setShotId] = useState('');
  const [sceneId, setSceneId] = useState('');
  const [modality, setModality] = useState<Modality>('image');
const [referenceAssets, setReferenceAssets] = useState<MediaAsset[]>([]);
const [selectedReferenceAssetId, setSelectedReferenceAssetId] = useState('');
const [referencePreviewUrls, setReferencePreviewUrls] = useState<Record<string, string>>({});
const [loadingReferenceAssets, setLoadingReferenceAssets] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [title, setTitle] = useState('');
  const [outputCount, setOutputCount] = useState(4);

  const [loadingProjects, setLoadingProjects] = useState(true);
  const [loadingScript, setLoadingScript] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
    const [retryingRequestId, setRetryingRequestId] = useState<string | null>(null);
    const [cancellingRunId, setCancellingRunId] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState('');
  const [requests, setRequests] = useState<GenerationRequest[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);
    const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [registeringRunId, setRegisteringRunId] = useState<string | null>(null);

  async function handlePreviewOutput(output: GenerationOutput) {
    if (!output.bucket_id || !output.storage_path) {
      setError('미리보기 파일 경로가 없습니다.');
      return;
    }

    const existingUrl = previewUrls[output.id];

    if (existingUrl) {
      return;
    }

    setPreviewLoadingId(output.id);
    setError('');

    try {
      const { data, error: urlError } = await supabase.storage
        .from(output.bucket_id)
        .createSignedUrl(output.storage_path, 3600);

      if (urlError) throw urlError;

      setPreviewUrls((current) => ({
        ...current,
        [output.id]: data.signedUrl,
      }));
    } catch (previewError) {
      setError(
        previewError instanceof Error
          ? previewError.message
          : '미리보기 URL 생성에 실패했습니다.'
      );
    } finally {
      setPreviewLoadingId(null);
    }
  }

  async function handleToggleOutput(
    output: GenerationOutput,
    selected: boolean,
  ) {
    if (!user) return;

    if (output.status !== 'available') return;

    setError('');

    const { error: updateError } = await supabase
      .from('ai_generation_outputs')
      .update({
        is_selected: selected,
        updated_at: new Date().toISOString(),
      })
      .eq('id', output.id)
      .eq('user_id', user.id);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setRequests((current) =>
      current.map((request) => ({
        ...request,
        runs: request.runs.map((run) => ({
          ...run,
          outputs: run.outputs.map((item) =>
            item.id === output.id
              ? { ...item, is_selected: selected }
              : item
          ),
        })),
      }))
    );
  }
  async function handleRegisterSelectedOutputs(
    request: GenerationRequest,
    run: GenerationRun,
  ) {
    if (!user) return;

    const selectedOutputs = run.outputs.filter(
      (output) =>
        output.is_selected &&
        output.status === 'available' &&
        output.bucket_id &&
        output.storage_path &&
        !output.media_asset_id
    );

    if (selectedOutputs.length === 0) {
      setError('등록할 수 있는 선택된 출력이 없습니다.');
      return;
    }

    setRegisteringRunId(run.id);
    setError('');

    let successCount = 0;

    try {
      for (const output of selectedOutputs) {
        const asset = await registerGeneratedOutput({
          userId: user.id,
          projectId: request.project_id,
          scriptId: request.script_id,
          sceneId: request.scene_id,
          runId: run.id,
          shotId: typeof run.settings?.shot_id === 'string' ? run.settings.shot_id : undefined,
          output,
        });

        successCount++;

        setRequests((current) =>
          current.map((item) => ({
            ...item,
            runs: item.runs.map((currentRun) => ({
              ...currentRun,
              outputs: currentRun.outputs.map((currentOutput) =>
                currentOutput.id === output.id
                  ? { ...currentOutput, media_asset_id: asset.id }
                  : currentOutput
              ),
            })),
          }))
        );
      }
    } catch (registerError) {
      setError(
        registerError instanceof Error
          ? registerError.message
          : '출력 등록에 실패했습니다.'
      );
    } finally {
      setRegisteringRunId(null);
    }

    if (successCount > 0) {
      setError(`${successCount}개 출력이 Media Library에 등록되었습니다.`);
    }
  }
  useEffect(() => {
    async function loadProjects() {
      setLoadingProjects(true);
      setError('');

      const { data, error: fetchError } = await supabase
        .from('projects')
        .select('*')
        .order('updated_at', { ascending: false });

      if (fetchError) {
        setError(fetchError.message);
      } else {
        const rows = (data ?? []) as Project[];
        setProjects(rows);

        if (rows.length > 0) {
          setProjectId(rows[0].id);
        }
      }

      setLoadingProjects(false);
    }

    loadProjects();
  }, []);

  
  useEffect(() => {
    if (!projectId) {
      setScript(null);
      setSceneId('');
      return;
    }

    let cancelled = false;

    async function loadScript() {
      setLoadingScript(true);
      setScript(null);
      setSceneId('');

      const { data, error: fetchError } = await supabase
        .from('scripts')
        .select('*')
        .eq('project_id', projectId)
        .maybeSingle();

      if (cancelled) return;

      if (fetchError) {
        setError(fetchError.message);
      } else {
        setScript(data as Script | null);
        setError('');
      }

      setLoadingScript(false);
    }

    loadScript();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  useEffect(() => {
    if (!projectId || !user?.id) {
      setReferenceAssets([]);
      setSelectedReferenceAssetId('');
      setReferencePreviewUrls({});
      return;
    }

    let cancelled = false;

    const loadReferenceAssets = async () => {
      setLoadingReferenceAssets(true);
      setSelectedReferenceAssetId('');

      try {
        const { data, error } = await supabase
          .from('media_assets')
          .select('*')
          .eq('user_id', user.id)
          .eq('project_id', projectId)
          .eq('media_type', 'image')
          .eq('asset_status', 'active')
          .order('created_at', { ascending: false });

        if (error) throw error;

        const assets = (data ?? []) as MediaAsset[];

        const entries = await Promise.all(
          assets.map(async (asset) => {
            const { data, error } = await supabase.storage
              .from(asset.bucket_id)
              .createSignedUrl(asset.storage_path, 3600);

            if (error) {
              console.error('참조 이미지 미리보기 URL 생성 실패:', error);
            }

            return [asset.id, data?.signedUrl ?? ''] as const;
          }),
        );

        if (!cancelled) {
          setReferenceAssets(assets);
          setReferencePreviewUrls(Object.fromEntries(entries));
        }
      } catch (error) {
        console.error('참조 이미지 목록 조회 실패:', error);

        if (!cancelled) {
          setReferenceAssets([]);
          setReferencePreviewUrls({});
          setError('참조 이미지 목록을 불러오지 못했습니다.');
        }
      } finally {
        if (!cancelled) {
          setLoadingReferenceAssets(false);
        }
      }
    };

    void loadReferenceAssets();

    return () => {
      cancelled = true;
    };
  }, [projectId, user?.id]);


    useEffect(() => {
    loadRequests();
  }, [user?.id]);
    useEffect(() => {
    if (!targetRunId || requests.length === 0) return;

    const matchedRequest = requests.find((request) =>
      request.runs.some((run) => run.id === targetRunId)
    );

    if (matchedRequest) {
      setSelectedRequestId(matchedRequest.id);
    }
  }, [requests, targetRunId]);
    useEffect(() => {
    if (!targetRunId || !selectedRequestId) return;

    const runElement = document.getElementById(
      `generation-run-${targetRunId}`
    );

    runElement?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [targetRunId, selectedRequestId]);
  const scenes = script?.content?.scenes ?? [];
  const shots = scenes.find(s => s.id === sceneId)?.shots ?? [];
  const selectedShot = shots.find(s => s.id === shotId);
  const videoReady = !loadingReferenceAssets && referenceAssets.some(a =>
    a.project_id === projectId && a.id === selectedReferenceAssetId);
  const selectedProject = projects.find(
    (project) => project.id === projectId
  );
    const filteredRequests = requests.filter((request) => {
    if (statusFilter === 'all') return true;

    const latestRun = request.runs[0];
    if (!latestRun) return false;

    if (statusFilter === 'pending') {
      return ['pending', 'queued'].includes(latestRun.status);
    }

    return latestRun.status === statusFilter;
  });

  const selectedRequest = requests.find(
    (request) => request.id === selectedRequestId
  );

  const selectedRequestProject = projects.find(
    (project) => project.id === selectedRequest?.project_id
  );

  const selectedRequestScript = selectedRequest
    ? selectedRequest.project_id === projectId
      ? script
      : null
    : null;

    async function loadRequests() {
    if (!user) {
      setRequests([]);
      setLoadingRequests(false);
      return;
    }

    setLoadingRequests(true);

    
    const { data, error: fetchError } = await supabase
      .from('ai_generations')
      .select(`
        id,
        title,
        modality,
        project_id,
        script_id,
        scene_id,
        created_at,
        ai_generation_runs (
          id,
          generation_id,
          run_number,
          status,
          requested_output_count,
          prompt,
          provider,
          model,
          error_message,
          settings,
          started_at,
          completed_at,
          created_at,
          ai_generation_outputs (
            id,
            output_index,
            output_type,
            status,
            is_selected,
            file_name,
            mime_type,
            file_size,
            width,
            height,
            duration_seconds,
            bucket_id,
            storage_path,
            media_asset_id,
            error_message
          )
        )
      `)
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(50);


    if (fetchError) {
      setError(fetchError.message);
      setRequests([]);
    } else {
      
    const rows = (data ?? []).map((item) => ({
      ...item,
      modality: item.modality as Modality,
      runs: [...(item.ai_generation_runs ?? [])]
        .map((run) => ({
          ...run,
          outputs: run.ai_generation_outputs ?? [],
        }))
        .sort((a, b) => b.run_number - a.run_number),
    }));


      setRequests(rows as GenerationRequest[]);
    }

    setLoadingRequests(false);
  }
  async function handleSaveRequest() {
    if (!user || !projectId || !prompt.trim() || saving ||
        (modality === 'video' && !videoReady)) {
      return;
    }

    if (modality === 'video' && !approveVideo()) return;
    if (modality !== 'video' && modality !== 'image') return;
    setSaving(true);
    setError('');
    setSavedMessage('');

    let generationId = '';

    try {
      const { data: generation, error: generationError } =
        await supabase
          .from('ai_generations')
          .insert({
            user_id: user.id,
            project_id: projectId,
            script_id: script?.id ?? null,
            scene_id: sceneId || null,
            modality,
            title: title.trim() || (selectedShot
              ? `씬 ${scenes.find(s => s.id === sceneId)?.scene_number} · 쇼트 ${shots.indexOf(selectedShot) + 1} · ${modality}`
              : `${modality} generation`),
          })
          .select('id')
          .single();

      if (generationError) throw generationError;

      generationId = generation.id;

            const { data: run, error: runError } = await supabase
        .from('ai_generation_runs')
        .insert({
          user_id: user.id,
          generation_id: generationId,
          run_number: 1,
          provider: '',
          model: '',
          prompt: prompt.trim(),
          status: 'pending',
          requested_output_count: modality === 'video' ? 1 : outputCount,
          settings: { studio_preparing: true },
        })
        .select('id')
        .single();

      if (runError) {
        const { error: rollbackError } = await supabase
          .from('ai_generations')
          .delete()
          .eq('id', generationId)
          .eq('user_id', user.id);

        if (rollbackError) {
          throw new Error(
            `실행 이력 저장 실패: ${runError.message}. 요청 정리도 실패했습니다: ${rollbackError.message}`
          );
        }

        throw runError;
      }

      if (selectedReferenceAssetId && (modality === 'image' || modality === 'video')) {
        const { error: inputError } = await supabase
          .from('ai_generation_inputs')
          .insert({
            user_id: user.id,
            run_id: run.id,
            media_asset_id: selectedReferenceAssetId,
            input_role: 'reference',
            position: 0,
          });

        if (inputError) {
          const { error: rollbackError } = await supabase
            .from('ai_generations')
            .delete()
            .eq('id', generationId)
            .eq('user_id', user.id);

          if (rollbackError) {
            throw new Error(
              `참조 이미지 저장 실패: ${inputError.message}. 요청 정리도 실패했습니다: ${rollbackError.message}`
            );
          }

          throw inputError;
        }
      }

      await queueReadyRun(run.id, modality, selectedShot ? { shot_id: selectedShot.id } : {});
      setSavedMessage(
        '대기열에 등록했습니다. 대기 중인 Worker가 순서대로 처리합니다.'
      );
            await loadRequests();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : '생성 요청 저장에 실패했습니다.'
      );
    } finally {
      setSaving(false);
    }
  }
    async function handleRetryRequest(request: GenerationRequest) {
    if (!user || retryingRequestId) return;

       const latestRun = request.runs[0];

    if (!latestRun) {
      setError('재실행할 기존 실행 기록이 없습니다.');
      return;
    }

    if (['pending', 'queued', 'processing'].includes(latestRun.status)) {
      setError('현재 실행이 진행 중이거나 대기 중입니다. 완료 후 다시 시도해 주세요.');
      return;
    }

    if (!['failed', 'cancelled'].includes(latestRun.status)) {
      setError('성공한 실행은 재실행할 수 없습니다. 새 생성 요청을 만들어 주세요.');
      return;
    }

    setRetryingRequestId(request.id);
    setError('');
    setSavedMessage('');

    try {
           // 직전 실행의 참조 이미지 연결 정보 조회
      const { data: previousInputs, error: inputLoadError } = await supabase
        .from('ai_generation_inputs')
        .select('media_asset_id, input_role, position, metadata')
        .eq('user_id', user.id)
        .eq('run_id', latestRun.id)
        .order('position', { ascending: true });

      if (inputLoadError) throw inputLoadError;

      if (request.modality === 'video') {
        if (previousInputs?.filter(i => i.input_role === 'reference').length !== 1) {
          throw new Error('참조 이미지가 없습니다. 이미지를 선택해 새 요청을 만들어 주세요.');
        }
        if (!approveVideo(true)) return;
      } else if (request.modality !== 'image') {
        throw new Error('현재 이미지와 영상만 지원합니다.');
      }
      // 새 실행 이력 생성
      const { data: newRun, error: retryError } = await supabase
        .from('ai_generation_runs')
        .insert({
          user_id: user.id,
          generation_id: request.id,
          run_number: latestRun.run_number + 1,
          provider: latestRun.provider,
          model: latestRun.model,
          prompt: latestRun.prompt,
          status: 'pending',
          requested_output_count: request.modality === 'video' ? 1 : latestRun.requested_output_count,
          settings: { studio_preparing: true },
        })
        .select('id')
        .single();

      if (retryError) throw retryError;

      // 기존 참조 이미지 연결을 새 실행 이력으로 복사
      if (previousInputs && previousInputs.length > 0) {
        const { error: copyError } = await supabase
          .from('ai_generation_inputs')
          .insert(
            previousInputs.map((input) => ({
              user_id: user.id,
              run_id: newRun.id,
              media_asset_id: input.media_asset_id,
              input_role: input.input_role,
              position: input.position,
              metadata: input.metadata ?? {},
            }))
          );

        if (copyError) {
          const { error: rollbackError } = await supabase
            .from('ai_generation_runs')
            .delete()
            .eq('id', newRun.id)
            .eq('user_id', user.id);

          if (rollbackError) {
            throw new Error(
              `참조 이미지 복사 실패: ${copyError.message}. 새 실행 이력 정리도 실패했습니다: ${rollbackError.message}`
            );
          }

          throw copyError;
        }
      }

      const settings = { ...latestRun.settings };
      delete settings.studio_preparing;
      delete settings.paid_video_run;
      await queueReadyRun(newRun.id, request.modality, settings);
      setSavedMessage(
        `새 실행 회차 #${latestRun.run_number + 1}이 저장됐습니다.`
      );

      await loadRequests();
    } catch (retryError) {
      setError(
        retryError instanceof Error
          ? retryError.message
          : '재실행 기록 저장에 실패했습니다.'
      );
    } finally {
      setRetryingRequestId(null);
    }
  }
    async function handleCancelRun(run: GenerationRun) {
    if (!user || cancellingRunId) return;

    if (!['pending', 'queued'].includes(run.status)) {
      setError('대기 중인 실행만 취소할 수 있습니다.');
      return;
    }

    setCancellingRunId(run.id);
    setError('');
    setSavedMessage('');

    try {
      const { data, error: cancelError } = await supabase
        .from('ai_generation_runs')
        .update({ status: 'cancelled' })
        .eq('id', run.id)
        .eq('user_id', user.id)
        .in('status', ['pending', 'queued'])
        .select('id')
        .maybeSingle();

      if (cancelError) throw cancelError;

      if (!data) {
        throw new Error('실행 상태가 변경됐습니다. 목록을 새로고침해 주세요.');
      }

      setSavedMessage(`Run #${run.run_number} 실행이 취소됐습니다.`);
      await loadRequests();
    } catch (cancelError) {
      setError(
        cancelError instanceof Error
          ? cancelError.message
          : '실행 취소에 실패했습니다.'
      );
    } finally {
      setCancellingRunId(null);
    }
  }
  const watchingRuns = requests.some(r =>
    r.runs.some(run => ['processing', 'queued'].includes(run.status)));
  useEffect(() => {
    if (!watchingRuns || loadingRequests || saving || retryingRequestId || registeringRunId) return;
    const timer = window.setTimeout(() => { void loadRequests(); }, 8000);
    return () => window.clearTimeout(timer);
  }, [watchingRuns, loadingRequests, saving, retryingRequestId, registeringRunId, requests]);

  const canPrepare =
    Boolean(projectId) &&
    (modality === 'image' || modality === 'video') &&
    Boolean(prompt.trim()) &&
    (modality !== 'video' || videoReady) &&
    !loadingProjects &&
    !loadingScript;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      <div>
        <div className="flex items-center gap-2 mb-2">
          <div className="p-2 rounded-lg bg-accent/10 border border-accent/20">
            <WandSparkles size={20} className="text-accent" />
          </div>
          <span className="text-xs font-semibold uppercase tracking-wider text-accent">
            AI WORKSPACE
          </span>
        </div>

        <h1 className="text-2xl font-bold text-slate-100">
          AI 생성 스튜디오
        </h1>
        <p className="text-sm text-slate-400 mt-2">
          프로젝트와 스크립트를 기반으로 AI 콘텐츠를 제작하는 공간입니다.
        </p>
      </div>

      <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 flex gap-3">
        <AlertCircle
          size={19}
          className="text-amber-400 shrink-0 mt-0.5"
        />
        <div>
          <p className="text-sm font-medium text-amber-300">
            Worker 자동 대기 모드
          </p>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            Worker 실행 중에는 새 이미지와 승인한 유료 영상을 순서대로 처리합니다. 오디오와 음악은 아직 지원하지 않습니다.
          </p>
        </div>
      </div>

      <section className="rounded-xl border border-line bg-ink-900 p-5 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            01. 제작 대상
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            생성 결과물이 귀속될 프로젝트를 선택하세요.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-2">
              프로젝트 <span className="text-rose-400">*</span>
            </label>
            <select
              value={projectId}
              onChange={(event) => {
                setProjectId(event.target.value);
                setSceneId('');
                setShotId('');
                setSelectedReferenceAssetId('');
              }}
              disabled={loadingProjects || projects.length === 0}
              className="w-full rounded-lg border border-line bg-ink-950 px-3 py-2.5 text-sm text-slate-200 outline-none focus:border-accent disabled:opacity-50"
            >
              <option value="">
                프로젝트 선택
              </option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-2">
              스크립트 씬
            </label>
            <select
              value={sceneId}
              onChange={(event) => {
                setSceneId(event.target.value);
                setShotId('');
                setSelectedReferenceAssetId('');
              }}
              disabled={!script || loadingScript}
              className="w-full rounded-lg border border-line bg-ink-950 px-3 py-2.5 text-sm text-slate-200 outline-none focus:border-accent disabled:opacity-50"
            >
              <option value="">씬 미지정</option>
              {scenes.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  씬 {scene.scene_number}
                  {scene.location ? ` · ${scene.location}` : ''}
                </option>
              ))}
            </select>
          </div>
        </div>

        {shots.length > 0 && (
          <div className="space-y-2">
            <label className="block">
              <span className="label">쇼트</span>
              <select className="input" value={shotId} onChange={event => {
                const id = event.target.value;
                setShotId(id);
                setSelectedReferenceAssetId('');
              }}>
                <option value="">쇼트 미지정</option>
                {shots.map((shot, i) => (
                  <option key={shot.id} value={shot.id}>
                    {i + 1} · {shot.description || shot.framing || '연출 미입력'}
                  </option>
                ))}
              </select>
            </label>
            {selectedShot && (
              <div className="flex items-center gap-3 flex-wrap text-xs text-slate-300">
                <p className="whitespace-pre-wrap break-words">
                  {[selectedShot.description, selectedShot.framing, selectedShot.camera].filter(Boolean).join(' · ')}
                </p>
                {selectedShot.imageId && (
                  <button type="button" className="btn-secondary"
                    disabled={!referenceAssets.some(a => a.id === selectedShot.imageId)}
                    onClick={() => setSelectedReferenceAssetId(selectedShot.imageId ?? '')}>
                    쇼트 기준 이미지 사용
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {loadingProjects && (
          <p className="text-xs text-slate-500 flex items-center gap-2">
            <Loader2 size={14} className="animate-spin" />
            프로젝트 불러오는 중...
          </p>
        )}

        {!loadingProjects && projects.length === 0 && (
          <p className="text-xs text-amber-400">
            등록된 프로젝트가 없습니다. 먼저 콘텐츠 프로덕션에서 프로젝트를 만들어 주세요.
          </p>
        )}

        {loadingScript && (
          <p className="text-xs text-slate-500">
            스크립트 불러오는 중...
          </p>
        )}

        {!loadingScript && projectId && !script && (
          <p className="text-xs text-slate-500">
            선택한 프로젝트에 연결된 스크립트가 없습니다. 프로젝트 단위로 생성할 수 있습니다.
          </p>
        )}

        {selectedProject && (
          <div className="rounded-lg bg-ink-950 border border-line p-3">
            <p className="text-xs text-slate-500">선택된 프로젝트</p>
            <p className="text-sm text-slate-200 font-medium mt-1">
              {selectedProject.title}
            </p>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-line bg-ink-900 p-5 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            02. 생성 유형
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            제작할 에셋의 유형을 선택하세요.
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {MODALITIES.map((item) => {
            const Icon = item.icon;
            const active = modality === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setModality(item.id)}
                className={`text-left rounded-xl border p-4 transition-colors ${
                  active
                    ? 'border-accent bg-accent/10'
                    : 'border-line bg-ink-950 hover:border-slate-600'
                }`}
              >
                <Icon
                  size={21}
                  className={active ? 'text-accent' : 'text-slate-400'}
                />
                <p className="text-sm font-semibold text-slate-200 mt-3">
                  {item.label}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {item.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-xl border border-line bg-ink-900 p-5 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            03. 생성 설정
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            AI에게 전달할 제작 지시사항을 입력하세요.
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-400 mb-2">
            생성 작업 이름
          </label>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="예: 주인공 캐릭터 콘셉트 이미지"
            className="w-full rounded-lg border border-line bg-ink-950 px-3 py-2.5 text-sm text-slate-200 outline-none focus:border-accent"
          />
        </div>

        {selectedShot && (modality === 'image' || modality === 'video') && (
          <ShotCharacter key={[projectId, selectedProject?.ip_id, sceneId, shotId].join('/')}
            ip={selectedProject?.ip_id} names={scenes.find(s => s.id === sceneId)?.characters ?? []}
            assets={referenceAssets.filter(a => a.project_id === projectId)} urls={referencePreviewUrls}
            selected={selectedReferenceAssetId} choose={setSelectedReferenceAssetId}>
            {appearance => <ShotDraft key={modality}
            context={{
              userId: user?.id, mode: modality, action: selectedShot.description ?? '', appearance,
              framing: selectedShot.framing, camera: selectedShot.camera,
              location: scenes.find(s => s.id === sceneId)?.location,
              time: scenes.find(s => s.id === sceneId)?.time,
            }}
            apply={text => {
              if (!prompt.trim() || window.confirm('현재 프롬프트를 영문 초안으로 교체할까요?')) setPrompt(text);
            }}
          />}
          </ShotCharacter>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-400 mb-2">
            프롬프트 <span className="text-rose-400">*</span>
          </label>
          <textarea
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            rows={7}
            placeholder="원하는 결과물의 장면, 인물, 분위기, 구도, 스타일 등을 자세히 작성하세요."
            className="w-full resize-y rounded-lg border border-line bg-ink-950 px-3 py-3 text-sm text-slate-200 outline-none focus:border-accent placeholder:text-slate-600"
          />
          <p className="text-xs text-slate-500 mt-2">
            {prompt.length}자
          </p>
        </div>
        <div className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">
              {modality === 'video' ? '참조 이미지 (필수 · 영상 5초 1개)' : '참조 이미지'}
            </label>
            <p className="text-xs text-slate-500">
              현재 프로젝트의 미디어 라이브러리에서 이미지 한 장을 선택합니다.
            </p>
          </div>

          {loadingReferenceAssets ? (
            <p className="text-xs text-slate-500">
              이미지 불러오는 중...
            </p>
          ) : referenceAssets.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line p-4 text-xs text-slate-500">
              이 프로젝트에 등록된 이미지가 없습니다.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {referenceAssets.map((asset) => {
                const selected = selectedReferenceAssetId === asset.id;

                return (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() =>
                      setSelectedReferenceAssetId(
                        selected ? '' : asset.id
                      )
                    }
                    className={`overflow-hidden rounded-lg border text-left transition-colors ${
                      selected
                        ? 'border-accent ring-2 ring-accent/30'
                        : 'border-line hover:border-slate-500'
                    }`}
                  >
                    {referencePreviewUrls[asset.id] ? (
                      <img
                        src={referencePreviewUrls[asset.id]}
                        alt={asset.name}
                        className="aspect-square w-full object-cover"
                      />
                    ) : (
                      <div className="aspect-square flex items-center justify-center bg-ink-950 text-slate-500">
                        <Image size={24} />
                      </div>
                    )}

                    <div className="p-2">
                      <p className="truncate text-xs text-slate-300">
                        {asset.name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {selected ? '선택됨' : '선택하기'}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {selectedReferenceAssetId && (
            <button
              type="button"
              onClick={() => setSelectedReferenceAssetId('')}
              className="text-xs text-slate-400 hover:text-white"
            >
              참조 이미지 선택 해제
            </button>
          )}
        </div>
        <div className="max-w-xs">
          <label className="block text-xs font-medium text-slate-400 mb-2">
            생성 결과 개수
          </label>
          <select
            disabled={modality === 'video'}
            value={modality === 'video' ? 1 : outputCount}
            onChange={(event) => setOutputCount(Number(event.target.value))}
            className="w-full rounded-lg border border-line bg-ink-950 px-3 py-2.5 text-sm text-slate-200 outline-none focus:border-accent"
          >
            {[1, 2, 3, 4, 5, 6, 8, 10].map((count) => (
              <option key={count} value={count}>
                {count}개
              </option>
            ))}
          </select>
        </div>

        {error && (
          <p className="text-sm text-rose-400">
            {error}
          </p>
        )}
{savedMessage && (
  <p className="text-sm text-emerald-400">
    {savedMessage}
  </p>
)}

        <div className="pt-4 border-t border-line flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs text-slate-500">
            {modality === 'video' && !videoReady ? '영상에 사용할 참조 이미지 한 장을 선택하세요.' : canPrepare
              ? '요청을 저장한 뒤 Worker에서 실행하세요.'
              : '프로젝트와 프롬프트를 입력해야 합니다.'}
          </p>

          <button
  type="button"
  onClick={handleSaveRequest}
  disabled={!canPrepare || !user || saving}
  className="flex items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-white transition-opacity disabled:opacity-40 disabled:cursor-not-allowed"
>
  {saving ? (
    <Loader2 size={16} className="animate-spin" />
  ) : (
    <WandSparkles size={16} />
  )}
  {saving ? '저장 중...' : modality === 'video' ? '비용 확인 후 영상 요청' : '생성 요청 저장'}
</button>
        </div>
      </section>
            <section className="rounded-xl border border-line bg-ink-900 p-5 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              04. 생성 요청 목록
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              저장된 생성 요청과 최신 실행 상태를 확인합니다.
            </p>
          </div>
          <button
            type="button"
            onClick={loadRequests}
            disabled={loadingRequests}
            className="text-xs text-accent hover:text-white disabled:opacity-50"
          >
            {loadingRequests ? '불러오는 중...' : '새로고침'}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'all', label: '전체' },
            { id: 'pending', label: '대기' },
            { id: 'processing', label: '진행 중' },
            { id: 'succeeded', label: '성공' },
            { id: 'failed', label: '실패' },
          ].map((filter) => (
            <button
              key={filter.id}
              type="button"
              onClick={() => setStatusFilter(filter.id)}
              className={`rounded-lg px-3 py-2 text-xs font-medium border transition-colors ${
                statusFilter === filter.id
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-line bg-ink-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              {filter.label}
            </button>
          ))}
        </div>
        {loadingRequests ? (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 size={16} className="animate-spin" />
            요청 목록을 불러오는 중...
          </div>
        ) : requests.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            저장된 생성 요청이 없습니다.
          </p>
        ) : (
          <div className="space-y-3">
            {filteredRequests.map((request) => {
              const latestRun = request.runs[0];

              const statusLabel: Record<string, string> = {
                pending: '대기 중',
                queued: '대기열',
                processing: '진행 중',
                succeeded: '성공',
                failed: '실패',
                cancelled: '취소됨',
              };

              const modalityLabel: Record<Modality, string> = {
                image: '이미지',
                video: '영상',
                audio: '오디오',
                music: '음악',
              };

              return (
                <div
                  key={request.id}
                  className="rounded-lg border border-line bg-ink-950 p-4 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-100">
                        {request.title || '이름 없는 생성 요청'}
                      </p>
                      <p className="text-xs text-slate-500 mt-1">
                        {modalityLabel[request.modality]} ·{' '}
                        {request.runs.length > 0
                          ? `${request.runs.length}회 실행 이력`
                          : '실행 이력 없음'}
                      </p>
                    </div>

                    <span className="text-xs rounded-full border border-line px-2.5 py-1 text-slate-300 w-fit">
                      {latestRun
                        ? statusLabel[latestRun.status] ?? latestRun.status
                        : '실행 이력 없음'}
                    </span>
                  </div>

                  {latestRun && (
                    <>
                      <p className="text-xs text-slate-400 leading-relaxed whitespace-pre-wrap break-words">
                        {latestRun.prompt.length > 180
                          ? `${latestRun.prompt.slice(0, 180)}...`
                          : latestRun.prompt}
                      </p>

                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span>실행 #{latestRun.run_number}</span>
                        <span>요청 결과 {latestRun.requested_output_count}개</span>
                        <span>
                          {new Date(request.created_at).toLocaleString('ko-KR')}
                        </span>
                      </div>
                    </>
                  )}
                                    <div className="flex justify-end border-t border-line pt-3">
                    <button
                      type="button"
                      onClick={() => setSelectedRequestId(request.id)}
                      className="rounded-lg border border-line px-3 py-2 text-xs font-medium text-slate-300 hover:bg-ink-900 hover:text-white transition-colors"
                    >
                      상세 보기
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
                {selectedRequest && (
          <div className="mt-4 rounded-xl border border-line bg-ink-950 p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-100">
                Generation Request Details
              </h3>
              <button
                type="button"
                onClick={() => setSelectedRequestId(null)}
                className="rounded-lg border border-line px-3 py-2 text-xs text-slate-300 hover:bg-ink-900"
              >
                Close
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-slate-500">Title</p>
                <p className="text-slate-200">{selectedRequest.title}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Project</p>
                <p className="text-slate-200">
                  {selectedRequestProject?.title ?? selectedRequest.project_id}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Script ID</p>
                <p className="text-slate-200 break-all">
                  {selectedRequest.script_id ?? 'None'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Scene ID</p>
                <p className="text-slate-200 break-all">
                  {selectedRequest.scene_id ?? 'None'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Modality</p>
                <p className="text-slate-200">{selectedRequest.modality}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Created</p>
                <p className="text-slate-200">
                  {new Date(selectedRequest.created_at).toLocaleString('ko-KR')}
                </p>
              </div>
            </div>

                        <div className="border-t border-line pt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-sm font-semibold text-slate-200">
                  Execution History ({selectedRequest.runs.length})
                </h4>

                                <button
                  type="button"
                  onClick={() => handleRetryRequest(selectedRequest)}
                  disabled={
                    retryingRequestId !== null ||
                    !selectedRequest.runs[0] ||
                    !['failed', 'cancelled'].includes(
                      selectedRequest.runs[0].status
                    )
                  }
                  title={
                    selectedRequest.runs[0]?.status === 'pending' ||
                    selectedRequest.runs[0]?.status === 'queued' ||
                    selectedRequest.runs[0]?.status === 'processing'
                      ? '실행이 완료된 후 재실행할 수 있습니다.'
                      : '실패하거나 취소된 실행을 재시도합니다.'
                  }
                  className="rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
                >
                  {retryingRequestId === selectedRequest.id
                    ? '재실행 저장 중...'
                    : '재실행'}
                </button>
              </div>

                            {selectedRequest.runs.map((run) => (
                <div
                  key={run.id}
                  id={`generation-run-${run.id}`}
                  className={`rounded-lg border p-4 space-y-3 transition-colors ${
                    targetRunId === run.id
                      ? 'border-violet-500 ring-2 ring-violet-500/30 bg-violet-500/5'
                      : 'border-line'
                  }`}
                >
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-medium text-slate-200">
                        Run #{run.run_number}
                      </span>
                      <span className="text-xs text-slate-400">
                        {run.status}
                      </span>
                    </div>

                    {['pending', 'queued'].includes(run.status) && (
                      <button
                        type="button"
                        onClick={() => handleCancelRun(run)}
                        disabled={cancellingRunId !== null}
                        className="rounded-lg border border-red-500/40 px-3 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/10 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        {cancellingRunId === run.id
                          ? '취소 중...'
                          : '실행 취소'}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <p className="text-slate-500">Provider</p>
                      <p className="text-slate-300">{run.provider}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Model</p>
                      <p className="text-slate-300">{run.model}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Output Count</p>
                      <p className="text-slate-300">
                        {run.requested_output_count}
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs text-slate-500 mb-1">Prompt</p>
                    <p className="text-sm text-slate-300 whitespace-pre-wrap break-words">
                      {run.prompt}
                    </p>
                  </div>


                  <div className="space-y-3 border-t border-line pt-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-medium text-slate-200">
                        Output Candidates
                      </h4>
                                           <span className="text-xs text-slate-500">
                        {run.outputs.filter((output) => output.is_selected).length} selected
                        {' · '}
                        {run.outputs.length} / {run.requested_output_count} outputs
                      </span>
                    </div>

                    {run.outputs.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-line p-4 text-center">
                        <p className="text-sm text-slate-400">
                          아직 생성된 출력 후보가 없습니다.
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          실제 생성 결과가 등록되면 이곳에 표시됩니다.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {run.outputs.map((output) => (
                          <div
                            key={output.id}
                            className="rounded-lg border border-line p-3 space-y-2"
                          >
                                                        <div className="flex items-center justify-between">
                              <span className="text-sm text-slate-200">
                                Output #{output.output_index}
                              </span>

                              <label className="flex items-center gap-2 text-xs text-slate-300">
                                <input
                                  type="checkbox"
                                  checked={output.is_selected}
                                  disabled={output.status !== 'available'}
                                  onChange={(event) =>
                                    handleToggleOutput(
                                      output,
                                      event.target.checked
                                    )
                                  }
                                  className="rounded border-line bg-panel"
                                />
                                Select
                              </label>
                            </div>

                            <p className="text-xs text-slate-400">
                              {output.status}
                            </p>

                            <p className="text-xs text-slate-400 break-all">
                              {output.file_name}
                            </p>

                            {output.status === 'available' &&
                              output.bucket_id &&
                              output.storage_path && (
                                <button
                                  type="button"
                                  onClick={() => handlePreviewOutput(output)}
                                  disabled={previewLoadingId === output.id}
                                  className="rounded-lg border border-line px-3 py-1.5 text-xs text-slate-300 hover:bg-panel disabled:opacity-50"
                                >
                                  {previewLoadingId === output.id
                                    ? 'Loading preview...'
                                    : previewUrls[output.id]
                                      ? 'Preview loaded'
                                      : 'Preview'}
                                </button>
                              )}

                            {previewUrls[output.id] && (
                              <div className="mt-2 overflow-hidden rounded-lg">
                                {output.output_type === 'image' && (
                                  <img
                                    src={previewUrls[output.id]}
                                    alt={output.file_name}
                                    className="max-h-72 w-full object-contain bg-black/20"
                                  />
                                )}

                                {output.output_type === 'video' && (
                                  <video
                                    src={previewUrls[output.id]}
                                    controls
                                    className="max-h-72 w-full"
                                  />
                                )}

                                {(output.output_type === 'audio' ||
                                  output.output_type === 'music') && (
                                  <audio
                                    src={previewUrls[output.id]}
                                    controls
                                    className="w-full"
                                  />
                                )}
                              </div>
                            )}


                            <p className="text-xs text-slate-500">
                              {output.mime_type}
                              {output.file_size !== null
                                ? ` · ${(output.file_size / 1024 / 1024).toFixed(2)} MB`
                                : ''}
                            </p>

                            {output.error_message && (
                              <p className="text-xs text-red-400">
                                {output.error_message}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {run.outputs.some(
                    (output) =>
                      output.is_selected &&
                      output.status === 'available' &&
                      !output.media_asset_id
                  ) && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          handleRegisterSelectedOutputs(selectedRequest, run)
                        }
                        disabled={registeringRunId === run.id}
                        className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                      >
                        {registeringRunId === run.id
                          ? 'Registering...'
                          : 'Register Selected to Media Library'}
                      </button>
                    </div>
                  )}

                  {run.error_message && (
                    <div>
                      <p className="text-xs text-red-400 mb-1">Error</p>
                      <p className="text-sm text-red-300 whitespace-pre-wrap">
                        {run.error_message}
                      </p>
                    </div>
                  )}

                  <div className="text-xs text-slate-500 space-y-1">
                    <p>
                      Started: {run.started_at
                        ? new Date(run.started_at).toLocaleString('ko-KR')
                        : 'Not started'}
                    </p>
                    <p>
                      Completed: {run.completed_at
                        ? new Date(run.completed_at).toLocaleString('ko-KR')
                        : 'Not completed'}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
