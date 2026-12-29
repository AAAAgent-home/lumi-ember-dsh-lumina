"""Copy only reviewed masters. Make the low-motion plugin stream cheaper to decode."""
from pathlib import Path
import argparse,hashlib,json,os,re,shutil,subprocess
root=Path(__file__).resolve().parents[1]
out=root/'assets/walls'
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def run(args):
    return subprocess.check_output(args,stderr=subprocess.STDOUT,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
def probe(path):
    info=json.loads(run([ffprobe,'-v','error','-show_streams','-show_format','-of','json',path]))
    assert len(info['streams'])==1
    track=info['streams'][0]
    assert track['codec_name']=='h264' and track['pix_fmt']=='yuv420p'
    return dict(bytes=path.stat().st_size,sha256=digest(path),width=track['width'],height=track['height'],
        fps=track['avg_frame_rate'],seconds=float(track['duration']),frames=int(track['nb_frames']),audio=False)
def thumbnail(poster):
    folder=out/'thumbs'
    assert folder.resolve()==folder
    folder.mkdir(exist_ok=True)
    target=folder/poster.name
    assert target.resolve()==target and poster.resolve()==poster
    options=['-vf','scale=384:216:flags=lanczos','-c:v','libwebp','-q:v','83','-frames:v','1']
    data=run([ffmpeg,'-v','error','-threads','1','-i',poster,*options,'-f','webp','pipe:1'])
    assert data[:4]==b'RIFF' and data[8:12]==b'WEBP' and len(data)<120000
    if target.exists():
        assert target.read_bytes()==data,'thumbnail drift '+target.name
    else:
        with target.open('xb') as f:f.write(data)
    return dict(sha256=digest(target),bytes=len(data),width=384,height=216,args=options)
def publish(card,thumbs_only):
    assert re.fullmatch('0[1-4]-[a-z]+',card)
    src=root/'visual-lab/r01'/card
    assert src.resolve()==src
    meta=json.loads((src/'qa/delivery.json').read_text(encoding='utf-8-sig'))
    key=meta['name']
    assert key==card[3:]
    files={t['name']:t['sha256'].lower() for t in meta['files']}
    assert set(files)=={key+'-loop.mp4',key+'-low.mp4',key+'.webp'}
    out.mkdir(parents=True,exist_ok=True)
    assert out.resolve()==out
    summary={'id':key,'master':meta['source']['sha256'],'files':{}}
    if thumbs_only:
        proof=root/'evidence/ASTRA/MAIN/wallpaper-package'/(key+'.json')
        summary=json.loads(proof.read_text(encoding='utf-8'))
        assert summary['id']==key and summary['master']==meta['source']['sha256']
        assert files[key+'.webp']==digest(out/(key+'.webp'))
    for name,sha in files.items():
        if thumbs_only:
            assert digest(out/name)==summary['files'][name]['sha256']
            continue
        source=src/'exports'/name
        dest=out/name
        assert source.resolve()==source and dest.resolve()==dest and digest(source)==sha
        if not name.endswith('-low.mp4'):
            if not dest.exists() or digest(dest)!=sha:shutil.copyfile(source,dest)
            assert digest(dest)==sha
            summary['files'][name]=probe(dest) if name.endswith('.mp4') else {'sha256':sha,'bytes':dest.stat().st_size}
            continue
        master=probe(source)
        assert master['fps']=='24/1' and 12<=master['seconds']<=20
        # Half the source frame rate. Remove no frames at the loop boundary.
        tmp=dest.with_suffix('.part')
        assert tmp.resolve()==tmp
        options=['-an','-vf','fps=12:round=near,scale=1280:720:flags=lanczos:out_color_matrix=bt709,format=yuv420p',
           '-c:v','libx264','-preset','slow','-crf','20','-threads','3','-filter_threads','1','-g','48',
           '-keyint_min','12','-sc_threshold','0','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709',
           '-movflags','+faststart','-map_metadata','-1','-f','mp4']
        run([ffmpeg,'-y','-v','error','-threads','2','-i',source,*options,tmp])
        small=probe(tmp)
        assert small['width']==1280 and small['height']==720 and small['fps']=='12/1'
        assert small['frames']*2==master['frames'] and abs(small['seconds']-master['seconds'])<.001
        assert small['bytes']<master['bytes']
        run([ffmpeg,'-v','error','-xerror','-threads','2','-i',tmp,'-f','null','-'])
        tmp.replace(dest)
        summary['files'][name]={**small,'derivedFrom':master,'args':options,
            'pixelsPerSecondRatio':round(small['width']*small['height']*.5/master['width']/master['height'],4)}
        print(key,'low',master['bytes'],'->',small['bytes'],'bytes',flush=True)
    summary['files']['thumbs/'+key+'.webp']=thumbnail(out/(key+'.webp'))
    dst=root/'evidence/ASTRA/MAIN/wallpaper-package'
    dst.mkdir(parents=True,exist_ok=True)
    (dst/(key+'.json')).write_text(json.dumps(summary,indent=2)+'\n',encoding='utf-8')
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('cards',nargs='+')
    parser.add_argument('--thumbs-only',action='store_true',help='refresh proof against existing verified motion masters')
    args=parser.parse_args()
    ffmpeg=os.getenv('FFMPEG_PATH','ffmpeg')
    ffprobe=os.getenv('FFPROBE_PATH','ffprobe')
    for card in args.cards:publish(card,args.thumbs_only)
