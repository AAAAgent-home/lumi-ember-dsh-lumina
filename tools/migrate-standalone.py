"""Remove only legacy manager overrides for the Lumina row; preserve every other patch."""
from pathlib import Path
import argparse,datetime,re,shutil
a=argparse.ArgumentParser();a.add_argument('--home',required=True);a.add_argument('--backup',required=True);args=a.parse_args()
home=Path(args.home);backup=Path(args.backup);backup.mkdir(parents=True,exist_ok=True)
for rel in ['cordis.patch.yml','profiles/desktop/cordis.patch.yml']:
 p=home/rel
 if not p.exists():continue
 s=p.read_text(encoding='utf-8-sig');n,count=re.subn(r'(?m)^- id: ui-skin-lumina-amber\r?\n  disabled: (?:true|false)\r?\n','',s)
 if count:
  dest=backup/rel;dest.parent.mkdir(parents=True,exist_ok=True)
  if dest.exists():raise RuntimeError('Backup already exists; choose a new backup directory')
  shutil.copy2(p,dest);p.write_text(n,encoding='utf-8',newline='\n');print('REMOVED_LEGACY_OVERRIDE',rel,count)
