// Network-free model data for exercising the stock DSH Messages client.
// The socket only accepts a reserved lab credential and a fixed test phrase.
// Never record prompts, tool definitions, headers, or credentials.
import {createServer} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

export async function serveMessages(lab,note) {
  const config=readFileSync(join(lab.profile,'cordis.patch.yml'),'utf8');
  assert.equal(config.match(/baseURL:/g)?.length,1);
  assert.equal(config.match(/id: llm-deepseek/g)?.length,1);
  assert.ok(config.includes("baseURL: 'http://127.0.0.1:35819/'"));
  const started=new Set(),finished=new Set();
  let release;
  const gate=new Promise(r=>{release=r;});
  let n=0;
  const http=createServer(async(req,res)=>{
    try {
      const route=req.url==='/v1/messages'&&req.method==='POST';
      const allowed=req.headers['x-api-key']==='lumina-isolated-dummy-not-a-credential';
      if(!route||!allowed||req.socket.remoteAddress!=='127.0.0.1'){
        note('offline-rejected',{route,expectedLabHeader:allowed});res.writeHead(403).end();return;
      }
      let raw='';
      req.setEncoding('utf8');
      for await(const part of req){raw+=part;if(raw.length>6e6)throw Error('payload');}
      const message=JSON.parse(raw);
      const words=JSON.stringify(message.messages?.at(-1)?.content||'');
      const tag=words.match(/\bLM-TEST-(MAIN|WINDOW|LITE|SECOND|LATER)\b/)?.[1];
      if(!tag||started.has(tag)){
        note('offline-refused',{duplicate:!!tag});res.writeHead(400).end();return;
      }
      const text='隔离回执 · '+tag+' · 仅作联通测试';
      const reply={id:'msg_lab_'+String(++n),type:'message',role:'assistant',model:message.model,content:[],
        stop_reason:null,stop_sequence:null,usage:{input_tokens:12,output_tokens:1}};
      const event=(type,props)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...props})+'\n\n');
      if(message.stream){
        res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-store'});
        event('message_start',{message:reply});
        event('content_block_start',{index:0,content_block:{type:'text',text:''}});
      }
      started.add(tag);
      note('offline-start',{tag,stream:!!message.stream});
      if(tag==='MAIN'){
        const timeout=AbortSignal.timeout(105000);
        await Promise.race([gate,new Promise(r=>timeout.addEventListener('abort',r,{once:true}))]);
      }else await wait(950);
      if(res.destroyed){note('offline-closed',{tag});return;}
      if(message.stream){
        event('content_block_delta',{index:0,delta:{type:'text_delta',text}});
        event('content_block_stop',{index:0});
        event('message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:20}});
        event('message_stop',{});
        res.end();
      }else{
        res.writeHead(200,{'Content-Type':'application/json'});
        res.end(JSON.stringify({...reply,stop_reason:'end_turn',content:[{type:'text',text}]}));
      }
      finished.add(tag);note('offline-done',{tag});
    }catch{note('offline-parse-error');res.destroy();}
  });
  await new Promise((r,j)=>{http.once('error',j);http.listen(35819,'127.0.0.1',r);});
  return {started,finished,release,async close(){
    release();
    const done=new Promise(r=>http.close(r));
    http.closeAllConnections();await done;
  }};
}
