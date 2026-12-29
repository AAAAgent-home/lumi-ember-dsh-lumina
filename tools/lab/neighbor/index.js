// Independent owner-side note. No access to session services or any other storage domain.
const validSession = id => id === null || typeof id === 'string' && /^[a-zA-Z0-9_.-]{1,160}$/.test(id);
function validate(value) {
  if (!Number.isSafeInteger(value?.revision) || value.revision < 0 ||
      typeof value.note !== 'string' || value.note.length > 2048 || !validSession(value.sessionId)) {
    throw Error('Invalid note');
  }
  return value;
}
function reply(status, result) {
  return Response.json(status === 200 ? {ok:true,result} : {ok:false,error:result},
    {status,headers:{'Cache-Control':'no-store'}});
}

export function apply(ctx) {
  ctx.inject(['connection','storageDomain'], owner => {
    owner.effect(() => {
      let domain, closed = false, tail = Promise.resolve();
      function open() {
        domain ??= owner.get('storageDomain').open({
          name:'lab_neighbor', version:1, tables:{},
          global:{initial:{revision:0,note:'',sessionId:null},schema:{parse:validate}},
        }).catch(error => { domain = null; throw error; });
        return domain;
      }
      async function processNote(cmd) {
        if (closed) return reply(503,'笔记插件已关闭');
        const store = (await open()).global;
        const current = validate(store.get());
        if (cmd.op === 'read') return reply(200,current);
        if (cmd.revision !== current.revision) return reply(409,'笔记已在其他窗口更新，请重新读取');
        if (closed) return reply(503,'笔记插件已关闭');
        const next = validate({revision:current.revision+1,note:cmd.note,sessionId:cmd.sessionId});
        await store.set(next);
        return reply(200,next);
      }
      const release = owner.get('connection').fetch.register({
        path:'/api/dsh/lab-neighbor',methods:['POST'],requestBody:'buffered',
        async fetch(req) {
          if (req.method !== 'POST' || req.headers.get('x-lab-neighbor') !== '1' ||
              ![null,'same-origin','none'].includes(req.headers.get('sec-fetch-site')) ||
              !/^application\/json(?:;|$)/i.test(req.headers.get('content-type') || '')) {
            return reply(403,'请求不受支持');
          }
          let cmd;
          try {
            const body = await req.arrayBuffer();
            if (body.byteLength > 16384) return reply(413,'笔记过长');
            cmd = JSON.parse(new TextDecoder().decode(body));
            if (cmd?.op === 'write') validate(cmd);
            else if (cmd?.op !== 'read') return reply(400,'无效操作');
          } catch { return reply(400,'笔记格式不正确'); }
          const result = tail.then(() => processNote(cmd));
          tail = result.then(() => {}, () => {});
          return result.catch(() => reply(503,'笔记服务不可用'));
        },
      });
      return async () => {
        closed = true;
        release?.();
        await tail;
        if (domain) await (await domain).close();
      };
    },'Independent lab note');
  });
}
