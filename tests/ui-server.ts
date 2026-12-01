import {createApp} from '../server/app.js';import {resolve} from 'node:path';
const app=await createApp({dataDir:resolve(process.env.UI_DATA_DIR??'test-results/ui-data'),background:false});const s=(app as any).store;
if(!s.get('SELECT id FROM users LIMIT 1'))for(const role of ['admin','warehouse','inspector','supervisor'])s.createUser(role,role,'UiTestPass!123',role);
await app.listen({host:'0.0.0.0',port:Number(process.env.UI_PORT??3101)});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>void app.close().then(()=>process.exit(0)));
