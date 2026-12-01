import {createServer} from 'node:http';import {createReadStream,statSync} from 'node:fs';import {resolve,extname,sep} from 'node:path';
const root=resolve('dist/pages'),base='/IQC-Management-System/';
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml'};
const server=createServer((req,res)=>{try{const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(!path.startsWith(base)){res.writeHead(404).end();return;}const file=resolve(root,path.slice(base.length)||'index.html');if(!file.startsWith(root+sep)||!statSync(file).isFile()){res.writeHead(404).end();return;}res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream','Cache-Control':'no-store'});createReadStream(file).pipe(res);}catch{res.writeHead(404).end();}});
server.listen(3118,'127.0.0.1',()=>console.log('Pages preview http://127.0.0.1:3118'+base));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
