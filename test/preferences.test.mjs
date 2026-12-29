import test from 'node:test';
import assert from 'node:assert/strict';
import {createPreferences,initialState} from '../suite/preferences.js';
import {createConfirmations} from '../suite/confirmation.js';
const lab=()=>{
  let saved,fail=false,writes=0,closed=0;
  const create=()=>createPreferences({get:name=>{
    assert.equal(name,'storageDomain');
    return {open:async spec=>{
      assert.equal(spec.name,'lumina_suite');
      const first=saved?spec.global.schema.parse(saved):spec.global.initial;
      return {global:{get:()=>saved||first,set:async value=>{
        if(fail)throw Error('full');saved=structuredClone(value);writes++;
      }},close:async()=>{closed++;}};
    }};
  }});
  return {create,fail:v=>fail=v,set:v=>saved=v,writes:()=>writes,closed:()=>closed};
};
test('reads do not materialize the store and legacy skin selection survives first save',async()=>{
  const db=lab(),s=db.create();
  assert.equal((await s.settings()).presets.length,4);assert.equal(db.writes(),0);
  await s.changeSettings({op:'motion',value:'reduced',revision:0,legacyAppearance:false});
  assert.equal(await s.enabled('appearance'),false);await s.close();
  const reopened=await db.create().settings();
  assert.equal(reopened.motion,'reduced');assert.equal(reopened.modules.manager,true);
  assert.equal(reopened.modules.appearance,false);assert.equal(db.closed(),1);
});
test('custom presets survive CRUD, differences, stale updates and reload',async()=>{
  const db=lab(),s=db.create();
  let snap=await s.settings();
  const change=async(op,id,value,name)=>snap=await s.changeSettings({op,id,value,name,revision:snap.revision});
  await change('apply','lightweight');
  await change('set','worktree',true);assert.equal(snap.active.modified,true);
  await change('save',null,null,'我的组合');await change('apply','custom-1');
  await change('set','sidebar',true);assert.equal(snap.active.modified,true);
  await change('update','custom-1');assert.equal(snap.active.modified,false);
  await change('copy','custom-1',null,'副本');await change('rename','custom-2',null,'原生加管理');
  await assert.rejects(change('rename','custom-2',null,'完整流眄'));
  await assert.rejects(change('delete','full'));
  await assert.rejects(s.changeSettings({op:'apply',id:'full',revision:0}),{status:409});
  const modules=snap.modules;await change('delete','custom-1');
  assert.deepEqual(modules,snap.modules);assert.equal(snap.active.presetId,null);
  await s.close();assert.deepEqual(await db.create().settings(),snap);
});
test('queued writers retain concurrent classifications, reject stale presets, recover after a failed write',async()=>{
  const db=lab(),s=db.create();
  const change=()=>s.changeSettings({op:'apply',id:'skinOnly',revision:0});
  const results=await Promise.allSettled([change(),s.updateMeta(m=>{m.collapsed=['p1'];return m;}),change()]);
  assert.deepEqual(results.map(r=>r.status),['fulfilled','fulfilled','rejected']);
  db.fail(true);await assert.rejects(s.updateMeta(m=>{m.collapsed=[];return m;}));db.fail(false);
  assert.deepEqual((await s.getMeta()).collapsed,['p1']);
  await s.updateMeta(m=>({...m,sections:[{id:'s1',name:'阅读',collapsed:false}]}));
  assert.deepEqual(await s.revisions(),{revision:1,metaRevision:2});
  assert.equal(await s.enabled('manager'),false);assert.equal(db.writes(),3);
});
test('malformed data stays untouched',async()=>{
  const db=lab(),s=db.create();db.set({...initialState(),meta:{broken:true}});
  await assert.rejects(s.settings(),{code:'settings/read'});
  await assert.rejects(s.changeSettings({op:'apply',id:'full',revision:0}));
  assert.equal(db.writes(),0);
});
test('host confirmations require exact ID order, type, lifespan, explicit yes and a single claim',()=>{
  let t=1;const guard=createConfirmations({ttl:15,max:2,now:()=>t}),plan={a:1},ids=['p','c'];
  const next=()=>({...guard.issue('del',plan,ids),confirmed:true,targetIds:ids});
  for(const invalid of [{confirmed:1},{confirmed:'true'},{confirmed:undefined},{targetIds:['c','p']},{targetIds:[]}]){
    const good=next();assert.throws(()=>guard.claim('del',{...good,...invalid}));assert.throws(()=>guard.claim('del',good));
  }
  assert.throws(()=>guard.claim('move',next()));
  const expired=next();t+=15;assert.throws(()=>guard.claim('del',expired));
  const gone=next();guard.cancel(gone.token);assert.throws(()=>guard.claim('del',gone));
  const evicted=next();next();const good=next();assert.throws(()=>guard.claim('del',evicted));
  assert.equal(guard.claim('del',good),plan);assert.throws(()=>guard.claim('del',good));
  const last=next();guard.dispose();assert.throws(()=>guard.claim('del',last));
});
