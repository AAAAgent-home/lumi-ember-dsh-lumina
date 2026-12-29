/*
 * 原生 DSH 菜单。优先级为打开与复制、分类与分叉、独立确认的删除。
 * 字号、间距、主题、焦点、弹出定位和过渡均由 ContextMenus 持有。
 * 仅提供 16px 线性图标，图标标记 data-lm-menu-icon 供宿主侧检查。
 */
function createLuminaMenu(ctx, api) {
  const menus = ctx.get?.('contextMenus') || ctx.contextMenus;
  if (!menus?.register || !menus?.open) throw new Error('当前宿主未提供会话菜单服务。');
  const enabled = id => api.enabled(id) === true;
  const releases = [];
  let disposed = false;
  const paths = {
    preview:'M3 5h18v14H3zM9 5v14M12 9h6M12 13h4',
    copy:'M8 8h12v13H8zM4 16H3V3h12v1',
    move:'M3 18V5h6l3 3h9v4M12 17h9m-3-3 3 3-3 3',
    section:'M4 5h16v14H4zM4 10h16M9 10v9',
    tags:'M4 4h8l9 9-8 8-9-9zM9 9h.1',
    fork:'M6 4v16M6 13c0-5 12-1 12-8M15 8l3-3 3 3',
    window:'M11 5H4v15h15v-7M14 4h6v6M20 4l-9 9',
    delete:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
  };
  const glyphKey = id => 'lumina.suite.' + id;
  const copies = [
    ['title','复制标题'], ['sessionId','复制会话 ID'], ['workingDirectory','复制当前工作目录'],
    ['sessionLink','复制会话链接'], ['markdown','复制为 Markdown'], ['lastRound','复制最近一轮对话'],
    ['allUserQuestions','复制全部用户提问'], ['allVisibleConversation','复制全部可见对话'],
  ];
  const requires = {manager:'会话管理器',multiWindow:'多窗口',worktree:' Git 工作树'};

  // The framework aborts the preparation signal before invoking a selected callback.
  // Capture primitive identity here; recheck feature ownership at execution instead.
  function resolve(target, signal) {
    const id = target?.sessionId;
    if (disposed || signal?.aborted || !enabled('contextMenu') || typeof id !== 'string' || !id.trim()) return [];
    const displayTitle = typeof target.displayTitle === 'string' ? target.displayTitle : '';
    function action(key, label, name, options = {}, feature) {
      const blocked = feature && !enabled(feature);
      return {
        id:key,
        label:blocked ? '去设置启用' + requires[feature] : label,
        failureLabel:'“' + label + '”未完成，请核对会话和宿主权限。',
        async run() {
          if (disposed || !enabled('contextMenu')) return;
          try {
            // A stale "enable" entry must never execute a write, even if another window enabled it.
            if (feature && (blocked || !enabled(feature))) {
              await api.openSettings({feature});
            } else if (name === 'preview') {
              await api.openManager({sessionId:id});
            } else {
              await api.action(name,[id],{...options,displayTitle});
            }
          } catch (err) {
            if (disposed) return;
            const message = String(err?.message || err || '操作未完成。');
            if (api.report) api.report(message);
            else if (menus.notify) menus.notify(message,false);
            else throw err;
          }
        },
      };
    }
    function row(item) {
      return {...item,icon:{key:glyphKey(item.id)}};
    }
    const forkChoices = [
      action('current','在当前工作区分叉','fork',{destination:'current'}),
      action('project','分叉到其他项目','fork',{destination:'project'}),
      action('worktree','分叉到新 Git 工作树','fork',{destination:'worktree'},'worktree'),
      action('cutoff','指定消息截止位置','fork',{destination:'current',chooseMessage:true}),
      action('new-window','分叉并在新窗口打开','fork',{destination:'current',newWindow:true},'multiWindow'),
    ];
    return [
      {...row(action('preview','在管理器中查看','preview',{},'manager')),separatorBefore:true},
      row({id:'copy',label:'复制',children:copies.map(([variant,label])=>action(variant,label,'copy',{variant}))}),
      row(action('move','移至项目…','move')),
      row(action('section','移至分区…','section')),
      row(action('tags','管理标签…','tags')),
      row({id:'fork',label:'分叉选项',children:forkChoices}),
      row(action('window','在新窗口中打开','window',{},'multiWindow')),
      // Only the uniform action router may preflight, confirm, re-check and execute this request.
      {...row(action('delete','永久删除…','delete')),danger:true,separatorBefore:true,afterContent:true},
    ];
  }

  function context(event, session) {
    if (disposed || !enabled('contextMenu') || !event || typeof session?.id !== 'string' || !session.id.trim()) return false;
    const target = {kind:'session',value:{sessionId:session.id,displayTitle:String(session.title || '')}};
    const el = event.currentTarget;
    const rect = el?.getBoundingClientRect?.();
    const keyboard = event.type !== 'contextmenu' || !(event.clientX || event.clientY);
    const point = keyboard ? {x:rect?.left ?? 0,y:rect?.bottom ?? 0} : {x:event.clientX,y:event.clientY};
    event.preventDefault();
    event.stopPropagation();
    const focus = el?.matches?.('button') ? el : el?.querySelector?.('button');
    focus?.focus({preventScroll:true});
    menus.open(target,point);
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    // Unregister only our providers. DSH also withdraws their active occurrence callbacks.
    for (const release of releases.splice(0).reverse()) release();
  }
  try {
    if (ctx.slots?.inject && api.React?.createElement) {
      const h = api.React.createElement;
      releases.push(ctx.slots.inject('contextMenu.icon',function* () {
        for (const [name,path] of Object.entries(paths)) {
          yield ctx.slots.register({name:'contextMenu.icon',key:glyphKey(name)},() =>
            h('svg',{'data-lm-menu-icon':name,width:16,height:16,viewBox:'0 0 24 24',
              fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round',
              'aria-hidden':true}, h('path',{d:path})));
        }
      }));
    }
    // A single provider per target keeps internal grouping stable and leaves built-in actions untouched.
    for (const target of ['session','sessionHeader']) {
      releases.push(menus.register({id:'lumina.suite',target,order:700,resolve}));
    }
  } catch (err) {
    dispose();
    throw err;
  }
  return {context,dispose};
}
