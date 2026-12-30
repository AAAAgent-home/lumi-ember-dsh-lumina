import test from 'node:test';
import assert from 'node:assert/strict';
import {createPreferences,initialState,editSettings} from '../suite/preferences.js';
import {SUITE_VERSION} from '../suite/model.js';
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
  return {create,fail:v=>fail=v,set:v=>saved=v,stored:()=>structuredClone(saved),writes:()=>writes,closed:()=>closed};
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

function savedProfile(version) {
  let state=editSettings(initialState(),{op:'set',revision:0,id:'worktree',value:false});
  state=editSettings(state,{op:'motion',revision:1,value:'reduced'});
  state=editSettings(state,{op:'save',name:'我的研究',revision:2});
  state=editSettings(state,{op:'apply',id:'custom-1',revision:3});
  state.registry.suiteVersion=version;
  state.metaRevision=7;
  state.meta={sections:[{id:'s1',name:'田野手记',collapsed:true}],collapsed:['project-1'],
    sessions:{'session-1':{sectionId:'s1',tags:['核对','已看']}}};
  return state;
}
for(const version of ['0.0.1-alpha','0.0.1-alpha.1','0.0.1-beta','0.0.1-beta.1','0.0.1-beta.2','0.0.1-beta.3']){
  for(const first of ['settings','classification']){
    test('format 1 '+version+' preserves presets, tags and sections on '+first+' first',async()=>{
      const db=lab(),old=savedProfile(version),original=structuredClone(old);
      db.set(old);
      const s=db.create(),before=await s.settings();
      assert.equal(before.active.name,'我的研究');
      assert.equal(before.active.modified,false);
      assert.equal(before.modules.worktree,false);
      assert.equal(before.modules.multiWindow,true);
      assert.equal(before.motion,'reduced');
      assert.deepEqual(await s.getMeta(),old.meta);
      assert.deepEqual(await s.revisions(),{revision:4,metaRevision:7});
      assert.deepEqual(db.stored(),original);assert.equal(db.writes(),0);
      await assert.rejects(s.changeSettings({op:'motion',value:'off',revision:0}),{code:'settings/conflict'});
      assert.deepEqual(db.stored(),original);assert.equal(db.writes(),0);
      const change=()=>s.changeSettings({op:'set',revision:4,id:'sidebar',value:false});
      const classify=()=>s.updateMeta(m=>({...m,collapsed:['project-1','project-2']}));
      const actions=first==='settings'?[change,classify]:[classify,change];
      db.fail(true);await assert.rejects(actions[0](),/full/);db.fail(false);
      assert.deepEqual(db.stored(),original);assert.equal(db.writes(),0);
      await actions[0]();assert.equal(db.stored().registry.suiteVersion,SUITE_VERSION);
      await actions[1]();await s.close();
      const reopened=db.create(),after=await reopened.settings();
      assert.equal(after.modules.sidebar,false);assert.equal(after.modules.worktree,false);
      assert.equal(after.active.name,'我的研究');assert.equal(after.active.modified,true);
      assert.deepEqual(after.presets,before.presets);assert.equal(after.motion,'reduced');
      assert.deepEqual(await reopened.getMeta(),{...original.meta,collapsed:['project-1','project-2']});
      assert.deepEqual(await reopened.revisions(),{revision:5,metaRevision:8});
      assert.equal(db.writes(),2);assert.deepEqual(old,original);
      await reopened.close();
    });
  }
}
test('unrecognized writers and damaged format-1 records block every mutation without repair or reset',async()=>{
  for(const change of [
    s=>s.registry.suiteVersion='0.0.1-beta.99999',s=>s.registry.suiteVersion='9.0.0',
    s=>s.registry.suiteVersion='other',s=>delete s.registry.suiteVersion,
    s=>s.registry.suiteVersion=null,s=>s.format=2,s=>s.meta.sessions['session-1'].tags=[null],
    s=>s.registry.presets[0].switches.manager=1,s=>delete s.registry.baseline.multiWindow,
    s=>s.registry.switches.newModule=true,
  ]){
    const db=lab(),input=savedProfile('0.0.1-alpha');change(input);db.set(input);
    const original=structuredClone(input),s=db.create();
    await assert.rejects(s.settings(),{code:'settings/read'});
    await assert.rejects(s.changeSettings({op:'apply',id:'full',revision:4}));
    await assert.rejects(s.updateMeta(()=>{throw Error('invalid input reached transform');}),{code:'settings/read'});
    assert.equal(db.writes(),0);assert.deepEqual(db.stored(),original);
    await s.close();
  }
});
test('an incompatible replacement after open cannot be rewritten by a settings or meta change',async()=>{
  const db=lab(),s=db.create();await s.settings();
  const original=savedProfile('9.0.0');db.set(structuredClone(original));
  await assert.rejects(s.changeSettings({op:'apply',id:'full',revision:4}),{code:'settings/format'});
  await assert.rejects(s.updateMeta(m=>m),{code:'settings/format'});
  assert.deepEqual(db.stored(),original);assert.equal(db.writes(),0);
});
