"""Render a portable, network-free manual acceptance sheet for a recipient."""
import argparse
from pathlib import Path
from html import escape
root=Path(__file__).resolve().parents[1]

def html():
    content=(root/'MANUAL_TEST.md').read_text(encoding='utf-8-sig')
    template=(root/'tools/share/checklist.html.in').read_text(encoding='utf-8-sig')
    fields=[]
    groups=[]
    for line in content.splitlines():
        if line.startswith('## '):
            groups.append((escape(line[3:]),[]))
        if not line.startswith('| '):continue
        row=[x.strip() for x in line.strip('|').split('|')]
        if len(row)==2 and not row[1]:
            fields.append('<label>'+escape(row[0])+'<input type="text" autocomplete="off" maxlength="360"></label>')
        if row[0]!='[ ]':continue
        if len(row)!=4 or row[-1]:raise ValueError('empty four-column manual review expected')
        num,act=row[1].split(' · ',1)
        if int(num)!=sum(len(a) for _,a in groups)+1:raise ValueError('manual step out of order')
        groups[-1][1].append(f'''<article data-num="{num}">
  <div class="step">{num}</div>
  <div class="description"><h3>{escape(act)}</h3><p>{escape(row[2])}</p></div>
  <div class="record">
    <select aria-label="第 {num} 项结果"><option value="">待实操</option><option value="ok">通过</option><option value="some">部分通过</option><option value="issue">失败</option><option value="skip">未验证</option></select>
    <textarea rows="2" placeholder="实际结果或问题" maxlength="2000" autocomplete="off" aria-label="第 {num} 项实际记录"></textarea>
  </div>
</article>''')
    if len(fields)!=5 or len(groups)!=5 or sum(len(a) for _,a in groups)!=30:raise ValueError('review matrix incomplete')
    tabs=['<a href="#g%d">%s</a>'%(i,t) for i,(t,_) in enumerate(groups)]
    blocks=['<section class="group" id="g%d"><h2>%s</h2>%s</section>'%(i,t,'\n'.join(rows)) for i,(t,rows) in enumerate(groups)]
    return template.replace('@@FIELDS@@','\n'.join(fields)).replace('@@TABS@@',''.join(tabs)).replace('@@GROUPS@@','\n'.join(blocks))

if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('--check',action='store_true')
    out=root/'MANUAL_TEST.html'
    value=html()
    if cli.parse_args().check:
        if out.resolve()!=out or not out.is_file() or out.read_text(encoding='utf-8')!=value:
            raise ValueError('please rebuild MANUAL_TEST.html')
    else:
        if out.resolve()!=out:raise ValueError('redirected review sheet')
        out.write_text(value,encoding='utf-8',newline='\n')
    print('MANUAL_CHECKLIST_OK 30')
