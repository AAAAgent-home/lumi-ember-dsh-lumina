"""Build an offline Windows distribution and audit the npm pack boundary."""
from pathlib import Path, PurePosixPath
import argparse, hashlib, json, os, re, shutil, subprocess, sys, tarfile, zipfile
ROOT = Path(__file__).resolve().parents[1]
TEMP = ROOT / '.astra'
SHARE = ROOT / 'tools' / 'share'
PKG = json.loads((ROOT/'package.json').read_text(encoding='utf-8'))
NAME = PKG['name']
VERSION = PKG['version']
HOST = PKG['engines']['dsh']
STEM = 'Lumina-DSH-'+VERSION+'-Windows'
ARCHIVE = NAME[1:].replace('/','-')+'-'+VERSION+'.tgz'
def digest(data):
    return hashlib.sha256(data).hexdigest()
def require(value, message):
    if not value:
        raise ValueError(message)
def crlf(text):
    return (text.strip().replace('\r\n','\n').replace('\n','\r\n')+'\r\n').encode('utf-8')
def read(name):
    return (SHARE/name).read_text(encoding='utf-8').strip()
def helper(mode, sha):
    install=mode in ('install','online')
    operation=read(mode+'.cmd.in')
    if mode=='online':
        # Share the profile/legacy preflight, without touching the offline cache.
        preflight,sep,_=read('install.cmd.in').partition('set "LM_INPUT=')
        require(sep and 'LM_PREVIOUS' in preflight,'missing install preflight')
        operation=preflight+operation
    text=read('helper.cmd.in').replace('@OPERATION@',operation)
    fields={'NAME':NAME,'VERSION':VERSION,'HOST':HOST,'HOST_LIST':"','".join(HOST.split(' || ')),'ARCHIVE':ARCHIVE,
        'DIGEST':sha.upper(),'SHORT':sha[:16],'ACTION':'Install' if install else 'Uninstall',
        'SUCCESS':'Installed. Restart DSH and open Settings / Lumina.' if install else 'Uninstalled. Package cache, preferences and sessions were kept.'}
    for key,value in fields.items():
        text=text.replace('@'+key+'@',value)
    require(not re.search('@[A-Z]+@',text),'unresolved template')
    # Batch files must parse even when cmd.exe has no console or uses a DBCS code page.
    require(text.isascii() and 'chcp' not in text.lower(),'unsafe locale-dependent Windows helper')
    require(max(map(len,text.splitlines()))<4096,'Windows helper line too long')
    return crlf(text)
def inspect(package):
    require(HOST==PKG['peerDependencies']['@deepseek-ai/dsh']=='0.4.0-rc.1 || 0.4.0-rc.2','host range drift')
    expected={'package.json'}
    for pattern in PKG['files']:
        require(not pattern.startswith(('/', '\\')) and '..' not in pattern,'bad whitelist path')
        files=[p for p in ROOT.glob(pattern) if p.is_file()]
        require(files,'empty whitelist entry '+pattern)
        for file in files:
            require(file.resolve()==file,'redirected source '+str(file))
            expected.add(file.relative_to(ROOT).as_posix())
    for key in ['dependencies','optionalDependencies','bundledDependencies']:
        require(not PKG.get(key),key+' requires an offline packaging review')
    require(not set(PKG.get('scripts',{})).intersection({'install','preinstall','postinstall','prepare'}),'unexpected package lifecycle')
    seen={}
    with tarfile.open(package,'r:gz') as tf:
        for item in tf:
            path=PurePosixPath(item.name)
            require(item.isfile() and not path.is_absolute() and path.parts[0]=='package' and '..' not in path.parts,'irregular entry')
            rel=path.relative_to('package').as_posix()
            require(rel in expected and rel not in seen,'unexpected '+rel)
            content=tf.extractfile(item).read()
            require(content==(ROOT/rel).read_bytes(),'pack content drift '+rel)
            if rel.endswith(('.js','.mjs','.css','.ps1','.json','.yml','.md','.svg','.html')):
                source=content.decode('utf-8')
                require(rel.endswith('.ps1') or '\r\n' not in source,'normalize runtime line endings '+rel)
                require(not re.search(r'(?i)(?:[c-z]:(?:\\+|/)(?:projects|users)[\\/]|lumina-isolated-dummy|\.astra[\\/]|(?:sk-|ghp_)[a-zA-Z0-9]{22,}|-----BEGIN PRIVATE KEY)',source),'private material '+rel)
            seen[rel]=dict(bytes=len(content),sha256=digest(content))
    require(expected==set(seen),'missing '+','.join(sorted(expected-set(seen))))
    for section in ['assets/stills/lite/','assets/stills/native/','assets/stills/thumbs/']:
        require(sum(path.startswith(section) for path in seen)==8,'expected eight images in '+section)
    require(not any(path.endswith(('.zip','.psd','.spine','.tgz')) or path.startswith(('visual-lab/','evidence/')) for path in seen),'developer material in runtime')
    for key,sha in json.loads(read('media.json')).items():
        require(seen.get('assets/'+key,{}).get('sha256')==sha,'missing locked asset '+key)
    for rel in ['assets/window-hub.js','suite/window-layout.js','suite/window-watch.js','suite/dsh-webview.ps1','assets/workspace.html','assets/workspace.js','assets/workspace.css','lib/index.js','lib/client.js','assets/suite.css','suite/server.js','suite/dsh-window.ps1','suite/dsh-trees-probe.ps1','cordis.patch.yml']:
        require(rel in seen,'required asset missing '+rel)
    return dict(sorted(seen.items()))
def build():
    parser=argparse.ArgumentParser()
    parser.add_argument('--trial',type=str,help='private staging label; defaults to frozen dist output')
    opt=parser.parse_args()
    label=opt.trial or 'final-'+re.sub('[^a-z0-9-]','-',VERSION.lower())
    require(re.fullmatch('[a-z0-9-]{1,30}',label),'invalid label')
    require(not opt.trial or not re.fullmatch('final(?:-.*)?',label),'reserved release label')
    work=TEMP/'packs'/label
    proof=ROOT/'evidence'/'ASTRA'/'MAIN'/('release-'+label)
    require(work.resolve()==work and not work.exists() and not proof.exists(),'use a fresh staging label or reproduce the frozen release')
    work.mkdir(parents=True,exist_ok=True)
    out=work if opt.trial else ROOT/'dist'
    out.mkdir(exist_ok=True)
    require(out.resolve()==out,'redirected output')
    target=out/(STEM+'.zip')
    subprocess.run([sys.executable,'tools/checklist.py','--check'],cwd=ROOT,check=True)
    subprocess.run([sys.executable,'tools/still-release.py','--check'],cwd=ROOT,check=True)
    subprocess.run([sys.executable,'tools/media-lock.py'],cwd=ROOT,check=True)
    subprocess.run([sys.executable,'tools/webview-sdk.py','--check'],cwd=ROOT,check=True)
    subprocess.run([sys.executable,'build.py','--check'],cwd=ROOT,check=True)
    subprocess.run(['node','tools/motion/build.mjs','--check'],cwd=ROOT,check=True)
    npm=shutil.which('npm.cmd' if os.name=='nt' else 'npm')
    require(npm,'npm unavailable')
    proc=subprocess.run([npm,'pack','--offline','--ignore-scripts','--cache',str(TEMP/'npm-cache'),'--pack-destination',str(work),'--json'],
        cwd=ROOT,check=True,stdout=subprocess.PIPE)
    packed=json.loads(proc.stdout)[0]
    require(packed['filename']==ARCHIVE,'archive naming drift')
    payload=work/ARCHIVE
    files=inspect(payload)
    tgz=payload.read_bytes()
    sha=digest(tgz)
    components={ARCHIVE:tgz,'Install.cmd':helper('install',sha),'Install-Online.cmd':helper('online',sha),'Uninstall.cmd':helper('remove',sha),
        '试用清单.html':(ROOT/'MANUAL_TEST.html').read_bytes(),
        '安装与回退.md':crlf((ROOT/'README.md').read_text(encoding='utf-8'))}
    components['SHA256SUMS.txt']=crlf('\n'.join(digest(blob)+'  '+file for file,blob in components.items()))
    candidate=work/'container.zip'
    with zipfile.ZipFile(candidate,'w') as zipf:
        for name,data in components.items():
            z=zipfile.ZipInfo(STEM+'/'+name,(2020,1,1,0,0,0))
            z.create_system=0
            z.external_attr=0x20
            zipf.writestr(z,data,compress_type=zipfile.ZIP_STORED)
    archiveHash=digest(candidate.read_bytes())
    if target.exists():
        require(digest(target.read_bytes())==archiveHash,'destination already frozen with a different checksum; preserve it')
    else:
        shutil.copyfile(candidate,target)
    verify=work/'解压安装 测试'
    require(not verify.exists() or verify.resolve()==verify,'redirected test path')
    with zipfile.ZipFile(target) as check:
        require(check.testzip() is None and set(check.namelist())=={STEM+'/'+n for n in components},'ZIP verification failure')
        # Only materialize known, verified entries.
        for name,data in components.items():
            value=check.read(STEM+'/'+name)
            require(value==data,'ZIP member mismatch')
            member=verify/STEM/name
            member.parent.mkdir(parents=True,exist_ok=True)
            require(member.resolve()==member,'redirected test member')
            member.write_bytes(value)
    proof.mkdir(parents=True)
    summary={'name':NAME,'version':VERSION,'desktop':HOST,'file':target.name,'sha256':archiveHash,'bytes':target.stat().st_size,
             'package':ARCHIVE,'packageSha256':sha,'installedBytes':sum(r['bytes'] for r in files.values()),'fileCount':len(files),
             'entries':{k:digest(v) for k,v in components.items()}}
    (proof/'manifest.json').write_text(json.dumps(dict(summary,contents=files),indent=2,ensure_ascii=False)+'\n',encoding='utf-8')
    target.with_suffix('.zip.sha256').write_text(archiveHash+'  '+target.name+'\n',encoding='ascii')
    print(json.dumps({k:summary[k] for k in ['version','desktop','file','bytes','sha256','fileCount']}))
if __name__=='__main__':
    build()
