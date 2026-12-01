import { startRuntime } from './runtime.js';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
if(existsSync(resolve('.env')))process.loadEnvFile(resolve('.env'));
const runtime=await startRuntime({logger:true});
const tlsAddress=runtime.tls?.address();
if(tlsAddress&&typeof tlsAddress==='object')console.log(`IQC HTTPS listening on port ${tlsAddress.port}`);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{void runtime.close().then(()=>process.exit(0)).catch(error=>{console.error(error);process.exit(1);});});
