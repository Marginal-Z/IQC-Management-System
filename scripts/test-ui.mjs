import {spawnSync} from 'node:child_process';import {existsSync} from 'node:fs';import {resolve} from 'node:path';
const env={...process.env};const libs=resolve('.tools/linux-libs/usr/lib/x86_64-linux-gnu');
if(process.platform==='linux'&&existsSync(libs))env.LD_LIBRARY_PATH=libs+':'+(env.LD_LIBRARY_PATH??'');
if(existsSync('.tools/browsers'))env.PLAYWRIGHT_BROWSERS_PATH??=resolve('.tools/browsers');
const result=spawnSync(process.execPath,['node_modules/playwright/cli.js','test',...process.argv.slice(2)],{stdio:'inherit',env});
process.exit(result.status??1);
