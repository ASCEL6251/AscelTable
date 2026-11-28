import type { APIContext, APIRoute } from 'astro';
import { randomUUID as uuid } from 'node:crypto';
import { z } from 'zod';
import { database, one,query,touch,type Query } from '../../server/db';
import { address, Fault, hash, member, passwordHash, checkPassword, rate, requireValue, session, token, user } from '../../server/security';
import { createWorkspace, layoutTables, menu, snapshot, syncTable, guestOrders } from '../../server/workspaces';
import { advance, bindVisit, guestKey, guestVisit, openVisit, submit, tableByQr } from '../../server/orders';
import * as rules from '../../server/validation';

const headers={'Cache-Control':'no-store'};
const json=(value:unknown,status=200)=>Response.json(value,{status,headers});
function origin(ctx:APIContext){
  const source=ctx.request.headers.get('origin');
  const expected=process.env.PUBLIC_ORIGIN ? new URL(process.env.PUBLIC_ORIGIN).origin : ctx.url.origin;
  if((source&&source!==expected)||ctx.request.headers.get('sec-fetch-site')==='cross-site')throw new Fault(403,'This request must come from the application.');
}
async function body(ctx:APIContext){
  if(!ctx.request.headers.get('content-type')?.startsWith('application/json'))throw new Fault(415,'Expected a JSON request.');
  const reader=ctx.request.body?.getReader();
  if(!reader)throw new Fault(400,'A request body is required.');
  const chunks=[];
  let size=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>900000){await reader.cancel();throw new Fault(413,'The request is too large.')}
    chunks.push(value);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw new Fault(400,'Invalid JSON request.')}
}
function respond(fn:(ctx:APIContext)=>Promise<Response>):APIRoute{
  return async(ctx)=>{
    try{return await fn(ctx)}
    catch(error){
      if(error instanceof Fault)return json({error:error.message},error.status);
      if(error instanceof z.ZodError)return json({error:error.issues[0]?.message||'Review the information entered.'},400);
      if((error as {code?:string}).code==='23505')return json({error:'That record already exists.'},409);
      console.error('Ascelstack request failed',error instanceof Error?error.message:error);
      return json({error:'The service could not complete this request. Try again.'},500);
    }
  };
}
async function auth(ctx:APIContext,action:string,data:unknown){
  if(action==='logout'){
    const cookie=ctx.cookies.get('table_auth');
    if(cookie)await query('DELETE FROM auth_sessions WHERE token=$1',[hash(cookie.value)]);
    ctx.cookies.delete('table_auth',{path:'/'});
    return {href:'/'};
  }
  await rate(query,'auth:'+address(ctx),action==='demo'?20:35,900);
  const db=await database();
  if(action==='demo'){
    if(import.meta.env.PROD && process.env.ENABLE_DEMO!=='1')throw new Fault(404,'The demo is not enabled.');
    return db.transaction(async q=>{
      const id=uuid();
      await q('INSERT INTO users VALUES($1,$2,$3,$4)',[id,id+'@demo.invalid','Demo owner',passwordHash(token())]);
      const ws=await createWorkspace(q,id,'Juniper House',true);
      await session(ctx,id,q);
      return {href:'/app/'+ws};
    });
  }
  if(action==='workspace'){
    const current=requireValue(await user(ctx),'Sign in to create a workspace.',401);
    const {name}=z.object({name:z.string().trim().min(1).max(100)}).parse(data);
    const ws=await db.transaction(q=>createWorkspace(q,current.id,name));
    return {href:'/app/'+ws+'/setup'};
  }
  if(action!=='signup'&&action!=='login')throw new Fault(404,'Unknown authentication action.');
  const input=(action==='signup'?rules.signup:rules.credentials.extend({invite:z.string().max(100).optional()})).parse(data);
  await rate(query,'email:'+hash(input.email),12,900);
  return db.transaction(async q=>{
    const invite=input.invite?requireValue(await one(q,'SELECT * FROM invitations WHERE token=$1 AND email=$2 AND expires>now() FOR UPDATE',[hash(input.invite),input.email]),'This invitation is expired or belongs to another email.',403):undefined;
    let id:string;
    let href='/app';
    if(action==='login'){
      const current=await one(q,'SELECT id,password FROM users WHERE email=$1',[input.email]);
      if(!current||!checkPassword(input.password,current.password))throw new Fault(401,'Email or password is incorrect.');
      id=current.id;
    }else{
      const details=rules.signup.parse(data);
      id=uuid();
      await q('INSERT INTO users VALUES($1,$2,$3,$4)',[id,details.email,details.name,passwordHash(details.password)]);
      if(!invite){
        const ws=await createWorkspace(q,id,requireValue(details.restaurant,'Enter your restaurant name.',400));
        href='/app/'+ws+'/setup';
      }
    }
    if(invite){
      await q('INSERT INTO members(workspace_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(workspace_id,user_id) DO NOTHING',[invite.workspace_id,id,invite.role]);
      await q('DELETE FROM invitations WHERE token=$1',[invite.token]);
      await touch(q,invite.workspace_id);
      href='/app/'+invite.workspace_id;
    }
    await session(ctx,id,q);
    return {href};
  });
}
function events(ctx:APIContext,read:()=>Promise<string>){
  let active=true;
  let timer:ReturnType<typeof setTimeout>;
  let clear=()=>{};
  const stream=new ReadableStream<Uint8Array>({
    start(controller){
      const encoder=new TextEncoder();
      let last='';
      let cycles=0;
      clear=()=>{
        if(!active)return;
        active=false;
        clearTimeout(timer);
        try{controller.close()}catch{}
      };
      async function poll(){
        if(!active)return;
        try{
          const current=await read();
          if(!active)return;
          if(current!==last){last=current;controller.enqueue(encoder.encode('data: change\n\n'))}
          else if(++cycles%8===0)controller.enqueue(encoder.encode(': heartbeat\n\n'));
          timer=setTimeout(poll,1500);
        }catch{clear()}
      }
      ctx.request.signal.addEventListener('abort',clear,{once:true});
      void poll();
    },
    cancel(){clear()},
  });
  return new Response(stream,{headers:{...headers,'Content-Type':'text/event-stream','X-Accel-Buffering':'no','Cache-Control':'no-cache, no-transform'}});
}
async function revision(id:string){return String((await one(query,'SELECT revision FROM workspaces WHERE id=$1',[id])).revision)}
export const GET=respond(async ctx=>{
  const [area,key,action]=ctx.params.path?.split('/')||[];
  if(area==='workspaces'){
    if(!key||!rules.id.safeParse(key).success)throw new Fault(404,'Workspace unavailable.');
    const m=await member(ctx,key);
    if(action==='events')return events(ctx,async()=>{await member(ctx,key);return revision(key)});
    if(action==='state')return json(await snapshot(key,m));
  }
  if(area==='guest'){
    const table=await tableByQr(query,key||'');
    if(action==='events'){
      requireValue(guestKey(ctx,key),'Open the menu first.',401);
      return events(ctx,async()=>{await tableByQr(query,key);return revision(table.workspace)});
    }
    if(action==='menu'){
      const {guest,visit}=await guestVisit(ctx,key,table.id);
      const products=await menu(query,table.workspace);
      return json({name:table.name,color:table.settings.color,logo:table.settings.logo,currency:table.settings.currency,table:table.label,waiter:table.settings.waiter,...products,orders:visit?await guestOrders(query,table.workspace,visit,guest):[]});
    }
  }
  throw new Fault(404,'This resource is unavailable.');
});
export const POST=respond(async ctx=>{
  origin(ctx);
  const [area,key,action]=ctx.params.path?.split('/')||[];
  const data=await body(ctx);
  if(area==='auth')return json(await auth(ctx,key,data));
  const db=await database();
  if(area==='guest'&&(action==='order'||action==='waiter')){
    const table=await tableByQr(query,key||'');
    await rate(query,'guest:'+address(ctx)+':'+table.id,30,300);
    return json(await db.transaction(async q=>{
      await one(q,'SELECT id FROM workspaces WHERE id=$1 FOR UPDATE',[table.workspace]);
      const current=await tableByQr(q,key);
      const {guest,visit:existing}=await guestVisit(ctx,key,current.id,q);
      const open=existing?null:await one(q,'SELECT id FROM visits WHERE table_id=$1 AND closed IS NULL',[current.id]);
      if(!existing&&!open&&current.settings.qrOpenOnly)throw new Fault(409,'Ask a member of staff to open this table for ordering.');
      const visit=existing||open?.id||await openVisit(q,current.workspace,current.id);
      if(action==='waiter'){
        if(!current.settings.waiter)throw new Fault(403,'Waiter requests are unavailable.');
        const pending=await one(q,'SELECT id FROM service_requests WHERE visit_id=$1 AND NOT resolved',[visit]);
        if(!pending){await q('INSERT INTO service_requests(id,workspace_id,visit_id) VALUES($1,$2,$3)',[uuid(),current.workspace,visit]);await touch(q,current.workspace)}
        bindVisit(ctx,current.id,guest,visit);
        return {ok:true};
      }
      const order=await submit(q,current.workspace,visit,guest,rules.orderInput.parse(data),current.settings.confirm);
      bindVisit(ctx,current.id,guest,visit);
      return order;
    }));
  }
  if(area!=='workspaces'||!key||!rules.id.safeParse(key).success)throw new Fault(404,'This resource is unavailable.');
  const m=await member(ctx,key);
  return json(await db.transaction(async q=>{
    const workspace=await one(q,'SELECT id,settings FROM workspaces WHERE id=$1 FOR UPDATE',[key]);
    const access=requireValue(await one(q,'SELECT role,assigned FROM members WHERE workspace_id=$1 AND user_id=$2 AND active',[key,m.id]),'Workspace unavailable.');
    const role=access.role as string;
    const assigned=access.assigned as string[];
    const settings=workspace.settings;
    if(role!=='owner'&&!settings[role])throw new Fault(403,'This dashboard is disabled.');
    const scopedTable=async(id:string)=>{
      if(role==='kitchen'||(role==='waiter'&&!assigned.includes(id)))throw new Fault(403,'This table is not assigned to you.');
      return requireValue(await one(q,'SELECT id FROM tables WHERE id=$1 AND workspace_id=$2 AND NOT archived',[id,key]));
    };
    if(action==='status'){
      const input=rules.orderStatus.parse(data);
      await advance(q,key,input.id,input.status,role,assigned);
    }else if(action==='manual'){
      const input=rules.orderInput.extend({table:rules.id}).parse(data);
      await scopedTable(input.table);
      return submit(q,key,await openVisit(q,key,input.table),'staff',input,false);
    }else if(action==='visit'){
      const input=z.object({table:rules.id,change:z.enum(['open','bill','close','resolve']),request:rules.id.optional()}).parse(data);
      await scopedTable(input.table);
      if(role==='waiter'&&((input.change==='bill'&&!settings.waiterBill)||(input.change==='close'&&!settings.waiterClose)))throw new Fault(403,'Your role cannot perform this action.');
      if(input.change==='open')await openVisit(q,key,input.table);
      else if(input.change==='resolve')await q('UPDATE service_requests SET resolved=true FROM visits WHERE service_requests.visit_id=visits.id AND service_requests.id=$1 AND service_requests.workspace_id=$2 AND visits.table_id=$3',[input.request,key,input.table]);
      else{
        const visit=requireValue(await one(q,'SELECT id FROM visits WHERE table_id=$1 AND closed IS NULL FOR UPDATE',[input.table]),'This table has no open visit.',409);
        if(input.change==='bill')await q('UPDATE visits SET bill=true WHERE id=$1',[visit.id]);
        else{
          if(await one(q,"SELECT id FROM orders WHERE visit_id=$1 AND status<>'Served' LIMIT 1",[visit.id]))throw new Fault(409,'Serve all orders before closing this visit.');
          await q('UPDATE visits SET closed=now() WHERE id=$1',[visit.id]);
        }
      }
      await touch(q,key);
    }else{
      if(role!=='owner')throw new Fault(403,'Only an owner can perform this action.');
      const result=await ownerAction(q,key,action,data);
      await touch(q,key);
      return result;
    }
    return {ok:true};
  }));
});

async function ownerAction(q:Query,key:string,action:string,data:unknown){
  switch(action){
    case 'profile': {
      const {name,...settings}=rules.profile.parse(data);
      const current=await one(q,"SELECT settings->>'currency' AS currency FROM workspaces WHERE id=$1",[key]);
      if(current.currency!==settings.currency&&await one(q,'SELECT id FROM orders WHERE workspace_id=$1 LIMIT 1',[key]))throw new Fault(409,'This workspace has order history. Its order currency is locked.');
      await q('UPDATE workspaces SET name=$1,settings=$2 WHERE id=$3',[name,settings,key]);
      break;
    }
    case 'layout':{
      const {version,layout}=z.object({version:z.number().int().nonnegative(),layout:rules.layout}).parse(data);
      const row=await one(q,'UPDATE workspaces SET layout=$1,layout_version=layout_version+1 WHERE id=$2 AND layout_version=$3 RETURNING layout_version',[layout,key,version]);
      if(!row)throw new Fault(409,'This floor plan changed in another window. Load the saved version before editing again.');
      const tables=layoutTables(layout);
      if(new Set(tables.map(t=>t.label.toLowerCase())).size!==tables.length||tables.some(t=>t.seats<1))throw new Fault(400,'Use unique table numbers and add at least one seat per table.');
      const ids=tables.map(t=>t.id);
      if(await one(q,'SELECT v.id FROM visits v WHERE v.workspace_id=$1 AND v.closed IS NULL AND NOT(v.table_id=ANY($2::uuid[])) LIMIT 1',[key,ids]))throw new Fault(409,'Close the table visit before removing that table.');
      await q('UPDATE tables SET archived=true WHERE workspace_id=$1 AND NOT(id=ANY($2::uuid[]))',[key,ids]);
      for(const t of tables)if(!(await syncTable(q,key,t)).length)throw new Fault(409,'A table identifier is in use.');
      return {version:row.layout_version};
    }
    case 'category':{
      const x=rules.category.parse(data);
      requireValue((await q('INSERT INTO categories VALUES($1,$2,$3,$4) ON CONFLICT(id) DO UPDATE SET name=excluded.name,position=excluded.position WHERE categories.workspace_id=excluded.workspace_id RETURNING id',[x.id,key,x.name,x.position]))[0]);
      break;
    }
    case 'item':{
      const x=rules.item.parse(data);
      requireValue(await one(q,'SELECT id FROM categories WHERE id=$1 AND workspace_id=$2',[x.category_id,key]),'Select a valid category.',400);
      requireValue((await q(`INSERT INTO items VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(id) DO UPDATE SET category_id=excluded.category_id,name=excluded.name,description=excluded.description,image=excluded.image,price=excluded.price,dietary=excluded.dietary,available=excluded.available,options=excluded.options,position=excluded.position WHERE items.workspace_id=excluded.workspace_id RETURNING id`,[x.id,key,x.category_id,x.name,x.description,x.image,x.price,x.dietary,x.available,JSON.stringify(x.options),x.position]))[0]);
      break;
    }
    case 'menu-order': {
      const {kind,ids}=z.object({kind:z.enum(['category','item']),ids:z.array(rules.id).min(1).max(500)}).parse(data);
      const source=kind==='category'?'categories':'items';
      const rows=await q(`SELECT id${kind==='item'?',category_id':''} FROM ${source} WHERE workspace_id=$1 AND id=ANY($2::uuid[])`,[key,ids]);
      if(rows.length!==ids.length||new Set(rows.map(r=>r.category_id)).size>1)throw new Fault(409,'The menu changed. Reload and try again.');
      await q(`UPDATE ${source} SET position=ordering.n-1 FROM unnest($2::uuid[]) WITH ORDINALITY AS ordering(id,n) WHERE ${source}.id=ordering.id AND workspace_id=$1`,[key,ids]);
      break;
    }
    case 'delete-item':
    case 'delete-category': {
      const {id}=z.object({id:rules.id}).parse(data);
      if(action==='delete-item')await q('DELETE FROM items WHERE workspace_id=$1 AND id=$2',[key,id]);
      else await q('DELETE FROM categories WHERE workspace_id=$1 AND id=$2',[key,id]);
      break;
    }
    case 'rotate-qr':{
      const {id}=z.object({id:rules.id}).parse(data);
      requireValue((await q('UPDATE tables SET qr=$1 WHERE workspace_id=$2 AND id=$3 AND NOT archived RETURNING id',[token(),key,id]))[0]);
      break;
    }
    case 'invite':{
      const {email,role}=z.object({email:z.email().transform(v=>v.toLowerCase()),role:z.enum(['waiter','kitchen'])}).parse(data);
      const invite=token();
      await q('DELETE FROM invitations WHERE workspace_id=$1 AND email=$2',[key,email]);
      await q("INSERT INTO invitations VALUES($1,$2,$3,$4,now()+interval '3 days')",[hash(invite),key,email,role]);
      return {href:'/join?invite='+encodeURIComponent(invite)};
    }
    case 'staff':{
      const x=z.object({id:rules.id,role:z.enum(['waiter','kitchen']),active:z.boolean(),assigned:z.array(rules.id).max(350),remove:z.boolean().optional()}).parse(data);
      requireValue(await one(q,"SELECT user_id FROM members WHERE workspace_id=$1 AND user_id=$2 AND role<>'owner'",[key,x.id]));
      const tables=await q('SELECT id FROM tables WHERE workspace_id=$1 AND NOT archived',[key]);
      if(x.assigned.some(id=>!tables.some(table=>table.id===id)))throw new Fault(400,'Select tables in this workspace.');
      if(x.remove)await q("DELETE FROM members WHERE workspace_id=$1 AND user_id=$2 AND role<>'owner'",[key,x.id]);
      else await q("UPDATE members SET role=$1,active=$2,assigned=$3 WHERE workspace_id=$4 AND user_id=$5 AND role<>'owner'",[x.role,x.active,x.assigned,key,x.id]);
      break;
    }
    default:throw new Fault(404,'Unknown workspace action.');
  }
  return {ok:true};
}
