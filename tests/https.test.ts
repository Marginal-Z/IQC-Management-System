import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {request as httpsRequest} from 'node:https';
import WebSocket from 'ws';
import {startRuntime} from '../server/runtime.js';
import {runtimeConfig} from '../server/config.js';

test('HTTPS validates certificates, shares authentication and WSS, and keeps private distribution files inaccessible',{timeout:30000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'iqc-tls-'));
 const run=(args:string[])=>execFileSync('openssl',args,{stdio:'pipe'});
 try{
  run(['req','-x509','-newkey','rsa:2048','-noenc','-keyout',join(dir,'ca.key'),'-out',join(dir,'ca.crt'),'-days','1','-subj','/CN=IQC test CA','-addext','basicConstraints=critical,CA:TRUE']);
  run(['req','-new','-newkey','rsa:2048','-noenc','-keyout',join(dir,'server.key'),'-out',join(dir,'server.csr'),'-subj','/CN=localhost']);
  writeFileSync(join(dir,'ext'),'basicConstraints=critical,CA:FALSE\nextendedKeyUsage=serverAuth\nsubjectAltName=DNS:localhost,IP:127.0.0.1\n');
  run(['x509','-req','-in',join(dir,'server.csr'),'-CA',join(dir,'ca.crt'),'-CAkey',join(dir,'ca.key'),'-CAcreateserial','-out',join(dir,'server.crt'),'-days','1','-extfile',join(dir,'ext')]);
  const ca=readFileSync(join(dir,'ca.crt'));writeFileSync(join(dir,'chain.crt'),Buffer.concat([readFileSync(join(dir,'server.crt')),ca]));
  const service=await startRuntime({config:{...runtimeConfig({}),port:0,httpsPort:0,httpsHost:'127.0.0.1',httpsEnabled:true,certFile:join(dir,'chain.crt'),keyFile:join(dir,'server.key'),caFile:join(dir,'ca.crt')},dataDir:join(dir,'db'),background:false});
  try{
   const port=(service.tls!.address() as any).port,origin=`https://127.0.0.1:${port}`;
   const s=(service.app as any).store;s.createUser('admin','Administrator','TlsTestPassword!123');
   const get=(path:string,body?:unknown,trusted=true,servername?:string)=>new Promise<{status:number;headers:any;body:any}>((resolve,reject)=>{
    const req=httpsRequest(origin+path,{method:body===undefined?'GET':'POST',headers:{origin,'content-type':'application/json'},...(trusted?{ca}:{}),servername},res=>{let raw='';res.on('data',chunk=>raw+=chunk);res.on('end',()=>resolve({status:res.statusCode!,headers:res.headers,body:JSON.parse(raw)}));});req.on('error',reject);req.end(body===undefined?undefined:JSON.stringify(body));
   });
   assert.equal((await get('/api/v1/health')).body.data.status,'ready');
   await assert.rejects(get('/api/v1/health',undefined,false));
   await assert.rejects(get('/api/v1/health',undefined,true,'wrong-host.invalid'),{code:'ERR_TLS_CERT_ALTNAME_INVALID'});
   const login=await get('/api/v1/auth/login',{username:'admin',password:'TlsTestPassword!123'});
   assert.equal(login.status,200);assert.match(login.headers['set-cookie'][0],/; Secure/);assert.match(login.headers['set-cookie'][0],/HttpOnly/);
   await new Promise<void>((resolve,reject)=>{const socket=new WebSocket(`wss://127.0.0.1:${port}/api/v1/events`,{ca});const timer=setTimeout(()=>{socket.terminate();reject(new Error('WSS timeout'));},5000);socket.on('open',()=>socket.send(JSON.stringify({type:'auth',token:login.body.data.accessToken})));socket.on('message',raw=>{assert.equal(JSON.parse(String(raw)).type,'notifications');socket.close();});socket.on('close',()=>{clearTimeout(timer);resolve();});socket.on('error',reject);});
   mkdirSync(join(dir,'db/distribution'));writeFileSync(join(dir,'db/distribution/iqc-test.apk'),'APK');writeFileSync(join(dir,'db/distribution/private.key'),'secret');symlinkSync(join(dir,'ca.key'),join(dir,'db/distribution/iqc-symlink.apk'));
   const download=await service.app.inject('/downloads/iqc-test.apk');assert.equal(download.statusCode,200);assert.equal(download.body,'APK');assert.match(download.headers['content-disposition'] as string,/attachment/);
   for(const path of ['/downloads/private.key','/downloads/iqc-symlink.apk','/downloads/%2e%2e%2fca.key'])assert.equal((await service.app.inject(path)).statusCode,404);
  }finally{await service.close();}
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('partial TLS configuration and LAN cleartext listeners fail closed',()=>{
 assert.throws(()=>runtimeConfig({HTTPS_PORT:'3443'}),/requires/);
 assert.throws(()=>runtimeConfig({TLS_CERT_FILE:'cert',TLS_KEY_FILE:'key',TLS_CA_FILE:'ca',HOST:'0.0.0.0'}),/loopback/);
 assert.throws(()=>runtimeConfig({PORT:'invalid'}),/port/);
});
