import {execFileSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {isIP} from 'node:net';
import {X509Certificate} from 'node:crypto';

const address=process.argv[2];
if(!address||isIP(address)!==4||/^(0\.|127\.|169\.254\.)/.test(address))throw new Error('Supply the Windows LAN IPv4 address.');
const root=resolve('.secrets/tls');mkdirSync(root,{recursive:true,mode:0o700});mkdirSync('config',{recursive:true});
const caKey=join(root,'ca.key.pem'),caCert=join(root,'ca.crt');
function openssl(args){return execFileSync('openssl',args,{stdio:['ignore','pipe','pipe']});}
if(existsSync(caKey)!==existsSync(caCert))throw new Error('Incomplete CA identity; restore its backup instead of replacing it.');
if(!existsSync(caKey)&&existsSync('config/iqc-root-ca.crt'))throw new Error('The public CA already exists. Restore its private identity before issuing server certificates.');
if(!existsSync(caKey))openssl(['req','-x509','-newkey','rsa:3072','-noenc','-keyout',caKey,'-out',caCert,'-days','3650','-sha256','-subj','/CN=IQC Local Root CA','-addext','basicConstraints=critical,CA:TRUE,pathlen:0','-addext','keyUsage=critical,keyCertSign,cRLSign','-addext','subjectKeyIdentifier=hash']);
const ca=new X509Certificate(readFileSync(caCert));
if(!ca.ca||Date.parse(ca.validTo)<Date.now()+365*86400000)throw new Error('CA renewal requires an explicit certificate migration.');
const leafKey=join(root,'server.key.pem'),csr=join(root,'server.csr'),leaf=join(root,'server.crt');
const extensions=join(root,'server.ext');
writeFileSync(extensions,`basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:${address},IP:127.0.0.1,IP:10.0.2.2,DNS:localhost\nauthorityKeyIdentifier=keyid,issuer\nsubjectKeyIdentifier=hash\n`);
openssl(['req','-new','-newkey','rsa:3072','-noenc','-keyout',leafKey,'-out',csr,'-subj','/CN=IQC Local Server']);
openssl(['x509','-req','-in',csr,'-CA',caCert,'-CAkey',caKey,'-CAcreateserial','-out',leaf,'-days','365','-sha256','-extfile',extensions]);
openssl(['verify','-CAfile',caCert,'-verify_ip',address,leaf]);
writeFileSync(join(root,'server-chain.crt'),readFileSync(leaf,'utf8')+readFileSync(caCert,'utf8'));
mkdirSync('android/app/src/main/res/raw',{recursive:true});copyFileSync(caCert,'android/app/src/main/res/raw/iqc_local_ca.crt');copyFileSync(caCert,'config/iqc-root-ca.crt');
const profile={origin:`https://${address}:3443`,caSha256:ca.fingerprint256.replaceAll(':','').toLowerCase()};
writeFileSync('config/local-server.json',JSON.stringify(profile,null,2)+'\n');
console.log(JSON.stringify({...profile,expiresAt:new X509Certificate(readFileSync(leaf)).validTo}));
