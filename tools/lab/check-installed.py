"""Read only this evidence set. Produce a short release-bound measurement table."""
from pathlib import Path
if not __debug__:
    raise RuntimeError("Evidence verification requires Python assertions")
import json, statistics, hashlib
folder = Path(__file__).resolve().parents[2]/'evidence/R3/MAIN'
evidence = folder.parents[1]
root = evidence.parent
shared = evidence/'ASTRA'/'MAIN'
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def save(p,data):p.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
def action(data,name):
    return next(x for x in data['actions'] if x['action']==name)
ref=read(shared/'release-final-0-0-1-alpha-1'/'manifest.json')
assert ref['sha256']=='1be9f895686a828b8b7610356f315acffcd95ce3e896f57197d63d999c07f4a3'
assert ref['packageSha256']=='6b3cade2a99821a18610dba35f4b46cc5046f501cb03d21d8eef229cbb34a3b2'
assert sha(root/'dist'/ref['file'])==ref['sha256']
assert sha(root/'dist'/'Lumina-DSH-0.0.1-alpha-Windows.zip')=='ade40c4dd565000d4ed70abdbbd0c26e3e30dcd38ada2ecb0b1b5937042fee87'
assert sha(root/'dist'/'dsh-plugin-candidate-0.8.0-dev.2-20261229.zip')=='a2af64999397e463e5cca3bfe821d6701e490de1bbb8bd64e981ef53c933ae00'
rebuild=read(shared/'repro-r3-verified.json')
assert rebuild['zipSha256']==ref['sha256'] and rebuild['identical']
for profile,mode in [('final','install'),('finalcli','manual'),('neighbor','reinstall'),('audit','reinstall'),('desk','reinstall')]:
    proof=read(shared/('bundle-r3-'+profile)/(mode+'.json'))
    assert proof['verifiedPackage']==ref['packageSha256'] and proof['verifiedFiles']==ref['fileCount']
    assert proof['synthetic']==(mode=='reinstall')
assert read(shared/'bundle-r3-finalcli'/'rollback-manual.json')['verifiedPackage']==read(shared/'release-final'/'manifest.json')['packageSha256']
runs={}
def installed(key):
    if key not in runs:
        m=read(folder/('final-'+key)/'report.json')
        assert m['ok'] and m['errors']==[] and not m['fixturePlugins'], key
        assert m['packageSha256']==ref['packageSha256'] and m['files']==ref['fileCount']
        assert m['release']==ref['version']
        assert all(row['status']==200 and row['ok'] for row in m['launches'])
        if m['launches']:
            assert action(m,'private-groups')['residue']==0
        runs[key]=m
    return runs[key]
times=[]
for mode,labels,wall in [('global',['global1','global2','global3'],'glasshouse'),('session',['session1','session2','restore'],'aquarium')]:
    for tag in labels:
        m=installed(tag)
        a=action(m,'first-visible')
        img='stills/lite/lm-still-'+wall+'.webp'
        rows=[r for r in a['events'] if r['evt']=='image-load']
        assert rows and all(r['src']==img for r in rows), (tag,rows)
        sidebar=next(r for r in a['events'] if r['evt']=='sidebar')['t']
        src=next(r for r in a['events'] if r['evt']=='source')['t']
        load=rows[0]['t']
        fcp=dict(a['paint']).get('first-contentful-paint')
        wp=next((r['at'] for r in a['wallPaints'] if r['src']==img),None)
        check=action(m,'still-requests')
        assert not check['videos']
        frames=action(m,'30-readback' if tag=='restore' else '30-cold-read')
        assert frames['videos']==0 and frames['actual']==img and frames['visible'] and frames['naturalWidth']==1280
        times.append({'run':'final-'+tag,'mode':mode,'firstImage':img,'source':src,'loaded':load,'sidebar':sidebar,
            'loadMinusSidebar':load-sidebar,'firstContentfulPaint':fcp,'elementPaint':wp,'paintMinusFcp':None if wp is None or fcp is None else wp-fcp,
            'imageWidth':frames['naturalWidth'],'wallpaperVideoRequests':len(check['videos'])})
w={'unit':'ms','reference':'document performance time origin','scope':'isolated Windows DSH Desktop, extracted shell, installed candidate, no fixture plugin',
    'zipSha256':ref['sha256'],'tgzSha256':ref['packageSha256'],'samples':times,
    'loadMinusSidebarMedians':{kind:statistics.median(x['loadMinusSidebar'] for x in times if x['mode']==kind) for kind in ('global','session')},
    'note':'Null elementPaint means no Element Timing entry. An image load event is not a paint. Restore counts the initial view before resetting the session override.'}
save(folder/'wallpaper.json',w)
import sys
if '--wallpaper' in sys.argv:
    print([(x['run'],x['loadMinusSidebar'],x['paintMinusFcp']) for x in times]);sys.exit(0)
for name in ['burst','quick-close','normal','journey','seed','rail','theme','remote','dynamic','cycle2','dyn2','cycle3','looks','views']:installed(name)
assert len(set(action(runs['burst'],'rapid')['pids']))==2
assert len(set(action(read(folder/'alpha-burst'/'report.json'),'rapid')['pids']))==1
normal=runs['normal']
placed=[action(normal,k) for k in ['02-panel','04-shortcut','05-repeat','06-sibling','08-reopen']]
assert len({v['hwnd'] for v in placed[:4]})==4 and len({tuple(v['rect'][:2]) for v in placed[:4]})==4
assert action(normal,'pass-empty')['closed']
assert set(action(runs['journey'],'lightweight')['localResponses'])=={'MAIN','LITE','WINDOW'}
assert all(action(runs['journey'],k)['draftPreserved'] for k in ['workspace response','switch back','lightweight','main-return'])
initial=read(folder/'final-cycle/report.json')
assert action(initial,'release')['videos']==['walls/aurora-low.mp4']
assert not initial.get('ok')
release=action(runs['cycle2'],'release')
assert release['interval']['end']-release['interval']['still']>16000
assert not release['connected'] and not release['src'] and release['paused'] and not release['videos'] and release['mode']=='low'
assert action(runs['remote'],'remote-settings')['restored']
assert all(action(runs['theme'],'palette-'+c+'-changed')['nodes'][2][1]==ink for c,ink in
    [('light','rgb(34, 36, 53)'),('dark','rgb(246, 251, 253)')])
for name in ['cycle2','cycle3']:
    m=action(runs[name],'release')
    assert not m['connected'] and not m['src'] and m['paused'] and not m['videos'] and m['mode']=='low'
    assert m['interval']['picker'] <= m['interval']['click'] <= m['interval']['still'] < m['interval']['end']
    assert action(runs[name],'42-still-swap')['videos']==0 and action(runs[name],'43-motion')['motion']=='low'
assert action(runs['views'],'pass-empty')['closed']
browserChecks={}
for test in sorted((root/'test').glob('ui-*.browser.mjs')):
    name=test.name[3:-12]
    log=folder/('pkg-side-actions' if name=='sidebar-actions' else 'packageui-'+name)/'browser.log'
    rows=log.read_text(encoding='utf-8-sig').splitlines()
    checks=sum(row.startswith('PASS') for row in rows)
    assert checks and not any(row.startswith('FAIL') for row in rows)
    browserChecks[name]=checks
assert len(browserChecks)==13 and sum(browserChecks.values())==150
assert 'SUMMARY  15/15 passed' in (folder/'package-portable.log').read_text(encoding='utf-8-sig')
sumry={'kind':'isolated extracted Windows Desktop. No packaged-EXE acceptance implied.','release':ref['version'],'sha256':ref['sha256'],
    'git':rebuild['commit'],'runs':len(runs),'browserChecksSynthetic':browserChecks,
    'unresolvedSample':'final-cycle recorded an aurora video request while the picker was open or after selection. Exact ordering unavailable.',
    'releaseChecks':{name:action(runs[name],'release') for name in ['cycle2','cycle3']},
    'distinctFirstFourWindows':4,
    'visibleWindowObservationMsIncludingProbe':{v['action']:v['ms'] for v in placed},
    'journeyReplies':'loopback fixed stream, DSH Messages provider','reports':{
      tag:{'ok':m['ok'],'models':m['models'],'launches':len(m['launches']),'errors':m['errors'],
        'httpDuringActions':[r for r in m['httpErrors'] if not r['finishing']],
        'httpDuringShutdown':[r for r in m['httpErrors'] if r['finishing']],
        'privateGroupResidue':action(m,'private-groups')['residue'] if m['launches'] else None} for tag,m in runs.items()}}
def check_desktop_controls():
    history=read(shared/'r3-final-hub/W-desktop.json')
    def event(name):return next(e['value'] for e in history if e['kind']==name)
    hub=event('hub-pass')
    assert hub['windows']==4 and hub['privateProfiles']==0 and hub['preserved']
    assert hub['sessionCountBefore']==hub['sessionCountAfter']
    assert len(event('tile'))==len(event('cascade'))==4
    idle=event('idle-window-traffic')
    assert idle['largestGroup']==4 and idle['watch']>=3 and idle['sync']==0
    assert event('after-last-window')['requests']==0
    def deletion(phase):
        d=read(shared/('delete-'+phase+'-r3-audit')/'report.json')
        assert d['version']==ref['version'] and d['checks'] and not d['errors']
        return d
    scope,held,family,cold=map(deletion,['scope','held','family','familycold'])
    stale=[r for r in scope['ops'] if r['op']=='deleteExecute']
    assert len(stale)==1 and stale[0]['blocked']=='scope-changed' and stale[0]['deleteCalls']==0 and not stale[0]['attempted']
    assert not any(r['op']=='deleteExecute' for r in held['ops'])
    assert any(r.get('blocked')=='idle-attached' and len(r['targets'])==4 for r in held['ops'])
    removed=[r for r in family['ops'] if r['op']=='deleteExecute']
    assert [r['deleteCalls'] for r in removed]==[3,4,1]
    assert all(r['outcome']=='deleted' and len(r['deleted'])==r['deleteCalls'] for r in removed)
    assert {v for r in removed for v in r['deleted']}=={'session-10000000-0000-4000-8000-'+str(i).zfill(12) for i in [11,12,13,14,17,19,20,21]}
    assert any('registrations and search entries absent' in c['check'] for c in cold['checks'])
    phases=['before','enabled','disabled','restored','removed']
    menus={}
    for i,key in enumerate(phases,1):
        d=read(shared/'coexist-r3-neighbor'/(key+'.json'))
        assert d['passed'] and not d['errors'] and d['after']['revision']==i
        items=d['menu']
        if i==1:baseline=items
        assert [s for s in items if s in baseline]==baseline
        if i%2==1:assert items==baseline
        else:assert len(items)>len(baseline)
        menus[key]=dict(items=len(items),noteRevision=i)
    assert not read(shared/'bundle-r3-neighbor/remove.json')['added']
    def details(label):
        rows=read(shared/('r3-final-'+label)/'W-desktop.json')
        return {r['kind']:r['value'] for r in rows}
    gallery=details('gallery')
    restart=details('gallery-cold')
    for item,is_restart in [(gallery,False),(restart,True)]:
        assert item['gallery-pass']['restart']==is_restart and item['gallery-pass']['persisted']
        assert not item['art']['videos'] and all(p['result']==200 for p in item['art']['posters'])
    choices={p['wall'] for p in gallery['art']['posters']}
    assert len(choices)==8 and {p['stillQuality'] for p in gallery['art']['posters']}=={'lite','native'}
    guard_run=details('guard2')
    fork_run=details('fork2')
    for run in [guard_run, fork_run]:
        assert run['cold']['privateProfiles']==0 and run['after-release']['privateProfiles']==0
    guard=guard_run['deletion-guard']
    assert guard['beforeOpen']=='ready' and guard['activeCheck']=='window-in-use'
    assert guard['afterOpen']=='windows/in-use' and guard['preserved']
    fork=fork_run['fork-in-window']
    assert fork['oneFork'] and fork['sourceUnchanged'] and fork['continuedInNewWindow'] and fork['messages']==4
    assert 'failure' in details('fork')
    return dict(releaseException='r3-final-fork timed out after previous smoke run. See retire-transition.md.',
        fork=fork,guard=guard,gallery=dict(choices=sorted(choices),cold=True,wallVideos=0),workspace=hub,traffic=idle,afterClose=event('after-last-window'),
        deletion=dict(groupSizes=[r['deleteCalls'] for r in removed],cold=True,unrelatedPreserved=True,
          held='idle-attached',stale='scope-changed'),neighbor=menus)
sumry['withSyntheticFixtures']=check_desktop_controls()
for proof in sumry['reports'].values():
    assert not proof['httpDuringActions']
    assert all(e['status']==503 for e in proof['httpDuringShutdown'])
save(folder/'installed-summary.json',sumry)
print('Independent packaged-EXE validation still pending.')
print('Desktop control runs',len(runs),'load minus sidebar',w['loadMinusSidebarMedians'])
print('HTTP during actions',[(tag,d['httpDuringActions']) for tag,d in sumry['reports'].items() if d['httpDuringActions']])
