import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const run=promisify(execFile)
let busy=false
export default {
 name:'storyboard-local-export',
 configureServer(server){
  server.middlewares.use(async(req,res,next)=>{
   if(req.url!=='/studio-export') return next()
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
   let dir
   try{
    const form=await new Request('http://localhost/',{method:'POST',headers:{'content-type':req.headers['content-type']},body:req,duplex:'half'}).formData()
    const ratio=form.get('ratio')||'1:1'
    const sizeOut=ratio==='16:9'?'1920:1080':ratio==='9:16'?'1080:1920':'960:960'
    const clips=form.getAll('clip'),cuts=JSON.parse(form.get('cuts'))
    if(!clips.length||clips.length>30||cuts.length!==clips.length)throw Error('shots')
    dir=await mkdtemp(join(tmpdir(),'studio-'))
    const args=['-nostdin','-loglevel','error'],filters=[]
    let frames=0
    for(const [i,file] of clips.entries()){
     const [start,length]=cuts[i]
     if(!Number.isFinite(start)||start<0||start>3600||!Number.isFinite(length)||length<0.1-1e-6||length>120)throw Error('range')
     const n=Math.round(length*24)
     frames+=n
     await writeFile(join(dir,i+'.mp4'),new Uint8Array(await file.arrayBuffer()))
     args.push('-protocol_whitelist','file','-f','mov','-ss',String(start),'-i',i+'.mp4')
     filters.push('['+i+':v]setpts=PTS-STARTPTS,fps=24,scale='+sizeOut+':force_original_aspect_ratio=decrease,pad='+sizeOut+':(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration='+length+',trim=end_frame='+n+',setpts=PTS-STARTPTS[v'+i+']')
    }
    filters.push(clips.map((_,i)=>'[v'+i+']').join('')+'concat=n='+clips.length+':v=1:a=0,settb=1/24,setpts=N[out]')
    const opts={cwd:dir,timeout:300000,windowsHide:true}
    await run('ffmpeg',[...args,'-filter_complex',filters.join(';'),'-map','[out]','-an','-r','24','-c:v','libx264','-preset','veryfast','-crf','17','-movflags','+faststart','scene.mp4'],opts)
    const check=await run('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=nb_frames','-of','csv=p=0','scene.mp4'],opts)
    if(Number(check.stdout)!==frames)throw Error('frames')
    const data=await readFile(join(dir,'scene.mp4'))
    res.writeHead(200,{'Content-Type':'video/mp4','Cache-Control':'no-store'}).end(data)
   }catch(e){
    console.error('MP4 export:',e.message)
    res.writeHead(500).end('내보내기 실패. FFmpeg와 ffprobe 설치, 채택 영상 및 재생 구간을 확인하세요.')
   }finally{
    busy=false
    if(dir)await rm(dir,{recursive:true,force:true,maxRetries:3}).catch(console.warn)
   }
  })
 }
}
