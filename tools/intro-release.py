"""Stage the reviewed H3 introductions. Keep native probes distinct from release material."""
from pathlib import Path
import argparse, hashlib, json, os, shutil, subprocess
from fractions import Fraction

BASE=Path(__file__).resolve().parents[1]
ART=BASE/'visual-lab'/'boot-r01'
DEST=BASE/'assets'/'boot'
PROOF=BASE/'evidence'/'ASTRA'/'MAIN'/'intro-package'
NATIVE={'everyday': ('day-r01',1536,864), 'field':('field-r03',1024,576)}

def demand(ok, message):
    if not ok:
        raise ValueError(message)
def load(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))
def run(*args):
    return subprocess.check_output(args,stderr=subprocess.STDOUT,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()
def measure(path,kind,w,h):
    demand(path.is_file() and path.resolve()==path, 'missing or redirected input')
    info=json.loads(run(os.getenv('FFPROBE_PATH','ffprobe'),'-v','error','-show_streams','-of','json',path))
    streams=info['streams']
    demand(len(streams)==1,'unexpected track count')
    media=streams[0]
    demand(media['codec_name']==kind and (media['width'],media['height'])==(w,h),'incorrect track or dimensions')
    details=dict(sha256=sha(path),bytes=path.stat().st_size,width=w,height=h,codec=kind)
    if kind=='h264':
        demand(media['pix_fmt']=='yuv420p' and Fraction(media['avg_frame_rate'])==24,'incorrect playback profile')
        demand(int(media['nb_frames'])==141 and abs(float(media['duration'])-5.875)<.0001,'incomplete video')
        run(os.getenv('FFMPEG_PATH','ffmpeg'),'-nostdin','-v','error','-xerror','-threads','2','-i',path,'-f','null','-')
        details.update(audio=False,fps=24,frames=141,seconds=5.875)
    return details

def inspect(outfit,native):
    source,w,h=NATIVE[outfit]
    clip=ART/'jobs'/source/'source.mp4'
    demand(clip.resolve()==clip,'redirected native H3')
    src=sha(clip)
    if native:
        directory=ART/'fallback'/outfit
        doc=load(directory.parent/'index.json')[outfit]
        demand(doc['source']==source and doc['video']['sha256']==src,'wrong H3 source')
        master=None
    else:
        directory=ART/'release'/outfit
        doc=load(directory/'compatibility.json')
        job=load(directory/'workflow-1440p.json')
        demand(job['outfit']==outfit and job['segments'] and all('SeedVR2' in v['metadata']['base'] for v in job['segments']),'no SeedVR2 segments')
        path=directory/job['output']['file']
        demand(path.resolve().is_relative_to(directory/'master'),'inconsistent master')
        master=measure(path,'h264',2560,1440)
        demand(master['sha256']==job['output']['sha256']==doc['source_master'],'wrong delivery master')
        w,h=1920,1080
    stages=[]
    for key,ext,codec in [('video','mp4','h264'),('poster','webp','webp')]:
        name=outfit+'-h3.'+ext
        p=directory/name
        data=measure(p,codec,w,h)
        demand(doc[key]['sha256']==data['sha256'] and doc[key]['file']==name and doc[key]['bytes']==data['bytes'],'handoff mismatch')
        data['file']=name
        stages.append((p,DEST/name,data))
    return dict(source=source,nativeSHA256=src,master=master,files=[s[2] for s in stages]),stages

def main():
    cli=argparse.ArgumentParser()
    cli.add_argument('--original-sample',action='store_true',help='stage native H3 only for development checks')
    cli.add_argument('--check',action='store_true')
    cli.add_argument('--outfit',choices=list(NATIVE),help='validate one development handoff')
    flags=cli.parse_args()
    tier='original-sample' if flags.original_sample else 'delivery'
    doc={'tier':tier,'entries':{}}
    targets=[]
    for outfit in ([flags.outfit] if flags.outfit else NATIVE):
        doc['entries'][outfit],pair=inspect(outfit,flags.original_sample)
        targets.extend(pair)
    demand(DEST.resolve()==DEST and PROOF.resolve()==PROOF,'redirected destination')
    for src,dst,meta in targets:
        demand(dst.resolve()==dst,'redirected asset')
        if not flags.check and (not dst.exists() or sha(dst)!=meta['sha256']):
            shutil.copyfile(src,dst)
        demand(sha(dst)==meta['sha256'],'plugin differs from handoff')
        print(tier,dst.name,meta['width'],meta['height'],meta['bytes'])
    if not flags.check:
        PROOF.mkdir(exist_ok=True,parents=True)
        leaf=tier+('-'+flags.outfit if flags.outfit else '')
        (PROOF/(leaf+'.json')).write_text(json.dumps(doc,indent=2)+'\n',encoding='utf-8')
if __name__=='__main__':
    main()
