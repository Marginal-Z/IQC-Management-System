import {createServer,type Server as HttpsServer,type ServerOptions} from 'node:https';
import {readFileSync} from 'node:fs';
import {X509Certificate} from 'node:crypto';
import type {Duplex} from 'node:stream';
import {createApp} from './app.js';
import {runtimeConfig} from './config.js';

export async function startRuntime(options:{config?:ReturnType<typeof runtimeConfig>;dataDir?:string;logger?:boolean;background?:boolean}={}){
  const config=options.config??runtimeConfig();
  let tlsOptions:ServerOptions|undefined;
  if(config.httpsEnabled){
    const cert=readFileSync(config.certFile),key=readFileSync(config.keyFile),leaf=new X509Certificate(cert);
    if(Date.parse(leaf.validFrom)>Date.now()||Date.parse(leaf.validTo)<Date.now())throw new Error('The HTTPS server certificate is not currently valid.');
    tlsOptions={cert,key,minVersion:'TLSv1.2'};
  }
  const app=await createApp({dataDir:options.dataDir,logger:options.logger,background:options.background});
  let tls:HttpsServer|undefined;
  const tlsConnections=new Set<Duplex>();
  try{
    if(tlsOptions){
      tls=createServer(tlsOptions,(req,res)=>app.routing(req,res));
      tls.on('connection',socket=>{tlsConnections.add(socket);socket.once('close',()=>tlsConnections.delete(socket));});
      // Both listeners use the same routes, authentication and websocket plugin.
      tls.on('upgrade',(req,socket,head)=>app.server.emit('upgrade',req,socket,head));
      tls.requestTimeout=60000;tls.headersTimeout=15000;
    }
    await app.listen({host:config.host,port:config.port});
    if(tls)await new Promise<void>((resolve,reject)=>{tls!.once('error',reject);tls!.listen(config.httpsPort,config.httpsHost,()=>{tls!.off('error',reject);resolve();});});
  }catch(error){tls?.close();await app.close();throw error;}
  let closing:Promise<void>|undefined;
  const close=()=>closing??=(async()=>{
    for(const socket of app.websocketServer.clients)socket.terminate();
    const deadline=setTimeout(()=>{for(const socket of tlsConnections)socket.destroy();app.server.closeAllConnections();},5000);deadline.unref();
    try{
      if(tls)await new Promise<void>((resolve,reject)=>tls!.close(error=>error?reject(error):resolve()));
      await app.close();
    }finally{clearTimeout(deadline);}
  })();
  return {app,tls,close};
}
