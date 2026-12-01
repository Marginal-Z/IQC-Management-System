import { createApp } from './app.js';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
if(existsSync(resolve('.env')))process.loadEnvFile(resolve('.env'));
const app=await createApp({logger:true});
await app.listen({host:process.env.HOST??'127.0.0.1',port:Number(process.env.PORT??3001)});
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{void app.close().then(()=>process.exit(0));});
