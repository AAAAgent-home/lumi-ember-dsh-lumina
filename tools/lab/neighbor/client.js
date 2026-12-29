window.__ModuleLoader__.load({id:'@lab/dsh-neighbor',factory(require) {
  const React = require('react'), h = React.createElement;
  const section = 'lab-neighbor';
  const border = '1px solid color-mix(in srgb, currentColor 24%, transparent)';
  const button = {font:'inherit',color:'inherit',background:'transparent',border,borderRadius:8,padding:'6px 12px',cursor:'pointer'};
  async function request(cmd) {
    const response = await fetch('/api/dsh/lab-neighbor',{
      method:'POST', headers:{'content-type':'application/json','x-lab-neighbor':'1'}, body:JSON.stringify(cmd),
    });
    const body = await response.json();
    if (!response.ok || !body.ok) throw Error(body.error || '笔记操作未完成');
    return body.result;
  }
  function apply(ctx) {
    // Only copy a clicked row's identifier. Choosing a row never changes a DSH session.
    let target = null;
    function open(id = null) {
      target = id;
      ctx.get('settingsNavigation').open({section});
    }
    function Launcher({children}) {
      return h(React.Fragment,null,children,h('button',{
        'data-lab-neighbor':'launch',type:'button','aria-label':'打开邻插件笔记',title:'打开邻插件笔记',
        onClick:() => open(),
        style:{...button,display:'grid',placeItems:'center',flex:'0 0 auto',width:28,height:28,padding:0},
      },h('svg',{viewBox:'0 0 24 24',width:17,height:17,stroke:'currentColor',strokeLinecap:'round',
        strokeLinejoin:'round',strokeWidth:1.7,fill:'none','aria-hidden':true},
        h('path',{d:'M4 3h16v12l-6 6H4zM14 21v-6h6M8 8h8M8 12h4'}))));
    }
    function Settings() {
      const [clicked] = React.useState(target);
      const [note,setNote] = React.useState('');
      const [stored,setStored] = React.useState(null);
      const [busy,setBusy] = React.useState(true);
      const [status,setStatus] = React.useState('正在读取…');
      const sessionId = clicked ?? stored?.sessionId ?? null;
      const sequence = React.useRef(0);
      async function run(op) {
        const ticket = ++sequence.current;
        setBusy(true);
        setStatus(op === 'read' ? '正在读取…' : '正在保存…');
        try {
          const result = await request(op === 'read' ? {op} : {op,revision:stored.revision,note,sessionId});
          if (sequence.current !== ticket) return;
          setStored(result);
          setNote(result.note);
          setStatus((op === 'read' ? '已读取' : '已保存') + ' · 修订 ' + result.revision);
        } catch (error) {
          if (sequence.current === ticket) setStatus(error.message || '笔记操作未完成');
        } finally {
          if (sequence.current === ticket) setBusy(false);
        }
      }
      React.useEffect(() => {
        target = null;
        run('read');
        return () => { ++sequence.current; };
      },[]);
      return h('section',{'data-lab-neighbor':'settings','data-lab-neighbor-revision':stored?.revision,
          style:{display:'grid',gap:12,padding:'16px 0',fontSize:14,lineHeight:1.6,maxWidth:640}},
        h('h2',{style:{fontSize:18,fontWeight:600,margin:0}},'邻插件笔记'),
        h('p',{style:{margin:0}},'这份笔记单独保存在当前 DSH 配置中。保存时可附上从菜单选中的会话 ID。'),
        h('span',{'data-lab-neighbor-target':sessionId || '',style:{fontSize:13,overflowWrap:'anywhere'}},
          sessionId ? '关联会话 ' + sessionId : '尚未关联会话'),
        h('label',{style:{display:'grid',gap:6}},'独立笔记',
          h('textarea',{'aria-label':'独立笔记',maxLength:2048,rows:5,value:note,disabled:busy || !stored,
            onChange:event => setNote(event.target.value),
            style:{font:'inherit',lineHeight:1.7,color:'inherit',background:'transparent',border,
              boxSizing:'border-box',borderRadius:10,width:'100%',padding:12,resize:'vertical'}})),
        h('div',{style:{display:'flex',gap:10,alignItems:'center',flexWrap:'wrap'}},
          h('button',{style:{...button,background:'#15644f',borderColor:'#15644f',color:'#fff'},type:'button',
            disabled:busy || !stored,onClick:() => run('write')},'保存笔记'),
          h('button',{style:button,type:'button',disabled:busy,onClick:() => run('read')},'重新读取'),
          h('span',{role:'status',style:{fontSize:13}},status)));
    }
    ctx.slots.inject('settings.section',() => ctx.slots.register({
      name:'settings.section',id:section,order:35,label:'邻插件笔记',
    },Settings));
    ctx.slots.inject('sidebar.session.action',() => ctx.slots.register({
      name:'sidebar.session.action',id:section,order:75,
    },Launcher));
    ctx.inject(['contextMenus'], inner => {
      for (const target of ['session','sessionHeader']) {
        inner.effect(() => inner.get('contextMenus').register({
          id:'lab.neighbor',target,order:620,
          resolve:({sessionId},signal) => !sessionId || signal?.aborted ? [] : [
            {id:'note',label:'用邻插件记笔记',run:() => open(sessionId)},
          ],
        }),'Independent note menu ' + target);
      }
    });
  }
  return {inject:['slots'],apply};
}});
