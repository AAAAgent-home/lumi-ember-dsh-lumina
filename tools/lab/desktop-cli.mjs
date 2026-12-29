// Mirrors Desktop's bundled command with the extracted runtime and the exact shipped pnpm.
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,realpathSync} from 'node:fs';
const lab=process.env.LUMINA_LAB;
if(!lab||realpathSync(lab)!==lab||process.env.DSH_HOME!==join(lab,'home')||JSON.parse(readFileSync(join(lab,'isolation.json'))).root!==lab)throw Error('CLI requires a verified synthetic profile');
const {runDesktopCli}=await import(pathToFileURL(join(process.env.DSH_DESKTOP_DSH_DIR,'node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js')));
await runDesktopCli(join(process.env.DSH_DESKTOP_PRIMARY_RUNTIME_DIR,'..'));
