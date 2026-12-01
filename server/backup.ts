import {DatabaseSync} from 'node:sqlite';
import {resolve,join} from 'node:path';
import {mkdirSync,cpSync,existsSync,writeFileSync,readFileSync} from 'node:fs';

export function backupData(inputDirectory:string){
 const directory=resolve(inputDirectory);
 if(!existsSync(join(directory,'iqc.sqlite')))throw new Error('Database not initialized.');
 const createdAt=new Date().toISOString(),target=join(directory,'backups',createdAt.replace(/[:.]/g,'-'));
 mkdirSync(target,{recursive:true});
 const db=new DatabaseSync(join(directory,'iqc.sqlite'));
 try{db.exec('PRAGMA busy_timeout=10000');db.exec(`VACUUM INTO '${join(target,'iqc.sqlite').replaceAll("'","''")}'`);}finally{db.close();}
 for(const folder of ['uploads','distribution'])if(existsSync(join(directory,folder)))cpSync(join(directory,folder),join(target,folder),{recursive:true});
 const version=JSON.parse(readFileSync(resolve('package.json'),'utf8')).version;
 writeFileSync(join(target,'manifest.json'),JSON.stringify({createdAt,database:'iqc.sqlite',attachments:'uploads',distribution:existsSync(join(target,'distribution'))?'distribution':null,version},null,2));
 return target;
}
