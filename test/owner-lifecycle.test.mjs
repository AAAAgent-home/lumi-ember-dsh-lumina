// Integration at the authenticated command boundary with a synthetic domain.
// No Desktop identity, renderer, online lookup or user profile is involved.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createOwnerHandler,SUITE_ROUTE} from '../suite/server.js';
import {SUITE_VERSION} from '../suite/model.js';

function owner(open){
  const handler=createOwnerHandler({get:key=>{
    if(key==='storageDomain')return {open};
    throw Error('Unexpected service '+key);
  }});
  async function call(op,args={}){
    const response=await handler(new Request('https://example.invalid'+SUITE_ROUTE,{
      method:'POST',headers:{'content-type':'application/json','x-lumina-suite':SUITE_VERSION},
      body:JSON.stringify({op,args}),
    }));
    return response.json();
  }
  return {handler,call};
}

test('owner awaits independent update, preset and selection disposers exactly once even on a rejected close',async()=>{
  const started=[],hold=Promise.withResolvers();
  const {handler,call}=owner(async({name,global})=>({
    global:{get:()=>structuredClone(global.initial)},
    close:async()=>{
      started.push(name);
      if(name==='lumina_updates')await hold.promise;
      if(name==='lumina_suite')throw Error('synthetic close');
    },
  }));
  assert.equal((await call('settings')).ok,true);
  assert.equal((await call('reviewPeek')).ok,true);
  assert.equal((await call('updates',{action:'status'})).ok,true);
  const p=handler.dispose();
  assert.equal(handler.dispose(),p);
  let settled=false;
  const verified=assert.rejects(p,/synthetic close/).finally(()=>{settled=true;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(started.sort(),['lumina_review','lumina_suite','lumina_updates']);
  assert.equal(settled,false);
  hold.resolve();await verified;
  assert.equal(settled,true);
});

test('update status survives a preset read error and a later manual settings retry',async()=>{
  let fail=true;
  const {handler,call}=owner(async({name,global})=>{
    if(name==='lumina_suite'&&fail)throw Error('synthetic startup failure');
    return {global:{get:()=>structuredClone(global.initial)},close:async()=>{}};
  });
  try{
    assert.equal((await call('settings')).code,'settings/read');
    const status=await call('updates',{action:'status'});
    assert.equal(status.ok,true);
    assert.equal(status.result.current,SUITE_VERSION);
    assert.equal(status.result.mode,'check');
    fail=false;
    assert.equal((await call('settings')).ok,true);
  }finally{await handler.dispose();}
});
