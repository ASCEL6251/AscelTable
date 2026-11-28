import { useEffect,useRef,useState } from 'react';
import { Bell, ChefHat, CircleDot, Clock3, Download, ExternalLink, Plus, Printer, QrCode, Receipt, RotateCw, Utensils } from 'lucide-react';
import { stages,money,type Item,type Order,type Selection,type Snapshot,type Status,type Table } from '../lib/model';
import { Button, Dialog,dateTime } from './Ui';
import { newId } from '../lib/client';
import { ItemDialog } from './GuestMenu';
export type Act=(action:string,data:unknown)=>Promise<any>;
export const statusName=(status:Status)=>status==='New'?'New order':status;
export function StatusBadge({status}:{status:Status}){return <span className={'status status-'+status.toLowerCase()}>{statusName(status)}</span>}
const nextLabel:Record<Status,string>={New:'Accept order',Accepted:'Start preparing',Preparing:'Mark ready',Ready:'Mark served',Served:''};
const advance=(role:Snapshot['role'],status:Status)=>status!=='Served'&&(role==='owner'||role==='waiter'&&(status==='New'||status==='Ready')||role==='kitchen'&&status!=='Ready');
export function OrderCard({order,state,act,role=state.role}:{order:Order;state:Snapshot;act:Act;role?:Snapshot['role']}){
  const [busy,setBusy]=useState(false),[now,setNow]=useState(0);
  useEffect(()=>{setNow(Date.now());const timer=setInterval(()=>setNow(Date.now()),15000);return()=>clearInterval(timer)},[]);
  const start=order.preparing_at??order.placed;
  const duration=now?Math.max(0,Math.floor(((order.ready_at?Date.parse(order.ready_at):now)-Date.parse(start))/60000)):0;
  return <article className="card ticket">
    <div className="row between"><strong>#{order.number}</strong><span className="table-tag">{order.label}</span></div>
    <small className="muted"><Clock3 size={13}/> {dateTime(order.placed,state.settings.timezone)}{order.preparing_at?' · '+duration+' min prep':''}</small>
    <ul className="plain-list">{order.lines.map((line,i)=><li key={i}><b>{line.qty}×</b> {line.name}{line.options.length>0&&<small>{line.options.join(', ')}</small>}</li>)}</ul>
    {order.note&&<p className="ticket-note">{order.note}</p>}
    <div className="row between"><StatusBadge status={order.status}/><strong>{money(order.total,state.settings.currency)}</strong></div>
    {advance(role,order.status)&&<Button variant={order.status==='Ready'?'dark':'soft'} disabled={busy} onClick={async()=>{setBusy(true);try{await act('status',{id:order.id,status:stages[stages.indexOf(order.status)+1]})}catch{}finally{setBusy(false)}}}>{busy?'Updating…':nextLabel[order.status]}</Button>}
  </article>;
}
function beep(context:AudioContext){
  const tone=context.createOscillator();const gain=context.createGain();
  tone.type='sine';tone.frequency.setValueAtTime(585,context.currentTime);
  tone.frequency.setValueAtTime(735,context.currentTime+.14);
  gain.gain.setValueAtTime(.13,context.currentTime);gain.gain.exponentialRampToValueAtTime(.001,context.currentTime+.38);
  tone.connect(gain);gain.connect(context.destination);tone.start();tone.stop(context.currentTime+.4);
}
export function Kitchen({state,act}:{state:Snapshot;act:Act}){
  const [audio,setAudio]=useState(false),[audioError,setAudioError]=useState('');
  const context=useRef<AudioContext|null>(null),seen=useRef(new Set(state.orders.map(order=>order.id)));
  useEffect(()=>{
    const incoming=state.orders.some(order=>!seen.current.has(order.id)&&['New','Accepted'].includes(order.status));
    for(const order of state.orders)seen.current.add(order.id);
    if(incoming&&audio&&context.current)beep(context.current);
  },[state.orders,audio]);
  useEffect(()=>()=>{void context.current?.close()},[]);
  const orders=state.orders.filter(o=>o.status!=='Served'||Date.now()-Date.parse(o.changed)<86400000);
  return <section>
    {state.settings.sound&&<div className="row wrap section-tools"><Button aria-pressed={audio} onClick={async()=>{
      if(audio){setAudio(false);return}
      try{context.current??=new AudioContext();await context.current.resume();beep(context.current);setAudio(true);setAudioError('')}catch{setAudioError('Sound is unavailable in this browser.')}
    }}><Bell size={17}/>{audio?'Sound on':'Enable sound'}</Button>{audioError&&<p role="alert">{audioError}</p>}</div>}
    <div className="kitchen-board">{stages.map(stage=><div className="kitchen-column" key={stage}><header className="row between"><h2>{statusName(stage)}</h2><span>{orders.filter(o=>o.status===stage).length}</span></header>
      <div>{orders.filter(o=>o.status===stage).map(o=><OrderCard key={o.id} order={o} state={state} act={act} role="kitchen"/>)}{!orders.some(o=>o.status===stage)&&<p className="muted column-empty">No tickets</p>}</div>
    </div>)}</div>
  </section>;
}

export function Tables({state,act,open,waiter=false}:{state:Snapshot;act:Act;open:(id:string)=>void;waiter?:boolean}){
  const [error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [filter,setFilter]=useState<'all'|'available'|'occupied'>('all');
  const [search,setSearch]=useState('');
  const occupied=state.tables.filter(t=>t.visit_id).length;
  const sections=new Map(state.layout.objects.map(object=>[object.id,object.section]));
  const shown=state.tables.filter(t=>{
    const matches=[t.label,sections.get(t.id)??''].join(' ').toLowerCase().includes(search.trim().toLowerCase());
    return matches&&(filter==='all'||(filter==='occupied'?!!t.visit_id:!t.visit_id));
  });
  async function all(){
    setBusy(true);setError('');
    try{
      const [{default:QR},{default:JSZip}]=await Promise.all([import('qrcode'),import('jszip')]);
      const zip=new JSZip();
      await Promise.all(state.tables.filter(t=>t.qr).map(async t=>{const image=await QR.toDataURL(location.origin+'/menu/'+t.qr,{width:680,margin:3,errorCorrectionLevel:'M'});zip.file('Table-'+t.label.replace(/[^\w-]/g,'_')+'-'+t.id.slice(0,6)+'.png',image.split(',')[1],{base64:true})}));
      download(URL.createObjectURL(await zip.generateAsync({type:'blob'})),'table-qr-codes.zip',true);
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  const ready=state.orders.filter(o=>o.status==='Ready');
  return <section className="form-stack">
    {waiter&&ready.length>0&&<div className="notice success" role="status"><ChefHat size={18}/> Ready to serve at {Array.from(new Set(ready.map(o=>o.label))).join(', ')}</div>}
    {state.requests.length>0&&<div className="card form-stack"><h2>Service requests</h2>{state.requests.map(r=><div className="row between" key={r.id}><span className="row"><Bell size={17}/> {r.label} requested a waiter</span><Button onClick={()=>void act('visit',{table:r.table_id,request:r.id,change:'resolve'}).catch(()=>{})}>Resolve</Button></div>)}</div>}
    {state.tables.length>0&&<div className="tables-toolbar">
      <div className="segmented table-filters" role="group" aria-label="Filter table status">
        <button aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>All <span>{state.tables.length}</span></button>
        <button aria-pressed={filter==='available'} onClick={()=>setFilter('available')}>Available <span>{state.tables.length-occupied}</span></button>
        <button aria-pressed={filter==='occupied'} onClick={()=>setFilter('occupied')}>Occupied <span>{occupied}</span></button>
      </div>
      <div className="row wrap"><input type="search" aria-label="Find a table" placeholder="Find a table" value={search} onChange={e=>setSearch(e.target.value)}/>
      {!waiter&&<Button variant="dark" onClick={()=>void all()} disabled={busy}><Download size={17}/>{busy?'Preparing download…':'Download all QR codes'}</Button>}</div>
    </div>}
    {error&&<p role="alert" className="notice error">{error}</p>}
    <div className="table-grid">{shown.map(table=>{
      const active=state.orders.filter(o=>o.table_id===table.id&&o.status!=='Served');
      const section=sections.get(table.id);
      return <button key={table.id} className="card table-card" onClick={()=>open(table.id)}>
        <div className="row between"><span className="table-icon"><CircleDot size={20}/></span><span className={'status '+(table.bill?'status-ready':table.visit_id?'status-preparing':'')}>{table.bill?'Bill requested':table.visit_id?'Occupied':'Available'}</span></div>
        <div><h2>{table.label}</h2><p className="muted">{table.seats} seats{section?' · '+section:''}</p></div>
        <div className="row between table-card-foot"><span>{active.some(o=>o.status==='Ready')?'Ready to serve':active.length+' active '+(active.length===1?'order':'orders')}</span>
          {table.qr&&<span className="table-qr-link"><QrCode size={15}/> View QR</span>}
        </div>
      </button>
    })}</div>
    {!!state.tables.length&&!shown.length&&<div className="card empty-box"><CircleDot/><h2>No matching tables</h2><Button onClick={()=>{setFilter('all');setSearch('')}}>Clear filters</Button></div>}
    {!state.tables.length&&<div className="card empty-box"><CircleDot/><h2>{waiter?'No assigned tables':'No tables yet'}</h2><p className="muted">{waiter?'Ask the restaurant owner to assign your tables.':'Add tables in the floor plan to generate their QR codes.'}</p></div>}
  </section>;
}
function download(url:string,name:string,blob=false){
  const a=document.createElement('a');a.href=url;a.download=name;a.click();
  if(blob)setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function TableDetail({table,state,act,close}:{table:Table;state:Snapshot;act:Act;close:()=>void}){
  const [qr,setQr]=useState(''),[href,setHref]=useState(''),[error,setError]=useState(''),[manual,setManual]=useState(false),[busy,setBusy]=useState(false);
  useEffect(()=>{
    if(!table.qr||!state.settings.active){setQr('');setHref('');return}
    let active=true;const url=location.origin+'/menu/'+table.qr;setHref(url);setQr('');
    import('qrcode').then(({default:QR})=>QR.toDataURL(url,{width:540,margin:3,errorCorrectionLevel:'M'})).then(img=>{if(active)setQr(img)}).catch(()=>{if(active)setError('The QR preview could not be generated.')});
    return()=>{active=false};
  },[table.qr,state.settings.active]);
  const update=async(action:string,payload:unknown)=>{setBusy(true);setError('');try{await act(action,payload)}catch(e){setError((e as Error).message)}finally{setBusy(false)}};
  return manual?<ManualOrder table={table} state={state} act={act} close={()=>setManual(false)}/>:<Dialog title={'Table '+table.label} close={close}><div className="form-stack">
    <p className="muted">{table.seats} seats · {table.bill?'Bill requested':table.visit_id?'Occupied':'Available'}</p>
    <div className="row wrap"><Button variant="dark" onClick={()=>setManual(true)} disabled={!state.items.some(i=>i.available)}><Plus size={16}/> Manual order</Button>
      {!table.visit_id?<Button disabled={busy} onClick={()=>void update('visit',{table:table.id,change:'open'})}>Open visit</Button>:<>
      {(state.role==='owner'||state.settings.waiterBill)&&<Button disabled={busy||!!table.bill} onClick={()=>void update('visit',{table:table.id,change:'bill'})}><Receipt size={16}/> Request bill</Button>}
      {(state.role==='owner'||state.settings.waiterClose)&&<Button disabled={busy} onClick={()=>void update('visit',{table:table.id,change:'close'})}>Close visit</Button>}</>}
    </div>
    {error&&<p className="notice error" role="alert">{error}</p>}
    {table.qr&&<section className="qr-panel form-stack">
      <h3 className="row"><QrCode size={18}/> Table QR</h3>
      {state.settings.active?<div className="qr-panel-grid">
        <div className="qr-print" style={{borderTopColor:state.settings.color}}>
          {state.settings.logo&&<img src={state.settings.logo} alt="" className="restaurant-logo"/>}
          <strong>{state.name}</strong><span className="qr-table-label">Table {table.label}</span>
          {qr?<img className="qr-image" src={qr} alt={'QR code for table '+table.label}/>:<span className="qr-image qr-placeholder" role="status">Preparing QR…</span>}
          <p>{state.settings.qrNote}</p>
        </div>
        <div className="qr-actions form-stack">
          {href&&<a className="button button-dark" href={href} target="_blank" rel="noreferrer"><ExternalLink size={16}/> Open menu</a>}
          <Button disabled={!qr} onClick={()=>download(qr,'table-'+table.label+'.png')}><Download size={16}/> Download QR</Button>
          <Button disabled={!qr} onClick={()=>window.print()}><Printer size={16}/> Print card</Button>
          <Button disabled={busy} onClick={()=>{if(window.confirm('Replace this QR code? Existing printed copies and guest sessions will expire.'))void update('rotate-qr',{id:table.id})}}><RotateCw size={16}/> Regenerate QR</Button>
        </div>
      </div>:<p className="muted">Activate the workspace to open this table menu.</p>}
    </section>}
    {state.orders.filter(o=>o.table_id===table.id&&o.status!=='Served').map(o=><OrderCard key={o.id} order={o} state={state} act={act}/>)}
  </div></Dialog>;
}
function ManualOrder({table,state,act,close}:{table:Table;state:Snapshot;act:Act;close:()=>void}){
  const [lines,setLines]=useState<(Selection&{name:string;labels:string[]})[]>([]),[dish,setDish]=useState<Item|null>(null),[note,setNote]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[requestId,setRequestId]=useState('');
  return dish?<ItemDialog item={dish} currency={state.settings.currency} close={()=>setDish(null)} add={(qty,options)=>{setLines(items=>[...items,{id:dish.id,name:dish.name,qty,options,labels:dish.options.filter(o=>options.includes(o.id)).map(o=>o.name)}]);setDish(null);setRequestId('')}}/>:
  <Dialog title={'Manual order · '+table.label} close={()=>{if(!busy)close()}}><div className="form-stack">
    <label>Choose a dish<select value="" disabled={busy} onChange={e=>setDish(state.items.find(item=>item.id===e.target.value)||null)}><option value="">Select an available dish</option>{state.items.filter(i=>i.available).map(i=><option key={i.id} value={i.id}>{i.name} · {money(i.price,state.settings.currency)}</option>)}</select></label>
    {lines.map((line,i)=><div className="row between" key={i}><div><strong>{line.qty}× {line.name}</strong><p className="muted">{line.labels.join(', ')}</p></div><Button disabled={busy} onClick={()=>{setLines(items=>items.filter((_,index)=>i!==index));setRequestId('')}}>Remove</Button></div>)}
    <label>Cooking instructions<textarea maxLength={500} value={note} disabled={busy} onChange={e=>{setNote(e.target.value);setRequestId('')}}/></label>
    {error&&<p className="notice error" role="alert">{error}</p>}
    <Button variant="dark" disabled={busy||!lines.length} onClick={async()=>{
      const id=requestId||newId();setRequestId(id);setBusy(true);setError('');
      try{await act('manual',{requestId:id,table:table.id,note,lines});close()}catch(e){setError((e as Error).message)}finally{setBusy(false)}
    }}><Utensils size={17}/>{busy?'Sending…':'Send order'}</Button>
  </div></Dialog>;
}
