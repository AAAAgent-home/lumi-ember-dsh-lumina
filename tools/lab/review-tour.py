"""Build the local gallery for this release using the existing offline viewer."""
import argparse, hashlib, json, os, struct
from pathlib import Path
if not __debug__:
    raise RuntimeError("Evidence verification requires Python assertions")
ROOT=Path(__file__).resolve().parents[2]
MAIN=ROOT/'evidence/R3/MAIN'
COMMON=ROOT/'evidence/ASTRA/MAIN'
HERE=Path(__file__).resolve().parent
def read(path):return json.loads(path.read_text(encoding='utf-8-sig'))
release=read(COMMON/'release-final-0-0-1-alpha-1/manifest.json')
assert release['version']=='0.0.1-alpha.1'
assert release['sha256']=='1be9f895686a828b8b7610356f315acffcd95ce3e896f57197d63d999c07f4a3'
assert release['sha256']==hashlib.sha256((ROOT/'dist'/release['file']).read_bytes()).hexdigest()
frames=[]
def local(path):
    if path.resolve()!=path or not path.is_file() or not path.is_relative_to(ROOT/'evidence'):raise ValueError(path)
    return os.path.relpath(path,MAIN).replace(os.sep,'/')
def group(section,run,rows,*,proof='report',prefix=MAIN,kind='desktop'):
    directory=prefix/run
    log=directory/(proof+'.json')
    data=read(log)
    if prefix==MAIN:
        assert data['packageSha256']==release['packageSha256'] and data['ok'] and not data['errors'],run
        assert not data['fixturePlugins']
    elif isinstance(data,list):
        assert any(e.get('kind') in ('hub-pass','gallery-pass','fork-in-window') for e in data),run
    elif 'checks' in data:
        assert data['checks'] and not data.get('errors') and data.get('passed',True),run
    for name,title,caption in rows:
        file=directory/(name+'.png')
        verified=local(file)
        src=file.read_bytes()
        assert src[:8]==b'\x89PNG\r\n\x1a\n'
        width,height=struct.unpack('>II',src[16:24])
        frames.append(dict(section=section,kind=kind,id=run,src=verified,title=title,caption=caption,record=local(log),
                   width=width,height=height,digest=hashlib.sha256(src).hexdigest()))
group('自由开窗','final-views',[
 ('07-manage','四扇独立工作区','主窗可以定位和管理 4 个真实工作区。这里显示的是本轮安装后实际打开的窗口。'),
 ('00-cold','主窗初始状态','只安装流眄的独立配置。新会话旁边分别是新建工作区和窗口管理。'),
 ('01-hub','窗口管理入口','可以从这里打开工作区。轻量窗需要主窗先有当前会话。'),
 ('W-02-panel-1','从管理面板开窗','这是一个独立的 Windows 窗口，保留标题栏和侧栏。打开空白工作区本身不会创建会话。'),
 ('W-03-fold','单独收起侧栏','收起当前副窗侧栏，不改变主窗和其他副窗的布局。'),
 ('W-04-shortcut-1','快捷键新建','按 Ctrl + Shift + N 后出现第二个独立窗口。'),
 ('W-05-repeat-1','再次使用快捷键','再按一次新建第三个窗口。独立句柄与位置见记录。'),
 ('W-06-sibling-1','副窗再开副窗','从工作区的窗口管理再次新建。四个窗口具有相同的布局与操作入口。'),
 ('W-08-reopen-1','关闭并重开','关闭其中一个，再从主窗新开。未移动已打开的工作区。'),
 ('09-empty','关闭所有工作区','管理面板回到空列表。退出后另查本轮私有配置目录残留。')])
group('任务与草稿','final-journey',[
 ('11-main-running','主窗任务进行中','通过 DSH 自带的消息接口运行隔离回合。回复由本地固定测试服务产生。'),
 ('W-12-direct-1','从主窗加号开窗','直接打开新工作区，检查主窗选中会话、草稿和任务保持不变。'),
 ('W-13-project','选择新任务的项目','从工作区里选择项目后创建，避免空白开窗时写出空会话。'),
 ('W-14-work-done','工作区收到回复','工作区任务先结束。主窗任务仍在运行，输入草稿保留。'),
 ('15-menu','非当前会话的菜单','核对目标行，再使用在新窗口中打开。'),
 ('W-16-context-1','从右键菜单打开','已定位右键指定的会话，可以继续阅读、切换与输入。'),
 ('W-17-fold','独立输入与布局','两个工作区可以保留不同草稿，收起侧栏仍能继续阅读。'),
 ('W-18-changed','会话切换','切换后核对对应的正文、草稿与返回位置。'),
 ('19-main-result','回到主窗','主窗收到自己的完成标记，未发送草稿没有被副窗覆盖。'),
 ('20-hub-light','选择轻量布局','在窗口管理中用轻量窗口打开当前会话。'),
 ('C3-lab-21-main','轻量窗输入','系统原生控件提供另一种低占用布局，支持发送和切换。'),
 ('C3-lab-22-list','轻量会话列表','展开列表，在轻量窗内部切换。'),
 ('C3-lab-23-switched','轻量窗切换','重开后的轻量窗仍可定位会话。三条独立回复记录在同一份日志中。')])
group('衣装与继承','final-looks',[
 ('30-cold-global','侧栏直达全局外观','由 LuminaEmber 卡片进入。全局设置与当前会话覆盖各自有明确入口。'),
 ('31-field','全局外勤','在衣装和桌宠页面查看当前预览、保存提示和立绘可见条件。'),
 ('32-holo','全息四屏','选择全息四屏后保留常服坐姿。其他衣装设定仍然保留。'),
 ('33-session','当前会话单独覆盖','当前会话改用常服和水母来信，未改变全局外勤和温室初晴。'),
 ('34-global','返回全局','从当前会话按 Esc 回到全局，焦点回到对应入口。'),
 ('35-applied','覆盖生效','离开设置，当前会话显示它自己选择的背景。')])
group('衣装与继承','final-restore',[
 ('30-readback','冷启动回读','重启后读取当前会话的水母背景和常服。会话确认前不显示其他会话的图。'),
 ('31-restored','确认覆盖来源','当前会话页列出生效值、覆盖范围和跟随关系。'),
 ('32-reset','恢复全局','仅清除这一条会话的覆盖，重新跟随全局外勤与温室初晴。')])
group('衣装与继承','final-rail',[
 ('36-rail','收起侧栏后的入口','通过收起状态下的紧凑入口访问同一套全局外观。'),
 ('37-compact','紧凑状态下的设置','确认完整的全局设置可用，面板未被侧栏遮挡。'),
 ('38-compact-session','紧凑状态下的会话设置','同一面板内切换范围，检查返回与焦点。')])
group('壁纸与明暗','final-theme',[
 ('62a-settled-dark','深色图库','四张动态场景与静景集分组显示。轻量与高清是同一幅静景的两种尺寸。'),
 ('W-63-workspace-dark','深色工作区','标题栏与页面采用相同底色。窗口仍支持系统拖动、贴靠和最大化。'),
 ('62a-settled-light','浅色图库','文字和面板同时换色。选择主题不会重置衣装或会话。'),
 ('W-63-workspace-light','浅色工作区','同一工作区的标题栏和正文跟随全局明暗主题。')])
group('壁纸与明暗','final-remote',[
 ('W-51-remote-empty-1','没有选中会话','从空白工作区打开主窗全局外观，不误建会话。'),
 ('W-53-compact-global','副窗紧凑入口','收起侧栏后仍可请求主窗打开全局设置。'),
 ('W-56-remote-inherited','副窗跟随全局','在选中的会话里打开会话外观，确认当前继承全局静景。'),
 ('W-57-remote-applied','单独选择静景','副窗保存水母来信，主窗接收变更。'),
 ('W-58-remote-narrow','窄窗检查','窄屏的会话覆盖、图库与恢复按钮。请点击原图核对构图与可读性。'),
 ('W-59-remote-restored','恢复继承','副窗恢复跟随全局，确认高、低清晰度没有造成重复条目。')])
group('壁纸与明暗','final-cycle2',[
 ('41-dynamic-boot','动态场景回读','静态海报先就位，条件允许时低动态视频再开始播放。'),
 ('42-still-swap','切到纯静景','原视频暂停、清空来源并移出页面。此时没有新的壁纸视频请求。'),
 ('43-motion','切回低动态','选择极光阵列后沿用先前的低动态档位。')])
group('静景集 01','r3-final-gallery',[
 *((f'W-art-{i:02d}-lite',label,'工作区中逐张选择轻量静景。使用 1280 × 720 的本地 WebP，浅色主题。') for i,label in enumerate(['温室初晴','水母来信','藤花间奏','书页藏秋','风往海边','雪落灯街','云港邮戳','星坠镜湖'],1)),
 ('W-art-10-dark-hd','高清静景','切换为深色与 1672 × 941 的高清静景。清晰度改变，作品仍为同一幅星坠镜湖。'),
 ('W-art-10-narrow-dark','窄窗锚点','收起侧栏并调整为 857 × 1152 的窗口，检查人像和背景裁切。')],prefix=COMMON,proof='W-desktop')
group('静景集 01','r3-final-gallery-cold',[
 ('W-art-11-restart','重启后继续用高清静景','冷启动后重新打开该工作区，核对高清星坠镜湖与深色模式。'),
 ('W-art-14-follow-glasshouse','恢复全局温室初晴','移除当前会话的背景覆盖，再次跟随全局选择。')],prefix=COMMON,proof='W-desktop')
group('分叉继续','r3-final-fork2',[
 ('W-fork-01-select','从这条消息分叉','在合成会话的第四条消息处选择分叉，创建后到新窗口继续。'),
 ('W-fork-02-review','核对创建范围','确认目标、截止消息和创建后动作。'),
 ('W-fork-03-child','新窗回读分叉','在新工作区查看分叉的历史。对照原会话检查截止位置。'),
 ('W-fork-04-continue','单独继续任务','向分叉发送合成内容，收到隔离模型响应，再次核对原会话没有变化。')],prefix=COMMON,proof='W-desktop')
group('关联与删除','delete-scope-r3-audit',[
 ('01-changed','范围变化立即暂停','在确认与执行之间改变归档状态。旧凭据失效，没有沿用之前的确认。')],prefix=COMMON)
group('关联与删除','delete-held-r3-audit',[
 ('01-held','空闲但仍挂接','主会话已经空闲，写入句柄仍未释放。界面保留原来的勾选并展示具体阻塞项。'),
 ('02-rechecked','重新检查','占用仍在时检查不会触发删除。可以先保存草稿并处理占用，再回来复核。'),
 ('03-switched','切到无关会话','主窗切出关联组。若宿主仍持有写入句柄，等任务结束再完全退出并重启。')],prefix=COMMON)
group('关联与删除','delete-family-r3-audit',[
 ('01-child','单选子代理','这里显示需要一并核对的上级，用户可以选择查看完整关联范围。'),
 ('02-family','从子代理展开到三层','第一轮先取消，检查数据未变。再次核对父会话、子代理和侧对话后明确确认。'),
 ('03-batch','两组共四条','核对父级、标题、数量和保留项。只有本次明确确认的四条合成记录进入执行。'),
 ('04-archived','直接删除归档样本','单独确认一条归档记录，不经过恢复操作。')],prefix=COMMON)
group('关联与删除','delete-familycold-r3-audit',[
 ('01-survivors','完全重启后复查','记录文件逐一核实八条已删样本的正文、登记和搜索结果，普通分叉与无关记录保留。')],prefix=COMMON)
group('四窗管理','r3-final-hub',[
 ('W-hub-01-home','空白工作区','本组使用已装包的独立配置，另配合成样本和测试邻居插件。'),
 ('W-hub-02-new','从工作区继续开窗','从工作区的窗口管理打开另一扇空白窗口，操作不改变主窗选择。'),
 ('W-hub-03-still-gallery','工作区会话外观','在当前会话选择静景，检查缩略图、范围及保存按钮。'),
 ('W-hub-04-still','保存静景','工作区只加载选中背景的静态图像。'),
 ('W-hub-05-clone','同一会话另开','同一个 Host 提供消息，两个工作区分别持有自己的草稿。'),
 ('W-hub-06-after-sync','外观同步','在同一会话的另一工作区核对同步结果。'),
 ('W-hub-07-inherit','恢复继承','清除当前会话覆盖，回到所选全局背景。'),
 ('W-hub-08-main-management','从主窗新建第四个工作区','列表中识别各窗口。这里的会话、草稿和任务标记均来自合成样本。'),
 ('W-hub-09-list','主窗管理四个工作区','这里核对四个窗口的条目和草稿标记，草稿内容不会写入管理列表。'),
 *((f'W-hub-10-tile-{i}',f'平铺时的窗口 {i}','原生窗口逐个采集，完整位置和尺寸见记录的 tile 项。') for i in range(1,5)),
 ('W-hub-11-narrow-center','窄窗管理面板','平铺后在窄窗的管理面板选择层叠，检查面板可见范围。'),
 ('W-hub-12-controls','窗口控制','操作前核对窗口编号。层叠后的坐标记录在 cascade 项中。'),
 ('W-hub-13-minimized','定位最小化的窗口','从另一工作区看到还原入口，随后核对窗口恢复原状态。'),
 ('W-hub-14-draft-guard','关闭前保护草稿','有未发草稿时选择继续编辑，再核对文本保留。'),
 ('W-hub-15-after-close','核对剩余窗口','关闭目标后重新读取窗口列表。开关空白工作区没有新增合成记录。')],prefix=COMMON,proof='W-desktop')
for step,(stage,title,description) in enumerate([
 ('before','安装前','先核对 DSH 的原生会话、菜单及测试邻居插件。'),
 ('enabled','启用后','流眄与邻居同时启用。对非当前行进行操作并检查原有菜单顺序。'),
 ('disabled','停用流眄','确认原生菜单和邻居功能仍可以正常使用。'),
 ('restored','重新启用','恢复流眄并检查其他菜单项与会话目标。'),
 ('removed','卸载后','撤销流眄的安装登记，再检查原生菜单和邻居的写入功能。')],1):
    group('插件共存','coexist-r3-neighbor',[(f'{step}-{stage}-menu',title,description)],prefix=COMMON,proof=stage)
assert len(frames)==96
if len({row['src'] for row in frames})!=len(frames):
    raise ValueError('Duplicate frame')
template=(HERE/'tour.html.in').read_text(encoding='utf-8')
changes={
 '%%SLIDES%%': json.dumps(frames,ensure_ascii=False,separators=(',',':')).replace('</','<\\/'),
 '%%VERSION%%': release['version'],
 'ws-hub2/index.html':'../../ASTRA/MAIN/r3-final-hub/index.html',
 'ROUND-LOG.md':'../../../PROGRESS.md',
 '../../../visual-lab/r01/index.html':'wallpaper.json',
 '动画工程 ↗':'壁纸计时 ↗',
 '本地开发记录，包含迭代中的画面。Desktop 使用隔离开发壳，用户实操与独立复核待完成。':
 '本地安装包复测，使用隔离 Desktop 开发壳。签名程序、用户实操和独立复核待完成。'
}
for a,b in changes.items():
    if a not in template:raise ValueError(a)
    template=template.replace(a,b)
target=MAIN/'index.html'
parser=argparse.ArgumentParser()
parser.add_argument('--check',action='store_true')
if parser.parse_args().check:
    if target.read_text(encoding='utf-8')!=template:raise ValueError('Review tour is stale')
else:
    target.write_text(template,encoding='utf-8',newline='\n')
print('Candidate proof:',release['version'],len(frames),'screenshots')
