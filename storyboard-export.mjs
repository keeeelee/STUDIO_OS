import {createReadStream} from 'node:fs'
import {stat,rename} from 'node:fs/promises'
import {pipeline} from 'node:stream/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const run=promisify(execFile)
let busy=false
// Timings are strictly increasing frame indices. No user text or filenames reach FFmpeg.
async function captionInput(form,dir,ratio,frames,input,args,filters){
 const files=form.getAll('caption'),raw=form.get('captionStarts')
 if(!files.length && raw===null)return false
 if(!files.length||files.length>frames||typeof raw!=='string'||raw.length>1024*1024)throw Error('invalid caption count')
 const starts=JSON.parse(raw)
 if(!Array.isArray(starts)||starts.length!==files.length||starts[0]!==0)throw Error('invalid caption data')
 const [w,h]=ratio==='16:9'?[1920,270]:ratio==='9:16'?[1080,384]:[960,216]
 const list=[]
 for(const [i,file] of files.entries()){
  const begin=starts[i],end=starts[i+1]??frames
  if(!Number.isSafeInteger(begin)||!Number.isSafeInteger(end)||begin<0||begin>=end||end>frames||
     !file||file.type!=='image/png'||file.size<33||file.size>4*1024**2)throw Error('invalid caption')
  const data=Buffer.from(await file.arrayBuffer())
  if(data.toString('hex',0,8)!=='89504e470d0a1a0a'||data.toString('ascii',12,16)!=='IHDR'||
     data.readUInt32BE(16)!==w||data.readUInt32BE(20)!==h)throw Error('bad caption image')
  const name='sub'+i+'.png'
  await writeFile(join(dir,name),data)
  list.push('file '+name+'\nduration '+((end-begin)/24).toFixed(6)+'\n')
 }
 await writeFile(join(dir,'captions.txt'),list.join(''))
 args.push('-threads','1','-protocol_whitelist','file','-f','concat','-safe','1','-i','captions.txt')
 filters.push('['+input+':v]settb=1/24,format=yuva420p[subs]')
 filters.push('[picture][subs]overlay=0:H-h:repeatlast=1:format=yuv420[out]')
 return true
}
// Only encoded video parts survive between requests. Paths are generated locally.
const projects=new Map()
async function discard(job){
 if(!job)return
 clearTimeout(job.timer)
 if(projects.get(job.id)===job)projects.delete(job.id)
 await rm(job.dir,{recursive:true,force:true,maxRetries:3}).catch(console.warn)
}
async function prepare(form,ratio){
 const id=form.get('job'),part=form.get('part')
 if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(String(id))||
    !['16:9','9:16','1:1'].includes(ratio))throw Error('invalid project export')
 let job=projects.get(id)
 if(form.get('cancel')==='1'){await discard(job);return null}
 if(!['0','1'].includes(form.get('last')))throw Error('missing last flag')
 if(!job){
  if(part!=='0'||projects.size>=4)throw Error('unknown or expired project')
  job={id,ratio,frames:[],dir:await mkdtemp(join(tmpdir(),'studio-project-'))}
  projects.set(id,job)
 }
 if(job.ratio!==ratio||part!==String(job.frames.length))throw Error('unexpected project part')
 clearTimeout(job.timer)
 return job
}
async function sendPart(job,dir,frames,last,res){
 const part=job.frames.length
 const file='part'+part+'.mp4'
 await rename(join(dir,'scene.mp4'),join(job.dir,file))
 job.frames.push(frames)
 if(!last){
  job.timer=setTimeout(()=>void discard(job),300000)
  job.timer.unref()
  res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({next:part+1}))
  return
 }
 await finishProject(job,res)
}
async function finishProject(job,res,audioForm){
 let output='part0.mp4'
 if(job.frames.length>1){
  const opts={cwd:job.dir,timeout:300000,windowsHide:true}
  // Frame-based durations avoid accumulating MP4 millisecond rounding at the joins.
  const list=job.frames.map((n,i)=>'file part'+i+'.mp4\nduration '+(n/24).toFixed(6)+'\n').join('')
  await writeFile(join(job.dir,'list.txt'),list)
  output='project.mp4'
  await run('ffmpeg',['-nostdin','-loglevel','error','-protocol_whitelist','file','-f','concat','-safe','1','-i','list.txt',
   '-map','0:v:0','-an','-c:v','copy','-movflags','+faststart',output],opts)
  const check=await run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames','-of','csv=p=0',output],opts)
  if(Number(check.stdout)!==job.frames.reduce((a,b)=>a+b,0))throw Error('project frame count')
 }
 if(audioForm){
  const uploads=audioForm.getAll('audio'),file=uploads[0],volume=audioForm.get('volume')
  if(uploads.length!==1||!file||typeof file.arrayBuffer!=='function'||!file.size||file.size>255*1024**2||
     typeof volume!=='string'||!/^(?:[1-9]\d?|100)$/.test(volume))throw Error('invalid audio')
  const frames=job.frames.reduce((a,b)=>a+b,0)
  const fadeIn=readFade(audioForm,'fadeIn'),fadeOut=readFade(audioForm,'fadeOut')
  output=await addProjectAudio(job.dir,output,frames,file,Number(volume),fadeIn,fadeOut)
  if(fadeIn||fadeOut)res.setHeader('X-Studio-Fades','1')
  res.setHeader('X-Studio-Audio','1')
 }
 projects.delete(job.id)
 const path=join(job.dir,output)
 res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':(await stat(path)).size,'Cache-Control':'no-store'})
 await pipeline(createReadStream(path),res)
}
function readFade(form,key){
 const values=form.getAll(key)
 if(!values.length)return 0
 const raw=values[0]
 if(values.length!==1||typeof raw!=='string'||!/^\d{1,15}(?:\.\d)?$/.test(raw)||
    !Number.isSafeInteger(Number(raw)*10))throw Error('invalid fade duration')
 return Number(raw)
}
// Measure decoded audio up to the project end. File metadata can include MP3 encoder padding.
// The null sink keeps memory bounded and creates no extra audio files.
async function fadeFilter(source,opts,samples,fadeIn,fadeOut){
 const {stdout}=await run('ffmpeg',['-nostdin','-loglevel','error','-xerror',...source,
  '-map','0:a:0','-af','aresample=48000,asetpts=N/SR/TB,atrim=end_sample='+samples,
  '-c:a','pcm_s16le','-ar','48000','-nostats','-progress','pipe:1','-f','null','-'],opts)
 const time=stdout.match(/^out_time_us=(\d+)\r?$/gm)?.at(-1)
 const end=Math.min(samples,Math.round(Number(time?.split('=')[1])*48000/1e6))
 if(!Number.isSafeInteger(end)||end<1)throw Error('empty audio')
 // Match fitFades() in the browser, rounding only at the sample boundary.
 const rate=Math.min(48000,end/(fadeIn+fadeOut))
 const up=Math.round(fadeIn*rate)
 const down=Math.min(end-up,Math.round(fadeOut*rate))
 let filter=''
 if(up)filter+=',afade=t=in:ss=0:ns='+up+':curve=tri'
 if(down)filter+=',afade=t=out:ss='+(end-down)+':ns='+down+':curve=tri'
 return filter
}
// Apply fades once to the complete, captioned timeline. Keep the original video packets.
// 48 kHz / 24 fps = exactly 2,000 samples per output frame, including at part joins.
async function addProjectAudio(dir,video,frames,file,volume,fadeIn,fadeOut){
 const opts={cwd:dir,timeout:300000,windowsHide:true}
 const output='with-audio.mp4'
 const samples=frames*2000
 await writeFile(join(dir,'track.bin'),new Uint8Array(await file.arrayBuffer()))
 const source=['-protocol_whitelist','file','-format_whitelist','wav,mp3,mov,mp4,m4a,3gp,3g2,mj2,aac,flac,ogg,matroska,webm,aiff','-i','track.bin']
 const info=await run('ffprobe',['-v','error','-select_streams','a:0','-show_entries','stream=codec_type','-of','csv=p=0',...source],opts)
 if(info.stdout.trim()!=='audio')throw Error('no audio stream')
 const fades=fadeIn||fadeOut?await fadeFilter(source,opts,samples,fadeIn,fadeOut):''
 const filter='aresample=48000,asetpts=N/SR/TB,volume='+(volume/100)+fades+',apad=whole_len='+samples+',atrim=end_sample='+samples
 await run('ffmpeg',['-nostdin','-loglevel','error','-xerror','-protocol_whitelist','file','-f','mov','-i',video,
  ...source,'-map','0:v:0','-map','1:a:0','-c:v','copy','-af',filter,
  '-c:a','aac','-ar','48000','-ac','2','-b:a','192k','-movflags','+faststart',output],opts)
 const result=await run('ffprobe',['-v','error','-show_entries','stream=codec_type,codec_name,nb_frames,duration,sample_rate','-of','json',output],opts)
 const streams=JSON.parse(result.stdout).streams
 const audio=streams.find(s=>s.codec_type==='audio')
 if(Number(streams.find(s=>s.codec_type==='video')?.nb_frames)!==frames||
    audio?.codec_name!=='aac'||Number(audio.sample_rate)!==48000||!(Math.abs(Number(audio.duration)-frames/24)<0.024))
  throw Error('audio timeline mismatch')
 return output
}
export default {
 name:'storyboard-local-export',
 configureServer(server){
  server.middlewares.use(async(req,res,next)=>{
   const project=req.url==='/studio-project-export'
   if(!project&&req.url!=='/studio-export') return next()
   const size=Number(req.headers['content-length'])
   const host=req.headers.host
   if(req.method!=='POST'||!/^((127\.0\.0\.1)|localhost):\d+$/.test(host)||
      req.headers.origin!=='http://'+host||req.headers['x-studio']!=='export'||
      !['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)||
      !req.headers['content-type']?.startsWith('multipart/form-data;')||!(size>0&&size<=256*1024**2)){
    res.writeHead(403).end('로컬 주소와 파일 크기(최대 256MB)를 확인하세요.');return
   }
   if(busy){res.writeHead(409).end('내보내기 진행 중입니다.');return}
   busy=true
   let dir,job,released=false
   const unlock=()=>{if(!released){released=true;busy=false}}
   res.once('finish',unlock)
   try{
    const form=await new Request('http://localhost/',{method:'POST',headers:{'content-type':req.headers['content-type']},body:req,duplex:'half'}).formData()
    const ratio=form.get('ratio')||'1:1'
    const sizeOut=ratio==='16:9'?'1920:1080':ratio==='9:16'?'1080:1920':'960:960'
    if(project){
     job=await prepare(form,ratio)
     if(!job){res.writeHead(204).end();return}
     if(form.has('audio')||form.has('volume')){
      if(!job.frames.length||form.get('last')!=='1'||form.has('clip'))throw Error('invalid audio part')
      await finishProject(job,res,form)
      return
     }
    }
    const clips=form.getAll('clip'),cuts=JSON.parse(form.get('cuts'))
    if(!clips.length||clips.length>30||cuts.length!==clips.length)throw Error('shots')
    dir=await mkdtemp(join(tmpdir(),'studio-'))
    const args=['-nostdin','-loglevel','error'],filters=[]
    if(project||form.has('caption'))args.push('-filter_complex_threads','2')
    let frames=0
    for(const [i,file] of clips.entries()){
     const [start,length]=cuts[i]
     if(!Number.isFinite(start)||start<0||start>3600||!Number.isFinite(length)||length<0.1-1e-6||length>120)throw Error('range')
     const n=Math.round(length*24)
     frames+=n
     await writeFile(join(dir,i+'.mp4'),new Uint8Array(await file.arrayBuffer()))
     if(project)args.push('-threads','2')
     args.push('-protocol_whitelist','file','-f','mov','-ss',String(start),'-i',i+'.mp4')
     filters.push('['+i+':v]setpts=PTS-STARTPTS,fps=24,scale='+sizeOut+':force_original_aspect_ratio=decrease,pad='+sizeOut+':(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration='+length+',trim=end_frame='+n+',setpts=PTS-STARTPTS[v'+i+']')
    }
    const subtitled=form.has('caption')||form.has('captionStarts')
    filters.push(clips.map((_,i)=>'[v'+i+']').join('')+'concat=n='+clips.length+':v=1:a=0,settb=1/24,setpts=N'+(subtitled?'[picture]':'[out]'))
    if(subtitled){
     await captionInput(form,dir,ratio,frames,clips.length,args,filters)
     res.setHeader('X-Studio-Captions','1')
    }
    const opts={cwd:dir,timeout:300000,windowsHide:true}
    await run('ffmpeg',[...args,'-filter_complex',filters.join(';'),'-map','[out]','-an','-r','24','-c:v','libx264','-preset','veryfast','-crf','17','-movflags','+faststart','scene.mp4'],opts)
    const check=await run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames','-of','csv=p=0','scene.mp4'],opts)
    if(Number(check.stdout)!==frames)throw Error('frames')
    if(project){
     const last=form.get('last')==='1'
     await sendPart(job,dir,frames,last,res)
     if(!last)job=undefined
     return
    }
    const data=await readFile(join(dir,'scene.mp4'))
    res.writeHead(200,{'Content-Type':'video/mp4','Cache-Control':'no-store'}).end(data)
   }catch(e){
    console.error('MP4 export:',e.message)
    if(res.headersSent||res.destroyed){res.destroy();return}
    res.writeHead(500).end('내보내기 실패. FFmpeg와 ffprobe 설치, 채택 영상 및 재생 구간을 확인하세요.')
   }finally{
    unlock()
    if(job)await discard(job)
    if(dir)await rm(dir,{recursive:true,force:true,maxRetries:3}).catch(console.warn)
   }
  })
 }
}
