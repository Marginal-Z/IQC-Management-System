import {backendOrigin} from './backend';
import { createUuid } from './uuid';
interface NativeBridge {http(id:string,path:string,method:string,headers:string,body:string):void;scan():void;settings():void;connectNotifications():void;offlineIdentity():string;setLocale(value:string):void;}
declare global {interface Window {IqcAndroid?:NativeBridge;_iqcHttpResult?:(id:string,result:string)=>void;}}
const pending=new Map<string,{resolve:(response:Response)=>void;reject:(e:unknown)=>void;timer:ReturnType<typeof setTimeout>}>();
window._iqcHttpResult=(id,result)=>{const handler=pending.get(id);if(!handler)return;clearTimeout(handler.timer);pending.delete(id);try{const data=JSON.parse(result);if(data.error){handler.reject(new Error(data.error));return;}const bytes=Uint8Array.from(atob(data.body),(c)=>c.charCodeAt(0));handler.resolve(new Response(data.status===204?null:bytes,{status:data.status,headers:data.headers}));}catch(e){handler.reject(e);}};
function base64(bytes:Uint8Array){let value='';for(let i=0;i<bytes.length;i+=16384)value+=String.fromCharCode(...bytes.subarray(i,i+16384));return btoa(value);}
export async function apiFetch(url:string,options:RequestInit={}):Promise<Response>{
 if(!window.IqcAndroid)return fetch(backendOrigin.value+url,{...options,credentials:backendOrigin.value?'include':options.credentials});
 let bytes=new Uint8Array(0),headers=Object.fromEntries(new Headers(options.headers).entries());
 if(options.body instanceof FormData){const boundary='iqc-'+createUuid(),parts:Uint8Array[]=[];for(const[key,value]of options.body.entries()){if(value instanceof File){parts.push(new TextEncoder().encode(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"; filename="photo.jpg"\r\nContent-Type: ${value.type}\r\n\r\n`));parts.push(new Uint8Array(await value.arrayBuffer()));parts.push(new TextEncoder().encode('\r\n'));}else parts.push(new TextEncoder().encode(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`));}parts.push(new TextEncoder().encode(`--${boundary}--\r\n`));bytes=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let offset=0;for(const p of parts){bytes.set(p,offset);offset+=p.length;}headers['content-type']='multipart/form-data; boundary='+boundary;
 }else if(options.body)bytes=new TextEncoder().encode(String(options.body));
 const id=createUuid();return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(new Error('timeout'));},45000);pending.set(id,{resolve,reject,timer});window.IqcAndroid!.http(id,url,options.method??'GET',JSON.stringify(headers),base64(bytes));});
}
