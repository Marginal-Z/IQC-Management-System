import {readFileSync} from 'node:fs';
const [tableFile,resource]=process.argv.slice(2);
if(!tableFile||!resource||!/^(?:raw|xml)\/[a-z0-9_]+$/.test(resource))throw new Error('Supply an aapt2 resource table and raw/xml resource name.');
const lines=readFileSync(tableFile,'utf8').split(/\r?\n/);
const escaped=resource.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const start=lines.findIndex(line=>new RegExp(`^\\s*resource\\s+0x[0-9a-f]+\\s+(?:[a-zA-Z0-9_.]+:)?${escaped}\\s*$`).test(line));
if(start<0)throw new Error(`APK resource not found: ${resource}`);
const found=new Set();
for(let index=start+1;index<lines.length&&!/^\s*resource\s+/.test(lines[index]);index++){
 const path=lines[index].match(/\(file\)\s+(res\/[A-Za-z0-9_./-]+)/)?.[1];if(path)found.add(path);
}
if(found.size!==1)throw new Error(`Expected one release resource file for ${resource}.`);
const path=[...found][0];if(path.includes('..'))throw new Error('Unsafe APK resource path.');console.log(path);
