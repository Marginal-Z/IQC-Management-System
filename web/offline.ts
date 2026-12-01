import { toRaw } from 'vue';
import { request, upload, user, RequestError } from './api';
export interface PendingReceipt {id:string;userId:string;body:any;photos:Blob[];error?:string;createdAt:string;}
function database(){return new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open('iqc.receiving',1);req.onupgradeneeded=()=>req.result.createObjectStore('pending',{keyPath:'id'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
async function store<T>(mode:IDBTransactionMode,fn:(s:IDBObjectStore)=>IDBRequest<T>){const db=await database();return new Promise<T>((resolve,reject)=>{const tx=db.transaction('pending',mode),req=fn(tx.objectStore('pending'));tx.oncomplete=()=>{db.close();resolve(req.result);};tx.onerror=()=>{db.close();reject(tx.error);};});}
export const putPending=(row:PendingReceipt)=>store('readwrite',s=>s.put({id:row.id,userId:row.userId,body:JSON.parse(JSON.stringify(row.body)),photos:Array.from(row.photos,p=>toRaw(p)),createdAt:row.createdAt,error:row.error}));
export const removePending=(id:string)=>store('readwrite',s=>s.delete(id));
export async function pending(){return (await store('readonly',s=>s.getAll()) as PendingReceipt[]).filter(r=>r.userId===user.value?.id);}
const active=new Map<string,Promise<any>>();
export function submitPending(row:PendingReceipt){const current=active.get(row.id);if(current)return current;const work=perform(row).finally(()=>active.delete(row.id));active.set(row.id,work);return work;}
async function perform(row:PendingReceipt){
  if(row.userId!==user.value?.id)throw new RequestError('error.forbidden');
  await putPending(row);
  try{
    while(row.photos.length){const a=await upload(row.photos[0]);row.body.attachmentIds=[...(row.body.attachmentIds??[]),a.id];row.photos.shift();await putPending(row);}
    const result=await request('/receipts',{method:'POST',body:row.body,key:row.id});await removePending(row.id);window.dispatchEvent(new Event('iqc:queue'));return result;
  }catch(e){row.error=e instanceof RequestError?e.code:'error.network';await putPending(row);window.dispatchEvent(new Event('iqc:queue'));throw e;}
}
let syncing=false;
export async function syncPending(){if(syncing||!user.value)return;syncing=true;try{for(const row of await pending()){if(row.error&&!['error.network','error.server','error.unauthorized'].includes(row.error))continue;try{await submitPending(row);}catch(e){if(e instanceof RequestError&&e.status===0)break;}}}finally{syncing=false;window.dispatchEvent(new Event('iqc:queue'));}}
window.addEventListener('online',()=>void syncPending());
window.addEventListener('iqc:notifications',()=>void syncPending());
