/*
 * DSH settings.section 内容，由宿主负责导航、滚动、关闭和弹层。
 * 先展示当前组合和应用差异，再列实际开关，末尾提供动效与旧工具入口。
 * 主操作只留给应用或编辑确认。使用 --lumina-*、--dsw-alias-* 和原生设置行尺寸。
 */
function createLuminaSettings(api) {
  const {createElement:h,useId,useState,useRef,useEffect,useLayoutEffect} = api.React;
  const hints = {
    appearance:'切换琥珀皮肤与 DSH 原生外观。',
    mascot:'显示桌宠，保留原有衣装和角色设置。',
    sidebar:'按项目层级和自定义分区整理会话。关闭后恢复原生侧栏。',
    manager:'检索、预览并批量整理会话，包括归档记录。',
    contextMenu:'为右键和省略号菜单添加复制、分类、分叉等操作。',
    multiWindow:'按需开启独立工作区。关掉此项不会关闭现有窗口。',
    worktree:'在独立的 Git 工作树中分叉会话和迁移改动。',
  };
  const motionChoices = [['auto','跟随系统'],['reduced','减弱'],['off','关闭']];
  const confirmNames = {save:'保存预设',copy:'保存副本',rename:'确认改名',update:'确认更新',delete:'确认删除'};
  const isNaming = op => ['save','copy','rename'].includes(op);
  const text = err => String(err?.message || err || '设置未能保存，请重试。');
  const fingerprint = p => p ? JSON.stringify([p.id,p.name,p.builtin,p.switches]) : '';

  function UpdatePanel(){
    const [data,setData]=useState(null),[running,setRunning]=useState('');
    const [confirm,setConfirm]=useState(null),[error,setError]=useState('');
    const active=useRef(false),serial=useRef(0);
    async function send(action='status',fields={}){
      const id=++serial.current;
      setRunning(action); setError(''); setConfirm(null);
      try{
        const next=await api.updates({action,...fields});
        if(active.current&&id===serial.current)setData(next);
      }catch(e){
        if(active.current&&id===serial.current)setError(action==='install'
          ?'插件可能正在重新加载。请在 DSH 插件页核对已安装的版本。':text(e));
      }finally{if(active.current&&id===serial.current)setRunning('');}
    }
    useEffect(()=>{
      active.current=true; send();
      return ()=>{active.current=false;serial.current++;};
    },[]);
    useEffect(()=>{
      if(!data?.installing&&!data?.checking)return;
      const timer=setTimeout(()=>send(),2500);return ()=>clearTimeout(timer);
    },[data]);
    const remote=data?.source==='github';
    const labels={github:'GitHub 固定提交',local:'本地或其他来源',unavailable:'等待插件重新加载',unsupported:'当前宿主不支持更新'};
    const busy=!!running||data?.checking||data?.installing, locked=busy||data?.restart;
    const control=(label,click,disabled=false,more={})=>h('button',{type:'button',className:'lm-set-button',onClick:click,disabled:!!disabled,...more},label);
    const sourceMsg=!remote&&data?.source==='local'?'当前为离线包或开发目录。可检查版本，切换到 GitHub 固定提交后才能自动安装。':'';
    const choice=mode=>mode==='auto'?setConfirm({mode}):send('set',{mode,revision:data.revision});
    return h('section',{className:'lm-set-group lm-release','aria-label':'版本与更新'},
      h('div',{className:'lm-set-heading'},h('h3',null,'版本与更新'),
        data&&h('span',{className:'lm-set-muted'},labels[data.source])),
      h('div',{className:'lm-set-pane'},
        h('div',{className:'lm-set-row'},
          h('div',{className:'lm-set-caption'},
            h('strong',null,'流眄 '+(data?.current||luminaSuiteVersion)),
            h('p',{className:'lm-set-muted'},data?.checkedAt?'上次成功检查 '+new Date(data.checkedAt).toLocaleString():'从 GitHub 检查兼容的正式版和 Beta 版本。'),
            sourceMsg&&h('p',{className:'lm-set-muted'},sourceMsg)),
          control(running==='check'?'检查中…':'检查更新',()=>send('check'),locked||!!confirm)),
        remote && h('div',{className:'lm-set-row lm-set-motion'},
          h('div',{className:'lm-set-caption'},h('strong',null,'自动更新'),
            h('p',{className:'lm-set-muted'},'启动约一分钟后检查，之后每 12 小时检查。只向 GitHub 请求公开版本信息，不上传会话。')),
          h('div',{className:'lm-set-segments',role:'group','aria-label':'更新方式'},
            [['off','手动'],['check','仅检查'],['auto','自动安装']].map(([v,label])=>
              control(label,()=>choice(v),locked||!!confirm,{key:v,'aria-pressed':data.mode===v})))),
        (busy||data?.message||error||data?.candidate||confirm) && h('div',{className:'lm-set-row lm-release-message'},
          h('div',{className:'lm-set-caption'},
            data?.candidate&&h('strong',null,'可更新到 '+data.candidate.version+' · '+data.candidate.commit.slice(0,7)),
            h('p',{className:error?'lm-set-error':'lm-set-muted',role:error?'alert':'status'},
              error||(running==='install'||data?.installing?'正在更新，请保持 DSH 开启…':running==='check'?'正在核对发布标签和兼容性…':data?.message||'')),
            confirm&&h('p',{className:'lm-set-muted'},confirm.mode
              ?'确认后将允许流眄在空闲时自动安装此仓库的兼容版本。更新时插件可能重新加载，不会强制重启 DSH。'
              :'请先保存草稿并关闭副窗。DSH 将从 GitHub 安装此版本，期间可能重新加载插件。')),
          h('div',{className:'lm-set-actions'},
            confirm?[
              control('取消',()=>setConfirm(null),busy,{key:'cancel'}),
              control(confirm.mode?'允许自动安装':'确认更新',()=>confirm.mode
                ?send('set',{mode:'auto',revision:data.revision,confirmed:true})
                :send('install',{...confirm,confirmed:true}),locked,{key:'ok'})
            ]:remote&&data.candidate&&control('安装更新',()=>setConfirm(data.candidate),locked)))));
  }

  return function LuminaSettings({close,feature} = {}) {
    const uid = useId();
    const [state,setState] = useState(() => api.getSettings());
    const [windowStyle,setWindowStyle]=useState(()=>{
      try { return localStorage.getItem('lumina:window-style:v1')==='compact'?'compact':'workspace'; }
      catch {return 'workspace';}
    });
    const [selected,setSelected] = useState('');
    const [draft,setDraft] = useState(null);
    const [notice,setNotice] = useState(null);
    const [saving,setSaving] = useState(false);
    const root = useRef(null), nameInput = useRef(null), selector = useRef(null);
    const editorFocus = useRef(null), busy = useRef(false), mounted = useRef(false);
    const ready = !!state?.modules && !state.error;
    useEffect(() => {
      mounted.current = true;
      const sync = () => {
        if (mounted.current) {
          setState(api.getSettings());
          setNotice(null);
        }
      };
      const unsubscribe = api.subscribeSettings(sync);
      sync(); // Catch changes between initial render and subscription.
      return () => { mounted.current = false; unsubscribe?.(); };
    },[]);
    useLayoutEffect(() => {
      if (!feature || !ready) return;
      // The host sets panel focus during mount. Position after its initial autofocus.
      const id = requestAnimationFrame(() => {
        const rows = root.current?.querySelectorAll('[data-lm-feature]') || [];
        const row = Array.from(rows).find(item=>item.dataset.lmFeature === feature);
        row?.querySelector('[role=switch]')?.focus({preventScroll:true});
        row?.scrollIntoView({block:'nearest',inline:'nearest'});
      });
      return () => cancelAnimationFrame(id);
    },[feature,ready]);
    useLayoutEffect(() => {
      if (!draft) return;
      const focus = isNaming(draft.op) ? nameInput.current : editorFocus.current;
      focus?.focus();
      nameInput.current?.select();
    },[draft?.op,draft?.id]);
    if (!ready) {
      async function retry(){
        if(busy.current)return;
        busy.current=true;setSaving(true);setNotice(null);
        try{await api.retrySettings();}
        catch(error){if(mounted.current)setNotice({text:text(error)});}
        finally{busy.current=false;if(mounted.current)setSaving(false);}
      }
      // Update preferences live in a separate domain. An unreadable preset
      // must not hide the means to check for a compatible repair.
      return h('section',{className:'lm-settings','aria-busy':saving},
        h('p',{className:state?.error ? 'lm-set-error' : 'lm-set-muted',role:state?.error ? 'alert' : 'status'},
          notice?.text || state?.error || '正在读取流眄设置…'),
        state?.error&&api.retrySettings&&h('button',{className:'lm-set-button',type:'button',disabled:saving,onClick:retry},
          saving?'正在重试…':'重新读取设置'),
        state?.error&&api.updates&&h(UpdatePanel));
    }

    const {modules,definitions,presets,active,motion,revision} = state;
    const byId = id => presets.find(p=>p.id===id);
    const choice = draft?.id || selected ? byId(draft?.id || selected) : byId(active?.presetId) || presets[0];
    const source = draft?.id ? byId(draft.id) : null;
    const changedSource = !!draft?.id && fingerprint(source) !== draft.original;
    const changes = choice ? definitions.filter(d=>modules[d.id] !== choice.switches[d.id]) : [];
    const count = definitions.filter(d=>modules[d.id]).length;
    const hasName = draft && isNaming(draft.op);
    const name = draft?.name?.trim() || '';
    const duplicate = hasName && presets.some(p=>p.name === name && !(draft.op === 'rename' && p.id === draft.id));
    const blocked = changedSource || (hasName && (!name || duplicate || (draft.op === 'rename' && source?.name === name)));
    const stale = '设置已在其他窗口更新。请核对当前状态后再操作。';

    function report(where,message,error=false) {
      if (mounted.current) setNotice({where,message,error});
    }
    function message(where) {
      if (notice?.where !== where) return null;
      return h('p',{role:notice.error ? 'alert' : 'status',className:notice.error ? 'lm-set-error' : 'lm-set-feedback'},notice.message);
    }
    function button(label,click,cls='',options={}) {
      return h('button',{type:'button',className:'lm-set-button '+cls,'aria-disabled':saving || undefined,
        onClick:e=>{ if (!busy.current) click(e); },...options},label);
    }
    function restoreFocus() {
      requestAnimationFrame(()=>{ if (mounted.current) selector.current?.focus({preventScroll:true}); });
    }
    async function change(payload,where,success,finish) {
      if (busy.current) return;
      const current = api.getSettings();
      if (!current?.modules || current.revision !== revision) {
        setState(current);
        report(where,stale,true);
        return;
      }
      busy.current = true;
      setSaving(true);
      setNotice(null);
      try {
        const result = await api.changeSettings({...payload,revision});
        if (!mounted.current) return;
        const next = api.getSettings() || result;
        setState(next);
        if (result?.error || next?.error) throw new Error(result?.error || next.error);
        finish?.(next);
        if (success) report(where,success);
      } catch (err) {
        if (mounted.current) {
          const latest = api.getSettings();
          if (latest?.modules) setState(latest);
          report(where,text(err),true);
        }
      } finally {
        busy.current = false;
        if (mounted.current) setSaving(false);
      }
    }
    function toggle(def,value,where=def.id) {
      // The host is authoritative. Keep the previous checked state until it accepts this revision.
      change({op:'set',id:def.id,value},where,null);
    }
    async function leave(open) {
      try {
        close?.();
        await open();
      } catch (err) {
        if (mounted.current) report('tools',text(err),true);
        api.report?.(text(err));
      }
    }
    function start(op) {
      if (draft || (op !== 'save' && !choice)) return;
      if (choice?.builtin && ['rename','update','delete'].includes(op)) return;
      setNotice(null);
      const target = op === 'save' ? null : choice;
      let value = op === 'rename' ? target.name : '';
      if (op === 'copy') {
        value = target.name + '（副本）';
        let k = 2;
        while (presets.some(p=>p.name===value)) value = target.name + '（副本 ' + k++ + '）';
      }
      setDraft({op,id:target?.id,original:fingerprint(target),name:value,before:JSON.stringify(modules)});
    }
    function cancel() {
      if (busy.current) return;
      setDraft(null);
      setNotice(null);
      restoreFocus();
    }
    function commit(event) {
      event.preventDefault();
      if (!draft || blocked || busy.current) return;
      const {op,id} = draft;
      const payload = {op,...(id ? {id} : {}),...(hasName ? {name} : {})};
      const response = {
        save:'已另存当前开关，应用后即可切换到新预设。',
        copy:'已创建副本，当前开关保持不变。',
        rename:'预设已改名。',update:'预设已更新。',delete:'预设已删除，当前开关保持不变。',
      };
      change(payload,'preset',response[op],next=>{
        setDraft(null);
        if (op === 'delete') setSelected('');
        else if (hasName) setSelected(next.presets.find(p=>p.name === name)?.id || '');
        restoreFocus();
      });
    }
    function editor() {
      const {op} = draft;
      const title = {
        save:'把当前开关另存为预设',copy:'复制「'+source?.name+'」',rename:'为「'+source?.name+'」改名',
        update:'用当前开关更新「'+source?.name+'」？',delete:'删除「'+source?.name+'」？',
      };
      return h('form',{className:'lm-set-editor','data-lm-edit':op,onSubmit:commit,
        onKeyDown:e=>{
          if (e.key==='Escape' && !e.nativeEvent?.isComposing) {
            e.stopPropagation();
            e.preventDefault();
            cancel();
          }
        }},
        h('strong',null,changedSource ? '原预设已变化' : title[op]),
        changedSource && h('p',{role:'alert',className:'lm-set-error'},'预设已在其他窗口改动或删除。请取消并重新选择。'),
        hasName && h('input',{type:'text',ref:nameInput,value:draft.name,'aria-label':'预设名称',
          autoComplete:'off',placeholder:'输入预设名称',readOnly:saving,'aria-invalid':duplicate || undefined,
          onChange:e=>{setDraft({...draft,name:e.target.value});setNotice(null);}}),
        duplicate && h('p',{className:'lm-set-error',role:'alert'},'此名称已被使用，请换一个名称。'),
        op === 'delete' && h('p',null,'只删除这套组合，当前开关、会话和工作树都将保留。'),
        op === 'update' && !changedSource && h('p',null,'将覆盖预设中的开关组合。'),
        ['save','update'].includes(op) && draft.before !== JSON.stringify(modules) &&
          h('p',{role:'status'},'编辑期间开关有变化，保存时使用当前开关。'),
        h('div',{className:'lm-set-actions'},
          button('取消',cancel,'',{ref:editorFocus}),
          h('button',{type:'submit',disabled:!!blocked || saving,
            className:'lm-set-button lm-set-primary'+(op==='delete' ? ' lm-set-destroy' : '')},confirmNames[op])));
    }
    function diff() {
      if (!choice || draft?.op==='delete' || draft?.op==='rename') return null;
      const savingSource = draft?.op === 'update';
      const values = savingSource || draft?.op === 'save' ? modules : choice.switches;
      const all = draft?.op === 'save' || draft?.op === 'copy';
      const items = all ? definitions : changes;
      if (!items.length) return h('p',{className:'lm-set-muted'},'与当前开关一致。');
      const labels = value => items.filter(d=>values[d.id] === value).map(d=>d.label).join('、');
      const on = labels(true), off = labels(false);
      return h('div',{className:'lm-set-diff','aria-live':'polite'},
        on && h('p',null,h('strong',null,all ? '已开启' : '将开启'),h('span',null,on)),
        off && h('p',null,h('strong',null,all ? '已关闭' : '将关闭'),h('span',null,off)));
    }

    function presetSection() {
      const options = builtin => {
        const entries = presets.filter(p=>!!p.builtin===builtin);
        return entries.length ? h('optgroup',{label:builtin ? '内置预设 · 只读' : '自定义预设'},
          entries.map(p=>h('option',{key:p.id,value:p.id},p.name))) : null;
      };
      const activeChoice = active?.presetId === choice?.id;
      return h('section',{className:'lm-set-group','aria-label':'功能预设'},
        h('div',{className:'lm-set-heading'},
          h('h3',null,'功能预设'),
          h('div',{className:'lm-set-active'},h('span',null,active?.name ? '当前使用 '+active.name : '当前为手动设置'),
            active?.modified && h('strong',null,'已修改'))),
        h('div',{className:'lm-set-pane lm-set-presets'},
          h('div',{className:'lm-set-pick'},
            h('select',{ref:selector,'aria-label':'选择功能预设',value:choice?.id || '',disabled:saving || !!draft,
              title:choice?.name,onChange:e=>{setSelected(e.target.value);setNotice(null);}},
              !choice && h('option',{value:'',disabled:true},'预设已删除，请重新选择'),
              options(true),options(false)),
            !draft && button('应用预设',()=>change({op:'apply',id:choice.id},'preset','已应用「'+choice.name+'」。',()=>setSelected('')),
              'lm-set-primary',{disabled:!choice || (activeChoice && !changes.length && !active?.modified)})),
          !changedSource && diff(),
          draft ? editor() : h('div',{className:'lm-set-actions'},
            button('另存当前开关',()=>start('save')),
            choice && button('复制预设',()=>start('copy')),
            choice && !choice.builtin && button('改名',()=>start('rename')),
            choice && !choice.builtin && button('更新预设',()=>start('update'),'',{disabled:!changes.length}),
            choice && !choice.builtin && button('删除预设',()=>start('delete'),'lm-set-danger')),
          message('preset')),
        h('p',{className:'lm-set-muted'},'仅保存模块开关。动效偏好、模型、Agent 预设及数据保护设置保持不变。'));
    }
    function row(def) {
      const {id,label,dependsOn=[]} = def;
      const on = modules[id] === true;
      const hint = uid+'-hint-'+id;
      const needs = on ? definitions.filter(d=>dependsOn.includes(d.id) && !modules[d.id]) : [];
      return h('div',{key:id,'data-lm-feature':id,'data-lm-target':id===feature ? '' : undefined,className:'lm-set-row'},
        h('div',{className:'lm-set-caption'},
          h('strong',null,label),
          h('p',{id:hint,className:'lm-set-muted'},hints[id]),
          needs.map(dep=>h('div',{key:dep.id,className:'lm-set-need'},
            h('span',null,'右键入口需要'+dep.label+'。'),
            button('启用'+dep.label,()=>toggle(dep,true,id),'lm-set-link'))),
          message(id)),
        h('button',{type:'button',role:'switch',className:'lm-set-toggle',
          'aria-label':label,'aria-checked':on,'aria-describedby':hint,'aria-disabled':saving || undefined,
          onClick:()=>toggle(def,!on)},
          h('span',{className:'lm-set-track','aria-hidden':true},h('i'))));
    }
    function otherTools() {
      return h('section',{className:'lm-set-group','aria-label':'动效与工具'},
        h('h3',null,'动效与工具'),
        h('div',{className:'lm-set-pane'},
          h('div',{className:'lm-set-row lm-set-motion'},
            h('div',{className:'lm-set-caption'},
              h('strong',null,'界面动效'),
              h('p',{className:'lm-set-muted'},'跟随系统时，读取系统的“减少动态效果”设置。'),
              message('motion')),
            h('div',{className:'lm-set-segments',role:'radiogroup','aria-label':'界面动效'},
              motionChoices.map(([key,label])=>h('label',{key},
                h('input',{type:'radio',name:uid+'-motion',checked:motion===key,value:key,
                  'aria-disabled':saving || undefined,onChange:()=>change({op:'motion',value:key},'motion',null)}),
                h('span',null,label))))),
          h('div',{className:'lm-set-row lm-set-motion'},
            h('div',{className:'lm-set-caption'},
              h('strong',null,'新窗口布局'),
              h('p',{className:'lm-set-muted'},'此偏好用于右键打开会话和分叉。工作区沿用外观并显示静态背景，轻量窗口占用更少。'),
              message('windowStyle')),
            h('div',{className:'lm-set-segments',role:'radiogroup','aria-label':'新窗口布局'},
              [['workspace','工作区'],['compact','轻量']].map(([key,label])=>h('label',{key},
                h('input',{type:'radio',name:uid+'-window',checked:windowStyle===key,value:key,
                  onChange:()=>{
                    try { localStorage.setItem('lumina:window-style:v1',key); setWindowStyle(key); }
                    catch { report('windowStyle','无法保存本机布局偏好，请检查存储权限。',true); }
                  }}),
                h('span',null,label))))),
          api.desktopWindows?.()&&h('div',{className:'lm-set-row lm-set-links'},
            h('div',{className:'lm-set-caption'},h('strong',null,'独立工作区'),
              h('p',{className:'lm-set-muted'},'Ctrl + Shift + N 新建空白工作区。Ctrl + Alt + L 打开窗口管理，可用轻量窗口打开当前会话，也可定位或排列窗口。')),
            h('div',{className:'lm-set-actions'},
              modules.multiWindow && button('新建工作区窗口',()=>void api.newWindow().catch(e=>api.report(e.message))),
              button('窗口管理',()=>api.showWindowHub()))),
          h('div',{className:'lm-set-row lm-set-links'},
            h('div',{className:'lm-set-caption'},h('strong',null,'常用入口'),
              h('p',{className:'lm-set-muted'},'全局外观可调整主题和衣装，会话工具保留排序和重命名。')),
            h('div',{className:'lm-set-actions'},
              button('全局外观设置',()=>leave(()=>api.openAppearance())),
              button('会话工具',()=>leave(()=>api.openLegacy())),
              modules.manager && button('打开会话管理器',()=>leave(()=>api.openManager())),
              modules.worktree && button('管理工作树',()=>leave(()=>api.action('worktrees',[])))),
            message('tools'))));
    }
    return h('section',{ref:root,className:'lm-settings','aria-labelledby':uid+'-title','aria-busy':saving},
      h('h2',{id:uid+'-title'},'流眄 · 增强套件'),
      presetSection(),
      h('section',{className:'lm-set-group','aria-label':'模块开关'},
        h('div',{className:'lm-set-heading'},h('h3',null,'模块开关'),
          h('span',{className:'lm-set-muted'},'已开启 '+count+' / '+definitions.length)),
        h('div',{className:'lm-set-pane'},definitions.map(row))),
      otherTools(),api.updates&&h(UpdatePanel));
  };
}
