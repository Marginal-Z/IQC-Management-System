import {existsSync} from 'node:fs';
import {backupData} from '../server/backup.js';
if(existsSync('.env'))process.loadEnvFile('.env');
console.log(backupData(process.env.DATA_DIR??'./data'));
