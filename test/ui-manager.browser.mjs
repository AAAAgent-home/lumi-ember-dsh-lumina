// Standalone synthetic browser checks. No DSH connection, no external requests or user data.
// NODE_PATH may point to an existing Playwright installation. Optional CHROME_PATH and LM_UI_OUT.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {mkdir} from 'node:fs/promises';

const root = fileURLToPath(new URL('..', import.meta.url));
const {chromium} = createRequire(import.meta.url)('playwright');
const out = process.env.LM_UI_OUT;
if (out) await mkdir(out, {recursive:true});
const browser = await chromium.launch({headless:true, executablePath:process.env.CHROME_PATH || undefined});
const errors = [];
const checks = [];
const done = text => { checks.push(text); console.log('PASS', text); };
try {
  const page = await browser.newPage({viewport:{width:1280,height:800}, locale:'zh-CN'});
  page.setDefaultTimeout(5000);
  page.on('pageerror', e => errors.push(String(e)));
  await page.route('**/*', route => route.abort());
  await page.setContent('<!doctype html><html lang=zh-CN><body><button id="from">合成桌面 · 返回焦点</button><textarea>保留草稿</textarea></body></html>');
  await page.addStyleTag({path:join(root,'assets','skin.css')});
  await page.addStyleTag({path:join(root,'assets','suite-manager.css')});
  await page.addScriptTag({path:join(root,'lib','suite-manager.js')});
  await page.evaluate(async () => {
    document.body.dataset.dshLuminaAmber = '';
    document.body.dataset.luminaTheme = 'light';
    document.querySelector('#from').focus();
    const sleep = t => new Promise(resolve => setTimeout(resolve,t));
    const workspaces = [
      {id:'soc',title:'社会学',path:'D:/synthetic/sociology'},
      {id:'fair',title:'观点极化研究',path:'D:/synthetic/sociology/fairagent'},
      {id:'deep',title:'访谈材料',path:'D:/synthetic/sociology/fairagent/deep'},
      {id:'other',title:'独立项目',path:'D:/synthetic/sociology-other'},
    ];
    const sections = [{id:'read',name:'待读'},{id:'paper',name:'论文'}];
    const tags = ['田野笔记','编码','待复核','星光'];
    const titles = ['社区访谈记录整理','试访反馈与编码修订','社区治理的讨论提纲','田野调查附录','工具运行结果','异常会话','仅包含工具记录','模拟缺失'];
    const all = Array.from({length:46}, (_,i) => ({
      id:'s'+i, title:titles[i] || '合成记录 '+i, archived:i===0 || i===3, sectionId:i%2?'read':'paper',
      tags:i===0?[tags[0],tags[2]]:i===1?[tags[1]]:i===3?[tags[3]]:[],
      projectId:workspaces[Math.min(i,3)].id, workingDirectory:'D:/synthetic/project',
      model:'合成模型',agentPreset:'standard',running:i===2,missing:i===7,createdAt:'2026-12-20T12:00:00Z',
      ...(i===45?{title:'超长标题'+'abcdefghijklmnop'.repeat(20)}:{}),
    }));
    const api = {
      async list(f) {
        window.calls.push(['list',f]);
        if(f.query==='模拟失败') throw new Error('读取失败，请重试');
        if(f.query==='慢请求') await sleep(500);
        const project = workspaces.find(w=>w.id===f.projectId);
        const rows = all.filter(row => {
          const ws = workspaces.find(w=>w.id===row.projectId);
          if (project && project.id!==row.projectId && !(f.includeDescendants && ws.path.startsWith(project.path+'/'))) return false;
          if (f.view==='archived' && !row.archived || f.view==='active' && row.archived) return false;
          if (f.sectionId && f.sectionId!==row.sectionId) return false;
          if (f.tags.length && !f.tags.some(t=>row.tags.includes(t))) return false;
          if (!f.query) return true;
          if (f.query==='星光') return ['s0','s1','s2','s3',...(f.includeTools?['s4']:[])].includes(row.id);
          return row.title.includes(f.query);
        });
        const focus = rows.findIndex(r => f.focusId===r.id);
        const offset = focus >= 0 ? Math.floor(focus/f.limit)*f.limit : f.offset;
        const sessions = rows.slice(offset,offset+f.limit).map(row => ({...row,
          matchedFields: { [['title','user','assistant','tags','tool'][Number(row.id.slice(1))]]:true },
          snippet:f.query?'合成星光命中片段':'',
        }));
        return {sessions,total:rows.length,offset,next:offset+f.limit<rows.length ? offset+f.limit:null, workspaces,sections,tags,
          coverage:{message:'检索范围 · 合成标题、正文与标签',partial:false}};
      },
      async preview(id,offset) {
        window.calls.push(['preview',id,offset]);
        if (id==='s1') await sleep(400);
        if (id==='s5') throw new Error('无法解析记录');
        const messages = id==='s6'?[]:offset?[{seq:6,role:'assistant',text:'第二页内容'}]:[
          {seq:2,role:'user',text:id==='s0'?'如何处理小组访谈中观点不一致的段落？':'用户提问 '+id,attachments:[]},
          {seq:3,role:'assistant',text:id==='s0'?'先逐条保留原话，分别记录参与者的立场。若同一段话符合多项编码，可以同时标记，并用备忘录记录分歧。':'应答 '+id+' <script>alert(1)<\/script>',attachments:id==='s0'?[{type:'image',index:1}]:[]},
        ];
        return {sessionId:id,missing:false,archived:id==='s0',messages,next:offset || id!=='s0'?null:5};
      },
      async imageURL(id,seq,index) {
        window.calls.push(['image',id,seq,index]);
        const canvas=document.createElement('canvas');
        canvas.width=480; canvas.height=150;
        const c=canvas.getContext('2d'); c.fillStyle='#e0eaed'; c.fillRect(0,0,480,150);
        c.fillStyle='#222435'; c.font='bold 16px sans-serif'; c.fillText('访谈主题分布 · 合成附件',20,30);
        [120,210,320].forEach((w,i)=>{c.fillStyle='#895027';c.fillRect(20,54+i*28,w,16);});
        return canvas.toDataURL();
      },
      async openSession(id) { window.calls.push(['open',id]); if(window.rejectOpen)throw new Error('导航不可用'); },
      async action(name,ids,options) {
        window.reviewSource=options.savedReview;
        window.calls.push(['action',name,ids,options.cutoffSeq]);
        return window.reply || {changed:false};
      },
      report(message) { window.calls.push(['report',message]); },
    };
    window.calls=[];
    window.managerApi = api;
    window.mgr = createLuminaManager(api);
    await window.mgr.open();
  });
  const shot = async name => { if (out) await page.screenshot({path:join(out,'synthetic-manager-'+name+'.png')}); };
  const row = id => page.locator('.lm-row[data-lm-session-id="'+id+'"]');
  const read = id => row(id).locator('button.lm-read').click();
  const rows = page.locator('.lm-row');
  const button = name => page.getByRole('button',{name,exact:true});
  const last = name => page.evaluate(n=>window.calls.filter(c=>c[0]===n).at(-1),name);
  const verifyCount = n => page.waitForFunction(count=>document.querySelectorAll('.lm-row').length===count,n);
  const query = page.getByRole('searchbox');
  const type = async text => { await query.fill(text); await query.press('Enter'); };
  const preview = page.locator('.lm-preview');
  const fit = async () => {
    const bad = await page.evaluate(() => [...document.querySelectorAll('.lm-panel,.lm-header,.lm-layout,.lm-results,.lm-messages,.lm-list,.lm-filters,.lm-batch,.lm-preview,.lm-saved-review,.lm-actions')]
      .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1).map(e=>[e.className,e.scrollWidth,e.clientWidth]));
    assert.deepEqual(bad,[]);
  };
  await verifyCount(40);
  assert.equal(await page.locator('.lm-image').evaluate(img=>img.naturalWidth),480);
  assert.deepEqual(await last('image'),['image','s0',3,1]);
  assert.equal(await last('action'),undefined);
  await fit(); await shot('light');
  await button('加载更多消息').click();
  assert.match(await preview.innerText(),/第二页内容/);
  assert.deepEqual(await last('preview'),['preview','s0',5]);
  done('archived image via correct ID, seq and index, read-only preview and next page');
  await read('s1'); await read('s2');
  await page.waitForTimeout(450);
  assert.match(await preview.innerText(),/应答 s2/);
  assert.equal(await preview.locator('script').count(),0);
  await preview.getByRole('button',{name:'从此处分叉'}).last().click();
  assert.deepEqual(await last('action'),['action','fork',['s2'],3]);
  done('stale preview discarded, literal markup, exact cutoff dispatch');
  await read('s5'); assert.match(await preview.innerText(),/无法解析记录/);
  await read('s6'); assert.match(await preview.innerText(),/暂无可预览/);
  await read('s7'); assert.match(await preview.innerText(),/未找到/);
  assert.equal(await button('打开会话').isDisabled(),true);
  done('failed, blank and missing previews remain distinct');
  await button('已归档').click(); await verifyCount(2);
  await button('未归档').click(); await verifyCount(40);
  await button('全部').click();
  const project = page.getByRole('combobox',{name:'所属项目'});
  await project.selectOption('soc'); await verifyCount(3);
  await page.getByLabel('含子项目').uncheck(); await verifyCount(1);
  assert.equal(await row('s0').count(),1);
  await button('重置').click(); await verifyCount(40);
  await page.getByRole('combobox',{name:'所属分区'}).selectOption('read'); await verifyCount(23);
  await page.locator('.lm-filter-details .lm-button').click();
  await page.getByLabel('编码',{exact:true}).check();
  await page.getByLabel('星光',{exact:true}).check();
  await button('应用').click(); await verifyCount(2);
  assert.equal(await row('s1').count(),1); assert.equal(await row('s3').count(),1);
  done('view switch, registered descendants, similar prefix excluded, section and multi-tag OR');
  await button('重置').click(); await type('星光'); await verifyCount(4);
  await page.getByLabel('含工具记录').check(); await verifyCount(5);
  assert.match(await row('s4').innerText(),/工具/);
  await page.evaluate(()=>document.body.dataset.luminaTheme='dark');
  await preview.locator('.lm-message').first().waitFor();
  await fit(); await shot('dark-search');
  await type('慢请求'); await type('社区访谈'); await verifyCount(1);
  await page.waitForTimeout(550); assert.equal(await rows.count(),1);
  await type('模拟失败'); await page.locator('.lm-notice').waitFor();
  assert.equal(await rows.count(),0);
  await button('重置').click(); await verifyCount(40);
  done('full-text request, opt-in tools, debounced stale search, retrieval failure and retry');
  await row('s0').getByRole('checkbox').check(); await row('s2').getByRole('checkbox').check();
  await button('下一页').click(); await verifyCount(6);
  await row('s45').getByRole('checkbox').check(); await fit();
  await page.locator('.lm-batch').getByRole('button',{name:'永久删除'}).click();
  assert.deepEqual((await last('action')).slice(0,3),['action','delete',['s0','s2','s45']]);
  assert.match(await page.locator('.lm-batch').innerText(),/已选 3 条/);
  await page.evaluate(()=>window.reply={changed:true,status:'partial',completedIds:['s0']});
  await page.locator('.lm-batch').getByRole('button',{name:'永久删除'}).click();
  assert.match(await page.locator('.lm-batch').innerText(),/已选 2 条/);
  await button('取消选择').click();
  done('cross-page selection, cancelled deletion retained, partial success keeps failures');
  await page.evaluate(()=>window.mgr.open({sessionId:'s45'}));
  assert.equal(await row('s45').locator('button[aria-current=true]').count(),1);
  await page.evaluate(()=>window.rejectOpen=true);
  await button('打开会话').click(); assert.match(await page.locator('.lm-notice').innerText(),/导航不可用/);
  await page.evaluate(()=>window.rejectOpen=false);
  await button('打开会话').click();
  assert.deepEqual(await last('open'),['open','s45']);
  assert.equal(await page.locator('.lm-manager').count(),0);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'from');
  done('deep link to later page, explicit navigation failure and exact successful open, focus restoration');
  await page.evaluate(async()=>{
    delete document.body.dataset.dshLuminaAmber;
    delete document.body.dataset.luminaTheme;
    for(let i=0;i<6;i++){ await window.mgr.open(); window.mgr.close(); }
    await window.mgr.open({view:'all'});
  });
  assert.equal(await page.locator('.lm-manager').count(),1);
  await row('s0').getByRole('checkbox').check();
  await row('s2').getByRole('checkbox').check();
  await fit(); await shot('selection');
  await button('取消选择').click();
  for (const [width,height] of [[1440,900],[1024,768],[820,600],[768,560],[760,560],[375,812],[320,560],[640,360]]) {
    await page.setViewportSize({width,height});
    await fit();
    if (width===375) {
      await shot('mobile-list');
      await button('筛选').click(); await fit(); await button('筛选').click();
      await read('s0'); await fit(); await shot('mobile-detail');
      await button('返回列表').click();
    }
  }
  await page.setViewportSize({width:1280,height:800});
  const review=button('复查删除范围'),discard=button('放弃暂存');
  await page.evaluate(async()=>{
    window.mgr.close();
    window.calls=[];
    window.reply={changed:false,status:'cancelled'};
    window.draftInfo={key:'known',count:2,expiresAt:Date.now()+86400000};
    window.managerApi.review={
      async peek(){return window.draftInfo;},
      async load(key){
        window.calls.push(['load',key]);
        if(window.stale)throw Error('暂存清单已变化，请重新核对。');
        return {ids:['s0','s2']};
      },
      async clear(key){window.calls.push(['clear',key]);window.draftInfo=null;},
    };
    await window.mgr.open({view:'all'});
  });
  await review.waitFor();
  assert.equal(await last('action'),undefined);
  assert.equal(await last('load'),undefined);
  assert.equal(await last('open'),undefined);
  assert.equal(await page.locator('.lm-row input:checked').count(),0);
  await row('s1').getByRole('checkbox').check();
  await page.setViewportSize({width:320,height:600});
  await fit();await shot('review-320');
  await review.click();
  await page.waitForFunction(()=>document.activeElement?.textContent==='复查删除范围');
  assert.deepEqual(await last('load'),['load','known']);
  assert.deepEqual((await last('action')).slice(0,3),['action','delete',['s0','s2']]);
  assert.equal(await page.evaluate(()=>window.reviewSource),true);
  assert.ok(await row('s1').getByRole('checkbox').isChecked());
  await page.evaluate(()=>{window.stale=true;window.calls=[];});
  await review.click();
  await page.getByText(/暂存清单已变化/).waitFor();
  assert.equal(await last('action'),undefined);
  await discard.click();
  await review.waitFor({state:'hidden'});
  assert.deepEqual(await last('clear'),['clear','known']);
  assert.equal(await last('action'),undefined);
  assert.ok(await row('s1').getByRole('checkbox').isChecked());
  assert.ok(await query.evaluate(q=>q===document.activeElement));
  await page.setViewportSize({width:1280,height:800});
  await button('取消选择').click();
  done('no implicit restore, scoped review, separate live checkboxes, stale draft and focus at 320px');
  await page.evaluate(()=>window.mgr.open({sessionId:'unregistered'}));
  assert.match(await page.locator('.lm-notice').innerText(),/找不到/);
  assert.equal(await page.locator('.lm-read[aria-current=true]').count(),0);
  await page.evaluate(()=>window.mgr.dispose());
  assert.equal(await page.locator('.lm-manager').count(),0);
  assert.equal(await page.locator('textarea').inputValue(),'保留草稿');
  assert.deepEqual(errors,[]);
  done('8 viewport sizes, skin off, repeated mount/dispose, missing target not substituted, draft preserved');
  console.log(JSON.stringify({checks:checks.length,errors,scope:'Chromium UI with synthetic API only'}));
} finally { await browser.close(); }
