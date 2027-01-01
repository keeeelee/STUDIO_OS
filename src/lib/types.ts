export type IpStatus = 'Planning' | 'Active' | 'Paused' | 'Archived';
export type ScriptStatus = 'Not Started' | 'Drafting' | 'Review' | 'Final';
export type ProductionStatus =
  | 'Idea'
  | 'Planning'
  | 'Scriptwriting'
  | 'Pre-production'
  | 'Production'
  | 'Editing'
  | 'Completed'
  | 'Published';
export type AnalysisStatus = 'Pending' | 'In Progress' | 'Analyzed';
export type TrendStage =
  | 'Emerging'
  | 'Growing'
  | 'Peak'
  | 'Declining'
  | 'Saturated';

export interface Profile {
  id: string;
  display_name: string;
  role_line: string;
  preferences: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface Ip {
  id: string;
  user_id: string;
  name: string;
  description: string;
  genre: string;
  target_audience: string;
  core_premise: string;
  tone_style: string;
  worldbuilding: string;
  recurring_format: string;
  status: IpStatus;
  created_at: string;
  updated_at: string;
}

export interface Character {
  id: string;
  user_id: string;
  ip_id: string;
  name: string;
  description: string;
  personality: string;
  speech_style: string;
  relationships: string;
  background: string;
  visual_reference: string;
  created_at: string;
  updated_at: string;
}

export interface Prompt {
  id: string;
  user_id: string;
  ip_id: string | null;
  title: string;
  category: string;
  content: string;
  target_model: string;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface Project {
  aspect_ratio?: string;
  id: string;
  user_id: string;
  ip_id: string | null;
  title: string;
  content_format: string;
  platform: string;
  concept: string;
  script_status: ScriptStatus;
  production_status: ProductionStatus;
  planned_publish_date: string | null;
  production_notes: string;
  related_assets: string;
  final_output_url: string;
  created_at: string;
  updated_at: string;
}

export type ScriptBlock =
  | {
      id: string;
      type: 'action';
      text: string;
    }
  | {
      id: string;
      type: 'dialogue';
      caption?: { hidden?: boolean; range?: [number, number, number] };
      character: string;
      text: string;
      direction?: string;
    };

export interface ScriptShot {
  videoPair?: {videoId:string; imageId:string|null};
  trim?: {start:number; end:number; videoId:string};
  id: string;
  description: string;
  framing: string;
  camera: string;
  seconds: number | null;
  imageId?: string;
  videoId?: string;
}

export interface ScriptScene {
  shots?: ScriptShot[];
  id: string;
  scene_number: number;
  location: string;
  time: string;
  characters: string[];
  blocks: ScriptBlock[];
}

export interface ScriptContent {
  projectAudio?: { assetId: string; volume: number; fadeIn?: number; fadeOut?: number };
  captions?: boolean;
  scenes: ScriptScene[];
}

export interface Script {
  id: string;
  user_id: string;
  project_id: string;
  title: string;
  content: ScriptContent;
  created_at: string;
  updated_at: string;
}

export interface ScriptVersion {
  id: string;
  user_id: string;
  script_id: string;
  version_number: number;
  title: string;
  content: ScriptContent;
  change_note: string;
  created_at: string;
}

export interface ProductionLocation {
  id: string;
  name: string;
  scene_ids: string[];
  address: string;
  memo: string;
}

export interface ProductionSchedule {
  id: string;
  date: string;
  start_time: string;
  end_time: string;
  location_id: string;
  scene_ids: string[];
  memo: string;
}

export interface ProductionSheet {
  id: string;
  user_id: string;
  project_id: string;
  locations: ProductionLocation[];
  schedule: ProductionSchedule[];
  created_at: string;
  updated_at: string;
}

export type ProductionItemType =
  | 'image'
  | 'video'
  | 'audio'
  | 'music'
  | 'other'
  | 'prop'
  | 'equipment';

export interface ProductionItem {
  id: string;
  user_id: string;
  sheet_id: string;
  item_type: ProductionItemType;
  name: string;
  quantity: number;
  memo: string;
  is_completed: boolean;
  created_at: string;
  updated_at: string;
}

export type MediaType = 'image' | 'video' | 'audio' | 'music' | 'other';

export type MediaSourceType = 'generated' | 'uploaded' | 'imported';

export type MediaAssetStatus = 'active' | 'archived' | 'pending_delete';

export interface MediaAsset {
  id: string;
  user_id: string;
  project_id: string | null;
  script_id: string | null;
  scene_id: string | null;
  source_run_id: string | null;
  source_type: MediaSourceType;
  media_type: MediaType;
  name: string;
  description: string;
  bucket_id: string;
  storage_path: string;
  mime_type: string;
  file_size: number | null;
  width: number | null;
  height: number | null;
  duration_seconds: number | null;
  metadata: Record<string, unknown>;
  is_favorite: boolean;
  asset_status: MediaAssetStatus;
  created_at: string;
  updated_at: string;
}

export interface Trend {
  id: string;
  user_id: string;
  platform: string;
  source_url: string;
  title: string;
  description: string;
  published_date: string | null;
  collected_date: string;
  category: string;
  keywords: string[];
  views: number;
  likes: number;
  comments: number;
  source_type: string;
  analysis_status: AnalysisStatus;
  created_at: string;
  updated_at: string;
}

export interface TrendAnalysis {
  id: string;
  user_id: string;
  trend_id: string;
  summary: string;
  content_format: string;
  opening_hook: string;
  humor_type: string;
  emotional_trigger: string;
  target_audience: string;
  trend_stage: string;
  originality_notes: string;
  created_at: string;
  updated_at: string;
}

export interface PerformanceRecord {
  id: string;
  user_id: string;
  project_id: string;
  platform: string;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  recorded_date: string;
  notes: string;
  created_at: string;
}

export interface IpWithStats extends Ip {
  character_count: number;
  project_count: number;
}

export const IP_STATUSES: IpStatus[] = [
  'Planning',
  'Active',
  'Paused',
  'Archived',
];
export const PRODUCTION_STATUSES: ProductionStatus[] = [
  'Idea',
  'Planning',
  'Scriptwriting',
  'Pre-production',
  'Production',
  'Editing',
  'Completed',
  'Published',
];
export const SCRIPT_STATUSES: ScriptStatus[] = [
  'Not Started',
  'Drafting',
  'Review',
  'Final',
];
export const PLATFORMS = [
  'YouTube',
  'YouTube Shorts',
  'Instagram Reels',
  'TikTok',
];
export const CONTENT_FORMATS = [
  'Sketch Comedy',
  'Situational Comedy',
  'POV',
  'Lifestyle',
  'Vlog',
  'Interview',
  'Documentary',
  'Other',
];
export const PROMPT_CATEGORIES = [
  'Idea Generation',
  'Scriptwriting',
  'Character Development',
  'Worldbuilding',
  'Trend Analysis',
  'Title & Hook',
  'Editing',
  'Translation',
  'Other',
];
export const TREND_STAGES: TrendStage[] = [
  'Emerging',
  'Growing',
  'Peak',
  'Declining',
  'Saturated',
];
export const ANALYSIS_STATUSES: AnalysisStatus[] = [
  'Pending',
  'In Progress',
  'Analyzed',
];
export const SOURCE_TYPES = [
  'Manual',
  'YouTube',
  'TikTok',
  'Instagram',
  'X',
  'Threads',
  'Reddit',
  'Google Trends',
  'News',
  'Web',
];
export const TREND_PLATFORMS = [
  'YouTube',
  'YouTube Shorts',
  'TikTok',
  'Instagram Reels',
  'X',
  'Threads',
  'Reddit',
  'Google Trends',
  'News',
  'Web',
];
