import { ref } from 'vue';
import { createUuid } from './uuid';
import type { User } from '../shared/domain';
import { apiFetch } from './native';
import {backendAvailable,backendOrigin} from './backend';
export const user=ref<User|null>(null);
export const connection=ref('connecting');
export const unread=ref(0);
let token='',refreshing:Promise<void>|null=null, socket:WebSocket|null=null,reconnect:ReturnType<typeof setTimeout>|undefined;
export class RequestError extends Error { constructor(public code:string,public status=0,public data:any=null){super(code);} }
export const can=(permission:string)=>user.value?.permissions.includes(permission as any)??false;
async function refreshToken(){
  if(!backendAvailable.value)throw new RequestError('hosting.notConfigured');
  if(!refreshing)refreshing=(async()=>{const res=await apiFetch('/api/v1/auth/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const body=await res.json();if(!res.ok){user.value=null;token='';throw new RequestError(body.code,res.status);}token=body.data.accessToken;user.value=body.data.user;})().finally(()=>{refreshing=null;});
  return refreshing;
}
export async function request<T=any>(path:string,options:{method?:string;body?:any;key?:string;blob?:boolean;retry?:boolean;timeoutMs?:number}={}):Promise<T>{
  if(!backendAvailable.value)throw new RequestError('hosting.notConfigured');
  const headers:Record<string,string>={};if(token)headers.Authorization=`Bearer ${token}`;
  if(options.method&&options.method!=='GET')headers['Idempotency-Key']=options.key??createUuid();
  const body=options.body instanceof FormData?options.body:options.body===undefined?undefined:JSON.stringify(options.body);
  if(body&&!(body instanceof FormData))headers['Content-Type']='application/json';
  let res:Response;try{res=await apiFetch(`/api/v1${path}`,{method:options.method??'GET',headers,body,signal:options.timeoutMs?AbortSignal.timeout(options.timeoutMs):undefined});}catch{throw new RequestError('error.network');}
  if(res.status===401&&!path.startsWith('/auth/')&&options.retry!==false){await refreshToken();return request(path,{...options,key:headers['Idempotency-Key'],retry:false});}
  if(options.blob&&res.ok)return await res.blob() as T;
  const result=await res.json().catch(()=>({code:'error.server'}));if(!res.ok)throw new RequestError(result.code,res.status,result.data);return result.data;
}
export async function signIn(username:string,password:string){const data=await request('/auth/login',{method:'POST',body:{username,password}});token=data.accessToken;user.value=data.user;connect();}
export async function restore(){try{await refreshToken();connect();}catch{if(window.IqcAndroid){try{const cached=JSON.parse(window.IqcAndroid.offlineIdentity());if(cached){user.value=cached;connection.value='offline';connect();}}catch{}}}}
export async function signOut(){try{await request('/auth/logout',{method:'POST'});}finally{user.value=null;token='';clearTimeout(reconnect);socket?.close();socket=null;unread.value=0;}}
export function connect(){
  clearTimeout(reconnect);socket?.close();if(!user.value)return;
  if(window.IqcAndroid){window.IqcAndroid.connectNotifications();connection.value=navigator.onLine?'connecting':'offline';return;}
  const url=new URL('/api/v1/events',backendOrigin.value||location.origin);url.protocol=url.protocol==='https:'?'wss:':'ws:';
  const next=new WebSocket(url);socket=next;connection.value='connecting';
  next.onopen=()=>{connection.value='connected';next.send(JSON.stringify({type:'auth',token}));};
  next.onmessage=e=>{try{const data=JSON.parse(e.data);if(data.type==='notifications'){unread.value=data.unread;window.dispatchEvent(new CustomEvent('iqc:notifications'));}}catch{}};
  next.onclose=e=>{if(socket!==next)return;connection.value='offline';if(user.value)reconnect=setTimeout(async()=>{if(e.code===4401){try{await refreshToken();}catch{return;}}connect();},3000);};
  next.onerror=()=>{connection.value='offline';};
}
window.addEventListener('iqc:nativeNotifications',((event:CustomEvent)=>{const data=event.detail;if(data.connection)connection.value=data.connection;if(typeof data.unread==='number'){unread.value=data.unread;window.dispatchEvent(new Event('iqc:notifications'));}}) as EventListener);
export async function download(path:string,filename:string){const blob=await request<Blob>(path,{blob:true});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
export async function compressPhoto(file:File):Promise<File>{
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new RequestError('error.fileType');
  const bitmap=await createImageBitmap(file);const ratio=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*ratio);canvas.height=Math.round(bitmap.height*ratio);canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
  const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new RequestError('error.attachment')),'image/jpeg',.82));if(blob.size>5*1024*1024)throw new RequestError('error.fileSize');return new File([blob],'photo.jpg',{type:'image/jpeg'});
}
export async function upload(file:File|Blob){const form=new FormData();form.append('file',file,'photo.jpg');return request('/attachments',{method:'POST',body:form});}
