"""Rebuild a reviewed commit in a new local directory and compare all release bytes."""
import argparse,hashlib,json,os,re,shutil,subprocess,sys,tarfile
from pathlib import Path,PurePosixPath
BASE=Path(__file__).resolve().parents[1]
AREA=BASE/'.astra'
PROOF=BASE/'evidence/ASTRA/MAIN'
SOURCES=['.gitattributes','package.json','skin.json','README.md','MANUAL_TEST.md','MANUAL_TEST.html',
         'build.py','cordis.patch.yml','lib','suite','assets','tools/checklist.py','tools/still-release.py',
         'tools/media-lock.py','tools/webview-sdk.py','tools/motion','tools/share','tools/release.py']
def require(value,message):
    if not value:raise ValueError(message)
def run(*args,cwd=BASE):
    return subprocess.run(args,cwd=cwd,encoding='utf8',stdout=subprocess.PIPE,check=True,
        env={**os.environ,'npm_config_offline':'true','npm_config_audit':'false','npm_config_fund':'false',
             'GIT_CONFIG_NOSYSTEM':'1','GIT_CONFIG_GLOBAL':str(AREA/'main/git-test-config')}).stdout.strip()
def digest(file):
    with open(file,'rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()
def read(p):return json.loads(p.read_text(encoding='utf8'))
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('label',help='unique, empty reproduction directory')
    parser.add_argument('--commit',default='HEAD')
    parser.add_argument('--reference',help='defaults to the frozen manifest for this package version')
    args=parser.parse_args()
    if args.reference is None:
        version=read(BASE/'package.json')['version']
        args.reference='final' if version=='0.0.1-alpha' else 'final-'+re.sub('[^a-z0-9-]','-',version.lower())
    for label in [args.label,args.reference]:
        require(re.fullmatch('[a-z0-9-]{1,30}',label),'invalid label')
    require(re.fullmatch('HEAD|[0-9a-f]{7,40}',args.commit),'use a commit hash')
    ref=read(PROOF/('release-'+args.reference)/'manifest.json')
    original=BASE/'dist' if args.reference=='final' or args.reference.startswith('final-') else AREA/'packs'/args.reference
    require(re.fullmatch(r'\d+\.\d+\.\d+(?:-[a-z0-9]+(?:\.[a-z0-9]+)*)?',ref['version'])
            and ref['file']=='Lumina-DSH-'+ref['version']+'-Windows.zip','unexpected archive')
    original=original/ref['file']
    require(original.resolve()==original and digest(original)==ref['sha256'],'missing or wrong reference')
    rev=run('git','rev-parse','--verify',args.commit+'^{commit}')
    require(re.fullmatch('[0-9a-f]{40}',rev),'invalid commit')
    lab=AREA/('repro-'+args.label)
    require(lab.resolve()==lab and not lab.exists(),'use a new directory')
    tree=lab/'src'
    tree.mkdir(parents=True)
    tar=lab/'tracked-source.tar'
    run('git','archive','--format=tar','--output='+str(tar),rev,'--',*SOURCES)
    count=0
    with tarfile.open(tar,'r:') as src:
        for entry in src:
            key=PurePosixPath(entry.name)
            require(not key.is_absolute() and '..' not in key.parts and not re.search(r'[\\:]',entry.name),'path outside archive')
            p=tree/entry.name
            require(p.resolve()==p and tree in p.parents and (entry.isdir() or entry.isfile()),'unexpected git entry')
            if entry.isdir():
                p.mkdir(exist_ok=True,parents=True)
            else:
                p.parent.mkdir(exist_ok=True,parents=True)
                with open(p,'xb') as file:shutil.copyfileobj(src.extractfile(entry),file)
                count+=1
    # The only build dependencies are pinned motion tools. Use the existing
    # offline npm cache, or copy only the already-installed versions in the lock.
    deps=tree/'tools/motion'
    lock=read(deps/'package-lock.json')['packages']
    npm=shutil.which('npm.cmd' if os.name=='nt' else 'npm')
    node=shutil.which('node')
    require(npm and node,'Node and npm required')
    using='offline npm ci'
    try:
        run(npm,'ci','--ignore-scripts','--offline','--cache',str(AREA/'npm-cache'),cwd=deps)
    except subprocess.CalledProcessError:
        using='existing local build dependencies, versions checked'
        require(digest(deps/'package-lock.json')==digest(BASE/'tools/motion/package-lock.json'),'different motion toolchain')
        for key,entry in lock.items():
            if not key:continue
            require(re.fullmatch('node_modules/(react|react-dom|scheduler|remotion)',key),'unexpected build dependency')
            src=BASE/'tools/motion'/key
            require(src.resolve()==src and read(src/'package.json')['version']==entry['version'],'unexpected dependency version')
            require(all(not p.is_symlink() and p.resolve()==p for p in src.rglob('*')),'linked dependency')
            shutil.copytree(src,deps/key,dirs_exist_ok=True)
    outputs=['assets/suite-springs.css','MANUAL_TEST.html','lib/client.js','lib/media.js',
        'assets/suite.css','assets/skin.css','assets/workspace.css','assets/workspace.html']
    before={key:digest(tree/key) for key in outputs}
    run(node,'tools/motion/build.mjs',cwd=tree)
    run(sys.executable,'tools/checklist.py',cwd=tree)
    run(sys.executable,'build.py',cwd=tree)
    require(before=={key:digest(tree/key) for key in outputs},'generated files changed')
    run(sys.executable,'tools/release.py','--trial','copy',cwd=tree)
    result=read(tree/'evidence/ASTRA/MAIN/release-copy/manifest.json')
    require(result==ref,'package manifest changed')
    candidate=tree/'.astra/packs/copy'/result['file']
    if not candidate.exists():candidate=tree/'.astra/pack-copy'/result['file']  # earlier build scripts
    require(digest(candidate)==ref['sha256'],'rebuilt Windows ZIP differs')
    proof=dict(commit=rev,version=ref['version'],node=run(node,'--version'),npm=run(npm,'--version'),
        python=sys.version.split()[0],buildTools=using,trackedBuildFiles=count,generated=before,manifestFiles=ref['fileCount'],
        packageSha256=ref['packageSha256'],zipSha256=digest(candidate),sourceArchiveSha256=digest(tar),identical=True)
    (PROOF/('repro-'+args.label+'.json')).write_text(json.dumps(proof,indent=2)+'\n',encoding='utf8')
    print('MATCH',rev,digest(candidate),using)
if __name__=='__main__':main()
