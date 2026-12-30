import { useEffect, useRef, useState, type RefObject } from 'react';

type Frame = HTMLCanvasElement;
type Deliver = (frame: Frame|null) => void;
type Request = { src:string; start:number; listeners:Set<Deliver> };

// Draw directly, without reading pixels or exporting a cross-origin canvas.
function snapshot(video:HTMLVideoElement): Frame|null {
  const w=video.videoWidth, h=video.videoHeight;
  if(!w || !h || video.readyState<2 || video.seeking)return null;
  const scale=Math.min(1,360/w,200/h);
  const frame=document.createElement('canvas');
  frame.width=Math.max(1,Math.round(w*scale));
  frame.height=Math.max(1,Math.round(h*scale));
  const ctx=frame.getContext('2d');
  if(!ctx)return null;
  try {ctx.drawImage(video,0,0,frame.width,frame.height);return frame;}
  catch {return null;}
}

// One per open storyboard. Cached canvases and URLs never go into saved shot data.
export class FramePool {
  private cache=new Map<string,Frame>();
  private jobs=new Map<string,Request>();
  private running?:{job:Request;cancel:()=>void};
  constructor(private main:RefObject<HTMLVideoElement>){}

  private remember(key:string,frame:Frame){
    if(this.cache.size>=48)this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key,frame);
  }

  subscribe(src:string,start:number,deliver:Deliver) {
    const key=JSON.stringify([src,start]);
    const hit=this.cache.get(key);
    if(hit){this.cache.delete(key);this.cache.set(key,hit);deliver(hit);return;}
    // A visible edit can use its already decoded frame even when another clip is loading.
    const main=this.main.current;
    if(main && main.getAttribute('src')===src && Math.abs(main.currentTime-start)<=0.005){
      const frame=snapshot(main);
      if(frame){this.remember(key,frame);deliver(frame);return;}
    }
    let job=this.jobs.get(key);
    if(!job){
      job={src,start,listeners:new Set()};
      this.jobs.set(key,job);
    }
    job.listeners.add(deliver);
    this.pump();
    return ()=>{
      job.listeners.delete(deliver);
      if(job.listeners.size || this.jobs.get(key)!==job)return;
      this.jobs.delete(key);
      if(this.running?.job===job){this.running.cancel();this.running=undefined;this.pump();}
    };
  }

  private pump(){
    if(this.running)return;
    const entry=this.jobs.entries().next().value;
    if(!entry)return;
    const [key,job]=entry;
    this.running={job,cancel:()=>{}};
    this.running.cancel=this.read(job,frame=>{
      if(this.running?.job!==job)return;
      this.running=undefined;
      this.jobs.delete(key);
      if(frame)this.remember(key,frame);
      job.listeners.forEach(fn=>fn(frame));
      this.pump();
    });
  }

  private read({src,start}:Request,done:Deliver) {
    let decoder:HTMLVideoElement|undefined;
    let timer:number;
    let active=true;
    const main=this.main.current;
    const detach=()=>{
      window.clearTimeout(timer);
      main?.removeEventListener('loadeddata',fromPlayer);
      main?.removeEventListener('seeked',fromPlayer);
    };
    function release(){
      active=false;detach();
      if(decoder){
        decoder.onloadedmetadata=decoder.onloadeddata=decoder.onseeked=decoder.onerror=null;
        decoder.removeAttribute('src');decoder.load();
      }
    }
    function finish(frame:Frame|null){
      if(!active)return;
      release();done(frame);
    }
    function fromPlayer(){
      if(!active || decoder || !main || main.getAttribute('src')!==src)return;
      if(Math.abs(main.currentTime-start)>0.005)return;
      const frame=snapshot(main);
      if(frame)finish(frame);
    }
    function decode(){
      if(!active)return;
      fromPlayer();
      if(!active)return;
      detach();
      const v=decoder=document.createElement('video');
      v.muted=true;v.playsInline=true;v.preload='auto';
      let target:number|undefined;
      const capture=()=>{
        if(!active || target===undefined || v.seeking || v.readyState<2 || Math.abs(v.currentTime-target)>0.005)return;
        finish(snapshot(v));
      };
      v.onerror=()=>finish(null);
      v.onloadedmetadata=()=>{
        if(!Number.isFinite(v.duration) || v.duration<=0){finish(null);return;}
        target=Math.max(0,Math.min(start,v.duration-0.001));
        if(target>0)v.currentTime=target;
        else capture();
      };
      v.onloadeddata=v.onseeked=capture;
      timer=window.setTimeout(()=>finish(null),10000);
      v.src=src;
    }
    // Never seek or pause the player during thumbnail loading.
    if(main && main.getAttribute('src')===src){
      main.addEventListener('loadeddata',fromPlayer);
      main.addEventListener('seeked',fromPlayer);
      timer=window.setTimeout(decode,main.readyState<2?900:220);
    }else timer=window.setTimeout(decode,0);
    return release;
  }

  clear(){
    this.running?.cancel();this.running=undefined;
    this.jobs.clear();this.cache.clear();
  }
}

export function TimelineFrame({pool,src,start}:{pool:FramePool;src?:string;start:number}){
  const front=useRef<HTMLCanvasElement>(null);
  const back=useRef<HTMLCanvasElement>(null);
  const [visible,setVisible]=useState(false);
  const [status,setStatus]=useState<'loading'|'ready'|'failed'>('loading');
  useEffect(()=>{
    const target=front.current;
    if(!target || !window.IntersectionObserver){setVisible(true);return;}
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){observer.disconnect();setVisible(true);}
    },{rootMargin:'160px'});
    observer.observe(target);
    return ()=>observer.disconnect();
  },[]);
  useEffect(()=>{
    if(!visible || !src)return;
    let stop:(()=>void)|undefined;
    const show:Deliver=frame=>{
      if(!frame){setStatus('failed');return;}
      for(const canvas of [front.current,back.current]){
        if(!canvas)continue;
        canvas.width=frame.width;canvas.height=frame.height;
        const ctx=canvas.getContext('2d');
        if(!ctx){setStatus('failed');return;}
        ctx.drawImage(frame,0,0);
      }
      setStatus('ready');
    };
    // Coalesce successive trim changes. The previous frame stays visible during a drag.
    const timer=window.setTimeout(()=>{stop=pool.subscribe(src,start,show);},80);
    return ()=>{window.clearTimeout(timer);stop?.();};
  },[visible,pool,src,start]);
  const failed=src==='' || status==='failed';
  return <span className="absolute top-0 left-0 w-full h-full overflow-hidden bg-black" aria-hidden="true">
    <canvas ref={back} hidden={failed} className="absolute top-0 left-0 w-full h-full object-cover blur-md scale-110 opacity-40"/>
    <canvas ref={front} hidden={failed} className="absolute top-0 left-0 w-full h-full object-contain"/>
    {(failed||status==='loading') && <span className="absolute top-0 left-0 w-full h-full grid place-items-center text-slate-300 text-[11px]">
      {failed?'프레임 확인 불가':'불러오는 중…'}
    </span>}
  </span>;
}
