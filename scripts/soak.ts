import {startRuntime} from '../server/runtime.js';
import {runtimeConfig} from '../server/config.js';
import {request as httpsRequest} from 'node:https';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import WebSocket from 'ws';

const seconds=Number(process.argv[2]??300);
if(!Number.isInteger(seconds)||seconds<10||seconds>86400)throw new Error('Duration must be 10..86400 seconds.');
const directory=resolve('test-results/release-soak',new Date().toISOString().replaceAll(/[:.]/g,'-'));mkdirSync(directory,{recursive:true});
const service=await startRuntime({background:false,dataDir:directory,config:{...runtimeConfig({}),port:0,httpsEnabled:true,httpsPort:0,httpsHost:'127.0.0.1',certFile:resolve('.secrets/tls/server-chain.crt'),keyFile:resolve('.secrets/tls/server.key.pem'),caFile:resolve('config/iqc-root-ca.crt')}});
const port=(service.tls!.address() as any).port,origin=`https://127.0.0.1:${port}`,ca=readFileSync('config/iqc-root-ca.crt');
const password=randomUUID()+randomUUID();(service.app as any).store.createUser('soak','Soak',password);
let access='',cookie='',count=0,failures=0,refreshes=0,connections=0,peakRss=process.memoryUsage().rss;
const durations:number[]=[];
async function request(path:string,body?:unknown){
 const start=performance.now();
 try{return await new Promise<any>((resolve,reject)=>{
  const req=httpsRequest(origin+path,{ca,timeout:5000,method:body===undefined?'GET':'POST',headers:{origin,'content-type':'application/json',authorization:`Bearer ${access}`,...(cookie?{cookie}:{})}},res=>{let raw='';res.on('data',chunk=>raw+=chunk);res.on('end',()=>{try{if(res.statusCode!==200)throw new Error(`${path}: ${res.statusCode}`);const next=res.headers['set-cookie']?.[0];if(next)cookie=next.split(';')[0];resolve(JSON.parse(raw).data);}catch(error){reject(error);}});});req.on('timeout',()=>req.destroy(new Error('Timeout')));req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
 });}catch(error){failures++;throw error;}finally{count++;durations.push(performance.now()-start);peakRss=Math.max(peakRss,process.memoryUsage().rss);}
}
let socket:WebSocket|undefined;
async function connect(){
 socket?.close();connections++;
 await new Promise<void>((resolve,reject)=>{const current=new WebSocket(`wss://127.0.0.1:${port}/api/v1/events`,{ca});socket=current;const timer=setTimeout(()=>{current.terminate();reject(new Error('WSS timeout'));},5000);current.on('open',()=>current.send(JSON.stringify({type:'auth',token:access})));current.on('message',raw=>{if(JSON.parse(String(raw)).type==='notifications'){clearTimeout(timer);resolve();}});current.on('error',error=>{clearTimeout(timer);reject(error);});});
}
try{
 access=(await request('/api/v1/auth/login',{username:'soak',password})).accessToken;await connect();
 const started=Date.now(),deadline=started+seconds*1000;let nextRefresh=started+30000,nextLog=started+30000;
 while(Date.now()<deadline){
  if(Date.now()>=nextRefresh){access=(await request('/api/v1/auth/refresh',{})).accessToken;refreshes++;await connect();nextRefresh=Date.now()+30000;}
  await Promise.all(['/api/v1/auth/me','/api/v1/catalog','/api/v1/orders?page=1&pageSize=25','/api/v1/notifications?pageSize=25'].map(path=>request(path)));
  if(Date.now()>=nextLog){console.log(JSON.stringify({elapsedSeconds:Math.round((Date.now()-started)/1000),requests:count,failures,refreshes,wssConnections:connections,rssMb:Math.round(process.memoryUsage().rss/1048576)}));nextLog=Date.now()+30000;}
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 await request('/api/v1/auth/logout',{});socket?.close();await service.close();
 const db=new DatabaseSync(resolve(directory,'iqc.sqlite'),{readOnly:true});const integrity=db.prepare('PRAGMA integrity_check').get()?.integrity_check;db.close();
 const sorted=durations.toSorted((a,b)=>a-b);
 const report={status:failures===0&&integrity==='ok'?'passed':'failed',durationSeconds:Math.round((Date.now()-started)/1000),requests:count,failures,refreshes,wssConnections:connections,p95Ms:Math.round(sorted[Math.floor(sorted.length*.95)]??0),maxMs:Math.round(sorted.at(-1)??0),peakRssMb:Math.round(peakRss/1048576),integrity};
 writeFileSync(resolve(directory,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 if(report.status!=='passed')process.exitCode=1;
}finally{socket?.terminate();await service.close();}
