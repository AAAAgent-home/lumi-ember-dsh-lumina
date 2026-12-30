# Regenerates lib/client.js from the module sources and assets/skin.css from the layers.
from pathlib import Path
import json,sys,re,html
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
version=json.loads((P/'package.json').read_text(encoding='utf-8'))['version']
if ('SUITE_VERSION = '+repr(version)) not in (P/'suite/model.js').read_text(encoding='utf-8'):
    raise SystemExit('suite/model.js version mismatch')
browser = ['suite-pet.js','suite-manager.js','suite-sidebar.js','suite-menu.js','suite-dialog.js','suite-organize.js','suite-fork.js','suite-settings.js','suite-trees.js','suite-window.js','suite-client.js']
parts=[read(name) for name in browser]
if any('node:' in part or 'import(' in part for part in parts):
    raise SystemExit('Native dependency in browser sources')
suite = L.join([css('window-hub.js'),*parts])
def local_module(name):
    source=read(name)
    if source.count('})(window);')!=1:
        raise SystemExit('Unexpected browser export for '+name)
    return source.replace('})(window);','})(luminaScope);')
# Keep every renderer and the server allowlist on the reviewed catalogue.
stills=json.loads(css('stills/catalog.json'))
if len(stills)!=8 or len({s.get('id') for s in stills})!=8:
    raise SystemExit('Expected eight distinct stills')
for i,s in enumerate(stills,1):
    if (s.get('stillOnly') is not True or s.get('number')!=str(i).zfill(2) or
        not re.fullmatch(r'lm-still-[a-z]+',s['id']) or
        set(s)!=set('id label number description x y narrow stillOnly'.split()) or
        not all(type(s[k])==int and 0<=s[k]<=100 for k in ('x','y','narrow')) or
        any(not (P/'assets'/'stills'/v/(s['id']+'.webp')).is_file() for v in ['thumbs','lite','native'])):
        raise SystemExit('Unexpected still metadata or missing image')
native=(P/'suite/dsh-webview.ps1').read_text(encoding='utf-8-sig')
if set(re.findall(r'"(lm-still-[a-z]+)"',native)) != {w['id'] for w in stills}:
    raise SystemExit('WebView2 still image allowlist does not match')
media=read('media-source.js')
if media.count('/* lumina:stills */')!=1:raise SystemExit('Missing still catalogue anchor')
media=media.replace('/* lumina:stills */',json.dumps(stills,ensure_ascii=False,indent=4))
client = L.join(["(function(){",'const luminaSuiteVersion='+repr(version)+';',"const luminaScope=Object.create(null);",local_module('state.js'), local_module('signals.js'), media.replace('export const luminaMedia','const luminaMedia'), read('wallpaper.js'), read('hologram.js'), local_module('runtime.js'), head + anchor + L + suite + L + boot + L + read('appearance-media.js') + L + read('standalone.js'), tail.rstrip(L),'})();']) + L
outputs={P/'lib/media.js':media+L,P/'lib/client.js':client,P/'assets/skin.css':L.join([css('base-skin.css'),css('dynamic.css'),css('refinements.css'),css('redesign.css'),css('wallpaper.css')])+L}
outputs[P/'assets/suite.css']=L.join(css(name) for name in ['suite-base.css','window-hub.css','appearance.css','intro.css','hologram.css','suite-pet.css','suite-manager.css','suite-sidebar.css','suite-dialog.css','suite-organize.css','suite-fork.css','suite-settings.css','suite-trees.css','suite-springs.css','suite-motion.css'])+L
# The same four original, static SVG groups power the private workspace. No
# remote sprite, dynamic markup, executable code or second renderer is loaded.
overlay=re.fullmatch(r'.*?hud\.innerHTML = ("[^\n]+");.*',read('hologram.js'),re.DOTALL)
if not overlay:raise SystemExit('Missing packaged inline hologram source')
elements=json.loads(overlay[1])
if elements.count('data-holo-panel=')!=4 or re.search(r'<(?!/?(?:g|path|rect|circle|ellipse|polygon|line|polyline)\b)|\bon\w+\s*=|href\s*=|url\s*\(',elements,re.I):
    raise SystemExit('Unexpected hologram markup')
page=css('workspace-source.html')
if page.count('<!-- lumina:hologram -->')!=1:raise SystemExit('Missing workspace display anchor')
thumbs=[]
choices=[]
rules=[]
for w in stills:
    name=w['id']
    key='wall-'+name
    label=html.escape(w['label'])
    tip=html.escape(w['description'],quote=True)
    thumbs.append(f'<button data-scene="{key}" title="{tip}">{label}</button>')
    choices.append(f'<option value="{key}">{label}</option>')
    rules.append(f'#lookDialog[open] [data-scene={key}]::before{{background-image:url("./stills/thumbs/{name}.webp");background-position:{w["x"]}% {w["y"]}%}}')
    rules.append(f':root[data-wall={key}] #wall{{--still-x:{w["x"]}%;--still-y:{w["y"]}%;--still-narrow:{w["narrow"]}%;background-image:url("./stills/lite/{name}.webp")}}')
    rules.append(f':root[data-wall={key}][data-still-quality=native] #wall{{background-image:url("./stills/native/{name}.webp")}}')
for token, rows in [('thumbs',thumbs),('options',choices)]:
    anchor='<!-- lumina:still-'+token+' -->'
    if page.count(anchor)!=1:raise SystemExit('Missing '+anchor)
    page=page.replace(anchor,(L+'    ').join(rows))
outputs[P/'assets/workspace.html']=page.replace('<!-- lumina:hologram -->',elements)+L
outputs[P/'assets/workspace.css']=css('workspace-base.css')+L+L.join(rules)+L+css('hologram.css')+L+css('window-hub.css')+L
if '--check' in sys.argv:
    stale=[str(f.relative_to(P)) for f,value in outputs.items() if not f.exists() or f.read_text(encoding='utf-8')!=value]
    if stale:raise SystemExit('STALE_BUILD: '+', '.join(stale))
    print('BUILD_CURRENT')
else:
    for f,value in outputs.items():f.write_text(value,encoding='utf-8',newline='\n')
    print('BUILT_'+json.loads((P/'package.json').read_text(encoding='utf-8'))['version'])
