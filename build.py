# Regenerates lib/client.js from the module sources and assets/skin.css from the layers.
from pathlib import Path
import json,sys
P = Path(__file__).resolve().parent
L = chr(10)

def read(name):
    return (P / 'lib' / name).read_text(encoding='utf-8').rstrip(L)

def css(name):
    return (P / 'assets' / name).read_text(encoding='utf-8').rstrip(L)

# Presentation order: state, host signals, runtime, the startup intro, then the mount itself.
boot = read('boot.js')
base = read('client-base.js')
anchor = "const archiveEndpoint='/api/dsh/lumina-archive';"
if anchor not in base:
    raise SystemExit('client-base.js lost its anchor; build is no longer faithful')
head, tail = base.split(anchor, 1)
client = L.join([read('state.js'), read('signals.js'), read('runtime.js'), head + anchor + L + boot + L + read('standalone.js'), tail.rstrip(L)]) + L
outputs={P/'lib/client.js':client,P/'assets/skin.css':L.join([css('base-skin.css'),css('dynamic.css'),css('refinements.css'),css('redesign.css')])+L}
if '--check' in sys.argv:
    stale=[str(f.relative_to(P)) for f,value in outputs.items() if not f.exists() or f.read_text(encoding='utf-8')!=value]
    if stale:raise SystemExit('STALE_BUILD: '+', '.join(stale))
    print('BUILD_CURRENT')
else:
    for f,value in outputs.items():f.write_text(value,encoding='utf-8',newline='\n')
    print('BUILT_'+json.loads((P/'package.json').read_text(encoding='utf-8'))['version'])
