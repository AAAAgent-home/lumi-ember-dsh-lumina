/*
 * 流眄会话管理器。首层为检索结果和可见对话，次层为项目、分区和标签，时间与覆盖状态作为辅助。
 * 预览只读，主操作为打开当前会话（已归档时为恢复）。批量操作只接受显式勾选的 ID。
 * 复用 --lumina-{paper,ink,muted,border,accent,danger}，间距 4/8/12/16/24，字号 12/14/18。
 * 插件构建时将此函数拼入客户端。所有数据由 owner 连接提供，不访问主机文件系统。
 */
function createLuminaManager(api) {
  const views = [['all', '全部'], ['active', '未归档'], ['archived', '已归档']];
  const limit = 40;
  const emptyFilters = () => ({
    view: 'all', projectId: '', includeDescendants: true, sectionId: '', tags: [],
    query: '', includeTools: false, offset: 0, limit,
  });
  const picked = new Map();
  let filters = emptyFilters();
  let data = {sessions: [], workspaces: [], sections: [], tags: [], total: 0, next: null};
  let current = null, layer, refs, previousFocus, searchTimer, popover, anchor;
  let listSerial = 0, previewSerial = 0, reviewSerial = 0, lifecycle = 0;
  let listRequest,previewRequest;
  let previewObserver,highlightQuery,highlightPattern;
  const choiceKeys=new WeakMap();
  let pending = false, disposed = false;
  const narrow = () => window.matchMedia('(max-width: 760px)').matches;
  const titleOf = row => row.title?.trim() && row.title.trim()!==row.id ?
    row.title.trim() : '未命名会话 · '+row.id.slice(-6);
  const glyphs={
    copy:'M8 11a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6a3 3 0 0 1-3-3zM4 16V6a3 3 0 0 1 3-3h9',
    tags:'M3 5a2 2 0 0 1 2-2h7l9 9-9 9-9-9ZM8 8h.01',
    section:'M4 5a1 1 0 0 1 1-1h4l2 2h8a1 1 0 0 1 1 1v4M4 5v13a2 2 0 0 0 2 2h6m2-4h7m-3-3 3 3-3 3',
    move:'M3 9V6a2 2 0 0 1 2-2h5l2.5 3h6.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-9h18',
    fork:'M6 8v8m0-4c7 0 12 0 12-4M8 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM20 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    window:'M8 3h13v13H8zM3 8v13h13m-1-8V6m-3 3.5h6',
    archive:'M3 4h18v5H3zM5 9v11h14V9m-9 5h4',
    delete:'M3 6h18M9 6V3h6v3m-9 0 1 14h10l1-14m-8 4v6m4-6v6',
    orbit:'M19.5 12a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM2.5 18.5C.3 15 18.5 2 21.5 5.5 24 9 5.5 22 2.5 18.5ZM12 10v4m-2-2h4',
  };
  const fieldLabels = {title: '标题', user: '提问', assistant: '回复', tags: '标签', tool: '工具'};
  const dateFormat = new Intl.DateTimeFormat('zh-CN', {year: 'numeric', month: '2-digit', day: '2-digit'});
  const clockFormat = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const dateOf = value => {
    if (value == null || value === '') return '';
    const d = new Date(value);
    if(!Number.isFinite(d.getTime()))return '';
    const today=new Date();
    if(d.toDateString()===today.toDateString())return clockFormat.format(d);
    today.setDate(today.getDate()-1);
    return d.toDateString()===today.toDateString()?'昨天':dateFormat.format(d);
  };
  function node(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function button(label, click, cls = '') {
    const el = node('button', 'lm-button ' + cls, label);
    el.type = 'button';
    el.addEventListener('click', click);
    return el;
  }
  function icon(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const stroke = document.createElementNS(svg.namespaceURI, 'path');
    stroke.setAttribute('d', path);
    svg.append(stroke);
    return svg;
  }
  function iconButton(label, path, click) {
    const el = button('', click, 'lm-icon');
    el.append(icon(path));
    el.title = label;
    el.setAttribute('aria-label', label);
    return el;
  }
  function checkbox(label, changed) {
    const wrap = node('label', 'lm-check');
    const input = node('input');
    input.type = 'checkbox';
    input.setAttribute('aria-label', label);
    input.addEventListener('change', () => changed(input.checked));
    wrap.append(input, node('span', '', label));
    return {wrap, input};
  }
  function selector(label, changed) {
    const el = node('select', 'lm-selector');
    el.setAttribute('aria-label', label);
    el.addEventListener('change', () => changed(el.value));
    return el;
  }
  function choices(el, all, items, value) {
    const option = (id, name, hint) => {
      const opt = node('option', '', name);
      opt.value = id;
      if (hint) opt.title = hint;
      return opt;
    };
    const missing=value && !items.some(([id]) => id === value) ? value : '';
    const key=JSON.stringify([items,missing]);
    if (choiceKeys.get(el)!==key) {
      el.replaceChildren(option('', all), ...items.map(item => option(...item)));
      if (missing) el.append(option(value, '已失效 · ' + value));
      choiceKeys.set(el,key);
    }
    el.value = value;
    el.title = el.selectedOptions[0]?.title || el.selectedOptions[0]?.textContent || all;
  }
  function highlight(el, raw, query=filters.query.trim()) {
    const text = String(raw ?? '');
    if (!query) { el.textContent = text; return; }
    // 只生成文本节点，正文、命中片段和标题中的标记都不执行。
    if (highlightQuery!==query) {
      highlightQuery=query;
      highlightPattern=new RegExp(query.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&'), 'giu');
    }
    let start = 0, count = 0;
    for (const match of text.matchAll(highlightPattern)) {
      if (++count > 100) break;
      el.append(text.slice(start, match.index), node('mark', '', match[0]));
      start = match.index + match[0].length;
    }
    el.append(text.slice(start));
  }
  function notice(message, warning = false) {
    if (!layer) return;
    refs.notice.textContent = message || '';
    refs.notice.hidden = !message;
    refs.notice.classList.toggle('lm-warning', warning);
  }
  function errorText(e) { return String(e?.message || e || '未知错误'); }
  function closePopover(restore = false) {
    if (!popover) return;
    popover.remove();
    anchor.setAttribute('aria-expanded', 'false');
    if (restore && anchor.isConnected) anchor.focus();
    anchor = popover = null;
  }
  function togglePopover(target, name, render) {
    if (target === anchor) return closePopover(true);
    closePopover();
    anchor = target;
    anchor.setAttribute('aria-expanded', 'true');
    popover = node('div', 'lm-popover');
    popover.setAttribute('role', 'group');
    popover.setAttribute('aria-label', name);
    render(popover);
    layer.append(popover);
    const box = target.getBoundingClientRect();
    const width = popover.offsetWidth, height = popover.offsetHeight;
    popover.style.left = Math.max(8, Math.min(box.left, innerWidth - width - 8)) + 'px';
    popover.style.top = Math.max(8, Math.min(
      box.bottom + 4 + height > innerHeight - 8 ? box.top - height - 4 : box.bottom + 4,
      innerHeight - height - 8,
    )) + 'px';
    popover.querySelector('button:not(:disabled),input')?.focus();
  }
  function tagPicker() {
    togglePopover(refs.tags, '按标签筛选', menu => {
      const checked = new Set(filters.tags);
      menu.append(node('strong', '', '包含任一标签'));
      const list = node('div', 'lm-options');
      for (const tag of new Set([...data.tags, ...filters.tags])) {
        const c = checkbox(tag, value => value ? checked.add(tag) : checked.delete(tag));
        c.input.checked = checked.has(tag);
        list.append(c.wrap);
      }
      if (!list.children.length) list.append(node('p', 'lm-muted', '在会话预览中点“标签”即可添加。'));
      const actions = node('div', 'lm-group');
      actions.append(
        button('清空', () => { closePopover(true); update({tags: []}); }),
        button('应用', () => { closePopover(true); update({tags: [...checked]}); }, 'lm-primary'),
      );
      menu.append(list, actions);
    });
  }
  function renderControls() {
    for (const [key, tab] of refs.views) tab.setAttribute('aria-pressed', String(filters.view === key));
    if (refs.query.value !== filters.query) refs.query.value = filters.query;
    refs.tools.input.checked = filters.includeTools;
    refs.descendants.input.checked = filters.includeDescendants;
    refs.descendants.input.disabled = !filters.projectId;
    const normal = path => String(path || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
    const workspaces = data.workspaces.map(w => ({...w, key: normal(w.path)}));
    workspaces.sort((a, b) => a.key.localeCompare(b.key));
    const paths=new Set(workspaces.map(w=>w.key));
    choices(refs.project, '全部项目', workspaces.map(w => {
      let depth=0;
      for (let end=w.key.lastIndexOf('/');end>0;end=w.key.lastIndexOf('/',end-1)) {
        if (paths.has(w.key.slice(0,end))) ++depth;
      }
      return [w.id, '\u00a0\u00a0'.repeat(Math.min(depth, 8)) + (depth ? '↳ ' : '') +
        (w.title || w.path || w.id), w.path];
    }), filters.projectId);
    choices(refs.section, '全部分区', data.sections.map(s => [s.id, s.name]), filters.sectionId);
    refs.tags.replaceChildren(filters.tags.length ? '标签 (' + filters.tags.length + ')' : '全部标签',icon('m6 9 6 6 6-6'));
    refs.tags.title = filters.tags.join('、') || '按多个标签筛选';
    const changed = Boolean(filters.projectId || filters.sectionId || filters.tags.length ||
      filters.includeTools || !filters.includeDescendants);
    refs.filterButton.textContent = changed ? '筛选 · 已选' : '筛选';
    refs.reset.hidden = !changed && !filters.query && filters.view === 'all';
  }
  function update(change, delay = 0) {
    clearTimeout(searchTimer);
    filters = {...filters, offset: 0, ...change};
    ++listSerial;
    listRequest?.abort();
    if (delay) searchTimer = setTimeout(() => load(), delay);
    else return load();
  }
  function reset() {
    closePopover();
    return update(emptyFilters());
  }
  function build() {
    layer = node('div', 'lm-manager');
    layer.setAttribute('role', 'dialog');
    layer.setAttribute('aria-modal', 'true');
    layer.setAttribute('aria-label', '会话管理器');
    const panel = node('section', 'lm-panel');
    const header = node('header', 'lm-header');
    const queryBox = node('label', 'lm-search');
    const query = node('input');
    query.type = 'search';
    query.placeholder = '搜索标题、提问、回复和标签';
    query.setAttribute('aria-label', '搜索会话');
    query.maxLength = 512;
    query.autocomplete = 'off';
    query.addEventListener('paste', event=>{
      const sessionId=api.linkId?.(event.clipboardData?.getData('text/plain')?.trim()||'');
      if(sessionId){event.preventDefault();open({sessionId});}
    });
    query.addEventListener('input', e => { if (!e.isComposing) update({query: query.value}, 240); });
    query.addEventListener('compositionend', () => update({query: query.value}, 240));
    query.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); update({query: query.value}); }
    });
    queryBox.append(icon('M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0Z'), query);
    const refreshButton = iconButton('刷新会话', 'M4 10a8 8 0 1 1 1 6M4 4v6h6', () => refresh());
    const closeButton = iconButton('关闭会话管理器', 'M6 6l12 12M6 18 18 6', close);
    const worktrees = button('工作树', () => act('worktrees', []), 'lm-quiet');
    const settings = iconButton('套件设置', 'M4 7h3m4 0h9M4 17h9m4 0h3M7 4h4v6H7zM13 14h4v6h-4z', () => act('settings', []));
    const heading=node('h2','lm-manager-name','会话管理器');
    heading.prepend(icon(glyphs.orbit));
    worktrees.prepend(icon(glyphs.fork));
    header.append(heading, queryBox, worktrees);
    if(api.desktopWindows?.()){
      const windows=iconButton('窗口管理',glyphs.window,()=>api.showWindowHub());
      windows.title='窗口管理 · Ctrl + Alt + L';
      header.append(windows);
    }
    header.append(refreshButton,settings,closeButton);
    const filterRow = node('div', 'lm-filters');
    const viewGroup = node('div', 'lm-views');
    const tabMap = new Map();
    for (const [key, label] of views) {
      const tab = button(label, () => update({view: key}));
      tabMap.set(key, tab);
      viewGroup.append(tab);
    }
    const project = selector('所属项目', projectId => update({projectId}));
    const section = selector('所属分区', sectionId => update({sectionId}));
    const tags = button('全部标签', tagPicker);
    tags.setAttribute('aria-expanded', 'false');
    const tools = checkbox('含工具记录', includeTools => update({includeTools}));
    tools.wrap.title = '同时检索工具调用与结果';
    const descendants = checkbox('含子项目', includeDescendants => update({includeDescendants}));
    const filterButton = button('筛选', () => {
      const expanded = filterRow.classList.toggle('lm-expanded');
      filterButton.setAttribute('aria-expanded', String(expanded));
    }, 'lm-toggle');
    filterButton.setAttribute('aria-expanded', 'false');
    const resetButton = button('重置', reset, 'lm-quiet');
    const filterDetails = node('div', 'lm-filter-details');
    filterDetails.append(project, descendants.wrap, section, tags, tools.wrap);
    filterRow.append(viewGroup, filterButton, filterDetails, resetButton);
    const savedReview = node('div', 'lm-saved-review');
    savedReview.setAttribute('role','group');
    savedReview.setAttribute('aria-label','暂存的删除复查清单');
    savedReview.hidden = true;
    const alert = node('div', 'lm-notice');
    alert.hidden = true;
    alert.setAttribute('role', 'status');
    const layout = node('div', 'lm-layout');
    const left = node('section', 'lm-results');
    left.setAttribute('aria-label', '会话列表');
    const listHeader = node('div', 'lm-list-header');
    const checkAll = checkbox('本页全选', checked => {
      for (const s of data.sessions) checked ? picked.set(s.id, s) : picked.delete(s.id);
      renderPicked();
    });
    const total = node('span', 'lm-total');
    total.setAttribute('aria-live', 'polite');
    listHeader.append(checkAll.wrap, total);
    const list = node('ul', 'lm-list');
    list.setAttribute('aria-label', '匹配的会话');
    const paging = node('footer', 'lm-paging');
    const previous = button('上一页', () => update({offset: Math.max(0, filters.offset - limit)}));
    const next = button('下一页', () => update({offset: data.next}));
    const position = node('span', 'lm-muted');
    paging.append(previous, position, next);
    const coverage = node('div', 'lm-coverage');
    left.append(listHeader, list, paging, coverage);
    const preview = node('section', 'lm-preview');
    preview.setAttribute('aria-label', '会话预览');
    layout.append(left, preview);
    const batch = node('footer', 'lm-batch');
    batch.hidden = true;
    panel.append(header, filterRow, savedReview, alert, layout, batch);
    layer.append(panel);
    refs = {
      header, query, refreshButton, views: tabMap, filterRow, filterButton, project, section, tags,
      tools, descendants, reset: resetButton, notice: alert, savedReview, layout, checkAll, total, list,
      paging, previous, next, position, coverage, preview, batch,
    };
    layer.addEventListener('keydown', onKey);
    layer.addEventListener('pointerdown', event => {
      if (popover && !popover.contains(event.target) && !anchor.contains(event.target)) closePopover();
    });
    layer.addEventListener('click', event => { if (event.target === layer && !pending) close(); });
    document.body.append(layer);window.dispatchEvent(new CustomEvent('lumina:overlay'));
    window.addEventListener('resize', onResize);
  }
  function projectName(row) {
    return data.workspaces.find(w => w.id === row.projectId)?.title || row.projectId || '未归属项目';
  }
  function sectionName(row) {
    return data.sections.find(s => s.id === row.sectionId)?.name || '';
  }
  function renderPicked() {
    const {batch, list, checkAll} = refs;
    let pageCount = 0;
    for (const input of list.querySelectorAll('[data-pick]')) {
      input.checked = picked.has(input.dataset.pick);
      if (input.checked) ++pageCount;
    }
    checkAll.input.disabled = !data.sessions.length;
    checkAll.input.checked = pageCount > 0 && pageCount === data.sessions.length;
    checkAll.input.indeterminate = pageCount > 0 && pageCount < data.sessions.length;
    batch.replaceChildren();
    batch.hidden = !picked.size;
    if (!picked.size) return;
    const rows = [...picked.values()];
    const elsewhere = picked.size - pageCount;
    const summary = button('已选 ' + picked.size + ' 条' + (elsewhere ? '（另有 ' + elsewhere + ' 条不在本页）' : ''),
      () => togglePopover(summary, '已选会话', menu => {
        menu.append(node('strong', '', '已选会话'));
        const options = node('div', 'lm-options');
        for (const row of rows) {
          const item = checkbox(titleOf(row), () => {
            picked.delete(row.id);
            closePopover();
            renderPicked();
          });
          item.input.checked = true;
          item.wrap.title = row.id;
          options.append(item.wrap);
        }
        menu.append(options);
      }), 'lm-summary');
    summary.setAttribute('aria-expanded', 'false');
    const clear = button('取消选择', () => { picked.clear(); renderPicked(); }, 'lm-quiet');
    const actions = node('div', 'lm-group');
    const run = (text, name, cls) => button(text, () => act(name, rows, {batch: true}), cls);
    if (rows.every(r => !r.archived)) actions.append(run('批量归档', 'archive'));
    if (rows.every(r => r.archived)) actions.append(run('批量恢复', 'restore'));
    actions.append(run('批量标签', 'tags'), run('移至分区', 'section'), run('永久删除', 'delete', 'lm-danger'));
    batch.append(summary, clear, actions);
  }
  function renderList() {
    const {list, total, previous, next, position, paging, coverage} = refs;
    const sessions = data.sessions;
    const count = data.total;
    total.textContent = (filters.query ? '匹配 ' : '共 ') + count + ' 条';
    paging.hidden = !filters.offset && data.next == null;
    position.textContent = (filters.offset + 1) + '–' + (filters.offset + sessions.length) + ' / ' + count;
    previous.disabled = filters.offset === 0;
    next.disabled = data.next == null;
    coverage.textContent = data.coverage?.message || '';
    coverage.hidden = !coverage.textContent;
    coverage.classList.toggle('lm-warning', !!data.coverage?.partial);
    list.replaceChildren();
    if (!sessions.length) {
      const filtered = filters.query || filters.projectId || filters.sectionId || filters.tags.length || filters.view !== 'all';
      const entry = node('li', 'lm-empty');
      entry.append(node('strong', '', filtered ? '没有匹配的会话' : '暂无可显示的会话'));
      if (filtered) entry.append(button('清除筛选条件', reset));
      else entry.append(button('重新读取', refresh));
      list.append(entry);
    }
    for (const row of sessions) {
      if (picked.has(row.id)) picked.set(row.id, row);
      const item = node('li', 'lm-row');
      item.dataset.lmSessionId = row.id;
      const check = checkbox('选择 ' + titleOf(row), checked => {
        checked ? picked.set(row.id, row) : picked.delete(row.id);
        renderPicked();
      });
      check.input.dataset.pick = row.id;
      const read = button('', () => show(row, true), 'lm-read');
      read.setAttribute('aria-current','false');
      read.setAttribute('aria-label', '预览 ' + titleOf(row));
      read.title = titleOf(row) + '\n' + row.id;
      const head = node('span', 'lm-row-head');
      const title = node('strong', 'lm-clip');
      highlight(title, titleOf(row));
      head.append(title);
      if (row.missing) head.append(node('span', 'lm-status lm-warning', '记录缺失'));
      else if (row.running) head.append(node('span', 'lm-status', '运行中'));
      else if (row.archived) head.append(node('span', 'lm-status', '已归档'));
      const meta = node('span', 'lm-meta');
      const info = [projectName(row), sectionName(row), ...(row.tags || []).map(tag => '#' + tag)].filter(Boolean).join(' · ');
      const infoText = node('span', 'lm-clip', info);
      infoText.title = info;
      const stamp=row.updatedAt ?? row.createdAt;
      const time=node('time','',dateOf(stamp));
      if(time.textContent){const date=new Date(stamp);time.dateTime=date.toISOString();time.title=dateFormat.format(date)+' '+clockFormat.format(date);}
      meta.append(infoText,time);
      read.append(head, meta);
      if (filters.query) {
        const fields = Array.isArray(row.matchedFields) ? row.matchedFields :
          Object.keys(row.matchedFields || {}).filter(key => row.matchedFields[key]);
        const matches = fields.map(key => fieldLabels[key]).filter(Boolean).join('、');
        if (matches || row.snippet) {
          const snippet = node('span', 'lm-snippet lm-clip');
          if (matches) snippet.append(node('span', 'lm-highlight', matches + ' '));
          const excerpt = node('span');
          highlight(excerpt, row.snippet);
          snippet.append(excerpt);
          read.append(snippet);
        }
      }
      item.append(check.wrap, read);
      list.append(item);
    }
    renderPicked();
  }
  async function renderImage(parent, row, message, index, token) {
    const image = node('img', 'lm-image');
    image.alt = '第 ' + message.seq + ' 条消息的图片附件';
    image.loading = 'lazy';
    image.decoding = 'async';
    const toggle = button('', () => {
      const expanded = toggle.classList.toggle('lm-enlarged');
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.title = expanded ? '缩小图片' : '放大图片';
    }, 'lm-image-button');
    toggle.title = '放大图片';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.append(image);
    parent.append(toggle);
    const failed = () => {
      if (token === previewSerial) toggle.replaceWith(node('span', 'lm-warning', '图片暂时无法读取'));
    };
    image.addEventListener('error', failed, {once: true});
    try {
      const url = await api.imageURL(row.id, message.seq, index);
      if (token !== previewSerial || !image.isConnected) return;
      if (typeof url !== 'string' || !url) return failed();
      image.src = url;
    } catch { failed(); }
  }
  async function readPage(row, offset, content, token) {
    const status = node('div', 'lm-reading lm-muted', '正在读取消息…');
    status.setAttribute('role', 'status');
    content.append(status);
    try {
      const result = await api.preview(row.id, offset, previewRequest.signal);
      if (token !== previewSerial || !content.isConnected) return;
      if (result?.sessionId !== row.id) throw new Error('返回的会话 ID 不匹配，请重试。');
      if (result.readFailed) {
        status.textContent=result.message||'记录读取失败，无法判断内容是否为空。';
        status.classList.add('lm-warning');return;
      }
      if (result.missing) {
        status.textContent = '宿主未找到这条记录，请刷新后核对。';
        status.classList.add('lm-warning');
        return;
      }
      if (!Array.isArray(result.messages)) throw new Error('消息数据异常，请刷新后重试。');
      const fragment=document.createDocumentFragment();
      const query=filters.query.trim();
      if (query && result.messages.length>15 && !previewObserver && typeof IntersectionObserver==='function') {
        // Unseen messages retain their complete selectable text. Add highlight nodes
        // only as a message approaches the viewport, and never in a stale preview.
        previewObserver=new IntersectionObserver((entries,observer)=>{
          if (token!==previewSerial) return;
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const text=entry.target;
            observer.unobserve(text);
            if (!text.isConnected || window.getSelection()?.containsNode(text,true)) continue;
            const marked=document.createDocumentFragment();
            highlight(marked,text.textContent,query);
            text.replaceChildren(marked);
          }
        },{root:content,rootMargin:'640px 0px'});
      }
      let count = 0;
      for (const msg of result.messages) {
        if (!msg || !['user', 'assistant'].includes(msg.role)) continue;
        const block = node('article', 'lm-message');
        const who = node('div', 'lm-author');
        block.dataset.lmRole=msg.role;
        who.append(node('strong', '', msg.role === 'user' ? '你' : '助手'));
        if (Number.isSafeInteger(msg.seq) && msg.seq >= 0) {
          const from = button('从此处分叉', () => act('fork', [row], {cutoffSeq: msg.seq}), 'lm-quiet');
          from.title = '分叉历史将包含本条消息';
          who.append(from);
        }
        block.append(who);
        if (typeof msg.text === 'string' && msg.text) {
          const text = node('div', 'lm-message-text');
          if (previewObserver && count>=3) {
            text.textContent=msg.text;
            previewObserver.observe(text);
          } else highlight(text,msg.text,query);
          if (msg.text.length>160) {
            const lines=Math.max(Math.ceil(msg.text.length/44),msg.text.split('\n',300).length);
            block.style.setProperty('--lm-text-estimate',Math.min(300,lines)*1.8+'em');
          }
          block.append(text);
        }
        const images = (Array.isArray(msg.attachments) ? msg.attachments : [])
          .filter(a => a?.type === 'image' && Number.isSafeInteger(a.index) && a.index >= 0);
        if (!msg.text && !images.length) block.append(node('span', 'lm-muted', '这条消息没有可预览的文字或图片。'));
        fragment.append(block);
        for (const image of images) renderImage(block, row, msg, image.index, token);
        ++count;
      }
      content.insertBefore(fragment,status);
      status.replaceChildren();
      if (!count && !offset && !result.next && !result.message && result.eventCount===0) {
        status.classList.add('lm-blank-preview');
        status.append(icon(glyphs.orbit),node('strong','','尚无对话内容'),node('p','','打开会话后可以开始第一轮任务。'));
      } else if (!count && !offset && !result.next) {
        status.classList.add('lm-blank-preview');
        status.append(icon(glyphs.orbit),node('strong','','暂无可预览的对话'),node('p','',result.message||'记录中可能还有工具调用或压缩内容。'));
      } else if (!count) status.append(node('p','',result.message||'本页暂无可预览的消息，仍可能包含工具记录或压缩内容。'));
      if (Number.isSafeInteger(result.next) && result.next > offset) {
        status.append(button('加载更多消息', () => {
          status.remove();
          readPage(row, result.next, content, token);
        }));
      } else if (count) status.remove();
    } catch (err) {
      if (token !== previewSerial || !content.isConnected) return;
      status.classList.add('lm-warning');
      status.replaceChildren(node('span', '', '预览失败 · ' + errorText(err)), button('重试', () => {
        status.remove();
        readPage(row, offset, content, token);
      }));
    }
  }
  function backToList() {
    layer.classList.remove('lm-detail');
    refs.list.querySelector('[aria-current="true"]')?.focus();
  }
  function show(row, explicit = false) {
    const token = ++previewSerial;
    previewObserver?.disconnect();
    previewObserver=null;
    previewRequest?.abort();
    previewRequest=new AbortController();
    current = row;
    const target = refs.preview;
    target.replaceChildren();
    const previous=refs.list.querySelector('.lm-read[aria-current=true]');
    previous?.setAttribute('aria-current','false');
    const selected=row && [...refs.list.children].find(item=>item.dataset.lmSessionId===row.id)?.querySelector('.lm-read');
    selected?.setAttribute('aria-current','true');
    if (!row) {
      layer.classList.remove('lm-detail');
      target.append(node('p', 'lm-empty', '选择一条会话查看内容'));
      return;
    }
    if (explicit) {
      layer.classList.add('lm-detail');
      selected?.scrollIntoView({block: 'nearest'});
    }
    // A narrow list should not make unrequested image calls for an invisible pane.
    if (narrow() && !layer.classList.contains('lm-detail')) return;
    const header = node('div', 'lm-preview-head');
    const back = button('返回列表', backToList, 'lm-back');
    const top = node('div', 'lm-preview-top');
    const title = node('h3', '', titleOf(row));
    title.title = titleOf(row);
    const primary = row.archived ?
      button('恢复会话', () => act('restore', [row]), 'lm-primary') :
      button('打开会话', () => openSession(row.id), 'lm-primary');
    primary.disabled = !!row.missing;
    top.append(title, primary);
    const info = node('details', 'lm-info');
    const summary = node('summary', 'lm-clip', [
      row.archived ? '已归档 · 只读预览' : '只读预览', projectName(row),
      sectionName(row), ...(row.tags || []).map(t => '#' + t),
    ].filter(Boolean).join(' · '));
    summary.title = '展开查看会话 ID、模型与执行目录';
    const meta = node('dl', 'lm-properties');
    for (const [key, value] of [
      ['会话 ID', row.id], ['工作目录', row.workingDirectory], ['项目', projectName(row)],
      ['分区', sectionName(row)], ['标签', (row.tags || []).join('、')],
      ['模型', row.model], ['Agent 预设', row.agentPreset],
    ]) if (value) meta.append(node('dt', '', key), node('dd', '', value));
    info.append(summary, meta);
    const actions = node('div', 'lm-actions');
    const item = (label,name,cls='lm-quiet') => {
      const action=button(label,()=>act(name,[row]),cls);
      if(glyphs[name])action.prepend(icon(glyphs[name]));
      action.dataset.lmOperation=name;
      if (name==='window' && (row.archived || row.readFailed || row.missing || ['side','subagent'].includes(row.origin))) {
        action.disabled=true;action.title=row.archived?'恢复后可在新窗口打开':'此记录无法单独打开';
      }
      return action;
    };
    actions.append(item('复制', 'copy'), item('标签', 'tags'), item('移至分区', 'section'),
      item('移至项目', 'move'), item('分叉', 'fork'), item('新窗口', 'window'));
    if (!row.archived) actions.append(item('归档', 'archive'));
    actions.append(item('永久删除', 'delete', 'lm-danger lm-quiet'));
    header.append(back, top, info, actions);
    const body = node('div', 'lm-messages');
    body.tabIndex = 0;
    body.setAttribute('aria-label', '可见对话内容');
    target.append(header, body);
    if (explicit && narrow()) back.focus();
    if (row.missing) body.append(node('p', 'lm-warning', '宿主未找到这条记录。'));
    else return readPage(row, 0, body, token);
  }
  async function act(name, rows, options = {}) {
    if (pending || !layer) return;
    const token = lifecycle;
    const ids = rows.map(row => row.id);
    pending = true;
    closePopover();
    notice('');
    try {
      const result = await api.action(name, ids, {
        ...options, session: rows.length === 1 ? rows[0] : undefined, sessions: rows,
        workspaces: data.workspaces, sections: data.sections, tags:data.tags,
      });
      if (token !== lifecycle) return;
      // A blocked operation, a cancellation or a partial failure never silently drops the failed selection.
      const completed = Array.isArray(result?.completedIds) ? result.completedIds :
        result?.changed === true && result.status !== 'partial' && !result.partial ? ids : [];
      // 永久删除也可能带走另一页已勾选的关联项。仅撤销宿主回读确认已删除的那些勾选。
      for (const id of completed) if (name === 'delete' || ids.includes(id)) picked.delete(id);
      if (result?.navigate) return close();
      if (result?.openId) await open({sessionId: result.openId});
      else if (result?.changed || completed.length) await refresh();
    } catch (err) {
      if (token === lifecycle) notice('操作未完成 · ' + errorText(err), true);
    } finally {
      if (token === lifecycle) pending = false;
    }
  }
  async function openSession(id) {
    if (pending || !layer) return;
    pending = true;
    const token = lifecycle;
    try {
      await api.openSession(id);
      if (token === lifecycle) close();
    } catch (error) {
      if (token === lifecycle) notice('无法打开会话 · ' + errorText(error), true);
    } finally {
      if (token === lifecycle) pending = false;
    }
  }
  async function load(focusId, keepScroll = false) {
    if (!layer || disposed) return;
    const serial = ++listSerial;
    listRequest?.abort();listRequest=new AbortController();
    const query = {...filters, tags: [...filters.tags], ...(focusId ? {focusId} : {})};
    const scroll = keepScroll ? refs.list.scrollTop : 0;
    const restoreFocus = refs.layout.contains(document.activeElement);
    notice('');
    closePopover();
    renderControls();
    refs.layout.setAttribute('aria-busy', 'true');
    refs.layout.inert = true;
    refs.batch.inert = true;
    refs.total.textContent = '正在读取…';
    try {
      const result = await api.list(query,listRequest.signal);
      if (serial !== listSerial) return;
      if (!Array.isArray(result?.sessions)) throw new Error('宿主未返回会话列表');
      if (Number.isSafeInteger(result.offset) && result.offset >= 0) filters.offset = result.offset;
      if (!result.sessions.length && query.offset && filters.offset && !focusId) {
        return update({offset: Math.max(0, Math.min(query.offset, filters.offset) - limit)});
      }
      data = {...result, workspaces: result.workspaces || [], sections: result.sections || [], tags: result.tags || []};
      renderControls();
      renderList();
      refs.list.scrollTop = scroll;
      const preferred = data.sessions.find(r => r.id === (focusId || current?.id));
      if (focusId && !preferred) notice('找不到指定会话，请检查归属和筛选条件。', true);
      const row = preferred || (focusId ? null : data.sessions[0]);
      if (!preferred && keepScroll && narrow()) layer.classList.remove('lm-detail');
      refs.layout.inert = refs.batch.inert = false;
      const preview = show(row, !!focusId);
      if (restoreFocus && document.activeElement === document.body) {
        (refs.list.querySelector('[aria-current="true"]') || refs.query).focus({preventScroll: true});
      }
      await preview;
    } catch (e) {
      if (serial !== listSerial) return;
      data = {...data, sessions: [], total: 0, next: null, coverage: undefined};
      renderList();
      show(null);
      refs.list.replaceChildren();
      const error = node('li', 'lm-empty');
      error.append(node('strong', '', '无法读取会话列表'), button('重试', () => load(focusId)));
      refs.list.append(error);
      refs.total.textContent = '读取失败';
      notice(errorText(e), true);
    } finally {
      if (serial === listSerial && layer) {
        refs.layout.inert = false;
        refs.batch.inert = false;
        refs.layout.removeAttribute('aria-busy');
      }
    }
  }
  function onResize() {
    closePopover();
    if (!narrow() && current && !refs.preview.childElementCount) show(current);
  }
  function onKey(event) {
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (popover) closePopover(true);
      else if (narrow() && layer.classList.contains('lm-detail')) backToList();
      else if (!pending) close();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      closePopover();
      layer.classList.remove('lm-detail');
      refs.query.select();
      return;
    }
    if (event.key !== 'Tab') return;
    const scope = popover || layer;
    // Avoid forcing layout of every off-screen message merely to test a Tab boundary.
    const targets = [...scope.querySelectorAll('button,input,select,summary,[tabindex="0"]')];
    const reachable=el=>!el.disabled && !el.closest('[inert]') && el.getClientRects().length;
    if (!event.shiftKey) targets.reverse();
    const edge=targets.find(reachable);
    if (edge && document.activeElement === edge) {
      event.preventDefault();
      targets.reverse().find(reachable)?.focus();
    }
  }
  // A saved selection lives separately from the checkboxes on the current
  // page. Opening a manager never requests a delete plan or opens a session.
  async function refreshReview() {
    if (!layer || !api.review) return;
    const serial = ++reviewSerial;
    const slot = refs.savedReview;
    try {
      const info = await api.review.peek();
      if (serial !== reviewSerial || !slot.isConnected) return;
      if (!info) { slot.hidden = true; slot.replaceChildren(); return; }
      if (slot.dataset.key === info.key && !slot.hidden) return;
      slot.dataset.key = info.key;
      const expiry = new Date(info.expiresAt);
      const label = node('span','','已暂存 '+info.count+' 条勾选');
      label.append(node('small','lm-muted', (new Date().toDateString() === expiry.toDateString()?'今天':'明天')+clockFormat.format(expiry)+' 前有效'));
      const review = button('复查删除范围', () => handle(false));
      const clear = button('放弃暂存', () => handle(true), 'lm-quiet');
      clear.title = '仅清除暂存的勾选，保留会话';
      slot.replaceChildren(label, review, clear);
      slot.hidden = false;
      async function handle(discard) {
        if (pending || !slot.isConnected || slot.dataset.key !== info.key) return;
        const token = lifecycle;
        pending = true;
        review.disabled = clear.disabled = true;
        try {
          if (discard) {
            await api.review.clear(info.key);
            if (token === lifecycle) {
              notice('已放弃暂存，所有会话和本页勾选都已保留。');
              refs.query.focus();
            }
          } else {
            const {ids} = await api.review.load(info.key);
            if (token !== lifecycle) return;
            if (!Array.isArray(ids) || ids.length !== info.count || !ids.length || new Set(ids).size !== ids.length ||
                !slot.isConnected || slot.dataset.key !== info.key) throw Error('清单已经变化，请刷新后核对。');
            pending = false;
            await act('delete',ids.map(id=>({id})),{savedReview:true});
          }
        } catch (error) {
          if (token === lifecycle) notice(errorText(error), true);
        } finally {
          if (token === lifecycle) {
            pending = false;
            review.disabled = clear.disabled = false;
            // Disabling the initiating button blurs it. A modal cannot give
            // focus back until the button is enabled, or the draft replaced.
            await refreshReview();
            if (token === lifecycle && document.activeElement === document.body) {
              const ready = !slot.hidden && review.isConnected;
              (ready ? (discard ? clear : review) : refs.query).focus({preventScroll:true});
            }
          }
        }
      }
    } catch (error) {
      if (serial === reviewSerial && slot.isConnected) {
        delete slot.dataset.key;
        slot.replaceChildren(node('span','lm-warning',errorText(error)));
        slot.hidden = false;
      }
    }
  }
  async function open(options = {}) {
    if (disposed) return;
    if (!layer) {
      previousFocus = document.activeElement;
      build();
    }
    clearTimeout(searchTimer);
    if (options.sessionId || options.query != null || options.view) {
      filters = emptyFilters();
      if (views.some(([key]) => options.view === key)) filters.view = options.view;
      if (typeof options.query === 'string') filters.query = options.query;
    }
    layer.classList.remove('lm-detail');
    refs.query.focus();
    void refreshReview();
    await load(options.sessionId);
  }
  function refresh() {
    if (!layer) return;
    clearTimeout(searchTimer);
    void refreshReview();
    return load(undefined, true);
  }
  function close() {
    if (!layer) return;
    ++listSerial;
    ++previewSerial;
    ++lifecycle;
    ++reviewSerial;
    listRequest?.abort();previewRequest?.abort();
    previewObserver?.disconnect();previewObserver=null;
    clearTimeout(searchTimer);
    closePopover();
    window.removeEventListener('resize', onResize);
    layer.remove();window.dispatchEvent(new CustomEvent('lumina:overlay'));
    layer = current = refs = null;
    picked.clear();
    pending = false;
    if (previousFocus?.isConnected) previousFocus.focus({preventScroll: true});
    previousFocus = null;
  }
  function dispose() { disposed = true; close(); }
  return {open, close, refresh, refreshReview, dispose};
}
