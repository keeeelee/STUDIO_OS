import {useEffect,useRef,useState} from 'react';
import {Image} from 'lucide-react';
import {supabase} from '@/lib/supabase';
import type {MediaAsset} from '@/lib/types';

type Props={asset:MediaAsset;small?:boolean;priority?:boolean};
const pending=new Map<string,Promise<string>>();
function sign(asset:MediaAsset){
  const key=JSON.stringify([asset.user_id,asset.bucket_id,asset.storage_path]);
  const current=pending.get(key);
  if(current)return current;
  const request=supabase.storage.from(asset.bucket_id).createSignedUrl(asset.storage_path,3600)
    .then(({data,error})=>{if(error)throw error;return data.signedUrl})
    .finally(()=>pending.delete(key));
  pending.set(key,request);
  return request;
}

export default function ReferencePreview(props:Props){
  return <Tile key={JSON.stringify([props.asset.id,props.asset.storage_path])} {...props}/>;
}

function Tile({asset,small,priority}:Props){
  const box=useRef<HTMLSpanElement>(null);
  const [url,setUrl]=useState('');
  const [failed,setFailed]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>{
    if(url||failed)return;
    let active=true;
    let started=false;
    let observer:IntersectionObserver|undefined;
    function load(){
      if(!active||started)return;
      started=true;
      observer?.disconnect();
      sign(asset).then(value=>{if(active)setUrl(value)}).catch(()=>{if(active)setFailed(true)});
    }
    if(priority||small||attempt||!window.IntersectionObserver)load();
    else{
      observer=new IntersectionObserver(entries=>{
        if(entries.some(e=>e.isIntersecting))load();
      },{rootMargin:'240px'});
      observer.observe(box.current!);
    }
    return ()=>{active=false;observer?.disconnect()};
  },[asset,priority,small,url,failed,attempt]);
  return <span ref={box} className={'grid place-items-center overflow-hidden bg-ink-950 text-slate-500 '+(small?'h-16 w-16 rounded':'aspect-square w-full')}>
    {url?<img src={url} decoding="async" alt={asset.name} className="w-full h-full min-h-0 object-cover"
      onError={()=>{setUrl('');if(!attempt)retry(1);else setFailed(true)}}/>:
      failed?<span className="text-xs">미리보기 실패</span>:<Image size={22}/>}
  </span>;
}
