"""Guard the shipped footage. Offline verification does not require a GPU or source art."""
from pathlib import Path
import argparse,hashlib,json

BASE=Path(__file__).resolve().parents[1]
PROOF=BASE/'evidence/ASTRA/MAIN'
LOCK=BASE/'tools/share/media.json'
WALLS=('aurora','observatory','orbit','train')
OUTFITS=('everyday','field')
def require(ok,msg):
    if not ok:raise ValueError(msg)
def read(path):
    require(path.resolve()==path,'redirected proof')
    return json.loads(path.read_text(encoding='utf-8'))
def files_on_disk():
    expected={'boot/'+outfit+suffix for outfit in OUTFITS for suffix in
              ('-awakening.mp4','-awakening-remotion.mp4','-poster.webp','-h3.mp4','-h3.webp')}
    for name in WALLS:
        expected.update(('walls/'+name+'.webp','walls/'+name+'-loop.mp4',
            'walls/'+name+'-low.mp4','walls/thumbs/'+name+'.webp'))
    assets=BASE/'assets'
    collection={}
    for group in ('boot','walls'):
        for p in (assets/group).rglob('*'):
            require(p.resolve()==p,'redirected media '+p.name)
            if p.is_dir():continue
            name=p.relative_to(assets).as_posix()
            require(name in expected,'unexpected runtime asset '+name)
            collection[name]=hashlib.sha256(p.read_bytes()).hexdigest()
    require(expected==set(collection),'missing media '+str(expected-set(collection)))
    return dict(sorted(collection.items()))
def review(files):
    intro=read(PROOF/'intro-package/delivery.json')
    require(intro['tier']=='delivery' and set(intro['entries'])==set(OUTFITS),'missing upscaled intro')
    for outfit,item in intro['entries'].items():
        master=item['master']
        require((master['width'],master['height'],master['fps'],master['frames'],master['audio'])==
                (2560,1440,24,141,False),'unexpected intro master')
        require({x['file'] for x in item['files']}=={outfit+'-h3.'+ext for ext in ['mp4','webp']},'unexpected handoff')
        for f in item['files']:
            require((f['width'],f['height'])==(1920,1080) and f['sha256']==files['boot/'+f['file']],'intro mismatch')
            if f['file'].endswith('.mp4'):
                require(f['frames']==master['frames'] and f['fps']==master['fps'] and not f['audio'],'incorrect delivery timing')
    for key in WALLS:
        record=read(PROOF/'wallpaper-package'/(key+'.json'))
        require(key==record['id'] and set(record['files'])=={key+'.webp','thumbs/'+key+'.webp',key+'-loop.mp4',key+'-low.mp4'},'wallpaper files mismatch')
        for name,meta in record['files'].items():
            require(meta['sha256']==files['walls/'+name],'master hash mismatch '+name)
            if name.endswith('.mp4'):
                low=name.endswith('-low.mp4')
                require((meta['width'],meta['height'],meta['fps'],meta['audio'])==
                    ((1280,720,'12/1',False) if low else (1672,940,'24/1',False)), 'bad stream '+name)
                require(12<=meta['seconds']<=20,'invalid loop duration')
def main():
    cli=argparse.ArgumentParser()
    cli.add_argument('--record',action='store_true',help='create the lock after verifying two production handoffs')
    flags=cli.parse_args()
    files=files_on_disk()
    if flags.record:
        review(files)
        require(LOCK.resolve()==LOCK,'redirected lock')
        with LOCK.open('x',encoding='utf-8',newline='\n') as handle:
            handle.write(json.dumps(files,indent=2)+'\n')
    expected=read(LOCK)
    require(expected==files,'unreviewed media '+str([name for name,sha in files.items() if expected.get(name)!=sha]))
    print('MEDIA VERIFIED',len(files))
if __name__=='__main__':main()
