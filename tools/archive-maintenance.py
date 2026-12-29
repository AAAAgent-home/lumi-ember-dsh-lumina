"""Explicit offline executor for previously reviewed GUI deletion requests.
Usage: python tools/archive-maintenance.py --home <DSH_HOME> --job <UUID> --confirm <SESSION_ID>
No auto-discovery, no background execution, no live storage edits.
"""
from pathlib import Path
import argparse,hashlib,json,os,re,shutil,subprocess,sys

def execute(home,job_id,confirm,check_running=True):
 home=Path(home).resolve();root=home/'cache/lumina-maintenance'
 if check_running:
  if os.name!='nt':raise RuntimeError('This maintenance command currently requires Windows process verification')
  result=subprocess.run(['tasklist','/FI','IMAGENAME eq DeepSeek Harness.exe','/FO','CSV','/NH'],capture_output=True,text=True,check=True)
  if 'deepseek harness.exe' in result.stdout.lower():raise RuntimeError('Exit all DSH processes before maintenance')
 if not job_id or any(c not in '0123456789abcdef-' for c in job_id):raise ValueError('Invalid job ID')
 jobpath=root/(job_id+'.json');job=json.loads(jobpath.read_text(encoding='utf-8'))
 sid=job['sessionId']
 if not re.fullmatch(r'session-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}',sid):raise ValueError('Invalid session ID')
 for folder in [home/'storages',home/'storages/session_projcache',home/'storages/session_projcache/sessions',home/'storages/dsh-context',home/'cache',root,root/'recycle']:
  if folder.is_symlink() or getattr(folder,'is_junction',lambda:False)():raise RuntimeError('Linked maintenance or cache directories are refused')
 if sid!=confirm or job['operation']!='permanent-delete':raise ValueError('Explicit confirmation must match the reviewed session ID')
 workspace=home/'storages/workspace.json';w=json.loads(workspace.read_text(encoding='utf-8'))
 if sid not in w['global'].get('archivedSessionIds',[]):raise RuntimeError('Session is no longer archived; deletion refused')
 original=Path(job['logPath']).resolve() if job.get('logPath') else None
 if original:
  sessions=(home/'sessions').resolve()
  if not original.is_relative_to(sessions) or original.parent.name!=sid:raise RuntimeError('Unsafe session path')
  if any(p.is_symlink() for p in [original,*original.parents] if p!=sessions.parent):raise RuntimeError('Linked paths are refused')
  if hashlib.sha256(original.read_bytes()).hexdigest()!=job['logSha256']:raise RuntimeError('Session changed since review; deletion refused')
 else:
  if any((d/sid).exists() for d in (home/'sessions').iterdir() if d.is_dir()):raise RuntimeError('Missing session reappeared; review again')
 transaction=root/'recycle'/job_id
 if transaction.exists():raise RuntimeError('Unfinished transaction exists; restore it before retrying')
 transaction.mkdir(parents=True);changed=[];moved=False
 def change(rel,mutate):
  p=home/rel
  if not p.exists():return
  value=json.loads(p.read_text(encoding='utf-8'));mutate(value)
  dest=transaction/rel;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest);changed.append((p,dest))
  tmp=p.with_name(p.name+'.lumina.tmp');tmp.write_text(json.dumps(value,ensure_ascii=False,indent=2),encoding='utf-8');os.replace(tmp,p)
 def ws(d):
  for k in ['archivedSessionIds','pinnedSessionIds']:
   if k in d['global']:d['global'][k]=[x for x in d['global'][k] if x!=sid]
  for item in d['tables']['workspaces'].values():item['sessionIds']=[x for x in item.get('sessionIds',[]) if x!=sid]
 def cache(d):d.get('tables',{}).get('sessions',{}).pop(sid,None)
 def overview(d):d['sessions']=[x for x in d.get('sessions',[]) if x.get('session',{}).get('id')!=sid]
 try:
  if original:shutil.move(str(original.parent),str(transaction/'session'));moved=True
  change(Path('storages/workspace.json'),ws)
  change(Path('storages/session_projcache.json'),cache)
  change(Path('storages/dsh-context/overview-cache.v1.json'),overview)
  current=home/'storages/session_projcache/sessions'/(sid+'.json')
  if current.exists():
   dest=transaction/'cache-record.json';shutil.copy2(current,dest);changed.append((current,dest));current.unlink()
  verified=json.loads(workspace.read_text(encoding='utf-8'));refs=verified['global'].get('archivedSessionIds',[])+verified['global'].get('pinnedSessionIds',[])+[i for item in verified['tables']['workspaces'].values() for i in item.get('sessionIds',[])]
  if sid in refs:raise RuntimeError('Workspace index still references target session')
  f=home/'storages/session_projcache.json'
  if f.exists() and sid in json.loads(f.read_text(encoding='utf-8')).get('tables',{}).get('sessions',{}):raise RuntimeError('Projection index still references target session')
  f=home/'storages/dsh-context/overview-cache.v1.json'
  if f.exists() and any(x.get('session',{}).get('id')==sid for x in json.loads(f.read_text(encoding='utf-8')).get('sessions',[])):raise RuntimeError('Overview still references target session')
  jobpath.rename(jobpath.with_suffix('.completed.json'))
 except BaseException:
  for p,backup in reversed(changed):p.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(backup,p)
  if moved:shutil.move(str(transaction/'session'),str(original.parent))
  shutil.rmtree(transaction)
  raise
 # Only after all indexes have passed verification is the staged content purged.
 shutil.rmtree(transaction)
 return {'sessionId':sid,'deleted':True,'indexesVerified':True}

if __name__=='__main__':
 a=argparse.ArgumentParser();a.add_argument('--home',required=True);a.add_argument('--job',required=True);a.add_argument('--confirm',required=True);args=a.parse_args()
 try:print(json.dumps(execute(args.home,args.job,args.confirm)))
 except Exception as e:print(str(e),file=sys.stderr);sys.exit(1)
