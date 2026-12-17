
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';

import {
  Archive,
  Download,
  File,
  FileAudio,
  Image,
  Loader2,
  Music,
  Search,
  Star,
  Upload,
  Video,
  X,
} from 'lucide-react';

import { supabase } from '@/lib/supabase';
import {
  createMediaSignedUrl,
  uploadMedia,
} from '@/lib/media';

import type {
  MediaAsset,
  MediaType,
  Project,
} from '@/lib/types';

type FilterType = 'all' | MediaType;

type UploadFileProgress = {
  name: string;
  size: number;
  uploadedBytes: number;
  status: 'waiting' | 'uploading' | 'completed' | 'failed';
  error?: string;
};

export default function MediaLibraryPage() {
      const navigate = useNavigate();
  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);

  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
const [uploadProgress, setUploadProgress] = useState<UploadFileProgress[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [filter, setFilter] = useState<FilterType>('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<
  'all' | 'generated' | 'uploaded' | 'imported'
>('all');

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewAsset, setPreviewAsset] = useState<MediaAsset | null>(null);

  const [userId, setUserId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      if (!user) {
        throw new Error('로그인이 필요합니다.');
      }

      setUserId(user.id);

      const [assetResult, projectResult] = await Promise.all([
        supabase
          .from('media_assets')
          .select('*')
          .eq('user_id', user.id)
          .eq('asset_status', 'active')
          .order('created_at', { ascending: false }),

        supabase
          .from('projects')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
      ]);

      if (assetResult.error) throw assetResult.error;
      if (projectResult.error) throw projectResult.error;

      setAssets((assetResult.data ?? []) as MediaAsset[]);
      setProjects((projectResult.data ?? []) as Project[]);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : '미디어 목록을 불러오지 못했습니다.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredAssets = useMemo(() => {
    return assets.filter((asset) => {
      if (filter !== 'all' && asset.media_type !== filter) {
        return false;
      }
      if (
        sourceFilter !== 'all' &&
        asset.source_type !== sourceFilter
      ) {
        return false;
      }
      if (projectFilter === 'none' && asset.project_id !== null) {
        return false;
      }

      if (
        projectFilter !== 'all' &&
        projectFilter !== 'none' &&
        asset.project_id !== projectFilter
      ) {
        return false;
      }

      if (
        search.trim() &&
        !asset.name.toLowerCase().includes(search.trim().toLowerCase())
      ) {
        return false;
      }

      return true;
    });
    }, [assets, filter, sourceFilter, projectFilter, search]);

    const totalUploadBytes = uploadProgress.reduce(
    (total, item) => total + item.size,
    0,
  );

  const uploadedBytes = uploadProgress.reduce(
    (total, item) => total + item.uploadedBytes,
    0,
  );

  const overallProgress =
    totalUploadBytes > 0
      ? Math.min(100, Math.round((uploadedBytes / totalUploadBytes) * 100))
      : 0;

  const completedUploadCount = uploadProgress.filter(
    (item) => item.status === 'completed',
  ).length;
  
  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);

    if (files.length === 0) return;

    if (!userId) {
      setError('로그인 정보를 확인할 수 없습니다.');
      return;
    }

    setUploading(true);
    setError('');
    setSuccess('');

    setUploadProgress(
      files.map((file) => ({
        name: file.name,
        size: file.size,
        uploadedBytes: 0,
        status: 'waiting',
      })),
    );

    let successCount = 0;
    const failedFiles: string[] = [];

    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];

        setUploadProgress((current) =>
          current.map((item, itemIndex) =>
            itemIndex === index
              ? { ...item, status: 'uploading' }
              : item,
          ),
        );

        try {
          await uploadMedia({
            userId,
            file,
            projectId:
              projectFilter === 'all' || projectFilter === 'none'
                ? null
                : projectFilter,
            onProgress: (uploadedBytes) => {
              setUploadProgress((current) =>
                current.map((item, itemIndex) =>
                  itemIndex === index
                    ? { ...item, uploadedBytes }
                    : item,
                ),
              );
            },
          });

          successCount += 1;

          setUploadProgress((current) =>
            current.map((item, itemIndex) =>
              itemIndex === index
                ? {
                    ...item,
                    uploadedBytes: file.size,
                    status: 'completed',
                  }
                : item,
            ),
          );
        } catch (uploadError) {
          const message =
            uploadError instanceof Error
              ? uploadError.message
              : '알 수 없는 오류';

          failedFiles.push(`${file.name}: ${message}`);

          setUploadProgress((current) =>
            current.map((item, itemIndex) =>
              itemIndex === index
                ? { ...item, status: 'failed', error: message }
                : item,
            ),
          );
        }
      }

      await loadData();

      if (successCount > 0) {
        setSuccess(`${successCount}개 파일을 업로드했습니다.`);
      }

      if (failedFiles.length > 0) {
        setError(failedFiles.join('\n'));
      }
    } finally {
      setUploading(false);

      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }


  async function openPreview(asset: MediaAsset) {
    setError('');

    try {
      const url = await createMediaSignedUrl(asset.storage_path);

      setPreviewAsset(asset);
      setPreviewUrl(url);
    } catch (previewError) {
      setError(
        previewError instanceof Error
          ? previewError.message
          : '미리보기를 열지 못했습니다.',
      );
    }
  }

  async function downloadAsset(asset: MediaAsset) {
    setError('');

    try {
      const { data, error: downloadError } = await supabase.storage
        .from(asset.bucket_id)
        .download(asset.storage_path);

      if (downloadError) {
        throw downloadError;
      }

      const objectUrl = URL.createObjectURL(data);

      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = asset.name || 'download';

      document.body.appendChild(link);
      link.click();
      link.remove();

      window.setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
      }, 1000);
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : '파일 다운로드에 실패했습니다.',
      );
    }
  }

  async function toggleFavorite(asset: MediaAsset) {
    setError('');

    const nextValue = !asset.is_favorite;

    const { error: updateError } = await supabase
      .from('media_assets')
      .update({ is_favorite: nextValue })
      .eq('id', asset.id)
      .eq('user_id', userId);

    if (updateError) {
      setError(`즐겨찾기 변경 실패: ${updateError.message}`);
      return;
    }

    setAssets((current) =>
      current.map((item) =>
        item.id === asset.id
          ? { ...item, is_favorite: nextValue }
          : item,
      ),
    );
  }

  async function archiveAsset(asset: MediaAsset) {
    const confirmed = window.confirm(
      `"${asset.name}" 파일을 보관 처리할까요?\n보관된 파일은 기본 미디어 목록에서 숨겨집니다.`,
    );

    if (!confirmed) return;

    setError('');

    const { error: updateError } = await supabase
      .from('media_assets')
      .update({ asset_status: 'archived' })
      .eq('id', asset.id)
      .eq('user_id', userId);

    if (updateError) {
      setError(`보관 처리 실패: ${updateError.message}`);
      return;
    }

    setAssets((current) =>
      current.filter((item) => item.id !== asset.id),
    );
  }

  function closePreview() {
    setPreviewUrl(null);
    setPreviewAsset(null);
  }

  function getIcon(type: MediaType) {
    switch (type) {
      case 'image':
        return Image;
      case 'video':
        return Video;
      case 'audio':
        return FileAudio;
      case 'music':
        return Music;
      default:
        return File;
    }
  }

  const filters: { value: FilterType; label: string }[] = [
    { value: 'all', label: '전체' },
    { value: 'image', label: '이미지' },
    { value: 'video', label: '영상' },
    { value: 'audio', label: '음성' },
    { value: 'music', label: '음악' },
    { value: 'other', label: '기타' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">
            미디어 라이브러리
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            프로젝트에서 사용하는 이미지, 영상, 음성 및 음악 파일을 관리합니다.
          </p>
        </div>

        <div>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*,audio/*"
            className="hidden"
            onChange={handleUpload}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 size={17} className="animate-spin" />
            ) : (
              <Upload size={17} />
            )}
            {uploading ? '업로드 중...' : '파일 업로드'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300 whitespace-pre-wrap">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-lg border border-green-500/30 bg-green-500/10 p-3 text-sm text-green-300">
          {success}
        </div>
      )}

      {uploadProgress.length > 0 && (
        <div className="rounded-xl border border-line bg-ink-900 p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white">
                파일 업로드 진행률
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                {completedUploadCount} / {uploadProgress.length}개 파일 완료
              </p>
            </div>

            <span className="text-xl font-bold text-accent tabular-nums">
              {overallProgress}%
            </span>
          </div>

          <div className="h-2.5 overflow-hidden rounded-full bg-slate-700">
            <div
              className="h-full rounded-full bg-accent transition-all duration-200"
              style={{ width: `${overallProgress}%` }}
            />
          </div>

          <div className="space-y-3">
            {uploadProgress.map((item, index) => {
              const fileProgress =
                item.size > 0
                  ? Math.min(
                      100,
                      Math.round((item.uploadedBytes / item.size) * 100),
                    )
                  : 0;

              const statusLabel = {
                waiting: '대기 중',
                uploading: '업로드 중',
                completed: '완료',
                failed: '실패',
              }[item.status];

              return (
                <div key={`${item.name}-${index}`} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate text-xs text-slate-300">
                      {item.name}
                    </span>

                    <span
                      className={`shrink-0 text-xs font-medium ${
                        item.status === 'completed'
                          ? 'text-green-400'
                          : item.status === 'failed'
                            ? 'text-red-400'
                            : item.status === 'uploading'
                              ? 'text-accent'
                              : 'text-slate-500'
                      }`}
                    >
                      {item.status === 'completed'
                        ? '100% · 완료'
                        : item.status === 'failed'
                          ? '실패'
                          : item.status === 'waiting'
                            ? '대기 중'
                            : `${fileProgress}% · ${statusLabel}`}
                    </span>
                  </div>

                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-700">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${
                        item.status === 'failed'
                          ? 'bg-red-500'
                          : item.status === 'completed'
                            ? 'bg-green-500'
                            : 'bg-accent'
                      }`}
                      style={{ width: `${fileProgress}%` }}
                    />
                  </div>

                  {item.error && (
                    <p className="text-xs text-red-400">{item.error}</p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search
            size={17}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
          />
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="파일명 검색..."
            className="w-full rounded-lg border border-line bg-ink-900 py-2.5 pl-10 pr-3 text-sm text-white outline-none focus:border-accent"
          />
        </div>

        <select
          value={projectFilter}
          onChange={(event) => setProjectFilter(event.target.value)}
          className="rounded-lg border border-line bg-ink-900 px-3 py-2.5 text-sm text-slate-200 outline-none focus:border-accent"
        >
          <option value="all">모든 프로젝트</option>
          <option value="none">프로젝트 미지정</option>

          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.title}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap gap-2">
        {filters.map((item) => (
          <button
            type="button"
            key={item.value}
            onClick={() => setFilter(item.value)}
            className={`rounded-lg px-4 py-2 text-sm transition-colors ${
              filter === item.value
                ? 'bg-accent/15 text-accent border border-accent/30'
                : 'bg-ink-900 text-slate-400 border border-line hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {[
          { value: 'all', label: '전체 출처' },
          { value: 'generated', label: 'AI 생성' },
          { value: 'uploaded', label: '직접 업로드' },
          { value: 'imported', label: '외부 가져오기' },
        ].map((item) => (
          <button
            type="button"
            key={item.value}
            onClick={() =>
              setSourceFilter(
                item.value as 'all' | 'generated' | 'uploaded' | 'imported',
              )
            }
            className={`rounded-lg px-4 py-2 text-sm transition-colors ${
              sourceFilter === item.value
                ? 'bg-accent/15 text-accent border border-accent/30'
                : 'bg-ink-900 text-slate-400 border border-line hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 className="animate-spin text-accent" size={24} />
        </div>
      ) : filteredAssets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line py-20 text-center">
          <Image size={36} className="mx-auto text-slate-600 mb-3" />
          <p className="text-slate-300 font-medium">
            등록된 미디어가 없습니다.
          </p>
          <p className="text-sm text-slate-500 mt-1">
            파일을 업로드하면 이곳에서 관리할 수 있습니다.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredAssets.map((asset) => {
            const Icon = getIcon(asset.media_type);
            const project = projects.find(
              (item) => item.id === asset.project_id,
            );

            return (
              <article
                key={asset.id}
                className="overflow-hidden rounded-xl border border-line bg-ink-900"
              >
                <button
                  type="button"
                  onClick={() => void openPreview(asset)}
                  className="w-full aspect-video bg-ink-800 flex items-center justify-center text-slate-500 hover:text-accent transition-colors"
                  title="미리보기"
                >
                  <Icon size={40} strokeWidth={1.3} />
                </button>

                <div className="p-4 space-y-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-200 truncate">
                      {asset.name}
                    </p>
                                        <div className="mb-2">
                      <span
                        className={`inline-flex rounded-md px-2 py-1 text-[11px] font-medium ${
                          asset.source_type === 'generated'
                            ? 'bg-violet-500/15 text-violet-300'
                            : asset.source_type === 'uploaded'
                              ? 'bg-sky-500/15 text-sky-300'
                              : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {asset.source_type === 'generated'
                          ? 'AI Generated'
                          : asset.source_type === 'uploaded'
                            ? 'Uploaded'
                            : 'Imported'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {project?.title ?? '프로젝트 미지정'}
                    </p>
                                        {asset.source_type === 'generated' &&
                      asset.source_run_id && (
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/ai-generation?runId=${encodeURIComponent(asset.source_run_id!)}`
                            )
                          }
                          className="mt-3 w-full rounded-lg border border-violet-500/30 bg-violet-500/10 px-3 py-2 text-xs font-medium text-violet-300 hover:bg-violet-500/20"
                        >
                          생성 이력 보기
                        </button>
                      )}
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">
                      {asset.file_size == null
                        ? '크기 정보 없음'
                        : `${(asset.file_size / 1024 / 1024).toFixed(2)} MB`}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void toggleFavorite(asset)}
                        className={`p-2 rounded-md hover:bg-ink-700 ${
                          asset.is_favorite
                            ? 'text-amber-400'
                            : 'text-slate-500'
                        }`}
                        title="즐겨찾기"
                      >
                        <Star
                          size={15}
                          fill={
                            asset.is_favorite ? 'currentColor' : 'none'
                          }
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => void downloadAsset(asset)}
                        className="p-2 rounded-md text-slate-500 hover:text-accent hover:bg-ink-700"
                        title="다운로드"
                      >
                        <Download size={15} />
                      </button>

                      <button
                        type="button"
                        onClick={() => void archiveAsset(asset)}
                        className="p-2 rounded-md text-slate-500 hover:text-amber-400 hover:bg-ink-700"
                        title="보관"
                      >
                        <Archive size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {previewUrl && previewAsset && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={closePreview}
        >
          <div
            className="w-full max-w-4xl rounded-xl bg-ink-900 border border-line p-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-4 gap-4">
              <p className="text-sm font-medium text-slate-200 truncate">
                {previewAsset.name}
              </p>

              <button
                type="button"
                onClick={closePreview}
                className="text-slate-400 hover:text-white"
                title="닫기"
              >
                <X size={20} />
              </button>
            </div>

            {previewAsset.media_type === 'image' ? (
              <img
                src={previewUrl}
                alt={previewAsset.name}
                className="max-h-[75vh] mx-auto object-contain"
              />
            ) : previewAsset.media_type === 'video' ? (
              <video
                src={previewUrl}
                controls
                className="w-full max-h-[75vh]"
              />
            ) : previewAsset.media_type === 'audio' ||
              previewAsset.media_type === 'music' ? (
              <div className="py-10">
                <audio
                  src={previewUrl}
                  controls
                  className="w-full"
                />
              </div>
            ) : (
              <div className="py-16 text-center text-slate-400">
                이 파일 형식은 미리보기를 지원하지 않습니다.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
