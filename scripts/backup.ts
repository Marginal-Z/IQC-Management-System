import {DatabaseSync} from 'node:sqlite';import {resolve,join} from 'node:path';import {mkdirSync,cpSync,existsSync,writeFileSync} from 'node:fs';
if(existsSync('.env'))process.loadEnvFile('.env');
const directory=resolve(process.env.DATA_DIR??'./data');
if(!existsSync(join(directory,'iqc.sqlite')))throw new Error('Database not initialized.');
const target=join(directory,'backups',new Date().toISOString().replace(/[:.]/g,'-'));mkdirSync(target,{recursive:true});
const db=new DatabaseSync(join(directory,'iqc.sqlite'));db.exec('PRAGMA busy_timeout=10000');db.exec(`VACUUM INTO '${join(target,'iqc.sqlite').replaceAll("'","''")}'`);db.close();
if(existsSync(join(directory,'uploads')))cpSync(join(directory,'uploads'),join(target,'uploads'),{recursive:true});
writeFileSync(join(target,'manifest.json'),JSON.stringify({createdAt:new Date().toISOString(),database:'iqc.sqlite',attachments:'uploads',version:'0.1.0'},null,2));
console.log(target);
