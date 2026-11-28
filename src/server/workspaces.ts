import { randomUUID as uuid } from 'node:crypto';
import { cleanLayout, settingsDefaults,isTable, type Fixture,type Layout } from '../lib/model';
import { one,query,type Query } from './db';
import { token, type member } from './security';
type Member=Awaited<ReturnType<typeof member>>;
export async function createWorkspace(q:Query,user:string,name:string,demo=false){
  const id=uuid();
  const demoTables=[
    [1.8,2,4,'round'],[4.2,2,4,'square'],[6.8,2,4,'round'],[9.9,2,6,'rectangle'],
    [1.8,5.3,4,'square'],[4.2,5.3,4,'round'],[6.8,5.3,4,'square'],[9.9,5.3,6,'rectangle'],
  ] as const;
  const objects:Fixture[]=demo?demoTables.map(([x,y,seats,kind],i)=>({id:uuid(),kind,x,y,w:kind==='rectangle'?1.8:1.1,h:1.1,angle:0,label:'T'+String(i+1).padStart(2,'0'),seats,section:i<4?'Main dining':'Terrace',material:'#75513b'})):[];
  const layout:Layout=demo?{...cleanLayout,sections:['Main dining','Terrace'],objects:[...objects,{id:uuid(),kind:'counter',x:6,y:7.3,w:5,h:.65,angle:0,label:'Service counter',seats:0,section:'Main dining',material:'#52644e'}]}:cleanLayout;
  await q('INSERT INTO workspaces(id,name,settings,layout) VALUES($1,$2,$3,$4)',[id,name,{...settingsDefaults,active:demo,confirm:!demo},layout]);
  await q("INSERT INTO members(workspace_id,user_id,role) VALUES($1,$2,'owner')",[id,user]);
  if(demo){
    for(const t of objects) await q('INSERT INTO tables(id,workspace_id,label,seats,qr) VALUES($1,$2,$3,$4,$5)',[t.id,id,t.label,t.seats,token()]);
    const menu=[
      ['Small plates',[['Burrata & heirloom tomato','Basil oil, aged balsamic and grilled sourdough',1600],['Wild mushroom arancini','Truffle aioli and aged parmesan',1200]]],
      ['Main courses',[['Pappardelle al ragù','Slow-cooked beef, porcini and parmesan',2600],['Charred garden vegetables','Labneh, toasted almonds and smoked olive oil',2200]]],
      ['Desserts',[['House tiramisu','Espresso, mascarpone and dark cocoa',1000]]],
    ] as const;
    for(const [index,[category,items]] of menu.entries()){
      const categoryId=uuid();
      await q('INSERT INTO categories VALUES($1,$2,$3,$4)',[categoryId,id,category,index]);
      for(const [i,[dish,description,price]] of items.entries())await q('INSERT INTO items VALUES($1,$2,$3,$4,$5,$6,$7,$8,true,$9,$10)',[uuid(),id,categoryId,dish,description,'',price,dish.includes('ragù')?'Non-vegetarian':'Vegetarian',JSON.stringify(i===0&&index===0?[{id:uuid(),name:'Extra sourdough',price:300,group:'addon'}]:[]),i]);
    }
    for(const [idx,status] of [[0,'Preparing'],[3,'Ready'],[5,'Accepted']] as const){
      const visit=uuid();
      await q('INSERT INTO visits(id,workspace_id,table_id) VALUES($1,$2,$3)',[visit,id,objects[idx].id]);
      await q('INSERT INTO orders(id, workspace_id,visit_id,guest,request_id,status,lines,note,total,preparing_at,ready_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,CASE WHEN $6 IN (\'Preparing\',\'Ready\') THEN now() ELSE NULL END,CASE WHEN $6=\'Ready\' THEN now() ELSE NULL END)',[uuid(),id,visit,'staff',uuid(),status,JSON.stringify([{name:'Burrata & heirloom tomato',qty:2,price:1600,options:[]}]),'',3200]);
    }
  }
  return id;
}
export async function menu(q:Query,id:string){
  const categories=await q('SELECT id,name,position FROM categories WHERE workspace_id=$1 ORDER BY position,id',[id]);
  const items=await q('SELECT id,category_id,name,description,image,price,dietary,available,options,position FROM items WHERE workspace_id=$1 ORDER BY position,id',[id]);
  return {categories,items};
}
const ordersSelect='SELECT o.id,o.number::text,o.status,o.lines,o.note,o.total,o.placed,o.changed,o.preparing_at,o.ready_at,t.id table_id,t.label FROM orders o JOIN visits v ON v.id=o.visit_id JOIN tables t ON t.id=v.table_id WHERE o.workspace_id=$1';
export const kitchenOrders=(q:Query,id:string,role:string,assigned:string[])=>q(ordersSelect+" AND ($2<>'waiter' OR t.id=ANY($3::uuid[])) AND ($2='owner' OR v.closed IS NULL) ORDER BY o.number DESC",[id,role,assigned]);
export const guestOrders=(q:Query,id:string,visit:string,guest:string)=>q(ordersSelect+' AND o.visit_id=$2 AND o.guest=$3 ORDER BY o.number DESC',[id,visit,guest]);
export async function snapshot(id:string,m:Member){
  const ws=await one(query,'SELECT name,settings,layout,layout_version FROM workspaces WHERE id=$1',[id]);
  const tables=m.role==='kitchen'?[]:await query(`SELECT t.id,t.label,t.seats,CASE WHEN $2='owner' THEN t.qr ELSE NULL END qr,v.id visit_id,v.bill
    FROM tables t LEFT JOIN visits v ON v.table_id=t.id AND v.closed IS NULL WHERE t.workspace_id=$1 AND NOT t.archived AND ($2='owner' OR t.id=ANY($3::uuid[])) ORDER BY t.label`,[id,m.role,m.assigned]);
  const products=m.role==='kitchen'?{categories:[],items:[]}:await menu(query,id);
  const people=m.role==='owner'?await query('SELECT m.user_id,m.active,m.role,m.assigned,u.email,u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.workspace_id=$1 ORDER BY m.role,u.name',[id]):[];
  const requests=m.role==='kitchen'?[]:await query(`SELECT s.id,t.label,t.id table_id FROM service_requests s JOIN visits v ON v.id=s.visit_id JOIN tables t ON t.id=v.table_id
    WHERE s.workspace_id=$1 AND NOT s.resolved AND v.closed IS NULL AND ($2='owner' OR t.id=ANY($3::uuid[])) ORDER BY s.created`,[id,m.role,m.assigned]);
  return {name:ws.name,role:m.role,settings:m.role==='owner'?ws.settings:{currency:ws.settings.currency,timezone:ws.settings.timezone,sound:ws.settings.sound,waiter:ws.settings.waiter,kitchen:ws.settings.kitchen,waiterBill:ws.settings.waiterBill,waiterClose:ws.settings.waiterClose},layout:m.role==='owner'?ws.layout:cleanLayout,layout_version:ws.layout_version,tables,...products,staff:people,requests,orders:await kitchenOrders(query,id,m.role,m.assigned)};
}
export const syncTable = async(q:Query,id:string,t:Fixture) => q(`INSERT INTO tables(id,workspace_id,label,seats,qr) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id)
  DO UPDATE SET label=excluded.label,seats=excluded.seats,archived=false WHERE tables.workspace_id=excluded.workspace_id RETURNING id`,[t.id,id,t.label,t.seats,token()]);
export const layoutTables=(layout:Layout)=>layout.objects.filter(obj=>isTable(obj.kind));
