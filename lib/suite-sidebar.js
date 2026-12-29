/*
 * 项目与会话是主层级，分区作为另一种组织方式，数量、路径和状态辅助识别。
 * 主操作为打开指定会话。使用 --lumina-*、--dsw-alias-* 和宿主 32px 行、12px 缩进。
 * sidebar.workspaces 由原生浏览器独占。只向其标题操作 list 注册一项，在明确的
 * data-sidebar-list-area 内挂载本插件节点；不搬移、改写或注销原生组件。
 */
function createLuminaSidebar(ctx, api) {
  const React = api.React;
  const seat = 'sidebar.workspaces.header.action';
  const service = name => ctx.get?.(name) || ctx[name];
  const workspaceStore = service('workspaces')?.list;
  const sessionStore = service('sessions')?.list;
  const contextMenus = service('contextMenus');
  const cleanups = [];
  const rowLimit = 15;
  const expandedLists = new Set();
  const searchFolds = new Set();
  let view = 'tree', beforeNative = 'tree', term = '', includeArchived = false;
  let root, mount, refs, data, headerButton, hostSearch, nativeSearch = false;
  let serial = 0, pending = false, disposed = false, reloadTimer;
  let detach = () => {};
  let menuDeferred=false, renderedKey=null, requestController;
  let entries=[], windowed=false, rowHeight=32, frame=0, selectedId;
  const mountedRows=new Map();
  const menuActive=()=>!!contextMenus?.active?.getSnapshot?.();
  function keyOf(next){
    return JSON.stringify([next.sections,next.workspaces,next.collapsed,workspaceStore?.getSnapshot?.()?.pinnedSessionIds,
      next.sessions.map(row=>[row.id,row.title,row.workingDirectory,row.tags,row.missing,row.archived,row.running,row.pinned,row.sectionId,row.projectId])]);
  }
  const textOf = item => item.title?.trim() && item.title.trim()!==item.id ?
    item.title.trim() : '未命名会话 · '+item.id.slice(-6);
  const lower = text => String(text || '').trim().toLowerCase();
  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function button(label, click, cls = '', title = label) {
    const el = node('button', 'lm-side-button ' + cls, label);
    el.type = 'button';
    el.title = title;
    el.setAttribute('aria-label', title);
    el.addEventListener('click', event => {
      event.stopPropagation();
      try { Promise.resolve(click(event)).catch(failure); } catch (e) { failure(e); }
    });
    return el;
  }
  function icon(name) {
    const paths = {
      dots: 'M5 12h.1M12 12h.1M19 12h.1',
      plus: 'M12 5v14M5 12h14',
      more: 'M9 6l6 6-6 6',
      folder: 'M3 6V4h7l3 3h8v12H3V6Z',
      section: 'M5 5h14v14H5zM5 10h14',
      pin: 'M8 4h8l-1 7 3 3v1H6v-1l3-3zM12 15v6',
      rotate: 'M4 10a8 8 0 1 1 1 6M4 4v6h6',
      archive: 'M4 9h16v11H4zM3 4h18v5H3zM10 13h4',
      assign: 'M5 4h14v16l-7-5-7 5z',
      close: 'M6 6l12 12M6 18 18 6',
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    if (name === 'dots') path.setAttribute('stroke-width', '4');
    path.setAttribute('d', paths[name]);
    svg.append(path);
    return svg;
  }
  function symbol(name, label, click, cls = '') {
    const control = button('', click, 'lm-side-icon ' + cls, label);
    control.append(icon(name));
    return control;
  }
  function failure(err) {
    if (!root || disposed) return;
    refs.note.hidden = false;
    refs.note.textContent = String(err?.message || err || '侧栏操作失败，请重试。');
  }
  function updateMode(next) {
    if (!['tree','sections','native'].includes(next)) return;
    const previous=view;
    view = next;
    if (next !== 'native') beforeNative = next;
    if (refs) {
      refs.editor.hidden = true;
      refs.editor.replaceChildren();
      refs.note.hidden = true;
    }
    syncMode();
    // Changing presentation must not depend on a different server revision.
    if (data && previous !== next) render();
    if (view !== 'native' && (!data || previous === 'native')) refresh();
  }
  function syncMode() {
    if (!root) return;
    const label = view === 'native' ? '返回增强侧栏' : '显示原生列表';
    headerButton.title = label;
    headerButton.setAttribute('aria-label', label);
    headerButton.setAttribute('aria-pressed', String(view !== 'native'));
    root.hidden = nativeSearch;
    root.dataset.view = view;
    root.toggleAttribute('data-show-lumina', !!data && !nativeSearch && view !== 'native');
    refs.tools.hidden = refs.body.hidden = view === 'native';
    refs.create.hidden = view !== 'sections';
    for (const [key, el] of refs.tabs) el.setAttribute('aria-pressed', String(view === key));
  }
  function editor(title) {
    refs.note.hidden = true;
    const form = node('form', 'lm-side-form');
    const heading = node('div', 'lm-side-heading');
    heading.append(node('strong','lm-side-text',title), symbol('close', '取消编辑', () => {
      refs.editor.hidden = true;
      refs.editor.replaceChildren();
      refs.search.focus();
    }));
    form.addEventListener('submit', event => event.preventDefault());
    form.append(heading);
    refs.editor.replaceChildren(form);
    refs.editor.hidden = false;
    refs.editor.scrollIntoView({block:'nearest'});
    return form;
  }
  function submit(form, text, operation, danger = false) {
    const save = node('button', 'lm-side-button lm-side-save' + (danger ? ' lm-side-danger' : ''), text);
    save.type = 'submit';
    form.append(save);
    form.addEventListener('submit', () => {
      try { mutate(operation(), form).catch(failure); } catch (err) { failure(err); }
    });
  }
  function changeSection(section) {
    const form = editor(section ? '编辑分区' : '新建分区');
    const name = node('input');
    name.type = 'text';
    name.placeholder = '输入分区名称';
    name.setAttribute('aria-label','分区名称');
    name.required = true;
    name.maxLength = 64;
    name.value = section?.name || '';
    form.append(name);
    submit(form, section ? '保存' : '创建', () => {
      const next = name.value.trim();
      if (!next) throw new Error('请填写分区名称。');
      if (data.sections.some(s => s.name === next && s.id !== section?.id)) throw new Error('已有同名分区。');
      return section ? {op:'rename', id:section.id, name:next} : {op:'create', name:next};
    });
    if (section) {
      const tools = node('div', 'lm-side-inline');
      const index = data.sections.findIndex(s => s.id === section.id);
      for (const [label, delta] of [['上移',-1],['下移',1]]) {
        const next = index + delta;
        const control = button(label, () => mutate({op:'reorder',id:section.id,index:next}, form));
        control.disabled = next < 0 || next >= data.sections.length;
        tools.append(control);
      }
      tools.append(button('移除分区', () => {
        const confirm = editor('移除分区');
        confirm.append(node('p','', '移除“' + section.name + '”后，其中的会话会回到未分区，项目和文件保持原样。'));
        submit(confirm, '确认移除分区', () => ({op:'remove',id:section.id}), true);
      }, 'lm-side-danger'));
      form.append(tools);
    }
    name.select();
  }
  function assign(row) {
    const form = editor('移至分区');
    const title = node('p', 'lm-side-text', textOf(row));
    title.title = textOf(row);
    const select = node('select');
    select.setAttribute('aria-label', '目标分区');
    for (const target of [{id:'',name:'未分区'}, ...data.sections]) {
      const item = node('option', '', target.name);
      item.value = target.id;
      select.append(item);
    }
    select.value = row.sectionId || '';
    form.append(title, select);
    submit(form,'确认移动',() => ({op:'assign',ids:[row.id],sectionId:select.value || null}));
    if (!data.sections.length) form.append(button('新建分区', () => { view='sections'; syncMode(); render(); changeSection(); }));
    select.focus();
  }
  async function mutate(payload, form) {
    if (!root || pending) return;
    pending = true;
    refs.note.hidden = true;
    root.setAttribute('aria-busy','true');
    try {
      await api.classify(payload);
      if (!root) return;
      if (form && refs.editor.contains(form)) {
        refs.editor.hidden = true;
        refs.editor.replaceChildren();
      }
      await refresh();
    } finally {
      pending = false;
      root?.removeAttribute('aria-busy');
    }
  }
  function currentId() {
    const snap = sessionStore?.getSnapshot?.();
    if (selectedId && snap?.byId?.[selectedId]?.retainedBy?.mainView > 0) return selectedId;
    const selected = Object.values(snap?.byId || {}).find(s => s?.retainedBy?.mainView > 0);
    return selected?.id || mount?.querySelector('[data-row-key^="session:"][aria-selected=true]')?.dataset.rowKey.slice(8);
  }
  function syncCurrent() {
    if (!root) return;
    const id = currentId();
    if (id === selectedId) return;
    selectedId=id;
    for (const el of refs.body.querySelectorAll('[data-lm-session-id]')) {
      const primary=el.querySelector('.lm-side-open');
      const state=el.dataset.lmSessionId === id ? 'page' : 'false';
      if (primary.getAttribute('aria-current') !== state) primary.setAttribute('aria-current',state);
    }
  }
  function nativeMenu(event, target) {
    const frame = event.currentTarget.getBoundingClientRect();
    if (!contextMenus?.open) throw new Error('宿主菜单服务不可用，请切换至原生列表。');
    const point = event.type === 'contextmenu' && (event.clientX || event.clientY)
      ? {x:event.clientX,y:event.clientY} : {x:frame.left,y:frame.bottom};
    contextMenus.open(target,point);
  }
  function bindMenu(line, title, action) {
    const display = event => {
      event.stopPropagation();
      event.preventDefault();
      try { Promise.resolve(action(event)).catch(failure); } catch (err) { failure(err); }
    };
    line.addEventListener('contextmenu',display);
    line.addEventListener('keydown', event => {
      if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) display(event);
    });
    line.append(symbol('dots',title,display,'lm-side-row-action'));
  }
  function renderSession(row, depth) {
    const title = textOf(row);
    const line = node('div','lm-side-line lm-side-session');
    line.style.setProperty('--lm-side-level',Math.min(6,depth));
    line.dataset.lmSessionId = row.id;
    const primary = button('', () => row.archived || row.missing ?
      api.openManager({sessionId:row.id}) : api.openSession(row.id), 'lm-side-open', title);
    primary.append(node('span','lm-side-text',title));
    primary.setAttribute('aria-current',selectedId===row.id?'page':'false');
    primary.title = [title, row.workingDirectory, ...(row.tags || []).map(tag=>'#'+tag)].filter(Boolean).join('\n');
    if (row.archived || row.missing || row.running) {
      primary.append(node('span','lm-side-state',row.missing?'缺失':row.archived?'归档':'运行中'));
    } else if (row.pinned) {
      const pin = node('span','lm-side-state');
      pin.setAttribute('aria-label','已置顶');
      pin.title = '已置顶';
      pin.append(icon('pin'));
      primary.append(pin);
    }
    line.append(primary, symbol('assign','移至分区 · ' + title,() => assign(row),'lm-side-row-action'));
    bindMenu(line,'会话操作 · ' + title, event => {
      if (api.context) {
        const used = api.context(event,row);
        if (used !== false) return used;
      }
      return nativeMenu(event,{kind:'session',value:{sessionId:row.id,displayTitle:row.title || ''}});
    });
    return line;
  }
  function renderSessions(rows, key, depth) {
    const showAll = expandedLists.has(key) || term.trim();
    for (const row of showAll ? rows : rows.slice(0,rowLimit)) entries.push(() => renderSession(row,depth));
    if (rows.length > rowLimit && !term.trim()) {
      entries.push(()=>{
        const more = button(showAll ? '收起会话' : '显示其余 ' + (rows.length - rowLimit) + ' 条', () => {
          if (showAll) expandedLists.delete(key); else expandedLists.add(key);
          render();
        }, 'lm-side-more');
        more.style.setProperty('--lm-side-level',Math.min(6,depth));
        return more;
      });
    }
  }
  function group(label, count, depth, collapsed, toggle, kind, id) {
    const line = node('div','lm-side-line lm-side-group');
    line.style.setProperty('--lm-side-level',Math.min(6,depth));
    line.dataset.lmGroup = id;
    line.dataset.lmKind = kind;
    const header = button('', () => {
      if (!term.trim()) return toggle();
      // Query-time folds are temporary so locating a session never changes saved preferences.
      const key = kind + ':' + id;
      if (collapsed) searchFolds.delete(key); else searchFolds.add(key);
      render();
    },'lm-side-open',label);
    header.setAttribute('aria-expanded',String(!collapsed));
    header.append(icon('more'),icon(kind),node('span','lm-side-text',label),node('span','lm-side-total',count));
    line.append(header);
    return line;
  }
  // Keep the host's own scrollport and the full logical height. Small lists retain
  // their normal DOM. Large ones reuse the overlapping rows and keep focus alive.
  function materialize(index,before) {
    if (mountedRows.has(index)) return mountedRows.get(index);
    const el=entries[index]();
    el.dataset.lmIndex=String(index);
    el.style.top=index*rowHeight+'px';
    refs.body.insertBefore(el,before || null);
    mountedRows.set(index,el);
    return el;
  }
  function updateWindow() {
    if (!root || !windowed || root.hidden || view==='native' || menuActive()) return;
    const {body,viewport}=refs;
    const box=viewport.getBoundingClientRect();
    const top=body.getBoundingClientRect().top;
    const start=Math.max(0,Math.min(entries.length-1,Math.floor((Math.max(0,box.top)-top)/rowHeight)-10));
    const end=Math.max(start+1,Math.min(entries.length,Math.ceil((Math.min(innerHeight,box.bottom)-top)/rowHeight)+10));
    let before=null;
    for (const [index,el] of mountedRows) {
      if (index>=start && index<end) continue;
      if (el.contains(document.activeElement)) {
        if (index>=end) before=el;
      } else {
        el.remove();
        mountedRows.delete(index);
      }
    }
    for (let i=end-1;i>=start;i--) before=materialize(i,before);
  }
  function scheduleWindow() {
    if (!windowed || frame || !root) return;
    frame=requestAnimationFrame(()=>{frame=0;updateWindow();});
  }
  function moveFocus(event) {
    if (!windowed || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!['ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
    const index=Number(event.target.closest('[data-lm-index]')?.dataset.lmIndex);
    if (!Number.isInteger(index)) return;
    const next=event.key==='Home'?0:event.key==='End'?entries.length-1:index+(event.key==='ArrowUp'?-1:1);
    event.preventDefault();event.stopPropagation();
    for (let i=next;i>=0 && i<entries.length;i+=next>index?1:-1) {
      const before=[...refs.body.children].find(el=>Number(el.dataset.lmIndex)>i);
      const line=materialize(i,before);
      const target=line.matches('button')?line:line.querySelector('.lm-side-open');
      if (!target) continue;
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'nearest'});
      scheduleWindow();
      break;
    }
  }
  function render() {
    if (!root || !data) return;
    entries=[];
    mountedRows.clear();
    windowed=false;
    refs.body.replaceChildren();
    refs.body.removeAttribute('data-lm-window');
    refs.body.style.removeProperty('height');
    if (view==='native') return;
    selectedId=currentId();
    const q = lower(term);
    const matches = row => !q || [textOf(row), ...(row.tags || [])].some(value => lower(value).includes(q));
    const pins = new Set(workspaceStore?.getSnapshot?.()?.pinnedSessionIds || []);
    const rows = data.sessions
      .filter(row => !row.archived || includeArchived)
      .map(row => pins.has(row.id) && !row.pinned ? {...row,pinned:true} : row)
      .sort((a,b) => Number(!!b.pinned)-Number(!!a.pinned));
    if (view === 'sections') {
      const bySection = new Map(data.sections.map(s=>[s.id,[]]));
      const unassigned = [];
      for (const row of rows) (bySection.get(row.sectionId) || unassigned).push(row);
      for (const s of data.sections) {
        const members = bySection.get(s.id);
        const items = q && !lower(s.name).includes(q) ? members.filter(matches) : members;
        if (q && !items.length && !lower(s.name).includes(q)) continue;
        const collapsed = q ? searchFolds.has('section:' + s.id) : s.collapsed === true;
        entries.push(()=>{
          const line = group(s.name,items.length,0,collapsed, () =>
            mutate({op:'collapse',id:s.id,collapsed:!collapsed}),'section',s.id);
          line.append(symbol('dots','编辑分区 · ' + s.name,() => changeSection(s),'lm-side-row-action'));
          return line;
        });
        if (!collapsed) renderSessions(items,'s:'+s.id,1);
      }
      const other = unassigned.filter(matches);
      if (other.length) {
        const closed = q ? searchFolds.has('section:') : expandedLists.has('unassigned:collapsed');
        entries.push(()=>group('未分区',other.length,0,closed,() => {
          if (closed) expandedLists.delete('unassigned:collapsed'); else expandedLists.add('unassigned:collapsed');
          render();
        },'section',''));
        if (!closed) renderSessions(other,'s:',1);
      }
    } else if (view === 'tree') {
      // Windows workspaces compare by segment, including drive roots, mixed separators and case.
      // Membership always follows the registered project ID. Moving ownership may leave cwd unchanged.
      const normalize = path => {
        const value = String(path || '').replace(/\\/g,'/').replace(/\/+$/,'');
        return /^(?:[A-Za-z]:|\/\/)/.test(value) ? value.toLowerCase() : value;
      };
      const nodes = new Map();
      const paths = new Map();
      const roots = [];
      for (const w of data.workspaces) {
        if (!w.id || nodes.has(w.id)) continue;
        const item={...w,key:normalize(w.path),children:[],rows:[]};
        nodes.set(w.id,item);
        if (item.key && !paths.has(item.key)) paths.set(item.key,item);
      }
      for (const w of nodes.values()) {
        let parent;
        for (let end=w.key.lastIndexOf('/');end>0;end=w.key.lastIndexOf('/',end-1)) {
          parent=paths.get(w.key.slice(0,end));
          if (parent) break;
        }
        (parent ? parent.children : roots).push(w);
      }
      const ungrouped = [];
      for (const row of rows) {
        if (nodes.has(row.projectId)) nodes.get(row.projectId).rows.push(row);
        else if (!row.projectId) ungrouped.push(row);
      }
      const prepare = w => {
        const nameHit = q && [w.title,w.path].some(name=>lower(name).includes(q));
        w.items = nameHit ? w.rows : w.rows.filter(matches);
        w.shown = w.children.filter(prepare);
        w.count = w.shown.reduce((sum,c)=>sum+c.count,w.items.length);
        return !q || nameHit || w.count || w.shown.length;
      };
      const collapsedIds = new Set(data.collapsed || []);
      const show = (w,depth) => {
        const collapsed = q ? searchFolds.has('folder:' + w.id) : collapsedIds.has(w.id);
        const label = w.title || w.key.split('/').at(-1) || w.id;
        entries.push(()=>{
          const line = group(label,w.count,depth,collapsed, () =>
            mutate({op:'workspaceCollapse',id:w.id,collapsed:!collapsed}), 'folder', w.id);
          line.querySelector('button').title = [label,w.path].filter(Boolean).join('\n');
          if (w.path) bindMenu(line,'项目操作 · ' + label,event =>
            nativeMenu(event,{kind:'workspace',value:{workspaceId:w.id,path:w.path,displayTitle:label}}));
          return line;
        });
        if (!collapsed) {
          for (const child of w.shown) show(child,depth+1);
          renderSessions(w.items,'w:'+w.id,depth+1);
        }
      };
      for (const w of roots.filter(prepare)) show(w,0);
      const other = ungrouped.filter(matches);
      if (other.length) {
        entries.push(()=>node('p','lm-side-label','未归属项目'));
        renderSessions(other,'ungrouped',1);
      }
    }
    if (!entries.length) {
      refs.body.append(node('p','lm-side-label',q ? '没有匹配的项目或会话' :
        view === 'sections' ? '新建分区后即可整理会话。' : '暂无已注册项目'));
    } else if (entries.length<=100) {
      refs.body.append(...entries.map(make=>make()));
    } else {
      windowed=true;
      rowHeight=matchMedia('(pointer:coarse)').matches?36:32;
      refs.body.dataset.lmWindow=String(entries.length);
      refs.body.style.height=entries.length*rowHeight+'px';
      refs.body.style.setProperty('--lm-side-step',rowHeight+'px');
      updateWindow();
      scheduleWindow();
    }
  }
  async function refresh() {
    if (disposed || !root) return;
    clearTimeout(reloadTimer);
    reloadTimer = null;
    if(menuActive()){menuDeferred=true;return;}
    const turn = ++serial;
    requestController?.abort();requestController=new AbortController();
    try {
      const next = await api.sidebar(requestController.signal);
      if (disposed || !root || turn !== serial) return;
      if (![next?.sessions,next?.workspaces,next?.sections].every(Array.isArray)) throw new Error('宿主侧栏数据不完整。');
      // Do not detach the menu's anchor while the DSH overlay is active.
      if(menuActive()){menuDeferred=true;return;}
      const key=keyOf(next),changed=!data||renderedKey!==key;
      data = next;renderedKey=key;
      refs.note.hidden = true;
      if(changed)render();else syncCurrent();
      syncMode();
    } catch (err) {
      if (disposed || !root || turn !== serial) return;
      data = null;
      windowed=false;
      entries=[];
      mountedRows.clear();
      refs.body.replaceChildren();
      refs.body.removeAttribute('data-lm-window');
      refs.body.style.removeProperty('height');
      syncMode();
      failure('暂时无法加载增强侧栏，已显示原生列表。' + (err?.message || err));
    }
  }
  function schedule() {
    if (!root || disposed) return;
    syncCurrent();
    if (!reloadTimer) reloadTimer = setTimeout(() => { reloadTimer = null; refresh(); },350);
  }
  function attach(buttonEl) {
    if (!buttonEl || disposed) return;
    detach();
    const header = buttonEl.closest('[data-sidebar-workspace-header]');
    const area = header?.parentElement?.querySelector(':scope > [data-sidebar-list-area]');
    if (!area) {
      buttonEl.disabled = true;
      buttonEl.title = '宿主未提供工作区列表容器。';
      return;
    }
    mount = area;
    headerButton = buttonEl;
    root = node('section','lm-side');
    root.setAttribute('aria-label','流眄增强侧栏');
    const tabs = new Map();
    const nav = node('div','lm-side-tabs');
    for (const [key,label] of [['tree','项目树'],['sections','分区'],['native','原生']]) {
      const control = button(label,() => updateMode(key));
      tabs.set(key,control);
      nav.append(control);
    }
    const create = symbol('plus','新建分区',() => changeSection());
    const refreshButton = symbol('rotate','刷新侧栏',refresh);
    nav.append(create,refreshButton);
    const tools = node('div','lm-side-tools');
    const search = node('input');
    search.type = 'search';
    search.placeholder = '定位项目、标题或标签';
    search.value = term;
    search.setAttribute('aria-label','定位项目、标题或标签');
    const find=()=>{
      if (term===search.value) return;
      term=search.value;
      searchFolds.clear();
      render();
    };
    search.addEventListener('input',event => {if (!event.isComposing) find();});
    search.addEventListener('compositionend',find);
    search.addEventListener('keydown',event => {
      if (event.isComposing) return;
      if (event.key === 'Escape' && search.value) {
        event.preventDefault();
        search.value = term = '';
        searchFolds.clear();
        render();
      }
      event.stopPropagation();
    });
    const archived = symbol('archive','显示已归档会话',() => {
      includeArchived = !includeArchived;
      archived.setAttribute('aria-pressed',String(includeArchived));
      render();
    });
    archived.setAttribute('aria-pressed',String(includeArchived));
    tools.append(search,archived);
    const edit = node('div','lm-side-editor');
    edit.hidden = true;
    const note = node('div','lm-side-error');
    note.hidden = true;
    note.setAttribute('role','alert');
    const body = node('div','lm-side-body');
    const viewport=mount.closest('[data-sidebar-scrollport]') || mount;
    refs = {tabs,tools,search,create,editor:edit,body,note,viewport};
    root.append(nav,tools,edit,note,body);
    mount.prepend(root);
    body.addEventListener('keydown',moveFocus);
    viewport.addEventListener('scroll',scheduleWindow,{capture:true,passive:true});
    const resize=new ResizeObserver(scheduleWindow);
    resize.observe(viewport);
    resize.observe(root);
    hostSearch = () => {
      const input = header.querySelector('input[type=text]');
      nativeSearch = !!input && input.tabIndex >= 0;
      syncMode();
      scheduleWindow();
    };
    const observer = new MutationObserver(hostSearch);
    const showOptions = event => {
      if (event.target.closest('button[aria-haspopup=menu]') && view !== 'native') updateMode('native');
    };
    header.addEventListener('click',showOptions,true);
    observer.observe(header,{attributes:true,attributeFilter:['tabindex'],childList:true,subtree:true});
    hostSearch();
    if (data) render();
    refresh();
    const mounted = root;
    const cleanup = () => {
      observer.disconnect();
      resize.disconnect();
      viewport.removeEventListener('scroll',scheduleWindow,true);
      header.removeEventListener('click',showOptions,true);
      mounted.remove();
      if (mounted === root) {
        cancelAnimationFrame(frame);frame=0;
        entries=[];mountedRows.clear();windowed=false;selectedId=undefined;
        ++serial;
        menuDeferred=false;renderedKey=null;requestController?.abort();
        root = refs = mount = headerButton = null;
        clearTimeout(reloadTimer);
        reloadTimer = null;
      }
    };
    detach = cleanup;
    return cleanup;
  }
  function HeaderAction() {
    const ref = React.useRef(null);
    React.useLayoutEffect(() => attach(ref.current), []);
    return React.createElement('button',{
      type:'button',ref,'aria-label':'显示原生列表',title:'显示原生列表',
      onClick:() => updateMode(view === 'native' ? beforeNative : 'native'),
    },React.createElement('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',
      strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':'true'},
      React.createElement('path',{d:'M4 5h6v5H4zM14 14h6v5h-6zM7 10v7h7'})));
  }
  if (!React?.useLayoutEffect || !ctx.slots?.inject) throw new Error('增强侧栏需要 DSH 工作区标题操作插槽和 React。');
  cleanups.push(ctx.slots.inject(seat,() => ctx.slots.register({name:seat,id:'lumina-sidebar',order:900},HeaderAction)));
  if(contextMenus?.active?.subscribe)cleanups.push(contextMenus.active.subscribe(()=>{
    if(!menuActive())scheduleWindow();
    if(!menuActive()&&menuDeferred){menuDeferred=false;schedule();}
  }));
  for (const source of [workspaceStore,sessionStore]) {
    if (source?.subscribe) cleanups.push(source.subscribe(schedule));
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    detach();
    for (const release of cleanups.reverse()) release?.();
    data = null;
    expandedLists.clear();
    searchFolds.clear();
  }
  return {refresh,dispose};
}
