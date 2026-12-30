import importlib.util,tempfile,json,hashlib,sys
from pathlib import Path
module=importlib.util.spec_from_file_location('maintenance',str(Path(sys.argv[1] if len(sys.argv)>1 else Path(__file__).resolve().parents[2])/'tools/archive-maintenance.py'));m=importlib.util.module_from_spec(module);module.loader.exec_module(m)
tempfile.tempdir=str(Path(__file__).parent)
sid='session-00000000-0000-0000-0000-000000000001';jobid='00000000-0000-0000-0000-000000000002'
def fixture(root):
 home=Path(root);log=home/'sessions/workspace'/sid/'session.v4.jsonl';log.parent.mkdir(parents=True);log.write_text('fixture',encoding='utf-8')
 def put(rel,value):
  p=home/rel;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(value),encoding='utf-8')
 put('storages/workspace.json',{'global':{'archivedSessionIds':[sid]},'tables':{'workspaces':{'w':{'sessionIds':[sid,'keep']}}}})
 put('storages/session_projcache.json',{'tables':{'sessions':{sid:{},'keep':{}}}})
 put('storages/session_projcache/sessions/'+sid+'.json',{'record':{}})
 put('storages/dsh-context/overview-cache.v1.json',{'sessions':[{'session':{'id':sid}},{'session':{'id':'keep'}}]})
 put('cache/lumina-maintenance/'+jobid+'.json',{'operation':'permanent-delete','sessionId':sid,'logPath':str(log),'logSha256':hashlib.sha256(log.read_bytes()).hexdigest()})
 return home,log
with tempfile.TemporaryDirectory() as d:
 h,log=fixture(d);r=m.execute(h,jobid,sid,False);assert r['deleted'];assert not log.parent.exists();assert not (h/'storages/session_projcache/sessions'/(sid+'.json')).exists();assert 'keep' in (h/'storages/workspace.json').read_text()
with tempfile.TemporaryDirectory() as d:
 h,log=fixture(d);log.write_text('changed');
 try:m.execute(h,jobid,sid,False);raise AssertionError('mutation after review must refuse')
 except RuntimeError:assert log.exists()
with tempfile.TemporaryDirectory() as d:
 h,log=fixture(d);original=m.os.replace
 def fail(*a):raise PermissionError('simulated locked index')
 m.os.replace=fail
 try:m.execute(h,jobid,sid,False);raise AssertionError('failure must rollback')
 except PermissionError:assert log.exists();assert sid in (h/'storages/workspace.json').read_text()
 finally:m.os.replace=original
print('OFFLINE_DELETE_SUCCESS_STALE_AND_ROLLBACK_PASS')
