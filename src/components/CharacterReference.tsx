import ReferencePreview from '@/components/ReferencePreview';
import { useEffect, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import { createMediaSignedUrl } from '@/lib/media';
import type { MediaAsset } from '@/lib/types';

type Picture = Pick<MediaAsset, 'id' | 'name' | 'project_id' | 'storage_path'>;

export function ReferencePicker({ip, value, change}: {
  ip: string; value: string | null; change: (id: string | null) => void;
}) {
  const [list, setList] = useState<Picture[]>([]);
  const [message, setMessage] = useState('이미지 불러오는 중…');
  const [preview, setPreview] = useState('');
  useEffect(() => {
    let active = true;
    async function load() {
      const projects = await supabase.from('projects').select('id,title').eq('ip_id', ip);
      if (projects.error) throw projects.error;
      const titles = new Map(projects.data.map(p => [p.id,p.title]));
      const images = titles.size ? await supabase.from('media_assets')
        .select('id,name,project_id,storage_path').eq('media_type','image').eq('asset_status','active')
        .in('project_id', [...titles.keys()]).order('created_at',{ascending:false}) : {data:[],error:null};
      if (images.error) throw images.error;
      if (!active) return;
      setList((images.data ?? []).map(a => ({...a, name: titles.get(a.project_id) + ' · ' + a.name})));
      setMessage(images.data?.length ? '' : '이 IP의 프로젝트에 이미지를 먼저 등록하세요.');
    }
    if (ip) void load().catch(() => { if (active) setMessage('이미지를 불러오지 못했어요.'); });
    else setMessage('IP를 먼저 선택하세요.');
    return () => { active = false; };
  }, [ip]);
  const image = list.find(a => a.id === value);
  useEffect(() => {
    let active = true;
    setPreview('');
    if (image) void createMediaSignedUrl(image.storage_path).then(url => {
      if (active) setPreview(url);
    }).catch(() => { if (active) setPreview('error'); });
    return () => { active = false; };
  }, [image]);
  return <div className="space-y-2">
    <label className="label" htmlFor="portrait">캐릭터 기준 이미지 · 선택</label>
    <select id="portrait" className="input" value={value ?? ''} onChange={e => change(e.target.value || null)}>
      <option value="">지정 안 함</option>
      {value && !image && <option value={value}>기존 이미지 · 목록에서 확인 불가</option>}
      {list.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
    {message && <p className="text-xs text-slate-400">{message}</p>}
    {preview === 'error' ? <p>미리보기 실패</p> : preview && <img className="h-28 rounded-lg" src={preview} alt="기준 이미지" />}
  </div>;
}

type Person = {id:string; name:string; visual_reference:string|null; reference_asset_id:string|null};
export function ShotCharacter({ip,names,assets,selected,choose,children}: {
  ip?: string|null; names:string[]; assets:MediaAsset[];
  selected:string; choose:(id:string)=>void; children:(appearance:string)=>ReactNode;
}) {
  const [people,setPeople] = useState<Person[]>([]);
  const [choice,setChoice] = useState<string|null>(null);
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    if (ip) void supabase.from('characters').select('id,name,visual_reference,reference_asset_id')
      .eq('ip_id',ip).order('name').then(({data,error}) => {
        if (active) { setFailed(!!error); setPeople(data ?? []); }
      });
    return () => { active = false; };
  }, [ip]);
  const matches = people.filter(p => names.some(n => n.trim() === p.name.trim()));
  const auto = names.length === 1 && matches.length === 1 ? matches[0].id : '';
  const person = people.find(p => p.id === (choice ?? auto));
  const image = assets.find(a => a.id === person?.reference_asset_id);
  const appearance = person?.visual_reference?.trim() ?? '';
  return <>
    {failed && <p className="text-sm text-amber-300">캐릭터 조회 실패 · 기준 이미지 열이 추가됐는지 확인하세요.</p>}
    {people.length > 0 && <div className="space-y-2 rounded-lg border border-line p-3">
      <label className="label" htmlFor="shot-person">쇼트 주인공 · 외형을 영문 초안에 반영</label>
      <select className="input" id="shot-person" value={person?.id ?? ''} onChange={e => {
        if (image && image.id === selected) choose('');
        setChoice(e.target.value);
      }}>
        <option value="">지정 안 함</option>
        {people.map(p => <option value={p.id} key={p.id}>{p.name}{matches.includes(p) ? ' · 등장인물' : ''}</option>)}
      </select>
      {person && <p className="text-sm text-slate-300">{appearance || '캐릭터 메뉴에서 외형을 입력하세요.'}</p>}
      {image ? <div className="flex items-center gap-3">
        <ReferencePreview asset={image} small/><span className="text-xs text-slate-400">캐릭터 대표 이미지</span>
        <button type="button" className="btn-primary" disabled={image.id === selected}
          onClick={() => choose(image.id)}>{image.id === selected ? '이번 요청에 사용 중' : '이 이미지로 변경'}</button>
      </div> : person?.reference_asset_id && <p className="text-xs text-amber-300">현재 프로젝트에서 사용할 수 없는 이미지예요.</p>}
    </div>}
    {children(appearance)}
  </>;
}
