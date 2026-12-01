import {DatabaseSync} from 'node:sqlite';import {readdirSync,existsSync} from 'node:fs';import {resolve,join} from 'node:path';
if(existsSync('.env'))process.loadEnvFile('.env');
const root=resolve(process.env.DATA_DIR??'./data','backups'),latest=readdirSync(root).sort().at(-1);if(!latest)throw new Error('No backup found.');
const db=new DatabaseSync(join(root,latest,'iqc.sqlite'),{readOnly:true});const integrity=db.prepare('PRAGMA integrity_check').get();const foreignKeys=db.prepare('PRAGMA foreign_key_check').all();
if(integrity?.integrity_check!=='ok'||foreignKeys.length)throw new Error('Backup integrity check failed.');
console.log({integrity:'ok',foreignKeys:'ok',orders:db.prepare('SELECT COUNT(*) n FROM orders').get()?.n});db.close();
