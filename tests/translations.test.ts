import test from 'node:test';import assert from 'node:assert/strict';
test('Chinese, English and Thai provide matching message keys and interpolation parameters',async()=>{
 Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null},configurable:true});const {messages}=await import('../web/i18n.ts');const base=messages['zh-CN'];for(const[language,dict]of Object.entries(messages)){assert.deepEqual(Object.keys(dict).sort(),Object.keys(base).sort(),language+' keys');for(const[key,value]of Object.entries(base))assert.deepEqual((dict[key].match(/\{\w+\}/g)??[]).sort(),(value.match(/\{\w+\}/g)??[]).sort(),language+':'+key);}
});
