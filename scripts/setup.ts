import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { Store } from '../server/db.js';
import { audit } from '../server/service.js';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
if(existsSync('.env'))process.loadEnvFile('.env');
const store=new Store(resolve(process.env.DATA_DIR??'./data'));
if(store.get('SELECT id FROM users LIMIT 1')){console.log('Already initialized. Use the administrator account to manage users.');store.close();process.exit(1);}
const rl=createInterface({input:stdin,output:stdout});
const username=process.env.IQC_ADMIN_USERNAME??await rl.question('Administrator username: ');
const password=process.env.IQC_ADMIN_PASSWORD??await rl.question('Administrator password (12+ characters, visible input): ');
if(!username.trim()||password.length<12){rl.close();store.close();throw new Error('Username and a password of at least 12 characters are required.');}
store.transaction(()=>{const userId=store.createUser(username.trim(),'Administrator',password);audit(store,userId,'system.bootstrap',userId,null,{username});});
rl.close();store.close();console.log('Administrator created. Sign in and create warehouse, inspector and supervisor accounts.');
