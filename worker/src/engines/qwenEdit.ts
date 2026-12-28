import {readFile} from 'node:fs/promises';

type NodeInfo={class_type:string;inputs:Record<string,unknown>};
export async function editGraph(prompt:string,filename:string|undefined,ratio:string,seed?:number){
  if(!filename||!prompt.trim())throw Error('Qwen 편집에는 이미지와 편집 지시문이 필요합니다.');
  const url=new URL('../../workflows/qwen_edit_2511.json',import.meta.url);
  const graph=JSON.parse(await readFile(url,'utf8')) as Record<string,NodeInfo>;
  graph['41'].inputs.image=filename;
  graph['170:151'].inputs.prompt=prompt.trim();
  graph['170:169'].inputs.seed=seed??Math.floor(Math.random()*Number.MAX_SAFE_INTEGER);
  if(!['1:1','16:9','9:16'].includes(ratio))throw Error('지원하지 않는 화면비입니다.');
  const [width,height]=ratio==='16:9'?[1280,720]:ratio==='9:16'?[720,1280]:[1024,1024];
  graph['9902']={class_type:'ImageScale',inputs:{image:graph['195'].inputs.images,
    width,height,upscale_method:'lanczos',crop:'center'}};
  graph['195'].inputs.images=['9902',0];
  return graph;
}
