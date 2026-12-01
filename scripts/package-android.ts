import {cpSync,mkdirSync,writeFileSync,existsSync,rmSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {statuses,permissions,roleDefaults} from '../shared/domain.js';
if(!existsSync('dist/web/index.html'))throw new Error('Run npm run build before packaging Android assets.');
const directory=resolve('android/app/src/main/assets');
if(!directory.startsWith(resolve('.')+sep)||!directory.endsWith(['android','app','src','main','assets'].join(sep)))throw new Error('Unexpected generated assets path');
if(existsSync(directory)){if(!existsSync(directory+'/domain.json'))throw new Error('Assets directory contains unmanaged files');rmSync(directory,{recursive:true});}
mkdirSync(directory,{recursive:true});
cpSync('dist/web',directory,{recursive:true});
writeFileSync(directory+'/domain.json',JSON.stringify({statuses,permissions,roleDefaults},null,2));
console.log('Bundled web application and shared domain definitions into Android assets.');
