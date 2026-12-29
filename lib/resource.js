import {stat,open} from 'node:fs/promises';
import {Readable} from 'node:stream';
export function staticResource(base,root,files){
 return async request=>{
  if(!['GET','HEAD'].includes(request.method))return new Response(null,{status:405,headers:{Allow:'GET, HEAD'}});
  const path=new URL(request.url).pathname,name=path.slice(base.length);
  if(!path.startsWith(base)||!files.has(name))return new Response(null,{status:404});
  let handle;
  try{
   request.signal.throwIfAborted();const url=new URL(name,root);const info=await stat(url);
   let start=0,end=info.size-1,status=200;
   const headers={'Content-Type':files.get(name),'X-Content-Type-Options':'nosniff','Cache-Control':'no-cache','Accept-Ranges':'bytes'};
   const range=request.headers.get('range');
   if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);let valid=!!m&&(m[1]!==''||m[2]!=='');
    if(valid){if(m[1]===''){const suffix=Number(m[2]);valid=Number.isSafeInteger(suffix)&&suffix>0;start=Math.max(0,info.size-suffix);}else{start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),end):end;}valid=valid&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<info.size&&end>=start;}
    if(!valid)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${info.size}`}});
    status=206;headers['Content-Range']=`bytes ${start}-${end}/${info.size}`;
   }
   headers['Content-Length']=String(Math.max(0,end-start+1));
   if(request.method==='HEAD'||info.size===0)return new Response(null,{status,headers});
   handle=await open(url,'r');const stream=handle.createReadStream({start,end,autoClose:true,signal:request.signal});handle=null;
   return new Response(Readable.toWeb(stream),{status,headers});
  }catch(error){await handle?.close();if(error.name==='AbortError')throw error;return new Response(null,{status:error.code==='ENOENT'?404:500});}
 };
}
