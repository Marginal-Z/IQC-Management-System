import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,cpSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Store,id,now,passwordMatches} from '../server/db.js';
import {backupData} from '../server/backup.js';

test('backup restores accounts, attachment bytes, distribution and append-only audit into an independent database',()=>{
 const root=mkdtempSync(join(tmpdir(),'iqc-recovery-'));
 try{
  const source=join(root,'source'),s=new Store(source),userId=s.createUser('owner','Owner','RecoveryTest!123'),attachmentId=id();
  const bytes=Buffer.from('fixture-photo');writeFileSync(join(source,'uploads',attachmentId),bytes);
  s.run('INSERT INTO attachments VALUES (?,?,?,?,?,?,?,?)',attachmentId,userId,'fixture.jpg','image/jpeg',bytes.length,null,null,now());
  s.run('INSERT INTO audit (actor_id,action,object_id,after_json,terminal,created_at) VALUES (?,?,?,?,?,?)',userId,'recovery.fixture',attachmentId,JSON.stringify({attachmentId}),'test',now());
  mkdirSync(join(source,'distribution'));writeFileSync(join(source,'distribution/iqc-fixture.apk'),'fixture-apk');
  s.close();const snapshot=backupData(source),restored=join(root,'restored');mkdirSync(restored);
  cpSync(join(snapshot,'iqc.sqlite'),join(restored,'iqc.sqlite'));cpSync(join(snapshot,'uploads'),join(restored,'uploads'),{recursive:true});cpSync(join(snapshot,'distribution'),join(restored,'distribution'),{recursive:true});
  const reopened=new Store(restored);
  try{
   assert.equal(reopened.get('PRAGMA integrity_check').integrity_check,'ok');assert.deepEqual(reopened.all('PRAGMA foreign_key_check'),[]);
   assert.equal(passwordMatches('RecoveryTest!123',reopened.get('SELECT password_hash FROM users WHERE id=?',userId).password_hash),true);
   assert.equal(reopened.get('SELECT owner_id FROM attachments WHERE id=?',attachmentId).owner_id,userId);
   assert.deepEqual(readFileSync(join(restored,'uploads',attachmentId)),bytes);assert.equal(readFileSync(join(restored,'distribution/iqc-fixture.apk'),'utf8'),'fixture-apk');
   assert.throws(()=>reopened.run('DELETE FROM audit'),/audit/i);
   assert.equal(JSON.parse(readFileSync(join(snapshot,'manifest.json'),'utf8')).distribution,'distribution');
  }finally{reopened.close();}
 }finally{rmSync(root,{recursive:true,force:true});}
});
