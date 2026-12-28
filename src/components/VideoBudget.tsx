import {useState,useEffect} from 'react';
import {supabase} from '@/lib/supabase';
import {useAuth} from '@/context/AuthContext';

type Budget={cap:number;used:number;project:number;price:number};
const usd=(x:number)=>'$'+x.toFixed(4);
async function read(project?:string){
 const {data,error}=await supabase.rpc('studio_video_budget',{p_project:project||null});
 if(error||!data||!['cap','used','project','price'].every(k=>Number.isFinite(data[k])))throw Error('예산 조회 실패');
 return data as Budget;
}
export async function checkBudget(project?:string|null){
 try{
  const b=await read(project??undefined);
  const next=Math.round((b.used+b.price)*10000);
  if(next>Math.round(b.cap*10000)){
   alert('월 예산 초과로 요청을 차단했습니다. 남은 예산 '+usd(Math.max(0,b.cap-b.used)));
   return null;
  }
  return (next>=Math.round(b.cap*8000)?'월 예산 80% 이상 사용 예정\n':'')+
    '승인 후 이번 달 예상 '+usd(next/10000)+' / $'+b.cap.toFixed(2)+'\n';
 }catch{alert('예산을 확인할 수 없어 영상 요청을 중단했습니다. 설정을 확인하세요.');return null}
}
export default function VideoBudget({project,edit=false}:{project?:string;edit?:boolean}){
 const {user}=useAuth();
 const [b,set]=useState<Budget>();
 const [value,input]=useState('');
 const [msg,message]=useState('');
 useEffect(()=>{
  let current=true;
  async function refresh(){
   try{const data=await read(project);if(current){set(data);if(edit)input(String(data.cap));message('')}}
   catch{if(current){set(undefined);message('예산 조회 실패 · Supabase 설정 확인')}}
  }
  set(undefined);void refresh();
  window.addEventListener('studio-budget',refresh);
  return ()=>{current=false;window.removeEventListener('studio-budget',refresh)};
 },[project,edit,user?.id]);
 async function save(){
  if(!user||!/^\d{1,6}(\.\d{1,2})?$/.test(value)){message('0~999999.99 USD 사이로 입력하세요.');return}
  const {error}=await supabase.from('profiles').update({video_budget_usd:Number(value)}).eq('id',user.id).select('id').single();
  if(error){message('저장 실패');return}
  set(prev=>prev&&({...prev,cap:Number(value)}));message('저장 완료');
 }
 return <section className="card p-4 text-sm space-y-2">
  <strong>영상 API 월 예산 · USD</strong>
  {b&&<>
   <p className={b.used>=b.cap*.8?'text-amber-300':'text-accent'}>이번 달 예상 {usd(b.used)} / ${b.cap.toFixed(2)} {b.used>=b.cap*.8?'· 한도 80% 이상':''}</p>
   {project&&<p>프로젝트 전체 예상 {usd(b.project)} · 5초 1건 {usd(b.price)}</p>}
   {edit&&<div className="flex gap-2"><input aria-label="월 예산 USD" className="input max-w-40" value={value} onChange={e=>input(e.target.value)}/><button type="button" className="btn-primary" onClick={save}>예산 저장</button></div>}
   <p className="text-xs text-slate-400">한국 시간 · 요청일 기준 · 대기 및 진행 포함 · 실패 및 취소 제외 · 실제 청구액과 다를 수 있습니다.</p>
  </>}
  <span role="status">{msg}</span>
 </section>
}
