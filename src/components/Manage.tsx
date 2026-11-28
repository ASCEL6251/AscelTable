import { useState,type SubmitEvent } from 'react';
import { ArrowDown, ArrowUp, Copy, Eye, ImagePlus, Pencil, Plus, Trash2, Users, Utensils } from 'lucide-react';
import GuestMenu from './GuestMenu';
import { newId } from '../lib/client';
import { money,type Category,type Item,type Settings,type Snapshot,type Staff } from '../lib/model';
import type { Act } from './Operations';
import { Button, Dialog, loadPicture } from './Ui';

type Profile=Settings&{name:string};
export function ProfileForm({state,act,onSave,scope='all'}:{state:Snapshot;act:Act;onSave?:()=>void;scope?:'all'|'profile'|'modules'}){
  const [details,setDetails]=useState<Profile>({...state.settings,name:state.name}),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const set=<K extends keyof Profile>(key:K,value:Profile[K])=>setDetails(d=>({...d,[key]:value}));
  const input=(key:'name'|'address'|'business'|'logo'|'hours'|'currency'|'timezone'|'qrNote',label:string,max:number,required=false)=><label>{label}<input value={details[key]} maxLength={max} required={required} onChange={e=>set(key,e.target.value)}/></label>;
  const toggle=(key:'waiter'|'kitchen'|'confirm'|'qrOpenOnly'|'sound'|'waiterBill'|'waiterClose',label:string)=><label className="check"><input type="checkbox" checked={!!details[key]} onChange={e=>set(key,e.target.checked)}/>{label}</label>;
  async function save(e:SubmitEvent<HTMLFormElement>){
    e.preventDefault();setBusy(true);setError('');
    try{await act('profile',{...details,currency:details.currency.trim().toUpperCase()});onSave?.()}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <form className="form-stack" onSubmit={save}>
    {scope!=='modules'&&<><fieldset className="card form-stack"><legend>Restaurant profile</legend>
      <div className="form-pair">{input('name','Restaurant name',100,true)}{input('address','Address',500)}</div>
      <label>Business information<textarea value={details.business} maxLength={1000} onChange={e=>set('business',e.target.value)}/></label>
      <div className="form-pair">{input('hours','Opening hours',300)}<label>Seating capacity<input type="number" value={details.capacity} min={1} max={10000} required onChange={e=>set('capacity',+e.target.value)}/></label></div>
      <div className="form-pair">{input('currency','Currency code',3,true)}{input('timezone','Time zone (IANA)',100,true)}</div>
    </fieldset><fieldset className="card form-stack"><legend>Branding and table cards</legend>
      <div className="form-pair">{input('logo','Logo URL',750000)}<label>Upload logo<input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>loadPicture(e.target.files?.[0],url=>set('logo',url),setError)}/></label></div>
      {details.logo&&<img className="restaurant-logo" src={details.logo} alt="Logo preview"/>}
      <div className="form-pair"><label>Menu accent color<input type="color" value={details.color} onChange={e=>set('color',e.target.value)}/></label>{input('qrNote','Message on printed QR cards',200)}</div>
    </fieldset></>}
    {scope!=='profile'&&<><fieldset className="card form-stack"><legend>Dashboards</legend>
      <label className="check"><input type="checkbox" checked disabled/>Owner dashboard</label>
      <div className="form-pair">{toggle('waiter','Enable waiter dashboard')}{toggle('kitchen','Enable kitchen dashboard')}</div>
    </fieldset><fieldset className="card form-stack"><legend>Service preferences</legend>
      {toggle('confirm','Require staff acceptance of new QR orders')}{toggle('qrOpenOnly','Accept QR orders only after staff opens the table')}{toggle('sound','Allow sound alerts on kitchen displays')}{toggle('waiterBill','Allow waiters to request bills')}{toggle('waiterClose','Allow waiters to close table visits')}
    </fieldset></>}
    {error&&<p className="notice error" role="alert">{error}</p>}
    <div><Button type="submit" variant="dark" disabled={busy}>{busy?'Saving…':onSave?'Save and continue':'Save settings'}</Button></div>
  </form>;
}
export function MenuManager({state,act,compact=false}:{state:Snapshot;act:Act;compact?:boolean}){
 const [category,setCategory]=useState<Category|null>(null),[item,setItem]=useState<Item|null>(null),[preview,setPreview]=useState(false);
 const [error,setError]=useState(''),[busy,setBusy]=useState(false);
 const defCategory=(name:string)=>({id:newId(),name,position:Math.max(-1,...state.categories.map(c=>c.position))+1});
 const defItem=(group:string):Item=>({id:newId(),category_id:group,name:'',description:'',image:'',price:0,dietary:'',available:true,options:[],position:Math.max(-1,...state.items.filter(i=>i.category_id===group).map(i=>i.position))+1});
 async function save(action:string,data:unknown,done?:()=>void){
   setBusy(true);setError('');
   try{await act(action,data);done?.()}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 }
 async function move(kind:'category'|'item',rows:(Category|Item)[],index:number,delta:number){
   const next=[...rows];
   [next[index],next[index+delta]]=[next[index+delta],next[index]];
   await save('menu-order',{kind,ids:next.map(row=>row.id)});
 }
 return <section className="form-stack">
   <div className="row wrap section-tools"><Button variant="dark" onClick={()=>{setError('');setCategory(defCategory(''))}}><Plus size={17}/> Add category</Button>{state.categories.length>0&&<Button onClick={()=>{setError('');setItem(defItem(state.categories[0].id))}}><Plus size={17}/> Add dish</Button>}{!compact&&<Button onClick={()=>setPreview(true)}><Eye size={17}/> Preview menu</Button>}</div>
   {error&&!category&&!item&&<p className="notice error" role="alert">{error}</p>}
   {!state.categories.length&&<div className="card empty-box"><Utensils/><h2>Start with a category</h2><p className="muted">Add groups like small plates, mains, drinks or desserts.</p></div>}
   {state.categories.map((group,index)=>{
     const dishes=state.items.filter(i=>i.category_id===group.id);
     return <article key={group.id} className="card menu-group">
       <header className="row between wrap"><h2>{group.name}</h2><div className="row wrap">
         <MoveButtons label={group.name} index={index} length={state.categories.length} busy={busy} move={delta=>void move('category',state.categories,index,delta)}/>
         <Button className="button-icon" aria-label={'Edit '+group.name} onClick={()=>{setError('');setCategory(group)}}><Pencil size={16}/></Button>
         <Button className="button-icon button-danger" aria-label={'Delete '+group.name} disabled={busy} onClick={()=>{if(window.confirm('Delete '+group.name+' and its menu dishes?'))void save('delete-category',{id:group.id})}}><Trash2 size={16}/></Button>
         <Button onClick={()=>{setError('');setItem(defItem(group.id))}}><Plus size={16}/> Add dish</Button>
       </div></header>
       {dishes.map((dish,i)=><div className="menu-line" key={dish.id}>
         <div className="menu-thumb">{dish.image?<img src={dish.image} alt="" loading="lazy"/>:<Utensils size={20}/>}</div>
         <div className="menu-label"><strong>{dish.name}</strong><p className="muted">{dish.description}</p></div>
         <strong>{money(dish.price,state.settings.currency)}</strong>
         <Button aria-pressed={!dish.available} disabled={busy} onClick={()=>void save('item',{...dish,available:!dish.available})}>{dish.available?'Available':'Sold out'}</Button>
         <div className="row wrap"><MoveButtons label={dish.name} index={i} length={dishes.length} busy={busy} move={delta=>void move('item',dishes,i,delta)}/><Button className="button-icon" aria-label={'Edit '+dish.name} onClick={()=>{setError('');setItem(dish)}}><Pencil size={16}/></Button><Button className="button-icon button-danger" aria-label={'Delete '+dish.name} disabled={busy} onClick={()=>{if(window.confirm('Delete '+dish.name+' from the menu?'))void save('delete-item',{id:dish.id})}}><Trash2 size={16}/></Button></div>
       </div>)}
       {!dishes.length&&<p className="muted">No dishes in this category.</p>}
     </article>
   })}
   {category&&<Dialog title={state.categories.some(c=>c.id===category.id)?'Edit category':'Add category'} close={()=>{if(!busy)setCategory(null)}}><form className="form-stack" onSubmit={e=>{e.preventDefault();void save('category',category,()=>setCategory(null))}}><label>Category name<input value={category.name} required maxLength={100} onChange={e=>setCategory({...category,name:e.target.value})}/></label>{error&&<p className="notice error" role="alert">{error}</p>}<Button type="submit" variant="dark" disabled={busy}>Save category</Button></form></Dialog>}
   {item&&<DishForm key={item.id} item={item} state={state} busy={busy} error={error} report={setError} close={()=>{if(!busy)setItem(null)}} save={dish=>void save('item',dish,()=>setItem(null))}/>}
   {preview&&<Dialog title="Customer menu preview" close={()=>setPreview(false)}><GuestMenu preview initial={{...state.settings,name:state.name,table:'',categories:state.categories,items:state.items,orders:[]}}/></Dialog>}
 </section>
}
function MoveButtons({label,index,length,busy,move}:{label:string;index:number;length:number;busy:boolean;move:(delta:number)=>void}){
 return <><Button className="button-icon" aria-label={'Move '+label+' up'} disabled={busy||index===0} onClick={()=>move(-1)}><ArrowUp size={15}/></Button><Button className="button-icon" aria-label={'Move '+label+' down'} disabled={busy||index===length-1} onClick={()=>move(1)}><ArrowDown size={15}/></Button></>
}
function DishForm({item,state,busy,error,report,close,save}:{item:Item;state:Snapshot;busy:boolean;error:string;report:(message:string)=>void;close:()=>void;save:(item:Item)=>void}){
 const [dish,setDish]=useState(item);
 const factor=10**(new Intl.NumberFormat(undefined,{style:'currency',currency:state.settings.currency}).resolvedOptions().maximumFractionDigits??2);
 const [price,setPrice]=useState(String(dish.price/factor));
 return <Dialog title={state.items.some(i=>i.id===dish.id)?'Edit dish':'Add dish'} close={close}><form className="form-stack" onSubmit={e=>{e.preventDefault();save({...dish,price:Math.round(+price*factor)})}}>
   <div className="form-pair"><label>Dish name<input value={dish.name} required maxLength={100} onChange={e=>setDish({...dish,name:e.target.value})}/></label><label>Category<select value={dish.category_id} onChange={e=>setDish({...dish,category_id:e.target.value,position:e.target.value===item.category_id?item.position:Math.max(-1,...state.items.filter(i=>i.category_id===e.target.value).map(i=>i.position))+1})}>{state.categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label></div>
   <label>Description<textarea value={dish.description} maxLength={1500} onChange={e=>setDish({...dish,description:e.target.value})}/></label>
   <div className="form-pair"><label>Price ({state.settings.currency})<input type="number" min="0" step={1/factor} required value={price} onChange={e=>setPrice(e.target.value)}/></label><label>Dietary label<select value={dish.dietary} onChange={e=>setDish({...dish,dietary:e.target.value})}><option value="">None</option><option>Vegetarian</option><option>Non-vegetarian</option></select></label></div>
   <div className="form-pair"><label>Image URL<input value={dish.image} onChange={e=>setDish({...dish,image:e.target.value})}/></label><label><span className="row"><ImagePlus size={16}/> Upload image</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>loadPicture(e.target.files?.[0],image=>setDish({...dish,image}),report)}/></label></div>
   {dish.image&&<img className="menu-image-preview" src={dish.image} alt="Dish preview"/>}
   <label className="check"><input type="checkbox" checked={dish.available} onChange={e=>setDish({...dish,available:e.target.checked})}/>Available to order</label>
   <fieldset className="form-stack"><legend>Variants and add-ons</legend>
     {dish.options.map(option=><div className="option-form" key={option.id}>
       <label>Name<input required maxLength={100} value={option.name} onChange={e=>setDish({...dish,options:dish.options.map(o=>o.id===option.id?{...o,name:e.target.value}:o)})}/></label>
       <label>Type<select value={option.group} onChange={e=>setDish({...dish,options:dish.options.map(o=>o.id===option.id?{...o,group:e.target.value as 'variant'|'addon'}:o)})}><option value="variant">Variant</option><option value="addon">Add-on</option></select></label>
       <label>Extra price<input type="number" min="0" step={1/factor} value={option.price/factor} onChange={e=>setDish({...dish,options:dish.options.map(o=>o.id===option.id?{...o,price:Math.round(+e.target.value*factor)}:o)})}/></label>
       <Button className="button-icon button-danger" aria-label={'Remove option '+option.name} onClick={()=>setDish({...dish,options:dish.options.filter(o=>o.id!==option.id)})}><Trash2 size={16}/></Button>
     </div>)}
     <Button onClick={()=>setDish({...dish,options:[...dish.options,{id:newId(),name:'',price:0,group:'addon'}]})} disabled={dish.options.length>=25}><Plus size={16}/> Add option</Button>
   </fieldset>
   {error&&<p className="notice error" role="alert">{error}</p>}
   <Button variant="dark" type="submit" disabled={busy}>{busy?'Saving…':'Save dish'}</Button>
 </form></Dialog>;
}
export function StaffManager({state,act}:{state:Snapshot;act:Act}){
 const [email,setEmail]=useState(''),[role,setRole]=useState<'waiter'|'kitchen'>('waiter'),[href,setHref]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[edit,setEdit]=useState<Staff|null>(null),[copied,setCopied]=useState(false);
 const save=async(action:string,data:unknown,done:(result:any)=>void)=>{
   setBusy(true);setError('');
   try{done(await act(action,data))}catch(e){setError((e as Error).message)}finally{setBusy(false)}
 };
 return <section className="form-stack">
   <form className="card form-stack" onSubmit={e=>{e.preventDefault();void save('invite',{email,role},result=>{setHref(location.origin+result.href);setCopied(false);setEmail('')})}}>
     <h2 className="row"><Users size={19}/> Invite staff</h2><div className="form-pair"><label>Email address<input required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Role<select value={role} onChange={e=>setRole(e.target.value as typeof role)}><option value="waiter">Waiter</option><option value="kitchen">Kitchen staff</option></select></label></div>
     <div><Button variant="dark" type="submit" disabled={busy}>Create invitation link</Button></div>
     {href&&<div className="form-stack"><label>Share this invitation with the staff member<input readOnly value={href} onFocus={e=>e.currentTarget.select()}/></label><div className="row wrap"><Button onClick={async()=>{try{await navigator.clipboard.writeText(href);setCopied(true)}catch{setError('Select and copy the invitation link manually.')}}}><Copy size={16}/>{copied?'Copied':'Copy link'}</Button><small className="muted">Expires in 3 days</small></div></div>}
     {error&&!edit&&<p role="alert" className="notice error">{error}</p>}
   </form>
   <div className="card form-stack"><h2>Your team</h2>{state.staff.map(person=><div className="row between staff-line" key={person.user_id}><div><strong>{person.name}</strong><p className="muted">{person.email} · {person.role} {!person.active?'· Inactive':''}</p></div>{person.role!=='owner'&&<Button aria-label={'Manage '+person.name} onClick={()=>{setEdit({...person,assigned:person.assigned.filter(id=>state.tables.some(table=>table.id===id))});setError('')}}><Pencil size={16}/> Manage</Button>}</div>)}</div>
   {edit&&<Dialog title={edit.name} close={()=>{if(!busy)setEdit(null)}}><form className="form-stack" onSubmit={e=>{e.preventDefault();void save('staff',{id:edit.user_id,role:edit.role,active:edit.active,assigned:edit.assigned},()=>setEdit(null))}}>
     <label>Role<select value={edit.role} onChange={e=>setEdit({...edit,role:e.target.value as Staff['role']})}><option value="waiter">Waiter</option><option value="kitchen">Kitchen staff</option></select></label>
     <label className="check"><input type="checkbox" checked={edit.active} onChange={e=>setEdit({...edit,active:e.target.checked})}/>Active access</label>
     {edit.role==='waiter'&&<fieldset><legend>Assigned tables</legend><div className="assignment-grid">{state.tables.map(table=><label className="check" key={table.id}><input type="checkbox" checked={edit.assigned.includes(table.id)} onChange={e=>setEdit({...edit,assigned:e.target.checked?[...edit.assigned,table.id]:edit.assigned.filter(id=>id!==table.id)})}/>{table.label}</label>)}</div></fieldset>}
     {error&&<p role="alert" className="notice error">{error}</p>}
     <div className="row wrap"><Button type="submit" variant="dark" disabled={busy}>Save permissions</Button><Button className="button-danger" disabled={busy} onClick={()=>{if(window.confirm('Remove this person’s access to the workspace?'))void save('staff',{id:edit.user_id,role:edit.role,active:false,assigned:[],remove:true},()=>setEdit(null))}}>Remove staff member</Button></div>
   </form></Dialog>}
 </section>;
}
