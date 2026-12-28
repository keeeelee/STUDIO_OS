import {useRef,useState} from 'react';
import {supabase} from '@/lib/supabase';
import {useAuth} from '@/context/AuthContext';

type Dump={owner:string;format:string;exported_at:string;tables:Record<string,unknown[]>;counts:Record<string,number>};
function total(rows:Record<string,number>){
  return Object.values(rows).reduce((sum,n)=>sum+n,0);
}
export default function BackupPanel(){
 const {user}=useAuth();
 const input=useRef<HTMLInputElement>(null);
 const [busy,setBusy]=useState(false);
 const [msg,setMsg]=useState('');
 async function run(file?:File){
  if(!user||busy)return;
  setBusy(true);
  setMsg(file?'백업 검사 중…':'데이터 읽는 중…');
  let applying=false;
  try{
   let doc:Dump;
   if(file) doc=JSON.parse(await file.text());
   else{
    const {data,error}=await supabase.rpc('studio_snapshot_v1');
    if(error)throw Error(error.message);
    doc=data;
   }
   if(doc?.format!=='studio-os-v1'||doc.owner!==user.id||Object.keys(doc.tables).length!==21||
      Object.keys(doc.counts).length!==21||Object.entries(doc.tables).some(([t,list])=>!Array.isArray(list)||list.length!==doc.counts[t]))
      throw Error('현재 계정에서 만든 21개 테이블 백업인지 확인하세요.');
   if(!file){
    const url=URL.createObjectURL(new Blob([JSON.stringify(doc)],{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url;
    a.download='StudioOS-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
    setMsg('다운로드 요청 완료 · 21개 테이블 · '+total(doc.counts)+'건 · 대본 '+doc.counts.scripts+'건 · 미디어 정보 '+doc.counts.media_assets+'건');
    return;
   }
   async function restore(apply_changes:boolean){
    const {data,error}=await supabase.rpc('studio_restore_v1',{doc,apply_changes});
    if(error)throw Error(error.message);
    return data as Record<string,number>;
   }
   const plan=await restore(false);
   const count=total(plan);
   if(!count){setMsg('검사 완료 · 누락된 ID가 없습니다. 변경된 내용은 비교하지 않습니다.');return}
   const detail=Object.entries(plan).filter(([,n])=>n).map(([k,n])=>k+' '+n+'건').join('\n');
   if(!window.confirm(new Date(doc.exported_at).toLocaleString('ko-KR')+' 백업에서 누락된 '+count+'건을 추가할까요?\n'+detail+'\n기존 기록은 유지합니다. 미완료 생성은 취소 상태로 복구됩니다. 원본 파일은 포함되지 않습니다.')){
    setMsg('검사 완료 · 복구 취소');return;
   }
   applying=true;
   const result=await restore(true);
   setMsg(total(result)+'건 복구 완료 · 화면을 새로고침하세요.');
  }catch(e){setMsg((applying?'복구 결과를 확인하지 못했습니다. 다시 검사하세요. ':'처리 실패 · ')+(e instanceof Error?e.message:'파일과 연결을 확인하세요.'))}
  finally{setBusy(false)}
 }
 return <div className="space-y-3">
  <p className="text-sm text-slate-400">내 계정의 대본·쇼트·생성 이력 등 21개 테이블을 백업합니다. 이미지·영상 원본과 파일 삭제 대기열은 제외됩니다.</p>
  <div className="flex flex-wrap gap-2">
   <button type="button" className="btn-primary" disabled={busy} onClick={()=>void run()}>JSON 백업</button>
   <button type="button" className="btn-secondary" disabled={busy} onClick={()=>input.current?.click()}>백업 검사 및 복구</button>
   <input type="file" hidden ref={input} accept=".json" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void run(f)}}/>
  </div>
  <p className="text-xs text-slate-400">본인이 만든 파일만 사용하세요. 같은 ID의 기록은 덮어쓰지 않습니다. 기존 8개 테이블 파일은 지원하지 않습니다.</p>
  <p role="status" className="text-xs break-words">{msg}</p>
 </div>;
}
