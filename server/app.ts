import Fastify, { type FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import { z, ZodError } from 'zod';
import { writeFileSync, createReadStream, existsSync, unlinkSync, lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ExcelJS from 'exceljs';
import { Store, id, now, passwordHash, passwordMatches } from './db.js';
import { authenticate, login, refresh, hashToken } from './auth.js';
import { ApiError, fail, schemas, tableNames, camelRow, snake, ensure, audit, mutate, notify, event, usersWith, getOrder, mapOrder, orderSelect, visible, attach, createOrder, text, optionalText, nullableId, sweepReminders } from './service.js';
import { permissions, type User, type Permission, type InspectionItem } from '../shared/domain.js';
declare module 'fastify' { interface FastifyRequest { user: User; } }
const ok = (data: unknown = null) => ({ code: 'OK', message: 'success', data });
const pageSchema = z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25), q: z.string().max(300).default('') });
const receiptSchema = z.object({ materialId: text, supplierId: text, batch: text, quantity: z.number().positive().max(1e12), unit: optionalText, deliveryNo: optionalText, po: optionalText, note: optionalText, attachmentIds: z.array(text).max(10).default([]), confirmDuplicate: z.boolean().default(false) });
const judgeSchema = z.object({ verdict: z.enum(['passed','failed','awaiting_approval']), reason: optionalText, confirmOverride: z.boolean().default(false), results: z.array(z.object({ itemId: text, value: z.string().max(2000), verdict: z.enum(['passed','failed']), attachmentIds: z.array(text).max(10).default([]) })).min(1).max(100) });
export async function createApp(options: { dataDir?: string; logger?: boolean; background?: boolean } = {}) {
  const s = new Store(resolve(options.dataDir ?? process.env.DATA_DIR ?? './data'));
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 2*1024*1024 });
  app.decorate('store', s);
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 5*1024*1024, files: 1, fields: 5 } });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });
  await app.register(websocket);
  app.decorateRequest('user', null as unknown as User);
  app.addHook('onRequest', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff').header('Referrer-Policy','same-origin').header('X-Frame-Options','DENY');
    reply.header('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; script-src 'self'; frame-ancestors 'none'");
    if (!req.url.startsWith('/api/v1/')) return;
    reply.header('Cache-Control','no-store');
    if (!['GET','HEAD','OPTIONS'].includes(req.method) && req.headers.origin) {
      const expected = process.env.PUBLIC_ORIGIN || `${req.protocol}://${req.headers.host}`;
      // Vite proxy retains the browser Host in development.
      if (req.headers.origin !== expected) fail(403, 'error.origin');
    }
    if (/^\/api\/v1\/(health|auth\/login|auth\/refresh|events)(\?|$)/.test(req.url)) return;
    req.user = authenticate(s, (req.headers.authorization ?? '').replace(/^Bearer /,''));
  });
  app.setErrorHandler((error: any, req, reply) => {
    if (error instanceof ApiError) return reply.code(error.status).send({ code: error.code, message: error.code, data: error.data });
    if (error instanceof ZodError) return reply.code(400).send({ code: 'error.validation', message: 'error.validation', data: error.issues.map(i => ({ path: i.path.join('.'), message: i.message })) });
    if (String(error.message).includes('UNIQUE constraint')) return reply.code(409).send({ code:'error.exists', message:'error.exists', data:null });
    if (String(error.message).includes('FOREIGN KEY constraint')) return reply.code(400).send({code:'error.reference',message:'error.reference',data:null});
    const status = error.statusCode && error.statusCode >= 400 && error.statusCode < 500 ? error.statusCode : 500;
    if (status === 500) req.log.error(error);
    return reply.code(status).send({ code: status === 429 ? 'error.rateLimit' : status === 413 ? 'error.fileSize' : 'error.server', message: 'error.server', data: null });
  });
  const mutation = (req: FastifyRequest, fn: () => unknown) => ok(mutate(s, req.user, req.headers['idempotency-key'], `${req.method} ${req.url}`, req.body ?? null, fn));
  const terminal = (req: FastifyRequest) => String(req.headers['x-client-type'] ?? 'web');
  const authResponse = (req: FastifyRequest, reply: any, tokens: any) => {
    reply.setCookie('iqc_refresh', tokens.refreshToken, { httpOnly:true, secure:req.protocol==='https'||process.env.COOKIE_SECURE==='true', sameSite:'strict', path:'/api/v1/auth', maxAge:7*86400 });
    const data = { ...tokens }; if (req.headers['x-client-type'] !== 'android') delete data.refreshToken; return ok(data);
  };
  app.get('/api/v1/health', async () => ok({ status:'ready', initialized:!!s.get('SELECT id FROM users LIMIT 1') }));
  app.post('/api/v1/auth/login', { config: { rateLimit: { max:10, timeWindow:'1 minute' } } }, async (req, reply) => { const b=z.object({username:text,password:z.string().min(1).max(200)}).parse(req.body); return authResponse(req,reply,login(s,b.username,b.password)); });
  app.post('/api/v1/auth/refresh', async (req, reply) => { const b=z.object({refreshToken:z.string().optional()}).parse(req.body??{}); return authResponse(req,reply,refresh(s,b.refreshToken??req.cookies.iqc_refresh??'')); });
  app.post('/api/v1/auth/logout', async (req,reply) => { s.run('DELETE FROM sessions WHERE access_hash=?',hashToken((req.headers.authorization??'').replace(/^Bearer /,''))); reply.clearCookie('iqc_refresh',{path:'/api/v1/auth'}); return ok(); });
  app.get('/api/v1/auth/me', async req => ok(req.user));
  app.post('/api/v1/auth/password', async req => {
    const b=z.object({currentPassword:z.string().max(200),password:z.string().min(12).max(200)}).parse(req.body);
    return mutation(req,()=>{ const u=s.get('SELECT * FROM users WHERE id=?',req.user.id); if(!passwordMatches(b.currentPassword,u.password_hash)) fail(400,'error.credentials'); s.run('UPDATE users SET password_hash=? WHERE id=?',passwordHash(b.password),u.id); s.run('DELETE FROM sessions WHERE user_id=?',u.id); audit(s,u.id,'password.change',u.id,null,null,terminal(req)); return null; });
  });
  app.get('/api/v1/catalog', async req => {
    if(!req.user.permissions.some(p=>['orders.read','receipts.create','master.manage'].includes(p))) fail(403,'error.forbidden');
    return ok({ materials:s.all('SELECT * FROM materials WHERE active=1').map(camelRow), suppliers:s.all('SELECT * FROM suppliers WHERE active=1').map(camelRow), dictionaries:s.all('SELECT * FROM dictionaries WHERE active=1').map(camelRow), settings:s.settings(), inspectors:s.all('SELECT u.id,u.name,r.permissions FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active=1').filter(u=>JSON.parse(u.permissions).includes('orders.inspect')).map(u=>({id:u.id,name:u.name})) });
  });
  for (const [entity, schema] of Object.entries(schemas)) {
    const table=tableNames[entity]??entity;
    const permission: Permission = entity==='departments'?'users.manage':'master.manage';
    app.get(`/api/v1/${entity}`,async req=>{ ensure(req.user,permission); const p=pageSchema.parse(req.query); const rows=s.all(`SELECT * FROM ${table}`).map(camelRow).filter(row=>JSON.stringify(row).toLowerCase().includes(p.q.toLowerCase())); return ok({items:rows.slice((p.page-1)*p.pageSize,p.page*p.pageSize),total:rows.length,page:p.page,pageSize:p.pageSize}); });
    const save=(req: FastifyRequest, update: boolean)=>{ ensure(req.user,permission); const b=schema.parse(req.body) as Record<string,any>; const objectId=update?(req.params as any).id:id(); return mutation(req,()=>{
      const before=update?s.get(`SELECT * FROM ${table} WHERE id=?`,objectId):null; if(update&&!before) fail(404,'error.notFound');
      if(entity==='departments'&&b.parentId){ let parent=b.parentId; const visited=new Set([objectId]); while(parent){ if(visited.has(parent)) fail(400,'error.cycle'); visited.add(parent); parent=s.get('SELECT parent_id FROM departments WHERE id=?',parent)?.parent_id; } }
      const dbValues: Record<string,any>={}; for(const [k,v] of Object.entries(b)) dbValues[snake(k)]=typeof v==='boolean'?Number(v):typeof v==='object'&&v!==null?JSON.stringify(v):v;
      if(!['departments','dictionaries'].includes(entity)) dbValues.updated_at=now();
      const columns=Object.keys(dbValues), values=Object.values(dbValues);
      if(update) s.run(`UPDATE ${table} SET ${columns.map(c=>`${c}=?`).join(',')} WHERE id=?`,...values,objectId);
      else s.run(`INSERT INTO ${table} (id,${columns.join(',')}) VALUES (?,${columns.map(()=>'?').join(',')})`,objectId,...values);
      audit(s,req.user.id,`${entity}.${update?'update':'create'}`,objectId,before,b,terminal(req)); return camelRow(s.get(`SELECT * FROM ${table} WHERE id=?`,objectId));
    }); };
    app.post(`/api/v1/${entity}`,async req=>save(req,false)); app.put(`/api/v1/${entity}/:id`,async req=>save(req,true));
  }
  app.get('/api/v1/roles',async req=>{ensure(req.user,'users.manage');return ok({items:s.all('SELECT * FROM roles').map(camelRow),permissions});});
  app.put('/api/v1/roles/:id',async req=>{
    ensure(req.user,'users.manage'); const roleId=(req.params as any).id; const b=z.object({name:text,permissions:z.array(z.enum(permissions))}).parse(req.body);
    return mutation(req,()=>{const before=s.get('SELECT * FROM roles WHERE id=?',roleId);if(!before)fail(404,'error.notFound');
      if(!b.permissions.includes('users.manage')&&JSON.parse(before.permissions).includes('users.manage')){const other=s.all('SELECT u.id,r.permissions FROM users u JOIN roles r ON r.id=u.role_id WHERE u.active=1 AND r.id<>?',roleId).some(u=>JSON.parse(u.permissions).includes('users.manage'));if(!other)fail(400,'error.lastAdmin');}
      s.run('UPDATE roles SET name=?,permissions=? WHERE id=?',b.name,JSON.stringify(b.permissions),roleId);audit(s,req.user.id,'roles.update',roleId,camelRow(before),b,terminal(req));return b;});
  });
  app.get('/api/v1/users',async req=>{ensure(req.user,'users.manage'); const p=pageSchema.parse(req.query);const rows=s.all('SELECT id,username,name,role_id,department_id,active,created_at FROM users ORDER BY created_at').map(camelRow).filter(u=>`${u.username} ${u.name}`.includes(p.q));return ok({items:rows.slice((p.page-1)*p.pageSize,p.page*p.pageSize),total:rows.length,...p});});
  const userSchema=z.object({username:text,name:text,roleId:text,departmentId:nullableId,active:z.boolean(),password:z.string().min(12).max(200).optional()});
  for(const method of ['POST','PUT'] as const) app.route({method,url:method==='POST'?'/api/v1/users':'/api/v1/users/:id',handler:async req=>{
    ensure(req.user,'users.manage');const b=userSchema.parse(req.body);return mutation(req,()=>{
      const userId=method==='POST'?id():(req.params as any).id; const before=method==='PUT'?s.get('SELECT * FROM users WHERE id=?',userId):null;if(method==='PUT'&&!before)fail(404,'error.notFound');
      if(method==='POST'){if(!b.password)fail(400,'error.password');s.run('INSERT INTO users VALUES (?,?,?,?,?,?,?,?)',userId,b.username,b.name,passwordHash(b.password),b.roleId,b.departmentId,Number(b.active),now());}
      else {if(userId===req.user.id&&(!b.active||b.roleId!==before.role_id))fail(400,'error.selfDisable');s.run('UPDATE users SET username=?,name=?,role_id=?,department_id=?,active=? WHERE id=?',b.username,b.name,b.roleId,b.departmentId,Number(b.active),userId);if(b.password)s.run('UPDATE users SET password_hash=? WHERE id=?',passwordHash(b.password),userId);if(!b.active||b.password||b.roleId!==before.role_id)s.run('DELETE FROM sessions WHERE user_id=?',userId);}
      audit(s,req.user.id,`users.${method==='POST'?'create':'update'}`,userId,before?{name:before.name,roleId:before.role_id,active:before.active}:null,{...b,password:undefined},terminal(req));return {id:userId};
    });
  }});
  app.get('/api/v1/settings',async req=>{ensure(req.user,'settings.manage');return ok(s.settings());});
  app.put('/api/v1/settings',async req=>{
    ensure(req.user,'settings.manage');const b=z.object({timezone:text.refine(v=>{try{new Intl.DateTimeFormat('en',{timeZone:v});return true;}catch{return false;}}),waitMinutes:z.number().int().min(1).max(100000),escalateMinutes:z.number().int().min(1).max(100000),deliveryRequired:z.boolean(),confirmSubmission:z.boolean(),retentionDays:z.number().int().positive().nullable()}).refine(b=>b.escalateMinutes>=b.waitMinutes).parse(req.body);
    return mutation(req,()=>{const before=s.settings();s.run("UPDATE settings SET value=? WHERE key='system'",JSON.stringify(b));audit(s,req.user.id,'settings.update','system',before,b,terminal(req));return b;});
  });
  app.post('/api/v1/labels/parse',async req=>{
    ensure(req.user,'receipts.create');const b=z.object({raw:z.string().min(1).max(4000),supplierId:z.string().optional(),barcodeType:z.string().optional()}).parse(req.body);
    const rules=s.all('SELECT * FROM label_rules WHERE active=1 ORDER BY supplier_id IS NULL').filter(r=>(!b.supplierId||!r.supplier_id||r.supplier_id===b.supplierId)&&(!b.barcodeType||r.barcode_type==='any'||r.barcode_type===b.barcodeType));
    for(const rule of rules) {try{const raw=rule.format==='json'?JSON.parse(b.raw):b.raw.split(rule.delimiter), fields: Record<string,any>={};for(const [key,index] of Object.entries(JSON.parse(rule.mapping))) if(['materialCode','supplierCode','batch','quantity','deliveryNo','po','unit','productionDate'].includes(key))fields[key]=raw[index as any];const material=s.get('SELECT * FROM materials WHERE code=? AND active=1',String(fields.materialCode??''));if(!material)continue;const supplier=fields.supplierCode?s.get('SELECT id FROM suppliers WHERE code=? AND active=1',String(fields.supplierCode)):null;return ok({...fields,materialId:material.id,supplierId:supplier?.id??rule.supplier_id??material.supplier_id,quantity:fields.quantity?Number(fields.quantity):null,ruleId:rule.id});}catch{/* Try the next enabled format. */}}
    const material=s.get('SELECT * FROM materials WHERE code=? AND active=1',b.raw.trim());if(material)return ok({materialCode:material.code,materialId:material.id,supplierId:material.supplier_id,unit:material.unit});fail(422,'error.scanUnknown');
  });
  app.post('/api/v1/receipts',async req=>{
    ensure(req.user,'receipts.create');const b=receiptSchema.parse(req.body);return mutation(req,()=>{
      if(s.settings().deliveryRequired&&!b.deliveryNo)fail(400,'error.deliveryRequired');
      const m=s.get('SELECT * FROM materials WHERE id=? AND active=1',b.materialId);const supplier=s.get('SELECT id FROM suppliers WHERE id=? AND active=1',b.supplierId);if(!m||!supplier)fail(400,'error.reference');
      const template=m.template_id?s.get('SELECT * FROM templates WHERE id=? AND active=1',m.template_id):s.get('SELECT * FROM templates WHERE category=? AND active=1 ORDER BY updated_at DESC LIMIT 1',m.category);
      if(!template)fail(400,'error.noTemplate');
      const duplicates=s.all('SELECT o.id,o.number FROM receipts r JOIN orders o ON o.receipt_id=r.id WHERE r.material_id=? AND r.supplier_id=? AND r.batch=? AND r.delivery_no=?',b.materialId,b.supplierId,b.batch,b.deliveryNo);
      if(duplicates.length&&!b.confirmDuplicate)fail(409,'error.duplicateReceipt',{orders:duplicates});
      const receiptId=id();s.run('INSERT INTO receipts VALUES (?,?,?,?,?,?,?,?,?,?,?)',receiptId,b.materialId,b.supplierId,b.batch,b.quantity,b.unit||m.unit,b.deliveryNo,b.po,b.note,req.user.id,now());
      const sampleSize=Math.max(1,Math.ceil(template.sampling==='all'?b.quantity:template.sampling==='fixed'?Math.min(b.quantity,template.sample_value):b.quantity*template.sample_value/100));
      const order=createOrder(s,receiptId,JSON.parse(template.items),sampleSize);attach(s,req.user,b.attachmentIds,receiptId,order.id);const eid=event(s,order.id,'received',req.user.id,{...b,confirmDuplicate:b.confirmDuplicate});notify(s,usersWith(s,'orders.claim'),eid,'new_order',order.id);audit(s,req.user.id,'receipts.create',order.id,null,b,terminal(req));return order;
    });
  });
  app.get('/api/v1/orders',async req=>{
    ensure(req.user,'orders.read');const p=pageSchema.extend({status:z.string().optional(),group:z.enum(['completed']).optional(),overdue:z.string().optional(),material:z.string().optional(),batch:z.string().optional(),supplier:z.string().optional(),deliveryNo:z.string().optional(),po:z.string().optional(),from:z.string().optional(),to:z.string().optional(),history:z.string().optional()}).parse(req.query);
    const where:string[]=[],args:any[]=[];
    if(p.status){where.push('o.status=?');args.push(p.status);} if(p.history==='true')where.push('o.decided_at IS NOT NULL');
    if(p.group==='completed')where.push("o.status IN ('passed','failed','concession','closed')");
    for(const [value,column] of [[p.material,'m.code'],[p.batch,'r.batch'],[p.supplier,'s.name'],[p.deliveryNo,'r.delivery_no'],[p.po,'r.po']] as const)if(value){where.push(`${column} LIKE ? ESCAPE '\\'`);args.push(`%${value.replace(/[\\%_]/g,'\\$&')}%`);}
    if(p.from){where.push('r.received_at>=?');args.push(p.from);}if(p.to){where.push('r.received_at<=?');args.push(p.to.length===10?p.to+'T23:59:59.999Z':p.to);}
    if(p.q){where.push('(m.code LIKE ? OR r.batch LIKE ? OR o.number LIKE ? OR m.description LIKE ?)');args.push(...Array(4).fill(`%${p.q}%`));}
    if(!['orders.assign','master.manage','reports.read'].some(x=>req.user.permissions.includes(x as Permission))){if(req.user.permissions.includes('orders.inspect')||req.user.permissions.includes('orders.claim')){where.push("(o.inspector_id=? OR (o.status='pending' AND o.inspector_id IS NULL))");args.push(req.user.id);}else{where.push('r.received_by=?');args.push(req.user.id);}}
    if(p.overdue==='true'){where.push("o.status='pending' AND o.created_at<=?");args.push(new Date(Date.now()-s.settings().waitMinutes*60000).toISOString());}
    const condition=where.length?' WHERE '+where.join(' AND '):'';
    const count=s.get(`SELECT COUNT(*) total FROM (${orderSelect+condition})`,...args).total;
    const rows=s.all(`${orderSelect+condition} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,...args,p.pageSize,(p.page-1)*p.pageSize);
    return ok({items:rows.map(r=>mapOrder(s,r)),total:count,page:p.page,pageSize:p.pageSize});
  });
  app.get('/api/v1/orders/:id',async req=>{
    const o=getOrder(s,req.user,(req.params as any).id);
    return ok({...mapOrder(s,o),results:s.all('SELECT * FROM results WHERE order_id=?',o.id).map(r=>({...camelRow(r),attachmentIds:JSON.parse(r.attachments)})),approval:camelRow(s.get('SELECT a.*,u.name applicant_name,i.name reviewer_name FROM approvals a JOIN users u ON u.id=a.applicant_id LEFT JOIN users i ON i.id=a.reviewer_id WHERE order_id=?',o.id)),events:s.all('SELECT e.*,u.name actor_name FROM events e LEFT JOIN users u ON u.id=e.actor_id WHERE order_id=? ORDER BY e.created_at,e.rowid',o.id).map(r=>({...camelRow(r),detail:JSON.parse(r.detail)})),attachments:s.all('SELECT id,mime,size,created_at FROM attachments WHERE order_id=?',o.id).map(camelRow),corrections:s.all('SELECT c.*,u.name actor_name FROM corrections c JOIN users u ON u.id=c.actor_id WHERE order_id=? ORDER BY c.created_at',o.id).map(camelRow)});
  });
  app.post('/api/v1/orders/:id/claim',async req=>{
    ensure(req.user,'orders.claim');return mutation(req,()=>{const o=getOrder(s,req.user,(req.params as any).id);if(o.status!=='pending')fail(409,'error.state');if(o.inspector_id&&o.inspector_id!==req.user.id)fail(409,'error.assigned');s.run("UPDATE orders SET status='inspecting',inspector_id=?,claimed_at=? WHERE id=?",req.user.id,now(),o.id);event(s,o.id,'claimed',req.user.id,{});audit(s,req.user.id,'orders.claim',o.id,{status:o.status},{status:'inspecting'},terminal(req));return {id:o.id};});
  });
  app.post('/api/v1/orders/:id/assign',async req=>{
    ensure(req.user,'orders.assign');const b=z.object({inspectorId:text}).parse(req.body);return mutation(req,()=>{const o=getOrder(s,req.user,(req.params as any).id);if(!['pending','inspecting'].includes(o.status))fail(409,'error.state');if(!usersWith(s,'orders.inspect').includes(b.inspectorId))fail(400,'error.reference');s.run("UPDATE orders SET inspector_id=?,assigned_by=?,status='inspecting',claimed_at=COALESCE(claimed_at,?) WHERE id=?",b.inspectorId,req.user.id,now(),o.id);const eid=event(s,o.id,'assigned',req.user.id,{from:o.inspector_id,to:b.inspectorId});notify(s,[b.inspectorId,...(o.inspector_id?[o.inspector_id]:[])],eid,'assigned',o.id);audit(s,req.user.id,'orders.assign',o.id,{inspectorId:o.inspector_id},b,terminal(req));return {id:o.id};});
  });
  app.post('/api/v1/orders/:id/judgment',async req=>{
    ensure(req.user,'orders.inspect');const b=judgeSchema.parse(req.body);return mutation(req,()=>{
      const o=getOrder(s,req.user,(req.params as any).id);if(o.status!=='inspecting'||o.inspector_id!==req.user.id)fail(409,'error.state');if(b.verdict!=='passed'&&!b.reason)fail(400,'error.reasonRequired');
      const items:InspectionItem[]=JSON.parse(o.template_snapshot);if(b.results.length!==items.length||new Set(b.results.map(r=>r.itemId)).size!==items.length)fail(400,'error.incomplete');
      for(const item of items){const r=b.results.find(r=>r.itemId===item.id);if(!r)fail(400,'error.incomplete');
        if(item.type==='quantitative'){if(!r.value.trim()||!Number.isFinite(Number(r.value)))fail(400,'error.measurement');const v=Number(r.value);const expected=(item.lower===null||v>=item.lower)&&(item.upper===null||v<=item.upper)?'passed':'failed';if(r.verdict!==expected)fail(400,'error.measurementVerdict');}
        if(item.photoRequired&&!r.attachmentIds.length)fail(400,'error.photoRequired');
      }
      if(b.verdict==='passed'&&b.results.some(r=>r.verdict==='failed')&&!b.confirmOverride)fail(409,'error.confirmOverride');
      const attachmentIds=b.results.flatMap(r=>r.attachmentIds);if(new Set(attachmentIds).size!==attachmentIds.length)fail(400,'error.attachment');attach(s,req.user,attachmentIds,null,o.id);
      for(const r of b.results)s.run('INSERT INTO results VALUES (?,?,?,?,?,?)',id(),o.id,r.itemId,r.value,r.verdict,JSON.stringify(r.attachmentIds));
      s.run('UPDATE orders SET status=?,verdict=?,reason=?,decided_at=? WHERE id=?',b.verdict,b.verdict,b.reason,now(),o.id);
      const eid=event(s,o.id,'judged',req.user.id,{verdict:b.verdict,reason:b.reason,override:b.confirmOverride});
      if(b.verdict==='awaiting_approval'){s.run('INSERT INTO approvals (id,order_id,reason,applicant_id,requested_at) VALUES (?,?,?,?,?)',id(),o.id,b.reason,req.user.id,now());notify(s,usersWith(s,'approvals.review'),eid,'approval_requested',o.id);}else notify(s,[o.received_by],eid,'judgment',o.id);
      audit(s,req.user.id,'orders.judgment',o.id,{status:o.status},b,terminal(req));return {id:o.id,status:b.verdict};
    });
  });
  app.post('/api/v1/orders/:id/approval',async req=>{
    ensure(req.user,'approvals.review');const b=z.object({decision:z.enum(['approved','rejected']),comment:optionalText}).parse(req.body);return mutation(req,()=>{const o=getOrder(s,req.user,(req.params as any).id);if(o.status!=='awaiting_approval')fail(409,'error.state');if(b.decision==='rejected'&&!b.comment)fail(400,'error.reasonRequired');const approval=s.get('SELECT * FROM approvals WHERE order_id=?',o.id);const status=b.decision==='approved'?'concession':'failed';s.run('UPDATE approvals SET decision=?,comment=?,reviewer_id=?,reviewed_at=? WHERE order_id=?',b.decision,b.comment,req.user.id,now(),o.id);s.run('UPDATE orders SET status=?,verdict=? WHERE id=?',status,status,o.id);const eid=event(s,o.id,'approved',req.user.id,b);notify(s,[o.received_by,approval.applicant_id],eid,'approval_result',o.id);audit(s,req.user.id,'orders.approval',o.id,{status:o.status},b,terminal(req));return {id:o.id,status};});
  });
  app.post('/api/v1/orders/:id/disposition',async req=>{
    ensure(req.user,'orders.dispose');const b=z.object({disposition:z.enum(['release','quarantine','return']),note:optionalText}).parse(req.body);return mutation(req,()=>{const o=getOrder(s,req.user,(req.params as any).id);if(o.received_by!==req.user.id&&!req.user.permissions.includes('orders.assign'))fail(403,'error.forbidden');if(!(['passed','concession'].includes(o.status)&&b.disposition==='release')&&!(o.status==='failed'&&['quarantine','return'].includes(b.disposition)))fail(409,'error.disposition');s.run("UPDATE orders SET status='closed',closed_at=?,disposition=? WHERE id=?",now(),b.disposition,o.id);event(s,o.id,'disposed',req.user.id,b);audit(s,req.user.id,'orders.disposition',o.id,{status:o.status},b,terminal(req));return {id:o.id,status:'closed'};});
  });
  app.post('/api/v1/orders/:id/corrections',async req=>{
    ensure(req.user,'orders.correct');const b=z.object({note:text.max(2000)}).parse(req.body);return mutation(req,()=>{const o=getOrder(s,req.user,(req.params as any).id);if(!o.decided_at)fail(409,'error.state');s.run('INSERT INTO corrections VALUES (?,?,?,?,?)',id(),o.id,req.user.id,b.note,now());event(s,o.id,'corrected',req.user.id,b);audit(s,req.user.id,'orders.correction',o.id,null,b,terminal(req));return {id:o.id};});
  });
  app.post('/api/v1/orders/:id/reinspection',async req=>{
    ensure(req.user,'orders.reinspect');return mutation(req,()=>{const o=getOrder(s,req.user,(req.params as any).id);if(o.status!=='closed')fail(409,'error.state');const order=createOrder(s,o.receipt_id,JSON.parse(o.template_snapshot),o.sample_size,o.id);event(s,order.id,'reinspection',req.user.id,{originalOrderId:o.id,originalNumber:o.number});const eid=event(s,o.id,'reinspection_created',req.user.id,{orderId:order.id,number:order.number});notify(s,usersWith(s,'orders.claim'),eid,'new_order',order.id);audit(s,req.user.id,'orders.reinspection',order.id,null,{originalOrderId:o.id},terminal(req));return order;});
  });
  app.get('/api/v1/dashboard',async req=>{
    ensure(req.user,'orders.read');const rows=s.all(orderSelect).filter(r=>visible(req.user,r)); const today= new Intl.DateTimeFormat('en-CA',{timeZone:s.settings().timezone}).format(new Date());
    const receivedToday=rows.filter(o=>new Intl.DateTimeFormat('en-CA',{timeZone:s.settings().timezone}).format(new Date(o.received_at))===today);
    return ok({receivedToday:receivedToday.length,receivedTodayOrders:receivedToday.sort((a,b)=>b.received_at.localeCompare(a.received_at)).slice(0,10).map(o=>mapOrder(s,o)),pending:rows.filter(o=>o.status==='pending').length,inspecting:rows.filter(o=>o.status==='inspecting').length,overdue:rows.filter(o=>mapOrder(s,o).overdue).length,completedToday:rows.filter(o=>o.decided_at&&new Intl.DateTimeFormat('en-CA',{timeZone:s.settings().timezone}).format(new Date(o.decided_at))===today).length,approval:rows.filter(o=>o.status==='awaiting_approval').length,reminders:rows.filter(o=>o.status==='pending').sort((a,b)=>a.created_at.localeCompare(b.created_at)).slice(0,5).map(o=>mapOrder(s,o)),recent:rows.filter(o=>o.decided_at).sort((a,b)=>b.decided_at.localeCompare(a.decided_at)).slice(0,5).map(o=>mapOrder(s,o))});
  });
  app.get('/api/v1/reports',async req=>{
    ensure(req.user,'reports.read');const b=z.object({from:z.string().optional(),to:z.string().optional()}).parse(req.query);const rows=s.all(orderSelect).filter(o=>(!b.from||o.received_at>=b.from)&&(!b.to||o.received_at<=b.to+'T23:59:59.999Z'));const decided=rows.filter(o=>o.decided_at&&o.status!=='awaiting_approval');
    const suppliers=[...new Set(rows.map(o=>o.supplier_id))].map(supplierId=>{const r=decided.filter(o=>o.supplier_id===supplierId);const name=rows.find(o=>o.supplier_id===supplierId)!.supplier_name;return {id:supplierId,name,total:r.length,passed:r.filter(o=>o.verdict==='passed').length,failed:r.filter(o=>o.verdict==='failed').length,concession:r.filter(o=>o.verdict==='concession').length,passRate:r.length?Math.round(r.filter(o=>o.verdict==='passed').length/r.length*1000)/10:0};});
    const times=decided.map(o=>({number:o.number,minutes:Math.round((Date.parse(o.decided_at)-Date.parse(o.created_at))/60000),waitMinutes:o.claimed_at?Math.round((Date.parse(o.claimed_at)-Date.parse(o.created_at))/60000):0}));
    const failures:Record<string,number>={};for(const o of decided)for(const r of s.all("SELECT * FROM results WHERE order_id=? AND verdict='failed'",o.id)){const item:InspectionItem|undefined=JSON.parse(o.template_snapshot).find((i:InspectionItem)=>i.id===r.item_id);if(item)failures[item.name]=(failures[item.name]??0)+1;}
    return ok({total:rows.length,decided:decided.length,suppliers,times,failures:Object.entries(failures).map(([name,count])=>({name,count})),averageMinutes:times.length?Math.round(times.reduce((sum,t)=>sum+t.minutes,0)/times.length):0});
  });
  app.get('/api/v1/notifications',async req=>{const p=pageSchema.parse(req.query);return ok({items:s.all('SELECT n.*,o.number FROM notifications n JOIN orders o ON o.id=n.order_id WHERE n.user_id=? ORDER BY n.created_at DESC LIMIT ? OFFSET ?',req.user.id,p.pageSize,(p.page-1)*p.pageSize).map(camelRow),total:s.get('SELECT COUNT(*) n FROM notifications WHERE user_id=?',req.user.id).n,unread:s.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL',req.user.id).n,...p});});
  app.post('/api/v1/notifications/read',async req=>{const b=z.object({ids:z.array(text).max(100).optional()}).parse(req.body??{});return mutation(req,()=>{if(b.ids)for(const nid of b.ids)s.run('UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND user_id=?',now(),nid,req.user.id);else s.run('UPDATE notifications SET read_at=COALESCE(read_at,?) WHERE user_id=?',now(),req.user.id);return null;});});
  app.get('/api/v1/audit',async req=>{ensure(req.user,'audit.read');const p=pageSchema.parse(req.query);const q=`%${p.q}%`;return ok({items:s.all('SELECT a.*,u.name actor_name FROM audit a LEFT JOIN users u ON u.id=a.actor_id WHERE a.action LIKE ? OR a.object_id LIKE ? OR u.name LIKE ? ORDER BY a.id DESC LIMIT ? OFFSET ?',q,q,q,p.pageSize,(p.page-1)*p.pageSize).map(camelRow),total:s.get('SELECT COUNT(*) n FROM audit a LEFT JOIN users u ON u.id=a.actor_id WHERE a.action LIKE ? OR a.object_id LIKE ? OR u.name LIKE ?',q,q,q).n,...p});});
  app.post('/api/v1/attachments',async req=>{
    if(!req.user.permissions.some(p=>['receipts.create','orders.inspect'].includes(p)))fail(403,'error.forbidden');const file=await req.file();if(!file)fail(400,'error.attachment');const bytes=await file.toBuffer();let mime='';if(bytes.subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff])))mime='image/jpeg';else if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))mime='image/png';else if(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')mime='image/webp';if(!mime)fail(400,'error.fileType');const aid=id();const filename=aid+(mime==='image/jpeg'?'.jpg':mime==='image/png'?'.png':'.webp');writeFileSync(join(s.directory,'uploads',filename),bytes);try{s.run('INSERT INTO attachments VALUES (?,?,?,?,?,?,?,?)',aid,req.user.id,filename,mime,bytes.length,null,null,now());}catch(e){unlinkSync(join(s.directory,'uploads',filename));throw e;}return ok({id:aid,mime,size:bytes.length});
  });
  app.get('/api/v1/attachments/:id',async(req,reply)=>{const a=s.get('SELECT * FROM attachments WHERE id=?',(req.params as any).id);if(!a)fail(404,'error.notFound');if(a.order_id)getOrder(s,req.user,a.order_id);else if(a.owner_id!==req.user.id)fail(403,'error.forbidden');return reply.type(a.mime).header('Content-Disposition','inline').send(createReadStream(join(s.directory,'uploads',a.filename)));});
  for(const entity of ['materials','suppliers'] as const){
    app.get(`/api/v1/${entity}/import-template`,async(req,reply)=>{ensure(req.user,'master.manage');const book=new ExcelJS.Workbook(),sheet=book.addWorksheet(entity);const cols=entity==='materials'?['code','description','category','specification','unit','supplierCode','templateName']:['code','name','contact','phone'];sheet.addRow(cols);sheet.columns.forEach(c=>c.width=24);const bytes=await book.xlsx.writeBuffer();return reply.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').header('Content-Disposition',`attachment; filename=${entity}-template.xlsx`).send(Buffer.from(bytes));});
    app.post(`/api/v1/${entity}/import`,async req=>{ensure(req.user,'master.manage');const file=await req.file();if(!file||!file.filename.endsWith('.xlsx'))fail(400,'error.excel');const bytes=await file.toBuffer();const book=new ExcelJS.Workbook();try{await book.xlsx.load(bytes as any);}catch{fail(400,'error.excel');}const sheet=book.worksheets[0];if(!sheet||sheet.rowCount>5001)fail(400,'error.importLimit');const header=sheet.getRow(1).values as any[];const rows:any[]=[];for(let i=2;i<=sheet.rowCount;i++){const row=sheet.getRow(i);if(!row.hasValues)continue;const obj:Record<string,any>={};for(let j=1;j<header.length;j++){const cell=row.getCell(j);if(cell.type===ExcelJS.ValueType.Formula)fail(400,'error.excelFormula',{row:i});obj[String(header[j])]=String(cell.text??'').trim();}if(entity==='materials'){const supplier=obj.supplierCode?s.get('SELECT id FROM suppliers WHERE code=?',obj.supplierCode):null;const template=obj.templateName?s.get('SELECT id FROM templates WHERE name=?',obj.templateName):null;if((obj.supplierCode&&!supplier)||(obj.templateName&&!template))fail(400,'error.reference',{row:i});rows.push(schemas.materials.parse({...obj,unit:obj.unit||'pcs',supplierId:supplier?.id??null,templateId:template?.id??null,active:true}));}else rows.push(schemas.suppliers.parse({...obj,active:true}));}
      return ok(mutate(s,req.user,req.headers['idempotency-key'],`${entity}/import`,bytes.toString('base64'),()=>{for(const row of rows){const values:Record<string,any>={};for(const[k,v]of Object.entries(row))values[snake(k)]=typeof v==='boolean'?Number(v):v;values.updated_at=now();const cols=Object.keys(values);s.run(`INSERT INTO ${entity} (id,${cols.join(',')}) VALUES (?,${cols.map(()=>'?').join(',')})`,id(),...Object.values(values));}audit(s,req.user.id,`${entity}.import`,entity,null,{count:rows.length},terminal(req));return {imported:rows.length};}));
    });
  }
  app.get('/api/v1/exports/records',async(req,reply)=>{ensure(req.user,'reports.read');const rows=s.all(`${orderSelect} WHERE o.decided_at IS NOT NULL ORDER BY o.decided_at DESC LIMIT 10000`);const cell=(v:any)=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,"'$&").replaceAll('"','""')+'"';const csv='\uFEFF'+[['number','materialCode','supplier','batch','quantity','verdict','inspector','decidedAt'],...rows.map(o=>[o.number,o.material_code,o.supplier_name,o.batch,o.quantity,o.verdict,o.inspector_name,o.decided_at])].map(r=>r.map(cell).join(',')).join('\r\n');return reply.type('text/csv; charset=utf-8').header('Content-Disposition','attachment; filename=iqc-records.csv').send(csv);});
  const sockets=new Set<any>();
  app.get('/api/v1/events',{websocket:true},(socket,req)=>{
    let token=(req.headers.authorization??'').replace(/^Bearer /,'');let lastPayload='';let alive=true;
    const deadline=setTimeout(()=>{if(!token)socket.close(4401,'authentication required');},5000);
    const send=()=>{try{const user=authenticate(s,token);const messages=s.all('SELECT id,type,order_id,created_at FROM notifications WHERE user_id=? AND read_at IS NULL ORDER BY created_at LIMIT 100',user.id).map(camelRow);const unread=s.get('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read_at IS NULL',user.id).n;const payload=JSON.stringify({type:'notifications',messages,unread});if(payload!==lastPayload){socket.send(payload);lastPayload=payload;}}catch{socket.close(4401,'session expired');}};
    socket.on('message',raw=>{try{const b=JSON.parse(String(raw));if(b.type==='auth'&&typeof b.token==='string'){token=b.token;clearTimeout(deadline);send();}else if(b.type==='sync')send();}catch{socket.close(4400,'invalid message');}});
    socket.on('pong',()=>{alive=true;});
    const timer=setInterval(()=>{if(!token)return;if(!alive){socket.terminate();return;}alive=false;socket.ping();send();},5000);sockets.add(socket);
    socket.on('close',()=>{clearTimeout(deadline);clearInterval(timer);sockets.delete(socket);});if(token){clearTimeout(deadline);send();}
  });
  let reminders:NodeJS.Timeout|undefined;if(options.background!==false)reminders=setInterval(()=>{try{sweepReminders(s);}catch(e){app.log.error(e);}},30000);
  app.get('/downloads/:name',async(req,reply)=>{
    const name=(req.params as any).name as string;
    if(!/^(?:iqc-[a-z0-9.-]+\.apk|iqc-root-ca\.crt|release\.json)$/i.test(name))fail(404,'error.notFound');
    const file=join(s.directory,'distribution',name);
    if(!existsSync(file)||!lstatSync(file).isFile()||lstatSync(file).isSymbolicLink())fail(404,'error.notFound');
    reply.header('Cache-Control','no-store');
    if(name.endsWith('.apk'))reply.type('application/vnd.android.package-archive').header('Content-Disposition',`attachment; filename="${name}"`);
    else reply.type(name.endsWith('.json')?'application/json':'application/x-x509-ca-cert');
    return reply.send(createReadStream(file));
  });
  if(existsSync(resolve('dist/web/index.html'))){await app.register(fastifyStatic,{root:resolve('dist/web'),prefix:'/'});app.setNotFoundHandler((req,reply)=>req.url.startsWith('/api/')||req.url.startsWith('/downloads/')?reply.code(404).send({code:'error.notFound',message:'error.notFound',data:null}):reply.sendFile('index.html'));}
  app.addHook('onClose',async()=>{if(reminders)clearInterval(reminders);for(const socket of sockets)socket.terminate();s.close();});
  return app;
}
