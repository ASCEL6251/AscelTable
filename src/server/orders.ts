import { randomUUID as uuid } from 'node:crypto';
import type { z } from 'zod';
import type { APIContext } from 'astro';
import { stages, type Item,type Line,type Status,type Settings } from '../lib/model';
import { one,query,touch,type Query } from './db';
import { Fault,requireValue,cookies,token,sign,validSignature } from './security';
import type { orderInput } from './validation';
export async function tableByQr(q:Query,qr:string){
  if(!/^[\w-]{43}$/.test(qr))throw new Fault(404,'This table QR code is unavailable.');
  const table=requireValue(await one(q,`SELECT t.id,t.workspace_id,t.label,w.name,w.settings FROM tables t JOIN workspaces w ON w.id=t.workspace_id WHERE t.qr=$1 AND NOT t.archived AND (w.settings->>'active')::boolean`,[qr]),'This table QR code is unavailable.');
  return {id:table.id as string,workspace:table.workspace_id as string,label:table.label as string,name:table.name as string,settings:table.settings as Settings};
}
export async function openVisit(q:Query,id:string,table:string){
  const rows=await q('INSERT INTO visits(id,workspace_id,table_id) VALUES($1,$2,$3) ON CONFLICT(table_id) WHERE closed IS NULL DO NOTHING RETURNING id',[uuid(),id,table]);
  return (rows[0]||await one(q,'SELECT id FROM visits WHERE table_id=$1 AND closed IS NULL',[table])).id as string;
}
export function guestKey(ctx:APIContext,qr:string){
  const value=ctx.cookies.get('table_guest')?.value;
  if(!value)return null;
  const [key,signature]=value.split('.');
  if(!key||!signature||!validSignature(key,signature))return null;
  return sign(qr+':'+key);
}
export function issueGuest(ctx:APIContext){
  const value=ctx.cookies.get('table_guest')?.value;
  const [key,signature]=value?.split('.')||[];
  if(key&&signature&&validSignature(key,signature))return;
  const next=token();
  cookies(ctx,'table_guest',next+'.'+sign(next),43200);
}
export async function guestVisit(ctx:APIContext,qr:string,table:string,q:Query=query){
  const guest=requireValue(guestKey(ctx,qr),'Reload the menu to start a guest session.',401);
  const visitCookie=ctx.cookies.get('table_visit_'+table.replaceAll('-',''))?.value;
  if(!visitCookie)return {guest,visit:null};
  const [visit,sig]=visitCookie.split('.');
  if(!visit||!sig||!validSignature(guest+':'+visit,sig))return {guest,visit:null};
  const row=await one(q,'SELECT id FROM visits WHERE id=$1 AND table_id=$2 AND closed IS NULL',[visit,table]);
  if(!row)throw new Fault(409,'This table visit has ended. Scan the code again to start a new visit.');
  return {guest,visit:visit as string};
}
export function bindVisit(ctx:APIContext,table:string,guest:string,visit:string){
  cookies(ctx,'table_visit_'+table.replaceAll('-',''),visit+'.'+sign(guest+':'+visit),43200);
}
export async function submit(q:Query,workspace:string,visit:string,guest:string,input:z.infer<typeof orderInput>,confirm:boolean){
  await one(q,'SELECT id FROM visits WHERE id=$1 AND closed IS NULL FOR UPDATE',[visit]).then(row=>requireValue(row,'This table visit has ended.',409));
  const duplicate=await one(q,'SELECT id,number::text FROM orders WHERE visit_id=$1 AND guest=$2 AND request_id=$3',[visit,guest,input.requestId]);
  if(duplicate)return duplicate;
  if(guest!=='staff'){
    const row=await one(q,"SELECT count(*)::int count FROM orders WHERE visit_id=$1 AND placed>now()-interval '5 minutes'",[visit]);
    if(row.count>=12)throw new Fault(429,'Please give the restaurant a moment before placing another order.');
  }
  const products=await q('SELECT * FROM items WHERE workspace_id=$1 AND id=ANY($2::uuid[]) AND available',[workspace,input.lines.map(l=>l.id)]) as Item[];
  const lines:Line[]=input.lines.map(line=>{
    const item=requireValue(products.find(p=>p.id===line.id),'An item is no longer available.',409);
    const chosen=item.options.filter(o=>line.options.includes(o.id));
    if(chosen.length!==line.options.length||chosen.filter(o=>o.group==='variant').length>1)throw new Fault(400,'Review the selected item options.');
    return {name:item.name,qty:line.qty,price:item.price+chosen.reduce((sum,o)=>sum+o.price,0),options:chosen.map(o=>o.name)};
  });
  const total=lines.reduce((sum,o)=>sum+o.price*o.qty,0);
  if(total>2000000000)throw new Fault(400,'This order exceeds the supported total.');
  if(input.expectedTotal!==undefined&&input.expectedTotal!==total)throw new Fault(409,'Menu prices changed. Review your order before retrying.');
  const order=await one(q,'INSERT INTO orders(id,workspace_id,visit_id,guest,request_id,status,lines,note,total) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,number::text',[uuid(),workspace,visit,guest,input.requestId,confirm?'New':'Accepted',JSON.stringify(lines),input.note,total]);
  await touch(q,workspace);
  return order;
}
export function canAdvance(role:string,current:Status){
  if(current==='Served')return false;
  if(role==='kitchen')return current!=='Ready';
  if(role==='waiter')return current==='New'||current==='Ready';
  return true;
}
export async function advance(q:Query,workspace:string,orderId:string,status:Status,role:string,assigned:string[]){
  const row=requireValue(await one(q,`SELECT o.status,v.table_id FROM orders o JOIN visits v ON v.id=o.visit_id WHERE o.id=$1 AND o.workspace_id=$2 AND v.closed IS NULL FOR UPDATE OF o`,[orderId,workspace]));
  if(role==='waiter'&&!assigned.includes(row.table_id))throw new Fault(403,'This table is not assigned to you.');
  if(row.status===status)return;
  if(stages[stages.indexOf(row.status)+1]!==status||!canAdvance(role,row.status))throw new Fault(409,'This order can no longer make that transition.');
  await q("UPDATE orders SET status=$1,changed=now(),preparing_at=CASE WHEN $1='Preparing' THEN now() ELSE preparing_at END,ready_at=CASE WHEN $1='Ready' THEN now() ELSE ready_at END WHERE id=$2",[status,orderId]);
  await touch(q,workspace);
}
