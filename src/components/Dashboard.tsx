import { lazy,Suspense,useEffect,useState } from 'react';
import { ArrowUpRight, Bell, ChefHat, CircleDot, Grid2X2, LayoutDashboard, ListOrdered, Menu as MenuIcon, QrCode, Settings as SettingsIcon, Utensils, Users, WalletCards, Wifi, WifiOff, X, Check } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { post,useLive } from '../lib/client';
import { money,type Order,type Snapshot } from '../lib/model';
import { Button } from './Ui';
import { Kitchen, OrderCard, StatusBadge, TableDetail, Tables,type Act } from './Operations';
import { MenuManager, ProfileForm, StaffManager } from './Manage';
import GuestMenu from './GuestMenu';
const FloorEditor=lazy(()=>import('./FloorEditor'));
const links:[string,string,LucideIcon][]=[
  ['overview','Overview',LayoutDashboard],['floor','Floor plan',Grid2X2],['tables','Tables & QR',QrCode],['orders','Orders',ListOrdered],['menu','Menu',Utensils],['staff','Staff',Users],['settings','Settings',SettingsIcon],
];
const staffLinks:[string,string,LucideIcon][]=[['waiter','Waiter service',Bell],['kitchen','Kitchen display',ChefHat]];
const descriptions:Record<string,string>={
  overview:'Keep an eye on your dining room and the orders moving through service.',
  tables:'Manage table visits, QR cards and the orders at each table.',
  orders:'Follow active tickets and look back at completed orders.',
  menu:'Manage the dishes guests can order from their table.',
  staff:'Invite your team and set access by role and table.',
  settings:'Configure your restaurant, dashboard modules and service preferences.',
  waiter:'See assigned tables, guest requests and orders ready to serve.',
  kitchen:'Move tickets through preparation and let the floor know when they are ready.',
  setup:'Set up your restaurant workspace before opening your table menus.',
};
const validView=(state:Snapshot,input:string)=>{
  if(state.role!=='owner')return state.role;
  if(links.some(([key])=>key===input))return input;
  if(input==='setup'|| input==='waiter'&&state.settings.waiter || input==='kitchen'&&state.settings.kitchen)return input;
  return 'overview';
};
export default function Dashboard({workspace,initial,initialView}:{workspace:string;initial:Snapshot;initialView:string}){
  const base='/api/workspaces/'+workspace;
  const {data,online,error:liveError,refresh}=useLive<Snapshot>(base+'/state',base+'/events',initial);
  const [view,setView]=useState(validView(initial,initialView)),[error,setError]=useState(''),[nav,setNav]=useState(false),[tableId,setTableId]=useState(''),[editor,setEditor]=useState(initialView==='floor'||initialView==='setup'),[floorPending,setFloorPending]=useState(false);
  const state=data||initial,current=validView(state,view),table=state.tables.find(t=>t.id===tableId);
  useEffect(()=>{
    const pop=()=>{setView(location.pathname.split('/')[3]||'overview');setNav(false);setTableId('');setError('')};
    window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop);
  },[]);
  useEffect(()=>{if(current==='floor'||current==='setup')setEditor(true)},[current]);
  const href=(key:string)=>'/app/'+workspace+(key==='overview'?'':'/'+key);
  const go=(key:string)=>{
    if(location.pathname!==href(key))history.pushState({},'',href(key));
    if(key==='floor'||key==='setup')setEditor(true);
    setView(key);setNav(false);setTableId('');setError('');window.scrollTo({top:0});
  };
  const act:Act=async(action,payload)=>{
    setError('');
    let result;
    try{result=await post(base+'/'+action,payload)}catch(e){const message=(e as Error).message==='Failed to fetch'?'Connection lost. Check your connection and retry.':(e as Error).message;setError(message);throw new Error(message)}
    await refresh().catch(()=>setError('The change was saved. Reconnecting to refresh the workspace…'));
    return result;
  };
  const options=state.role==='owner'?[...links,...staffLinks.filter(([key])=>state.settings[key as 'waiter'|'kitchen'])]:staffLinks.filter(([key])=>key===state.role);
  const title=(current==='setup'?'Set up your restaurant':options.find(([key])=>key===current)?.[1])||'Workspace';
  const navigate=(key:string,label:string,Icon:LucideIcon)=><a key={key} className={current===key?'active':''} aria-current={current===key?'page':undefined} href={href(key)} onClick={e=>{if(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;e.preventDefault();go(key)}}><Icon size={18}/>{label}</a>;
  const blocked=!!liveError&&/disabled|unavailable|Sign in/.test(liveError);
  return <div className="dashboard">
    <aside className={'app-sidebar'+(nav?' is-open':'')}>
      <a className="brand" href="/"><img src="/mark.svg" alt="" width="33" height="33"/><span>Ascelstack <em>Table</em></span></a>
      <a className="workspace-switch" href="/app?choose"><span className="workspace-avatar">{state.name.slice(0,1).toUpperCase()}</span><span><strong>{state.name}</strong><small>{state.role==='owner'?'Owner workspace':state.role==='waiter'?'Waiter workspace':'Kitchen workspace'}</small></span><ArrowUpRight size={15}/></a>
      <nav className="app-nav" aria-label="Workspace">
        {current==='setup'?navigate('setup','Restaurant setup',SettingsIcon):options.map(([key,label,Icon])=>navigate(key,label,Icon))}
      </nav>
      <div className="sidebar-foot"><a href="/app?choose">Switch workspace</a><button onClick={async()=>{if(floorPending&&!window.confirm('There are unsaved floor changes. Sign out anyway?'))return;try{await post('/api/auth/logout',{});location.assign('/')}catch(e){setError((e as Error).message)}}}>Sign out</button></div>
    </aside>
    {nav&&<button className="mobile-scrim" aria-label="Close navigation" onClick={()=>setNav(false)}/>}
    <div className="app-main">
      <header className="app-top row between"><div className="row"><Button className="button-icon mobile-menu" aria-label={nav?'Close navigation':'Open navigation'} aria-expanded={nav} onClick={()=>setNav(!nav)}>{nav?<X size={19}/>:<MenuIcon size={19}/>}</Button><span className="muted">Restaurant workspace</span><span className="top-divider">/</span><strong>{title}</strong></div><span className={'connection '+(online?'connected':'')} role="status">{online?<Wifi size={16}/>:<WifiOff size={16}/>} {online?'Live sync':'Connecting'}</span></header>
      <main className={'app-content'+(current==='floor'?' app-content--floor':'')}>
        {current!=='floor'&&<div className="app-title row between wrap"><div><p className="eyebrow green-label">{state.name}</p><h1>{title}</h1><p className="muted">{descriptions[current]}</p></div>{current==='overview'&&<Button variant="dark" onClick={()=>go('floor')}><Grid2X2 size={17}/> Open floor plan</Button>}</div>}
        {liveError&&<p className="notice error" role="alert">{liveError}</p>}
        {error&&<p className="notice error row between" role="alert">{error}<Button className="button-icon" aria-label="Dismiss error" onClick={()=>setError('')}><X size={17}/></Button></p>}
        {blocked?<div className="card empty-box"><h2>Workspace access interrupted</h2><a className="button button-dark" href="/app?choose">Workspaces</a></div>:<>
          {current==='setup'&&<Setup state={state} act={act} floorPending={floorPending} activate={()=>go('overview')} renderEditor={(shown)=>editor&&<Suspense fallback={<div className="card plan-canvas skeleton">Loading editor…</div>}><FloorEditor workspace={workspace} state={state} shown={shown} refresh={refresh} onPending={setFloorPending}/></Suspense>}/>}
          {current==='overview'&&<Overview state={state} go={go} open={setTableId}/>}
          {current!=='setup'&&editor&&<div className="primary-editor-wrap" hidden={current!=='floor'}><Suspense fallback={<div className="card plan-canvas skeleton">Loading editor…</div>}><FloorEditor workspace={workspace} state={state} shown={current==='floor'} primary refresh={refresh} onTable={setTableId} onPending={setFloorPending}/></Suspense></div>}
          {current==='tables'&&<Tables state={state} act={act} open={setTableId}/>}
          {current==='waiter'&&<Tables state={state} act={act} open={setTableId} waiter/>}
          {current==='kitchen'&&<Kitchen state={state} act={act}/>}
          {current==='orders'&&<Orders state={state} act={act}/>}
          {current==='menu'&&<MenuManager state={state} act={act}/>}
          {current==='staff'&&<StaffManager state={state} act={act}/>}
          {current==='settings'&&<ProfileForm state={state} act={act}/>}
        </>}
      </main>
    </div>
    {table&&!blocked&&<TableDetail key={table.id} table={table} state={state} act={act} close={()=>setTableId('')}/>}
  </div>;
}
function Overview({state,go,open}:{state:Snapshot;go:(key:string)=>void;open:(id:string)=>void}){
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:state.settings.timezone,dateStyle:'short'});
  const today=date.format(new Date());
  const completed=state.orders.filter(o=>o.status==='Served'&&date.format(new Date(o.changed))===today);
  const active=state.orders.filter(o=>o.status!=='Served');
  const seated=state.tables.filter(t=>t.visit_id).length;
  const metrics=[
    {label:'Occupied tables',value:seated+' / '+state.tables.length,icon:CircleDot},
    {label:'Active orders',value:active.length,icon:ListOrdered},
    {label:'Ready to serve',value:active.filter(o=>o.status==='Ready').length,icon:ChefHat},
    {label:'Served order value today',value:money(completed.reduce((sum,o)=>sum+o.total,0),state.settings.currency),icon:WalletCards},
  ];
  return <div className="form-stack overview">
    <div className="metric-grid">{metrics.map(({label,value,icon:Icon})=><article className="card metric" key={label}><div className="row between"><span>{label}</span><Icon size={18}/></div><strong>{value}</strong></article>)}</div>
    <div className="overview-grid">
      <section className="card section-card"><div className="row between wrap"><div><h2>Tables in service</h2><p className="muted">{seated} occupied · {state.tables.length-seated} available</p></div><Button onClick={()=>go('tables')}>All tables <ArrowUpRight size={16}/></Button></div>
      {state.tables.length?<div className="overview-tables">{state.tables.map(t=><button onClick={()=>open(t.id)} key={t.id} className={t.bill?'billed':t.visit_id?'occupied':''}><CircleDot size={18}/><strong>{t.label}</strong><small>{t.bill?'Bill':t.visit_id?'Occupied':'Available'}</small></button>)}</div>:<p className="muted">Add tables in the floor plan.</p>}</section>
      <section className="card section-card"><div className="row between wrap"><div><h2>Active tickets</h2><p className="muted">Newest orders first</p></div><Button onClick={()=>go('orders')}>All orders <ArrowUpRight size={16}/></Button></div>
      {active.length?<div className="order-list">{active.slice(0,6).map(o=><button key={o.id} onClick={()=>state.tables.some(t=>t.id===o.table_id)?open(o.table_id):go('orders')} className="row between"><span><strong>#{o.number} · {o.label}</strong><small>{o.lines.map(l=>l.qty+'× '+l.name).join(', ')}</small></span><StatusBadge status={o.status}/></button>)}</div>:<p className="muted">No active orders.</p>}</section>
    </div>
  </div>;
}
function Orders({state,act}:{state:Snapshot;act:Act}){
  const [history,setHistory]=useState(false),[search,setSearch]=useState('');
  const filter=(o:Order)=>[o.number,o.label,...o.lines.map(l=>l.name)].some(v=>v.toLowerCase().includes(search.toLowerCase().trim()));
  const orders=state.orders.filter(o=>(history?o.status==='Served':o.status!=='Served')&&filter(o));
  return <section className="form-stack"><div className="row between wrap section-tools"><div className="segmented"><button aria-pressed={!history} onClick={()=>setHistory(false)}>Active orders</button><button aria-pressed={history} onClick={()=>setHistory(true)}>Order history</button></div><input aria-label="Search orders" placeholder="Search by table, ticket or dish" type="search" value={search} onChange={e=>setSearch(e.target.value)}/></div>
    {orders.length?<div className="ticket-grid">{orders.map(o=><OrderCard order={o} state={state} act={act} key={o.id}/>)}</div>:<div className="card empty-box"><ListOrdered/><h2>{search?'No matching orders':history?'No served orders yet':'No active orders'}</h2></div>}
  </section>;
}
const steps=['Profile','Floor plan','Menu','Modules','Staff','Review'];
function Setup({state,act,floorPending,activate,renderEditor}:{state:Snapshot;act:Act;floorPending:boolean;activate:()=>void;renderEditor:(shown:boolean)=>React.ReactNode}){
  const [step,setStep]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState(false);
  const next=()=>setStep(step+1);
  return <div className="form-stack">
    <nav className="setup-steps" aria-label="Setup steps">{steps.map((name,i)=><button key={name} aria-current={step===i?'step':undefined} disabled={floorPending&&step===1&&i!==1} onClick={()=>setStep(i)}><span>{i+1}</span>{name}</button>)}</nav>
    <div className="row between wrap"><h2>{steps[step]}</h2>{step>0&&<Button disabled={floorPending&&step===1} onClick={()=>setStep(step-1)}>Previous step</Button>}</div>
    {step===0&&<ProfileForm key="profile" state={state} act={act} scope="profile" onSave={next}/>}
    <div hidden={step!==1}>{renderEditor(step===1)}</div>
    {step===1&&<div><Button variant="dark" disabled={floorPending} onClick={next}>Continue to menu</Button></div>}
    {step===2&&<><MenuManager state={state} act={act} compact/><div><Button variant="dark" onClick={next}>Continue to modules</Button></div></>}
    {step===3&&<ProfileForm key="modules" state={state} act={act} scope="modules" onSave={next}/>}
    {step===4&&<><StaffManager state={state} act={act}/><div><Button variant="dark" onClick={next}>Review workspace</Button></div></>}
    {step===5&&<section className="card form-stack"><h2>{state.name}</h2><p>{state.tables.length} tables · {state.items.length} menu dishes · {state.staff.length} team members</p><p className="muted">Owner dashboard{state.settings.waiter?', waiter dashboard':''}{state.settings.kitchen?', kitchen dashboard':''}</p>
      <div className="row wrap"><Button onClick={()=>setPreview(!preview)} aria-expanded={preview}>{preview?'Hide menu preview':'Preview guest menu'}</Button><Button variant="dark" disabled={busy||floorPending} onClick={async()=>{
        setBusy(true);setError('');
        try{await act('profile',{...state.settings,name:state.name,active:true});activate()}catch(e){setError((e as Error).message)}finally{setBusy(false)}
      }}><Check size={17}/>{busy?'Activating…':'Activate workspace'}</Button></div>{error&&<p className="notice error" role="alert">{error}</p>}
      {preview&&<GuestMenu preview initial={{...state.settings,name:state.name,table:'',categories:state.categories,items:state.items,orders:[]}}/>}
    </section>}
  </div>;
}
