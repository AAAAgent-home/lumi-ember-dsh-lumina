"""Build the offline, local-only tour. Checks every evidence path and its run type."""
from pathlib import Path
import json, re, hashlib, argparse, struct
from collections import Counter
ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT / 'evidence' / 'ASTRA' / 'MAIN'
HERE=Path(__file__).resolve().parent
rows=[]
parser=argparse.ArgumentParser()
parser.add_argument('--selection',default='tour-selection.json')
parser.add_argument('--check',action='store_true')
opt=parser.parse_args()
if not re.fullmatch('[a-z0-9-]+[.]json',opt.selection): raise ValueError(opt.selection)
selection=BASE / opt.selection
links=json.loads(selection.read_text(encoding='utf8')) if selection.exists() else {}
scenes={}
def source(name,directory,record='report',kind=None):
    directory=links.get(name,directory)
    if not re.fullmatch('[A-Za-z0-9_-]+',directory): raise ValueError(directory)
    scenes[name]=(directory,record,kind)
def verified(path):
    p=BASE/path
    if not p.is_file() or p.resolve()!=p or BASE not in p.parents: raise ValueError(path)
    return p
def slide(section,source_id,image,title,caption,record=None):
    directory,default,kind=scenes[source_id]
    data_path=directory+'/'+(record or default)+'.json'
    data=json.loads(verified(data_path).read_text(encoding='utf-8-sig'))
    if isinstance(data,dict) and data.get('kind') in ['desktop','web']:
        if kind and kind!=data['kind']: raise ValueError((source_id,kind,data['kind']))
        kind=data['kind']
    if kind not in ('desktop','web','mock','layout'):raise ValueError((source_id,data_path))
    image_path=directory+'/'+image+'.png'
    image=verified(image_path).read_bytes()
    if image[:8]!=b'\x89PNG\r\n\x1a\n':raise ValueError(image_path)
    width,height=struct.unpack('>II',image[16:24])
    rows.append(dict(section=section,kind=kind,id=source_id,src=image_path,title=title,caption=caption,
                     record=data_path,width=width,height=height,digest=hashlib.sha256(image).hexdigest()))
source('layout','ws-hub2','W-desktop','layout')
source('hub','ws-hub2','W-desktop','desktop')
source('tasks','ws-n7','W-desktop','desktop')
source('child','ws-fork1','W-desktop','desktop')
source('mixed','windows-mix2','C3-desktop','desktop')
source('main','mvp-winclean','mvp-operations','desktop')
source('model','no-model-offline2')
source('organize','organize-organize1')
source('perf','performance-perfdesk5')
source('copy','copy-copy-web2')
source('settings','settings-ds-prefs')
source('pause','delete-active-safety2')
source('five','delete-commit-safety2')
source('four','delete-four-fourdone')
source('fork','fork-forkdesk2')
source('archive','archive-archive-forkdesk2')
source('restore','archive-restore-forkdesk2')
source('trees','trees-forkdesk2')
source('static','stills-stilldesk1')
source('art','ws-art2','W-desktop','desktop')
source('cold','ws-art2-cold','W-desktop','desktop')
source('motion','wall-wall05')
source('mascot','rig-v0a')
source('day','intro-prod-day')
source('setup','install-cliuser2','toggle')
source('peer','coexist-neighbor1','enabled','desktop')
source('mock','surface04','workspace-browser','mock')
if 'field' in links: source('field',links['field'])
def items(section,*args):
    for a in args:slide(section,*a)
items('自由开窗',
 ('layout','tile-stage','四窗平铺','四个工作区独立打开。上排展开项目树，下排收起侧栏。按实测窗口位置重排四张单窗截图，未采集其他应用。'),
 ('layout','cascade-stage','四窗层叠','在任一工作区管理其余窗口。图中按实测坐标层叠，前后顺序仅作示意。'),
 ('hub','W-hub-01-home','新建空白工作区','先打开空白窗口，选择项目与会话。开窗本身不创建会话。'),
 ('hub','W-hub-08-main-management','从主窗管理','管理列表包含编号、会话和状态，提供新开、聚焦、最小化、还原和关闭。'),
 ('hub','W-hub-09-list','从工作区管理','同一授权 Host 下，任一工作区均可再次开窗和管理已有窗口。'),
 ('hub','W-hub-13-minimized','单窗最小化','仅最小化指定窗口，其他窗口的输入不受影响。'),
 ('hub','W-hub-14-draft-guard','草稿保护','关闭有草稿的工作区会询问。取消关闭后保留当前输入，草稿只存在内存里。'),
 ('mixed','C3-mixed-hub','两种布局共存','工作区与轻量窗口同列管理。平铺和层叠只调整工作区窗口，主窗与轻量窗口保留位置。'))
items('独立任务',
 ('tasks','W-06-moved','跨屏切换','同一个工作区在不同缩放比例的显示器之间移动，检查位置、会话标识和未提交草稿。'),
 ('tasks','W-07-synced-running','同一会话','多个窗口打开同一会话时，共享已提交的任务和运行状态。'),
 ('tasks','W-09-parallel-A','并行任务 A','两条测试会话分别提交到同一隔离 Host。模型使用本地合成响应。'),
 ('tasks','W-10-parallel-B','并行任务 B','第二个窗口保留自己的会话和结果，核对两条任务没有串写。'),
 ('tasks','W-12-created','指定项目新建','从工作区选项目新建会话。进入新任务后，主窗选中项保持独立。'),
 ('tasks','W-14-stopped','停止指定任务','复核停止对象与结果。关闭副窗和停止任务是两个独立动作。'),
 ('tasks','W-15-offline','短时断连','模拟暂停主窗通信，副窗提示离线并等待重连。断开期间不自动重发。'),
 ('tasks','W-17-approval-mirror','等待授权','同一请求在另一个工作区显示待处理状态。审批回到原主窗。'),
 ('tasks','W-18-main-approval','原生审批','在主窗处理一次测试审批。本次选择拒绝，未执行外部命令。'))
items('查找与整理',
 ('main','02-manager','会话管理器','在 DSH 内打开流眄管理器，查看归档筛选、会话列表与预览。'),
 ('model','02-narrow','紧凑侧栏','无模型密钥的隔离宿主。侧栏缩至 264 像素，复核新会话快捷键、管理与窗口入口。'),
 ('model','05-archive-no-model','只读归档图文','无模型密钥也可阅读已归档的图片和文字。'),
 ('perf','05-results','长列表搜索','199 条合成样本中执行全文检索。实际耗时与分页信息可在同目录 timings.json 查看。'),
 ('organize','03-title-user-reply-tag','覆盖四类字段','同一个词分别命中标题、用户问题、助手回复和标签。'),
 ('organize','04-tools','单独纳入工具','用户明确开启工具检索后，增加只在工具结果命中的记录。'),
 ('organize','05-ownership','仅改项目归属','先检查预览，保留执行目录、会话 ID 与历史。'),
 ('organize','06-directory','同步执行目录','显式勾选切换后续执行位置。已有终端不会自动换目录。'),
 ('copy','01-chosen-row','非当前行菜单','对一条未选中的会话操作，核对被点击行和剪贴板结果。Web 使用隔离剪贴板。'),
 ('copy','02-link','回到指定会话','把复制的会话链接粘贴到同一 Host 的流眄搜索框，验证定位到正确记录。'),
 ('settings','03-diff','功能预设','在应用前核对七个模块的变化。'),
 ('settings','05-custom','自定义组合','测试另存、复制、更新和改名，重启后检查保存状态。'))
items('分叉与工作树',
 ('fork','history-picker','选择消息截止点','明确选中最后一条要继承的历史消息。'),
 ('fork','history-review','确认模型与预设','检查目标项目、下一轮模型与 Agent 预设。'),
 ('child','W-fork-03-child','在副窗打开分叉','分叉拿到独立 ID，核对可见历史只到第 4 条。'),
 ('child','W-fork-04-continue','接着对话','在独立工作区提交一个测试回合，复查原会话没有新增消息。'),
 ('fork','git-review','选择带入的文件','在临时仓库核对起始提交、同文件的暂存与未暂存修改，以及选中的未跟踪文件。'),
 ('fork','git-receipt','独立检出','创建真实的 Git 工作树，源目录与索引不动。目标和源的比对见同目录 git-readback.json。'),
 ('archive','2-review','批量归档','归档与工作树清理分开。先检查保留策略，再执行测试样本归档。'),
 ('restore','03-results','恢复会话','在保留原检出的前提下恢复归档会话。'),
 ('trees','02-protected','阻止占用中的清理','仍有会话引用的检出不可移除，须先查清其使用情况。'),
 ('trees','05-confirm','单独确认检出','仅在自建、无变更且已解除引用的测试检出上操作。'),
 ('trees','06-verified','核对分支与记录','移除选定临时检出后，分支、提交和会话仍保留。'))
items('删除防护',
 ('pause','02-paused','运行中整批暂停','三个主会话中有一个在运行。批量请求不调用删除，保留勾选，不自动停任务。'),
 ('pause','03-four','取消勾选后核对','手动取消运行项，重新展开两个主会话和两条侧对话。'),
 ('four','01-confirm','只确认四条','独立样本中确认 4 条后执行。未选中的主会话仍保留。'),
 ('five','01-confirm','全空闲时核对五条','另一组样本全部空闲且已解除挂接。确认范围为 3 条主会话加 2 条侧对话。'),
 ('five','02-archived','单独验证归档项','仅针对预先创建的归档样本执行。重开核对检索、正文和普通分叉。'))
items('流眄画廊',
 ('static','01-gallery','静景集 01','8 幅静景各列一次。图库使用缩略图，轻量和高清共享同一条目。'),
 ('static','04-dark-hd','深色与高清','在全动偏好下选择静景，停止并释放先前的视频。媒体请求和释放见同目录 media.json 与 released.json。'),
 ('static','05-narrow','窄窗取景','按所选画面的焦点和窄窗锚点裁切，保持阅读区域对比。'),
 ('static','08-session','按会话覆盖','会话可独立设置，也能恢复继承。切换静景不改衣装与桌宠。'),
 ('art','W-art-00-gallery-light','工作区的静景集','副窗仅使用静态画面。设置页以同样的 8 个条目提供选择。'),
 ('cold','W-art-13-narrow','重启后的小窗口','完整退出并重新打开宿主，复核副窗选项与窄窗构图。'),
 ('cold','W-art-14-follow-glasshouse','恢复跟随','清除会话覆盖后重新继承主窗的场景。'),
 ('motion','02-dark','动态壁纸','在前台按原速连续播放，读取解码尺寸、首尾循环与播放状态。'),
 ('motion','03-manager','阅读时暂停','打开覆盖画面的管理器，检查背景播放器已暂停。'),
 ('motion','05-low','低动态版本','用较小的视频和较低帧率播放，不以降速拉长周期。'),
 ('mascot','03-dark','小流眄的四块屏幕','坐姿与键盘保留。三块上屏与下方输入屏分别显示状态与克制的动画。'),
 ('mascot','05-mascot-only','独立桌宠','停用皮肤后单独保留桌宠。'),
 ('day','05-intro','常服开场','设置内重播 H3 常服片头。这里只展示播放过程中截取的一帧。'))
if 'field' in links:slide('流眄画廊','field','05-intro','外勤开场','设置内播放 H3 外勤片头，核对转场和回退。')
items('宿主共存',
 ('setup','toggle-plugins','安装后查看插件','安装助手调用隔离副本自带的官方 CLI。空白配置没有测试模型插件。'),
 ('peer','1-before-menu','安装前的对照','用独立的邻插件保存笔记和打开原生菜单，再安装流眄。','before'),
 ('peer','2-enabled-manager','流眄启用','原生任务、菜单、邻插件与流眄管理器同场运行。'),
 ('peer','3-disabled-switch','停用流眄','从宿主插件管理中停用流眄，复核其入口退出，其他功能仍然可用。','disabled'),
 ('peer','4-restored-saved','恢复流眄','恢复插件后检查邻插件原有的测试内容。','restored'),
 ('peer','5-removed-native-turn','卸载后运行原生任务','卸载后在隔离 DSH 发起一个本地合成回合。不能据此推断所有第三方插件均已兼容。','removed'),
 ('mock','05-340','补充检查 · 340 像素','这是 Chromium 模拟界面，用来检查极窄宽度滚动与裁切。没有连接 DSH。'))
payload=json.dumps(rows,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
template=(HERE/'tour.html.in').read_text(encoding='utf-8')
assert template.count('%%SLIDES%%')==1
text=template.replace('%%SLIDES%%',payload).replace('%%VERSION%%',json.loads((ROOT/'package.json').read_text(encoding='utf-8'))['version'])
text=text.replace('href="ws-hub2/index.html"','href="'+scenes['layout'][0]+'/index.html"')
target=BASE/'index.html'
if opt.check:assert target.read_text(encoding='utf-8')==text
else:target.write_text(text,encoding='utf-8',newline='\n')
print(len(rows),Counter(row['kind'] for row in rows))
