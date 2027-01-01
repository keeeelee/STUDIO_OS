
import ProjectAudio from '@/components/ProjectAudio';
import ScriptCaptions from '@/components/ScriptCaptions';
import ProjectExport from '@/components/ProjectExport';
import ShotList, { ShotProgress, useShotMedia } from '@/components/ShotList';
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
  ProductionSheet,
  ProductionItem,
  ProductionSchedule,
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
  // The selected clips are read after the script state is initialized.

  const [project, setProject] = useState<Project | null>(null);
  const [script, setScript] = useState<Script | null>(null);
  const [exportJump,setExportJump] = useState<{sceneId:string;shotId:string}|null>(null);
  const shotMedia = useShotMedia(projectId,script?.content.scenes);
  const [versions, setVersions] = useState<ScriptVersion[]>([]);
  const [savedSnapshot, setSavedSnapshot] = useState('');
const [characters, setCharacters] = useState<Character[]>([]);
const [activeTab, setActiveTab] = useState<'script' | 'production'>('script');
const [productionSheet, setProductionSheet] =
  useState<ProductionSheet | null>(null);

const [productionItems, setProductionItems] =
  useState<ProductionItem[]>([]);

const [productionLoading, setProductionLoading] = useState(false);
const [productionSaving, setProductionSaving] = useState(false);
const [newLocationName, setNewLocationName] = useState('');
const [newLocationAddress, setNewLocationAddress] = useState('');
const [newProductionItemName, setNewProductionItemName] = useState('');
const [newProductionItemType, setNewProductionItemType] = useState<
  'image' | 'video' | 'audio' | 'music' | 'other' | 'prop' | 'equipment'
>('image');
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

const loadProductionData = useCallback(async (currentProjectId: string) => {
  setProductionLoading(true);

  try {
    const { data: sheetData, error: sheetError } = await supabase
      .from('production_sheets')
      .select('*')
      .eq('project_id', currentProjectId)
      .maybeSingle();

    if (sheetError) throw sheetError;

    let loadedSheet: ProductionSheet;

        if (sheetData) {
      loadedSheet = sheetData as ProductionSheet;
    } else {
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser();

      if (userError) throw userError;
      if (!user) throw new Error('로그인이 필요합니다.');

      const { data: newSheet, error: insertError } = await supabase
        .from('production_sheets')
        .insert({
          user_id: user.id,
          project_id: currentProjectId,
          locations: [],
          schedule: [],
        })
        .select('*')
        .single();

      if (insertError) throw insertError;

      loadedSheet = newSheet as ProductionSheet;
    }

    const { data: itemData, error: itemError } = await supabase
      .from('production_items')
      .select('*')
      .eq('sheet_id', loadedSheet.id)
      .order('created_at', { ascending: true });

    if (itemError) throw itemError;

    setProductionItems((itemData ?? []) as ProductionItem[]);
        setProductionSheet(loadedSheet);
  } catch (err) {
    console.error('제작 준비 데이터 로딩 실패:', err);
    throw err;
  } finally {
    setProductionLoading(false);
  }
}, []);
function addProductionLocation() {
  if (!productionSheet || !newLocationName.trim()) return;

  const newLocation = {
    id: createId(),
    name: newLocationName.trim(),
    scene_ids: [],
    address: newLocationAddress.trim(),
    memo: '',
  };

  setProductionSheet((current) =>
    current
      ? {
          ...current,
          locations: [...current.locations, newLocation],
        }
      : current
  );

  setNewLocationName('');
  setNewLocationAddress('');
}
function addProductionSchedule() {
  if (!productionSheet) return;

  const newSchedule = {
    id: createId(),
    date: '',
    start_time: '',
    end_time: '',
    location_id: '',
    scene_ids: [],
    memo: '',
  };

  setProductionSheet((current) =>
    current
      ? {
          ...current,
          schedule: [...current.schedule, newSchedule],
        }
      : current
  );
}

function updateProductionSchedule(
  scheduleId: string,
  changes: Partial<ProductionSchedule>
) {
  setProductionSheet((current) =>
    current
      ? {
          ...current,
          schedule: current.schedule.map((item) =>
            item.id === scheduleId
              ? { ...item, ...changes }
              : item
          ),
        }
      : current
  );
}

function deleteProductionSchedule(scheduleId: string) {
  const confirmed = window.confirm('이 제작 일정을을 삭제할까요?');
  if (!confirmed) return;

  setProductionSheet((current) =>
    current
      ? {
          ...current,
          schedule: current.schedule.filter(
            (item) => item.id !== scheduleId
          ),
        }
      : current
  );
}
function updateProductionLocation(
  locationId: string,
  changes: Partial<{
    name: string;
    address: string;
    memo: string;
    scene_ids: string[];
  }>
) {
  setProductionSheet((current) =>
    current
      ? {
          ...current,
          locations: current.locations.map((location) =>
            location.id === locationId
              ? { ...location, ...changes }
              : location
          ),
        }
      : current
  );
}

function deleteProductionLocation(locationId: string) {
  const confirmed = window.confirm('이 배경·공간를 삭제할까요?');
  if (!confirmed) return;

  setProductionSheet((current) =>
    current
      ? {
          ...current,
          locations: current.locations.filter(
            (location) => location.id !== locationId
          ),
          schedule: current.schedule.map((item) =>
            item.location_id === locationId
              ? { ...item, location_id: '' }
              : item
          ),
        }
      : current
  );
}

async function saveProductionSheet() {
  if (!productionSheet || productionSaving) return;

  setProductionSaving(true);
  setError(null);
  setMessage(null);

  try {
    const { error: saveError } = await supabase
      .from('production_sheets')
      .update({
        locations: productionSheet.locations,
        schedule: productionSheet.schedule,
      })
      .eq('id', productionSheet.id);

    if (saveError) throw saveError;

    setMessage('제작 준비 정보가 저장되었습니다.');
  } catch (err) {
    setError(`제작 준비 정보 저장 실패: ${getErrorMessage(err)}`);
  } finally {
    setProductionSaving(false);
  }
}

async function addProductionItem(
  itemType: 'image' | 'video' | 'audio' | 'music' | 'other' | 'prop' | 'equipment',
  name: string
) {
  if (!productionSheet || !name.trim()) return;

  setProductionSaving(true);
  setError(null);

  try {
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError) throw userError;
    if (!user) throw new Error('로그인이 필요합니다.');

    const { data, error: insertError } = await supabase
      .from('production_items')
      .insert({
        user_id: user.id,
        sheet_id: productionSheet.id,
        item_type: itemType,
        name: name.trim(),
        quantity: 1,
        memo: '',
        is_completed: false,
      })
      .select('*')
      .single();

    if (insertError) throw insertError;

    setProductionItems((current) => [
      ...current,
      data as ProductionItem,
    ]);

    setMessage('에셋이 추가되었습니다.');
  } catch (err) {
    setError(`항목 추가 실패: ${getErrorMessage(err)}`);
  } finally {
    setProductionSaving(false);
  }
}

async function updateProductionItem(
  itemId: string,
  changes: Partial<
    Pick<
      ProductionItem,
      'name' | 'quantity' | 'memo' | 'is_completed' | 'item_type'
    >
  >
) {
  setError(null);

  try {
    const { error: updateError } = await supabase
      .from('production_items')
      .update(changes)
      .eq('id', itemId);

    if (updateError) throw updateError;

    setProductionItems((current) =>
      current.map((item) =>
        item.id === itemId ? { ...item, ...changes } : item
      )
    );
  } catch (err) {
    setError(`항목 수정 실패: ${getErrorMessage(err)}`);
  }
}

async function deleteProductionItem(itemId: string) {
  const confirmed = window.confirm(
    '이 에셋을 삭제할까요?'
  );

  if (!confirmed) return;

  setError(null);

  try {
    const { error: deleteError } = await supabase
      .from('production_items')
      .delete()
      .eq('id', itemId);

    if (deleteError) throw deleteError;

    setProductionItems((current) =>
      current.filter((item) => item.id !== itemId)
    );

    setMessage('에셋이 삭제되었습니다.');
  } catch (err) {
    setError(`항목 삭제 실패: ${getErrorMessage(err)}`);
  }
}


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
await loadProductionData(loadedProject.id);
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
        const {
          data: { user },
          error: userError,
        } = await supabase.auth.getUser();

        if (userError) throw userError;
        if (!user) throw new Error('로그인이 필요합니다.');

        const { data: newScript, error: insertError } = await supabase
          .from('scripts')
          .insert({
            user_id: user.id,
            project_id: projectId,
            title: loadedProject.title,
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
}, [projectId, loadVersions, loadProductionData]);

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

    const count = script.content.scenes.find(s => s.id === sceneId)?.shots?.length;
    if (count && !window.confirm(`이 장면과 쇼트 ${count}개를 삭제할까요? 미디어 파일은 유지됩니다.`)) return;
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
      shots: sourceScene.shots?.map(shot => ({
        ...shot, id: createId(), imageId: undefined, videoId: undefined, videoPair: undefined,
      })),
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

  const changeNote = window.prompt(
    '이번 버전의 변경 내용을 입력해 주세요.',
    '대본 버전 저장'
  );

  if (changeNote === null) return;

  if (autoSaveTimer.current) {
    clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = null;
  }

  saveInProgress.current = true;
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

const currentScenes = new Map(script.content.scenes.map(s => [s.id, s]));
const restoredScenes = version.content.scenes.map(scene => {
  const current = currentScenes.get(scene.id);
  return current ? { ...scene, shots: current.shots } : scene;
});
const removedShots = script.content.scenes.reduce((n, scene) =>
  n + (restoredScenes.some(s => s.id === scene.id) ? 0 : scene.shots?.length ?? 0), 0);
const warning = removedShots ? `복원 대상에 없는 장면의 쇼트 ${removedShots}개가 사라집니다. 미디어 파일은 유지됩니다.\n` : '';
if (!window.confirm(warning + '같은 장면의 현재 쇼트는 유지됩니다. 복원 후 자동 저장됩니다.\n' + confirmMessage)) {
  return;
}

    setScript({
      ...script,
      title: version.title,
      content: { ...version.content, scenes: restoredScenes },
    });

    setMessage(
      `버전 ${version.version_number}을 편집기에 불러왔습니다. 변경 사항은 자동 저장됩니다.`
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
                   {activeTab === 'script' && (
            <>
              {/* 기존 버전 생성 및 자동 저장 상태 영역은 그대로 유지 */}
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
            </>
          )}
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
<div className="flex gap-2 border-b border-line pb-3">
  <button
    onClick={() => setActiveTab('script')}
    className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
      activeTab === 'script'
        ? 'bg-accent text-white'
        : 'text-slate-400 hover:bg-ink-800 hover:text-white'
    }`}
  >
    <FileText size={15} className="mr-2 inline" />
    대본 편집
  </button>

  <button
    onClick={() => setActiveTab('production')}
    className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
      activeTab === 'production'
        ? 'bg-accent text-white'
        : 'text-slate-400 hover:bg-ink-800 hover:text-white'
    }`}
  >
    <MapPin size={15} className="mr-2 inline" />
    제작 준비
  </button>
</div>

{activeTab === 'script' && (
  <>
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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">장면 구성</h2>
          <p className="mt-1 text-xs text-slate-500">
            장면별 상황 설명과 인물 대사를 구성하세요.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ScriptCaptions key={'captions-' + script.id} content={script.content}
            ratio={project.aspect_ratio ?? '1:1'} apply={updateContent}/>
          <ProjectAudio key={'audio-' + script.id} script={script} apply={updateContent}/>
          <ProjectExport script={script} captions={script.content.captions} key={script.id} title={project.title} ratio={project.aspect_ratio??'1:1'}
            scenes={script.content.scenes} media={shotMedia}
            locate={(sceneId,shotId)=>{
              setExpandedScenes(ids=>ids.includes(sceneId)?ids:[...ids,sceneId]);
              setExportJump({sceneId,shotId});
            }}/>
          <button type="button" onClick={addScene} className="btn-primary">
            <Plus size={15} />장면 추가
          </button>
        </div>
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
                        Scene {scene.scene_number}<ShotProgress scene={scene} ratio={project.aspect_ratio??'1:1'} media={shotMedia}/>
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
                    <ShotList captions={script.content.captions} jump={exportJump?.sceneId===scene.id ? {shotId:exportJump.shotId,done:()=>setExportJump(null)} : undefined} ratio={project.aspect_ratio??'1:1'} scene={scene} scriptId={script?.id} media={shotMedia}
                      change={shots => updateScene(scene.id, { shots })} />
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
        </>
)}

{activeTab === 'production' && (
  <section className="space-y-5">
    <div className="card space-y-4 p-6">
      <div className="flex items-center justify-between">
        <div>
         <h2 className="text-lg font-semibold text-slate-100">
  장면별 배경·공간 설정
</h2>
<p className="mt-1 text-sm text-slate-500">
  각 장면에 필요한 배경과 공간의 시각적 콘셉트를 관리합니다.
</p>
        </div>
        <span className="text-xs text-slate-400">
          {productionSheet?.locations.length ?? 0}개 장소
        </span>
      </div>

      {productionLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="animate-spin text-accent" size={24} />
        </div>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
           <input
  value={newLocationName}
  onChange={(e) => setNewLocationName(e.target.value)}
  placeholder="배경·공간 이름"
  className="input w-full"
/>
            <input
              value={newLocationAddress}
              onChange={(e) => setNewLocationAddress(e.target.value)}
              placeholder="참고 링크 또는 공간 정보 (선택)"
              className="input w-full"
            />
          </div>

          <button
            onClick={addProductionLocation}
            disabled={!newLocationName.trim()}
            className="btn-primary flex items-center gap-2 disabled:opacity-50"
          >
            <Plus size={15} />
            장소 추가
          </button>

          {productionSheet?.locations.length === 0 ? (
            <div className="rounded-lg border border-dashed border-line py-10 text-center">
              <MapPin className="mx-auto mb-2 text-slate-500" size={25} />
              <p className="text-sm text-slate-400">
                등록된 배경·공간이 없습니다.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {productionSheet?.locations.map((location) => (
                <div
                  key={location.id}
                  className="rounded-lg border border-line bg-ink-900/50 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-3">
                      <input
                        value={location.name}
                        onChange={(e) =>
                          updateProductionLocation(location.id, {
                            name: e.target.value,
                          })
                        }
                        placeholder="장소명"
                        className="input w-full font-medium"
                      />
                      <input
                        value={location.address}
                        onChange={(e) =>
                          updateProductionLocation(location.id, {
                            address: e.target.value,
                          })
                        }
                        placeholder="참고 링크 또는 공간 정보"
                        className="input w-full text-sm"
                      />
                      <textarea
                        value={location.memo}
                        onChange={(e) =>
                          updateProductionLocation(location.id, {
                            memo: e.target.value,
                          })
                        }
                        placeholder="배경 분위기, 조명, 색감, 구도 등 시각적 설명"
                        rows={2}
                        className="input w-full resize-y text-sm"
                      />
                    </div>

                    <button
                      onClick={() => deleteProductionLocation(location.id)}
                      className="rounded-lg p-2 text-slate-500 hover:bg-red-500/10 hover:text-red-400"
                      title="장소 삭제"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end border-t border-line pt-4">
            <button
              onClick={() => void saveProductionSheet()}
              disabled={productionSaving}
              className="btn-primary flex items-center gap-2 disabled:opacity-50"
            >
              {productionSaving ? (
                <Loader2 size={15} className="animate-spin" />
              ) : (
                <Save size={15} />
              )}
              제작 준비 정보 저장
            </button>
          </div>
        </>
      )}
    </div>

<section className="card space-y-4 p-6">
  <div className="flex items-center justify-between">
    <div>
      <h2 className="text-lg font-semibold text-slate-100">
  제작 일정 관리
</h2>
      <p className="mt-1 text-sm text-slate-500">
        날짜와 시간에 맞춰 제작 일정과 관련 장면을 관리합니다.
      </p>
    </div>
    <span className="text-xs text-slate-400">
      {productionSheet?.schedule.length ?? 0}개 일정
    </span>
  </div>

  <button
    onClick={addProductionSchedule}
    className="btn-primary flex items-center gap-2"
  >
    <Plus size={15} />
    일정 추가
  </button>

  {!productionSheet?.schedule.length ? (
    <div className="rounded-lg border border-dashed border-line py-10 text-center">
      <p className="text-sm text-slate-400">
        등록된 제작 일정이 없습니다.
      </p>
    </div>
  ) : (
    <div className="space-y-4">
      {productionSheet.schedule.map((item) => (
        <div
          key={item.id}
          className="rounded-lg border border-line bg-ink-900/50 p-4 space-y-3"
        >
          <div className="flex justify-end">
            <button
              onClick={() => deleteProductionSchedule(item.id)}
              className="rounded-lg p-2 text-slate-500 hover:bg-red-500/10 hover:text-red-400"
              title="일정 삭제"
            >
              <Trash2 size={16} />
            </button>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <input
              type="date"
              value={item.date}
              onChange={(e) =>
                updateProductionSchedule(item.id, { date: e.target.value })
              }
              className="input w-full"
            />
            <input
              type="time"
              value={item.start_time}
              onChange={(e) =>
                updateProductionSchedule(item.id, { start_time: e.target.value })
              }
              className="input w-full"
            />
            <input
              type="time"
              value={item.end_time}
              onChange={(e) =>
                updateProductionSchedule(item.id, { end_time: e.target.value })
              }
              className="input w-full"
            />
          </div>

          <select
            value={item.location_id}
            onChange={(e) =>
              updateProductionSchedule(item.id, { location_id: e.target.value })
            }
            className="input w-full"
          >
            <option value="">배경·공간 선택</option>
            {productionSheet.locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>

          <textarea
            value={item.memo}
            onChange={(e) =>
              updateProductionSchedule(item.id, { memo: e.target.value })
            }
            placeholder="제작 일정 메모"
            rows={2}
            className="input w-full resize-y"
          />
        </div>
      ))}
    </div>
  )}

  <div className="flex justify-end border-t border-line pt-4">
    <button
      onClick={() => void saveProductionSheet()}
      disabled={productionSaving}
      className="btn-primary flex items-center gap-2 disabled:opacity-50"
    >
      {productionSaving ? (
        <Loader2 size={15} className="animate-spin" />
      ) : (
        <Save size={15} />
      )}
      제작 준비 정보 저장
    </button>
  </div>

<section className="card space-y-4 p-6">
  <div className="flex items-center justify-between">
    <div>
      <h2 className="text-lg font-semibold text-slate-100">
        제작 에셋 및 리소스 관리
      </h2>
      <p className="mt-1 text-sm text-slate-500">
        이미지, 영상, 음성, 음악 등 콘텐츠 제작에 필요한 에셋과 리소스를 관리합니다.
      </p>
    </div>
    <span className="text-xs text-slate-400">
      {productionItems.filter((item) => item.is_completed).length} / {productionItems.length} 완료
    </span>
  </div>

  <div className="grid gap-3 md:grid-cols-[1fr_160px_auto]">
    <input
      value={newProductionItemName}
      onChange={(e) => setNewProductionItemName(e.target.value)}
      placeholder="에셋 이름 또는 파일명 입력"
      className="input w-full"
    />

    <select
  value={newProductionItemType}
  onChange={(e) =>
    setNewProductionItemType(
      e.target.value as
        | 'image'
        | 'video'
        | 'audio'
        | 'music'
        | 'other'
        | 'prop'
        | 'equipment'
    )
  }
  className="input w-full"
>
  <option value="image">이미지</option>
  <option value="video">영상</option>
  <option value="audio">음성</option>
  <option value="music">음악</option>
  <option value="other">기타</option>
  <option value="prop">기존 소품</option>
  <option value="equipment">기존 장비</option>
</select>

    <button
      onClick={async () => {
        await addProductionItem(newProductionItemType, newProductionItemName);
        setNewProductionItemName('');
      }}
      disabled={productionSaving || !newProductionItemName.trim()}
      className="btn-primary flex items-center justify-center gap-2 disabled:opacity-50"
    >
      <Plus size={15} />
      추가
    </button>
  </div>

  {productionItems.length === 0 ? (
    <div className="rounded-lg border border-dashed border-line py-10 text-center">
      <p className="text-sm text-slate-400">
        등록된 에셋이 없습니다.
      </p>
    </div>
  ) : (
    <div className="space-y-3">
      {productionItems.map((item) => (
        <div
          key={item.id}
          className="flex flex-wrap items-center gap-3 rounded-lg border border-line p-3"
        >
          <input
            type="checkbox"
            checked={item.is_completed}
            onChange={(e) =>
              void updateProductionItem(item.id, {
                is_completed: e.target.checked,
              })
            }
            className="h-4 w-4 accent-accent"
          />

          <div className="min-w-0 flex-1 space-y-2">
           
<input
  value={item.name}
  onChange={(e) => {
    const value = e.target.value;
    setProductionItems((current) =>
      current.map((currentItem) =>
        currentItem.id === item.id
          ? { ...currentItem, name: value }
          : currentItem
      )
    );
  }}
  onBlur={() => {
    void updateProductionItem(item.id, { name: item.name });
  }}
  className={`input w-full ${item.is_completed ? 'line-through opacity-50' : ''}`}
/>

            <div className="flex flex-wrap items-center gap-2">
             <select
  value={item.item_type}
  onChange={(e) =>
    void updateProductionItem(item.id, {
      item_type: e.target.value as
        | 'image'
        | 'video'
        | 'audio'
        | 'music'
        | 'other'
        | 'prop'
        | 'equipment',
    })
  }
  className="input text-xs"
>
  {item.item_type === 'prop' && (
    <option value="prop">기존 소품</option>
  )}
  {item.item_type === 'equipment' && (
    <option value="equipment">기존 장비</option>
  )}
  <option value="image">이미지</option>
  <option value="video">영상</option>
  <option value="audio">음성</option>
  <option value="music">음악</option>
  <option value="other">기타</option>
</select>

              <label className="flex items-center gap-2 text-xs text-slate-400">
                수량
                <input
                  type="number"
                  min="1"
                  value={item.quantity}
                  onChange={(e) =>
                    void updateProductionItem(item.id, {
                      quantity: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="input w-20"
                />
              </label>
            </div>
            
<input
  value={item.memo}
  onChange={(e) => {
    const value = e.target.value;
    setProductionItems((current) =>
      current.map((currentItem) =>
        currentItem.id === item.id
          ? { ...currentItem, memo: value }
          : currentItem
      )
    );
  }}
  onBlur={() => {
    void updateProductionItem(item.id, { memo: item.memo });
  }}
  placeholder="메모"
  className="input w-full text-xs"
/>

          </div>

          <button
            onClick={() => void deleteProductionItem(item.id)}
            className="rounded-lg p-2 text-slate-500 hover:bg-red-500/10 hover:text-red-400"
            title="항목 삭제"
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
    </div>
  )}
</section>

</section>
  </section>
)}

    </div>
  );
}
