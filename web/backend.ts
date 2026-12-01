import {computed,ref} from 'vue';
export const isPagesBuild=import.meta.env.MODE==='pages';
const storageKey='iqc.backend-origin';
export function normalizeBackendOrigin(value:string){
  if(!value.trim())return '';
  let url:URL;try{url=new URL(value.trim());}catch{throw new Error('hosting.invalidUrl');}
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||(url.pathname&&url.pathname!=='/'))throw new Error('hosting.invalidUrl');
  return url.origin;
}
function initialOrigin(){
  if(!isPagesBuild)return '';
  try{return normalizeBackendOrigin(localStorage.getItem(storageKey)??import.meta.env.VITE_API_ORIGIN??'');}catch{return '';}
}
export const backendOrigin=ref(initialOrigin());
export const backendAvailable=computed(()=>!isPagesBuild||!!backendOrigin.value);
export function setBackendOrigin(value:string){const origin=normalizeBackendOrigin(value);backendOrigin.value=origin;if(origin)localStorage.setItem(storageKey,origin);else localStorage.removeItem(storageKey);}
