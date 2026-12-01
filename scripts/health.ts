import {request as httpsRequest} from 'node:https';
import {request as httpRequest} from 'node:http';
import {readFileSync,existsSync} from 'node:fs';
import {runtimeConfig} from '../server/config.js';
if(existsSync('.env'))process.loadEnvFile('.env');
const config=runtimeConfig();
const address=new URL('/api/v1/health',process.argv[2]??`http://127.0.0.1:${config.port}`);
if(!['http:','https:'].includes(address.protocol))throw new Error('Unsupported health-check protocol.');
try{
 const result=await new Promise<boolean>((resolve,reject)=>{
  const req=(address.protocol==='https:'?httpsRequest:httpRequest)(address,{timeout:5000,...(address.protocol==='https:'?{ca:readFileSync(config.caFile),rejectUnauthorized:true}:{})},res=>{let data='';res.setEncoding('utf8');res.on('data',chunk=>{data+=chunk;if(data.length>65536)req.destroy(new Error('Oversized health response.'));});res.on('end',()=>{try{resolve(res.statusCode===200&&JSON.parse(data).data?.status==='ready');}catch(error){reject(error);}});});
  req.on('timeout',()=>req.destroy(new Error('Health timeout.')));req.on('error',reject);req.end();
 });
 console.log(result?'READY':'UNAVAILABLE');process.exitCode=result?0:1;
}catch{console.log('UNAVAILABLE');process.exitCode=1;}
