
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Plus,
  Save,
  Copy,
  Trash2,
  FileText,
  Clock,
  MapPin,
  Users,
  MessageSquare,
  AlignLeft,
  History,
  Loader2,
  ChevronDown,
  ChevronUp,
  GripVertical
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type {
    Character,
  Project,
  Script,
  ScriptBlock,
  ScriptContent,
  ScriptScene,
  ScriptVersion,
} from '@/lib/types';
import { useUnsavedChanges } from '@/context/UnsavedChangesContext';
function createId() {
  return crypto.randomUUID();
}

function createScene(sceneNumber: number): ScriptScene {
  return {
    id: createId(),
    scene_number: sceneNumber,
    location: '',
    time: '낮',
    characters: [],
    blocks: [
      {
        id: createId(),
        type: 'action',
        text: '',
      },
    ],
  };
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'object' && error !== null) {
    const detail = error as {
      message?: string;
      code?: string;
      details?: string;
      hint?: string;
    };

    return [
      detail.message,
      detail.code ? `Code: ${detail.code}` : '',
      detail.details,
      detail.hint ? `Hint: ${detail.hint}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
  }

  return String(error);
}

export default function ScriptWorkspacePage() {
    const { setHasUnsavedChanges } = useUnsavedChanges();
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();

  const [project, setProject] = useState<Project | null>(null);
  const [script, setScript] = useState<Script | null>(null);
  const [versions, setVersions] = useState<ScriptVersion[]>([]);
  const [savedSnapshot, setSavedSnapshot] = useState('');
const [characters, setCharacters] = useState<Character[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creatingVersion, setCreatingVersion] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState<
  'idle' | 'saving' | 'saved' | 'error'
>('idle');

const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
const saveInProgress = useRef(false);
  const [showVersions, setShowVersions] = useState(false);
  const [expandedScenes, setExpandedScenes] = useState<string[]>([]);
  const [draggingSceneId, setDraggingSceneId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
const isDirty =
  !!script &&
  savedSnapshot !== '' &&
  JSON.stringify({
    title: script.title,
    content: script.content,
  }) !== savedSnapshot;
  useEffect(() => {
  if (!script || !isDirty || saving || creatingVersion) {
    return;
  }

  if (autoSaveTimer.current) {
    clearTimeout(autoSaveTimer.current);
  }

  autoSaveTimer.current = setTimeout(async () => {
    if (saveInProgress.current) return;

    saveInProgress.current = true;
    setAutoSaveStatus('saving');
    setSaving(true);

    const currentScript = script;

    try {
      const { error: saveError } = await supabase
        .from('scripts')
        .update({
          title: currentScript.title,
          content: currentScript.content,
        })
        .eq('id', currentScript.id);

      if (saveError) throw saveError;

      setSavedSnapshot(
        JSON.stringify({
          title: currentScript.title,
          content: currentScript.content,
        })
      );

      setAutoSaveStatus('saved');
    } catch (err) {
      console.error('자동 저장 실패:', err);
      setAutoSaveStatus('error');
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  }, 2000);

  return () => {
    if (autoSaveTimer.current) {
      clearTimeout(autoSaveTimer.current);
      autoSaveTimer.current = null;
    }
  };
}, [script, isDirty, saving, creatingVersion]);
console.log('대본 미저장 상태:', isDirty);
useEffect(() => {
  if (!isDirty) return;

  const handleBeforeUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue = '';
  };

  window.addEventListener('beforeunload', handleBeforeUnload);

  return () => {
    window.removeEventListener('beforeunload', handleBeforeUnload);
  };
}, [isDirty]);
useEffect(() => {
  setHasUnsavedChanges(isDirty);

  return () => {
    setHasUnsavedChanges(false);
  };
}, [isDirty, setHasUnsavedChanges]);
  const loadVersions = useCallback(async (scriptId: string) => {
    const { data, error: queryError } = await supabase
      .from('script_versions')
      .select('*')
      .eq('script_id', scriptId)
      .order('version_number', { ascending: false });

    if (queryError) {
      throw queryError;
    }

    setVersions((data ?? []) as ScriptVersion[]);
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!projectId) {
      setError('프로젝트 ID가 없습니다.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const { data: projectData, error: projectError } = await supabase
        .from('projects')
        .select('*')
        .eq('id', projectId)
        .single();

      if (projectError) throw projectError;

      const loadedProject = projectData as Project;
      setProject(loadedProject);

const { data: characterData, error: characterError } = await supabase
  .from('characters')
  .select('*')
  .order('name', { ascending: true });

if (characterError) throw characterError;

setCharacters((characterData ?? []) as Character[]);

      const { data: scriptData, error: scriptError } = await supabase
        .from('scripts')
        .select('*')
        .eq('project_id', projectId)
        .maybeSingle();

      if (scriptError) throw scriptError;

      let loadedScript: Script;

      if (scriptData) {
        loadedScript = scriptData as unknown as Script;
      } else {
        const { data: newScript, error: insertError } = await supabase
          .from('scripts')
          .insert({
            project_id: projectId,
            title: `${loadedProject.title} 대본`,
            content: { scenes: [] },
          })
          .select('*')
          .single();

        if (insertError) throw insertError;

        loadedScript = newScript as unknown as Script;
      }

     setScript(loadedScript);
setSavedSnapshot(
  JSON.stringify({
    title: loadedScript.title,
    content: loadedScript.content,
  })
);

      setExpandedScenes(
        loadedScript.content.scenes.length > 0
          ? [loadedScript.content.scenes[0].id]
          : []
      );

      await loadVersions(loadedScript.id);
    } catch (err) {
      setError(`작업 공간을 불러오지 못했습니다: ${getErrorMessage(err)}`);
    } finally {
      setLoading(false);
    }
  }, [projectId, loadVersions]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  function updateContent(nextContent: ScriptContent) {
    setScript((current) =>
      current ? { ...current, content: nextContent } : current
    );
    setMessage(null);
  }

  function updateScene(
    sceneId: string,
    changes: Partial<ScriptScene>
  ) {
    if (!script) return;

    updateContent({
      ...script.content,
      scenes: script.content.scenes.map((scene) =>
        scene.id === sceneId ? { ...scene, ...changes } : scene
      ),
    });
  }

  function addScene() {
    if (!script) return;

    const nextScene = createScene(script.content.scenes.length + 1);

    updateContent({
      ...script.content,
      scenes: [...script.content.scenes, nextScene],
    });

    setExpandedScenes((current) => [...current, nextScene.id]);
  }

   function deleteScene(sceneId: string) {
    if (!script) return;

    const nextScenes = script.content.scenes
      .filter((scene) => scene.id !== sceneId)
      .map((scene, index) => ({
        ...scene,
        scene_number: index + 1,
      }));

    updateContent({
      ...script.content,
      scenes: nextScenes,
    });

    setExpandedScenes((current) =>
      current.filter((id) => id !== sceneId)
    );
  }

  function duplicateScene(sceneId: string) {
    if (!script) return;

    const scenes = [...script.content.scenes];
    const sourceIndex = scenes.findIndex(
      (scene) => scene.id === sceneId
    );

    if (sourceIndex === -1) return;

    const sourceScene = scenes[sourceIndex];

    const duplicatedScene: ScriptScene = {
      ...sourceScene,
      id: createId(),
      scene_number: sourceIndex + 2,
      characters: [...sourceScene.characters],
      blocks: sourceScene.blocks.map((block) => ({
        ...block,
        id: createId(),
      })),
    };

    scenes.splice(sourceIndex + 1, 0, duplicatedScene);

    updateContent({
      ...script.content,
      scenes: scenes.map((scene, index) => ({
        ...scene,
        scene_number: index + 1,
      })),
    });

    setExpandedScenes((current) => [
      ...current,
      duplicatedScene.id,
    ]);

    setMessage(null);
  }

  function reorderScenes(draggedId: string, targetId: string) {
    if (!script || draggedId === targetId) return;

    const scenes = [...script.content.scenes];
    const fromIndex = scenes.findIndex((scene) => scene.id === draggedId);
    const toIndex = scenes.findIndex((scene) => scene.id === targetId);

    if (fromIndex === -1 || toIndex === -1) return;

    const [movedScene] = scenes.splice(fromIndex, 1);
    scenes.splice(toIndex, 0, movedScene);

    updateContent({
      ...script.content,
      scenes: scenes.map((scene, index) => ({
        ...scene,
        scene_number: index + 1,
      })),
    });

    setMessage(null);
  }
  function addBlock(sceneId: string, type: 'action' | 'dialogue') {
    if (!script) return;

    const newBlock: ScriptBlock =
      type === 'action'
        ? {
            id: createId(),
            type: 'action',
            text: '',
          }
        : {
            id: createId(),
            type: 'dialogue',
            character: '',
            text: '',
            direction: '',
          };

    updateScene(sceneId, {
      blocks: [
        ...(script.content.scenes.find((scene) => scene.id === sceneId)
          ?.blocks ?? []),
        newBlock,
      ],
    });
  }

  function updateBlock(
    sceneId: string,
    blockId: string,
    changes: Partial<ScriptBlock>
  ) {
    if (!script) return;

    const scene = script.content.scenes.find(
      (item) => item.id === sceneId
    );

    if (!scene) return;

    const blocks = scene.blocks.map((block) => {
      if (block.id !== blockId) return block;

      return { ...block, ...changes } as ScriptBlock;
    });

    updateScene(sceneId, { blocks });
  }

  function deleteBlock(sceneId: string, blockId: string) {
    if (!script) return;

    const scene = script.content.scenes.find(
      (item) => item.id === sceneId
    );

    if (!scene) return;

    updateScene(sceneId, {
      blocks: scene.blocks.filter((block) => block.id !== blockId),
    });
  }

  function toggleScene(sceneId: string) {
    setExpandedScenes((current) =>
      current.includes(sceneId)
        ? current.filter((id) => id !== sceneId)
        : [...current, sceneId]
    );
  }

 async function saveScript() {
  if (!script || saveInProgress.current) return;

  if (autoSaveTimer.current) {
    clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = null;
  }

  saveInProgress.current = true;
  setSaving(true);
  setAutoSaveStatus('idle');
    setMessage(null);
    setError(null);

    try {
      const { data, error: saveError } = await supabase
        .from('scripts')
        .update({
          title: script.title,
          content: script.content,
        })
        .eq('id', script.id)
        .select('*')
        .single();

      if (saveError) throw saveError;

     
const savedData = data as unknown as Script;

setScript(savedData);
setSavedSnapshot(
  JSON.stringify({
    title: savedData.title,
    content: savedData.content,
  })
);
setMessage('대본이 저장되었습니다.');

    } catch (err) {
      setError(`저장 실패: ${getErrorMessage(err)}`);
       } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  }

async function createVersion() {
  if (!script || saveInProgress.current) return;

  if (autoSaveTimer.current) {
    clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = null;
  }

  saveInProgress.current = true;

    const changeNote = window.prompt(
      '이번 버전의 변경 내용을 입력해 주세요.',
      '대본 버전 저장'
    );

    if (changeNote === null) return;

    setCreatingVersion(true);
    setError(null);
    setMessage(null);

    try {
      const { data: savedScript, error: saveError } = await supabase
        .from('scripts')
        .update({
          title: script.title,
          content: script.content,
        })
        .eq('id', script.id)
        .select('*')
        .single();

      if (saveError) throw saveError;

      const latestVersion = versions.reduce(
        (max, version) => Math.max(max, version.version_number),
        0
      );

      const { error: versionError } = await supabase
        .from('script_versions')
        .insert({
          script_id: script.id,
          version_number: latestVersion + 1,
          title: script.title,
          content: script.content,
          change_note: changeNote.trim(),
        });

      if (versionError) throw versionError;

     
const savedData = savedScript as unknown as Script;

setScript(savedData);
setSavedSnapshot(
  JSON.stringify({
    title: savedData.title,
    content: savedData.content,
  })
);

await loadVersions(script.id);


      setMessage(`버전 ${latestVersion + 1}이 저장되었습니다.`);
      setShowVersions(true);
    } catch (err) {
      setError(`버전 생성 실패: ${getErrorMessage(err)}`);
       } finally {
      saveInProgress.current = false;
      setCreatingVersion(false);
    }
  }

  function restoreVersion(version: ScriptVersion) {
    if (!script) return;

  const confirmMessage = isDirty
  ? `저장하지 않은 변경사항이 있습니다.\n이전 버전을 불러오면 현재 미저장 내용은 사라집니다.\n계속할까요?`
  : `버전 ${version.version_number}의 내용을 현재 편집기에 불러올까요?`;

if (!window.confirm(confirmMessage)) {
  return;
}

    setScript({
      ...script,
      title: version.title,
      content: version.content,
    });

    setMessage(
      `버전 ${version.version_number}을 편집기에 불러왔습니다. 저장 버튼을 눌러야 현재 대본에 반영됩니다.`
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="animate-spin text-accent" size={28} />
      </div>
    );
  }

  if (error && !project) {
    return (
      <div className="space-y-4">
        <button
          
onClick={() => {
  if (
    isDirty &&
    !window.confirm(
      '저장하지 않은 변경사항이 있습니다.\n페이지를 나가면 변경사항이 사라집니다.\n계속할까요?'
    )
  ) {
    return;
  }

  navigate('/projects');
}}

          className="flex items-center gap-2 text-sm text-slate-400 hover:text-white"
        >
          <ArrowLeft size={16} />
          프로젝트 목록
        </button>
        <div className="card p-6 text-sm text-red-400">{error}</div>
      </div>
    );
  }

  if (!project || !script) return null;

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <button
            onClick={() => {
                console.log('프로젝트 목록 버튼 클릭:', isDirty);
  if (
    isDirty &&
    !window.confirm(
      '저장하지 않은 변경사항이 있습니다.\n페이지를 나가면 변경사항이 사라집니다.\n계속할까요?'
    )
  ) {
    return;
  }

  navigate('/projects');
}}
            className="flex items-center gap-2 text-xs text-slate-500 hover:text-slate-200 transition-colors"
          >
            <ArrowLeft size={14} />
            프로젝트 목록으로
          </button>

          <div>
            <p className="text-xs text-accent mb-1">SCRIPT WORKSPACE</p>
            <h1 className="text-2xl font-semibold text-slate-100">
              {project.title}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {project.content_format} · {project.platform}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowVersions((current) => !current)}
            className="btn-secondary flex items-center gap-2"
          >
            <History size={15} />
            버전 이력
          </button>

          <button
            onClick={() => void createVersion()}
            disabled={creatingVersion || saving}
            className="btn-secondary flex items-center gap-2 disabled:opacity-50"
          >
            {creatingVersion ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <FileText size={15} />
            )}
            버전 생성
          </button>
          {autoSaveStatus !== 'idle' && (
            <span
              className={`text-xs ${
                autoSaveStatus === 'saving'
                  ? 'text-blue-400'
                  : autoSaveStatus === 'saved'
                    ? 'text-emerald-400'
                    : 'text-red-400'
              }`}
            >
              {autoSaveStatus === 'saving'
                ? '자동 저장 중...'
                : autoSaveStatus === 'saved'
                  ? '자동 저장 완료'
                  : '자동 저장 실패'}
            </span>
          )}
          <button
            onClick={() => void saveScript()}
            disabled={saving || creatingVersion}
            className="btn-primary flex items-center gap-2 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <Save size={15} />
            )}
            저장
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">
          {error}
        </div>
      )}

      {message && (
        <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400">
          {message}
        </div>
      )}

      {showVersions && (
        <section className="card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-slate-100 flex items-center gap-2">
              <History size={17} />
              대본 버전 이력
            </h2>
            <button
              onClick={() => setShowVersions(false)}
              className="text-xs text-slate-500 hover:text-slate-200"
            >
              닫기
            </button>
          </div>

          {versions.length === 0 ? (
            <p className="text-sm text-slate-500">
              아직 저장된 버전이 없습니다.
            </p>
          ) : (
            <div className="space-y-2">
              {versions.map((version) => (
                <div
                  key={version.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-ink-900/50 p-3"
                >
                  <div>
                    <p className="text-sm font-medium text-slate-200">
                      Version {version.version_number} · {version.title}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {version.change_note} ·{' '}
                      {new Date(version.created_at).toLocaleString('ko-KR')}
                    </p>
                  </div>
                  <button
                    onClick={() => restoreVersion(version)}
                    className="text-xs text-accent hover:text-white"
                  >
                    편집기에 불러오기
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="card p-5 space-y-3">
        <label className="block text-xs font-medium text-slate-500">
          대본 제목
        </label>
        <input
          value={script.title}
          onChange={(e) =>
            setScript({ ...script, title: e.target.value })
          }
          placeholder="대본 제목을 입력하세요"
          className="input w-full text-lg font-medium"
        />
      </section>

      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">장면 구성</h2>
          <p className="mt-1 text-xs text-slate-500">
            장면별 상황 설명과 인물 대사를 구성하세요.
          </p>
        </div>

        <button
          onClick={addScene}
          className="btn-primary flex items-center gap-2"
        >
          <Plus size={15} />
          장면 추가
        </button>
      </div>

      {script.content.scenes.length === 0 ? (
        <div className="card flex flex-col items-center justify-center gap-3 py-16 text-center">
          <FileText size={32} className="text-slate-600" />
          <div>
            <p className="text-sm font-medium text-slate-300">
              아직 장면이 없습니다.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              첫 번째 장면을 추가해 대본 작성을 시작하세요.
            </p>
          </div>
          <button
            onClick={addScene}
            className="btn-primary mt-2 flex items-center gap-2"
          >
            <Plus size={15} />
            첫 장면 만들기
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {script.content.scenes.map((scene) => {
            const expanded = expandedScenes.includes(scene.id);

            return (
             <section
  key={scene.id}
  className={`card overflow-hidden transition-opacity ${
    draggingSceneId === scene.id ? 'opacity-40' : ''
  }`}
  onDragOver={(e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  }}
  onDrop={(e) => {
    e.preventDefault();
    const draggedId = e.dataTransfer.getData('text/plain');
    if (draggedId) {
      reorderScenes(draggedId, scene.id);
    }
    setDraggingSceneId(null);
  }}
  onDragEnd={() => setDraggingSceneId(null)}
>
                
<div className="flex items-center justify-between gap-3 border-b border-line bg-ink-850/60 px-4 py-3">
  <span
    draggable
    onDragStart={(e) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', scene.id);
      setDraggingSceneId(scene.id);
    }}
    onDragEnd={() => setDraggingSceneId(null)}
    className="flex shrink-0 cursor-grab items-center text-slate-600 active:cursor-grabbing"
    title="드래그하여 장면 순서 변경"
  >
    <GripVertical size={18} />
  </span>

  <button
    onClick={() => toggleScene(scene.id)}
    className="flex min-w-0 flex-1 items-center gap-3 text-left"
  >
                    

                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-xs font-semibold text-accent">
                      {scene.scene_number}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-200">
                        Scene {scene.scene_number}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-slate-500">
                        {scene.location || '장소 미지정'} ·{' '}
                        {scene.time || '시간 미지정'}
                      </span>
                    </span>
                    {expanded ? (
                      <ChevronUp size={16} className="ml-auto text-slate-500" />
                    ) : (
                      <ChevronDown size={16} className="ml-auto text-slate-500" />
                    )}
                  </button>

<button
  onClick={() => duplicateScene(scene.id)}
  className="rounded-lg p-2 text-slate-600 hover:bg-accent/10 hover:text-accent"
  title="장면 복제"
>
  <Copy size={15} />
</button>

                  <button
                    onClick={() => deleteScene(scene.id)}
                    className="rounded-lg p-2 text-slate-600 hover:bg-red-500/10 hover:text-red-400"
                    title="장면 삭제"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                {expanded && (
                  <div className="space-y-5 p-4">
                    <div className="grid gap-3 md:grid-cols-2">
                      <div>
                        <label className="mb-2 flex items-center gap-2 text-xs text-slate-500">
                          <MapPin size={13} />
                          장소
                        </label>
                        <input
                          value={scene.location}
                          onChange={(e) =>
                            updateScene(scene.id, {
                              location: e.target.value,
                            })
                          }
                          placeholder="예: 카페 내부"
                          className="input w-full"
                        />
                      </div>

                      <div>
                        <label className="mb-2 flex items-center gap-2 text-xs text-slate-500">
                          <Clock size={13} />
                          시간
                        </label>
                        <input
                          value={scene.time}
                          onChange={(e) =>
                            updateScene(scene.id, {
                              time: e.target.value,
                            })
                          }
                          placeholder="예: 낮, 밤, 새벽"
                          className="input w-full"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-2 flex items-center gap-2 text-xs text-slate-500">
                        <Users size={13} />
                        등장인물
                      </label>
                      <input
                        value={scene.characters.join(', ')}
                        onChange={(e) =>
                          updateScene(scene.id, {
                            characters: e.target.value
                              .split(',')
                              .map((name) => name.trim())
                              .filter(Boolean),
                          })
                        }
                        placeholder="이름을 쉼표로 구분해 입력하세요"
                        className="input w-full"
                      />
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="flex items-center gap-2 text-sm font-medium text-slate-300">
                          <AlignLeft size={15} />
                          장면 내용
                        </h3>
                        <span className="text-xs text-slate-600">
                          {scene.blocks.length}개 블록
                        </span>
                      </div>

                      {scene.blocks.map((block, index) => (
                        <div
                          key={block.id}
                          className="rounded-lg border border-line bg-ink-900/50 p-3"
                        >
                          <div className="mb-3 flex items-center justify-between">
                            <span className="flex items-center gap-2 text-xs font-medium text-slate-400">
                              {block.type === 'action' ? (
                                <>
                                  <AlignLeft size={13} />
                                  액션 / 지문
                                </>
                              ) : (
                                <>
                                  <MessageSquare size={13} />
                                  대사
                                </>
                              )}
                              <span className="text-slate-600">
                                #{index + 1}
                              </span>
                            </span>

                            <button
                              onClick={() =>
                                deleteBlock(scene.id, block.id)
                              }
                              className="text-slate-600 hover:text-red-400"
                              title="블록 삭제"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>

                          {block.type === 'action' ? (
                            <textarea
                              value={block.text}
                              onChange={(e) =>
                                updateBlock(scene.id, block.id, {
                                  text: e.target.value,
                                })
                              }
                              rows={3}
                              placeholder="화면에서 벌어지는 상황과 인물의 행동을 작성하세요."
                              className="input w-full resize-y leading-relaxed"
                            />
                          ) : (
                            <div className="space-y-2">
                             
<select
  value={block.character}
  onChange={(e) =>
    updateBlock(scene.id, block.id, {
      character: e.target.value,
    })
  }
  className="input w-full"
>
  <option value="">캐릭터 선택</option>

  {block.character &&
    !characters.some((character) => character.name === block.character) && (
      <option value={block.character}>
        {block.character} (기존 입력)
      </option>
    )}

  {characters.map((character) => (
    <option key={character.id} value={character.name}>
      {character.name}
    </option>
  ))}
</select>

                              <textarea
                                value={block.text}
                                onChange={(e) =>
                                  updateBlock(scene.id, block.id, {
                                    text: e.target.value,
                                  })
                                }
                                rows={2}
                                placeholder="대사를 입력하세요."
                                className="input w-full resize-y leading-relaxed"
                              />
                              <input
                                value={block.direction ?? ''}
                                onChange={(e) =>
                                  updateBlock(scene.id, block.id, {
                                    direction: e.target.value,
                                  })
                                }
                                placeholder="표정, 감정, 말투 등 연기 지시 (선택)"
                                className="input w-full text-xs"
                              />
                            </div>
                          )}
                        </div>
                      ))}

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          onClick={() => addBlock(scene.id, 'action')}
                          className="btn-secondary flex items-center gap-2 text-xs"
                        >
                          <Plus size={13} />
                          액션 / 지문 추가
                        </button>
                        <button
                          onClick={() => addBlock(scene.id, 'dialogue')}
                          className="btn-secondary flex items-center gap-2 text-xs"
                        >
                          <Plus size={13} />
                          대사 추가
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <p className="text-xs text-slate-500">
          총 {script.content.scenes.length}개 장면 ·{' '}
          {script.content.scenes.reduce(
            (total, scene) => total + scene.blocks.length,
            0
          )}개 블록
        </p>

        <button
          onClick={() => void saveScript()}
          disabled={saving || creatingVersion}
          className="btn-primary flex items-center gap-2 disabled:opacity-50"
        >
          {saving ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Save size={15} />
          )}
          대본 저장
        </button>
      </div>
    </div>
  );
}
