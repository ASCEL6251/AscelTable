import { lazy,Suspense,useEffect,useId,useRef,useState } from 'react';
import { Box, Copy, Grid2X2, Hand, LayoutGrid, Maximize2, Minimize2, Minus, Plus, Redo2, RotateCw, SlidersHorizontal, Trash2, Undo2 } from 'lucide-react';
import { newId,post } from '../lib/client';
import { isTable,type Fixture,type Layout,type Snapshot } from '../lib/model';
import { Button } from './Ui';
import { FloorPalette,fixtureLabels,tableShapes } from './FloorPalette';
const Plan2D=lazy(()=>import('./Plan2D'));
const Restaurant3D=lazy(()=>import('./Restaurant3D'));
type Point={x:number;y:number};
type Frame={past:Layout[];current:Layout;future:Layout[]};
export default function FloorEditor({workspace,state,readonly=false,onTable,shown=true,primary=false,refresh,onPending}:{workspace:string;state:Snapshot;readonly?:boolean;onTable?:(id:string)=>void;shown?:boolean;primary?:boolean;refresh:()=>Promise<unknown>;onPending?:(pending:boolean)=>void}){
  const [frame,setFrame]=useState<Frame>({past:[],current:state.layout,future:[]});
  const [selected,setSelected]=useState(''),[view,setView]=useState('2D'),[perspective,setPerspective]=useState(false);
  const [zoom,setZoom]=useState(1),[pan,setPan]=useState(false),[snap,setSnap]=useState(true);
  const [section,setSection]=useState(state.layout.sections[0]),[newSection,setNewSection]=useState('');
  const [inspector,setInspector]=useState(false),[fullscreen,setFullscreen]=useState<'native'|'expanded'|null>(null);
  const [fitVersion,setFitVersion]=useState(0);
  const editorRef=useRef<HTMLElement>(null),fullscreenButton=useRef<HTMLButtonElement>(null);
  const inspectorId=useId();
  const [dimensions,setDimensions]=useState({width:state.layout.width,depth:state.layout.depth});
  const [error,setError]=useState(''),[saving,setSaving]=useState(false),[mounted,setMounted]=useState(false);
  const version=useRef(state.layout_version),saved=useRef(state.layout),desired=useRef(state.layout),working=useRef(false),failure=useRef(''),lastRemote=useRef(state.layout_version);
  const layout=frame.current,focus=layout.objects.find(x=>x.id===selected);
  const table=state.tables.find(t=>t.id===selected);
  const orders=state.orders.filter(order=>order.table_id===selected&&order.status!=='Served');
  const pending=layout!==saved.current||saving;
  const saveStatus=error?'Unsaved changes':saving?'Saving layout…':pending?'Changes pending':'All changes saved';

  useEffect(()=>{setMounted(true)},[]);
  useEffect(()=>{
    const sync=()=>{
      if(document.fullscreenElement===editorRef.current)setFullscreen('native');
      else setFullscreen(mode=>mode==='native'?null:mode);
    };
    document.addEventListener('fullscreenchange',sync);
    return()=>document.removeEventListener('fullscreenchange',sync);
  },[]);
  useEffect(()=>{
    if(!shown&&fullscreen)void leaveFullscreen();
  },[shown,fullscreen]);
  useEffect(()=>{
    if(fullscreen!=='expanded')return;
    const previous=document.body.style.overflow;
    document.body.style.overflow='hidden';
    function containFocus(event:KeyboardEvent){
      if(event.defaultPrevented)return;
      if(event.key==='Escape'){event.preventDefault();void leaveFullscreen();return}
      if(event.key!=='Tab')return;
      const controls=Array.from(editorRef.current?.querySelectorAll<HTMLElement>(
        'button:enabled,input:enabled,select:enabled,a[href]',
      )??[]).filter(control=>control.getClientRects().length);
      const first=controls[0],last=controls.at(-1);
      if(event.shiftKey&&document.activeElement===first&&last){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&document.activeElement===last&&first){event.preventDefault();first.focus()}
    }
    document.addEventListener('keydown',containFocus);
    return()=>{
      document.body.style.overflow=previous;
      document.removeEventListener('keydown',containFocus);
    };
  },[fullscreen]);
  async function leaveFullscreen(){
    if(document.fullscreenElement===editorRef.current)await document.exitFullscreen().catch(()=>{});
    setFullscreen(null);
    if(shown)fullscreenButton.current?.focus({preventScroll:true});
  }
  async function toggleFullscreen(){
    if(fullscreen)return leaveFullscreen();
    try{
      if(editorRef.current?.requestFullscreen){
        await editorRef.current.requestFullscreen();
        setFullscreen('native');
        return;
      }
    }catch{}
    setFullscreen('expanded');
  }
  useEffect(()=>{onPending?.(pending)},[pending,onPending]);
  useEffect(()=>{
    if(state.layout_version<=lastRemote.current)return;
    lastRemote.current=state.layout_version;
    if(!working.current&&desired.current===saved.current&&state.layout_version>version.current){
      version.current=state.layout_version;saved.current=state.layout;desired.current=state.layout;
      setDimensions({width:state.layout.width,depth:state.layout.depth});
      setFrame({past:[],current:state.layout,future:[]});
    }
  },[state.layout,state.layout_version]);
  useEffect(()=>{
    if(!pending)return;
    const warn=(event:BeforeUnloadEvent)=>event.preventDefault();
    window.addEventListener('beforeunload',warn);
    return()=>window.removeEventListener('beforeunload',warn);
  },[pending]);
  async function flush(){
    if(working.current||desired.current===saved.current||failure.current)return;
    working.current=true;setSaving(true);
    try{
      while(desired.current!==saved.current){
        const next=desired.current;
        const result=await post<{version:number}>('/api/workspaces/'+workspace+'/layout',{layout:next,version:version.current});
        version.current=result.version;saved.current=next;
      }
      void refresh().catch(()=>{});
    }catch(e){failure.current=(e as Error).message;setError(failure.current)}
    finally{working.current=false;setSaving(false)}
  }
  useEffect(()=>{
    desired.current=layout;
    if(readonly||layout===saved.current)return;
    const timer=setTimeout(()=>void flush(),450);
    return()=>clearTimeout(timer);
  },[layout,readonly]);
  function commit(next:Layout){
    failure.current='';setError('');
    setFrame(prev=>({past:[...prev.past.slice(-39),prev.current],current:next,future:[]}));
  }
  function jump(direction:'undo'|'redo'){
    failure.current='';setError('');
    setFrame(prev=>direction==='undo'&&prev.past.length
      ?{past:prev.past.slice(0,-1),current:prev.past.at(-1)!,future:[prev.current,...prev.future]}
      :direction==='redo'&&prev.future.length?{past:[...prev.past,prev.current],current:prev.future[0],future:prev.future.slice(1)}:prev);
  }
  function select(id:string){
    setSelected(id);
    if(id)setInspector(true);
  }
  function update(id:string,patch:Partial<Fixture>){commit({...layout,objects:layout.objects.map(o=>o.id===id?{...o,...patch}:o)})}
  function nextLabel(){
    let i=1;
    while(layout.objects.some(o=>o.label==='T'+String(i).padStart(2,'0')))i++;
    return 'T'+String(i).padStart(2,'0');
  }
  function add(kind:Fixture['kind'],position?:Point,duplicate?:Fixture){
    if(readonly||layout.objects.length>=350)return;
    const id=newId();
    const tableKind=isTable(kind);
    const sizes={round:[1.1,1.1],square:[1.1,1.1],rectangle:[1.8,1.1],chair:[.4,.4],wall:[2.4,.18],partition:[1.9,.18],entrance:[1,.3],exit:[1,.3],counter:[2.4,.65],kitchen:[2,1.2]};
    const [w,h]=sizes[kind];
    const positions=[[.5,.5],[.35,.5],[.65,.5],[.5,.32],[.5,.68],[.2,.5],[.8,.5]];
    const defaultSpot=positions.map(([x,y])=>({x:Math.round(layout.width*x*4)/4,y:Math.round(layout.depth*y*4)/4}))
      .find(p=>layout.objects.every(o=>Math.abs(o.x-p.x)>(o.w+w)/2||Math.abs(o.y-p.y)>(o.h+h)/2));
    const point=position??defaultSpot??{x:layout.width/2,y:layout.depth/2};
    const label=tableKind?nextLabel():fixtureLabels[kind];
    const base:Fixture={id,kind,...point,w,h,angle:0,label,seats:kind==='rectangle'?6:tableKind?4:0,section:layout.sections.includes(section)?section:layout.sections[0],material:tableKind?'#79553e':'#536752'};
    const obj=duplicate?{...duplicate,id,x:Math.min(layout.width,duplicate.x+.5),y:Math.min(layout.depth,duplicate.y+.5),label:tableKind?label:duplicate.label.slice(0,95)+' copy'}:base;
    commit({...layout,objects:[...layout.objects,obj]});
    select(id);
  }
  function resizeRoom(){
    const {width,depth}=dimensions;
    if(width<2||depth<2||width>100||depth>100)return;
    commit({...layout,width,depth,objects:layout.objects.map(o=>({...o,x:Math.min(o.x,width),y:Math.min(o.y,depth)}))});
  }
  const Title=primary?'h1':'h2';
  return <section className={'editor card'+(primary?' editor-primary':'')+(fullscreen==='expanded'?' editor-expanded':'')} ref={editorRef} aria-label="Floor plan editor">
    <div className="editor-head">
      <div className="editor-title"><Title>{primary?'Floor plan':'Dining room'}</Title><p className="muted">{layout.width} × {layout.depth} m · {layout.objects.filter(o=>isTable(o.kind)).length} tables</p></div>
      <div className="editor-actions">
        <div className="segmented" role="group" aria-label="Floor plan view"><button aria-pressed={view==='2D'} onClick={()=>setView('2D')}><LayoutGrid size={16}/> 2D Floor Plan</button><button aria-pressed={view==='3D'} onClick={()=>setView('3D')}><Box size={16}/> 3D Restaurant View</button></div>
        <Button aria-controls={inspectorId} aria-expanded={inspector} onClick={()=>setInspector(!inspector)}><SlidersHorizontal size={16}/> Properties</Button>
        <button type="button" ref={fullscreenButton} className="button button-quiet" aria-pressed={!!fullscreen} onClick={()=>void toggleFullscreen()}>
          {fullscreen?<Minimize2 size={16}/>:<Maximize2 size={16}/>}
          <span>{fullscreen?'Exit fullscreen':'Fullscreen'}</span>
        </button>
      </div>
    </div>
    {view==='2D'&&!readonly&&<FloorPalette add={add} disabled={layout.objects.length>=350}/>}
    <div className="editor-tools row wrap">
      {view==='2D'?<>
        {!readonly&&<><Button aria-label="Undo" disabled={!frame.past.length} onClick={()=>jump('undo')}><Undo2 size={17}/></Button><Button aria-label="Redo" disabled={!frame.future.length} onClick={()=>jump('redo')}><Redo2 size={17}/></Button><Button onClick={()=>setSnap(!snap)} aria-pressed={snap}><Grid2X2 size={16}/> Snap</Button></>}
        <Button onClick={()=>setPan(!pan)} aria-pressed={pan}><Hand size={16}/> Pan</Button><Button aria-label="Zoom out" onClick={()=>setZoom(Math.max(.45,zoom-.2))}><Minus size={17}/></Button><Button aria-label="Fit plan" title="Fit plan" onClick={()=>{setZoom(1);setFitVersion(n=>n+1)}}>{Math.round(zoom*100)}%</Button><Button aria-label="Zoom in" onClick={()=>setZoom(Math.min(3,zoom+.2))}><Plus size={17}/></Button>
      </>:<div className="segmented" role="group" aria-label="Camera view"><button aria-pressed={!perspective} onClick={()=>setPerspective(false)}>Isometric</button><button aria-pressed={perspective} onClick={()=>setPerspective(true)}>Perspective</button></div>}
      {!readonly&&<span className={'save-indicator'+(error?' invalid':'')} role="status">{saveStatus}</span>}
    </div>
    {error&&<div className="notice error row wrap" role="alert"><span>{error}</span><Button onClick={()=>{failure.current='';setError('');void flush()}}>Retry save</Button><Button onClick={async()=>{try{const remote=await refresh() as Snapshot;version.current=remote.layout_version;saved.current=remote.layout;desired.current=remote.layout;failure.current='';setError('');setFrame({past:[],current:remote.layout,future:[]});setDimensions({width:remote.layout.width,depth:remote.layout.depth})}catch(e){setError((e as Error).message)}}}>Load saved version</Button></div>}
    <div className={'editor-grid'+(inspector?' has-inspector':'')}>
      <div className="editor-stage">
        {shown&&mounted?<Suspense fallback={<div className="plan-canvas skeleton" role="status">Loading floor plan…</div>}>
          {view==='2D'?<Plan2D layout={layout} tables={state.tables} selected={selected} select={select} update={update} zoom={zoom} pan={pan} snap={snap} fitVersion={fitVersion} readonly={readonly} add={add}/>:<Restaurant3D layout={layout} tables={state.tables} selected={selected} select={select} perspective={perspective}/>}
        </Suspense>:<div className="plan-canvas skeleton">Loading floor plan…</div>}
        <div className="plan-legend"><span><i></i> Available</span><span><i></i> Occupied</span>{view==='3D'&&<span>Drag to orbit · Scroll to zoom · Right drag to pan</span>}</div>
      </div>
      <aside id={inspectorId} className="editor-inspector form-stack" aria-label="Floor plan properties" hidden={!inspector}>
        <label>Floor objects<select value={focus?.id??''} onChange={e=>select(e.target.value)}>
          <option value="">Room settings</option>
          {['Tables','Furniture and fixtures'].map((label,index)=>{
            const objects=layout.objects.filter(o=>isTable(o.kind)===(index===0));
            return objects.length>0&&<optgroup key={label} label={label}>{objects.map(o=><option key={o.id} value={o.id}>{o.label} · {o.section}</option>)}</optgroup>;
          })}
        </select></label>
        {focus?<>
          <div className="row between"><h3>{focus.label}</h3>{table&&<span className={'status '+(table.visit_id?'status-preparing':'')}>{table.visit_id?'Occupied':'Available'}</span>}</div>
          {orders.map(o=><div className="inspector-order" key={o.id}><strong>#{o.number} · {o.status}</strong>{o.lines.map((line,i)=><small key={i}>{line.qty}× {line.name}</small>)}</div>)}
          {table&&onTable&&<Button onClick={async()=>{if(fullscreen)await leaveFullscreen();onTable(table.id)}}>Open table</Button>}
          {!readonly&&<ObjectFields key={focus.id} fixture={focus} layout={layout} update={patch=>update(focus.id,patch)} duplicate={()=>add(focus.kind,undefined,focus)} remove={()=>{commit({...layout,objects:layout.objects.filter(o=>o.id!==selected)});setSelected('')}}/>}
        </>:!readonly&&<>
          <h3>Room settings</h3><div className="form-pair"><label>Width (m)<input type="number" min="2" max="100" step=".1" value={dimensions.width} onChange={e=>setDimensions({...dimensions,width:+e.target.value})}/></label><label>Depth (m)<input type="number" min="2" max="100" step=".1" value={dimensions.depth} onChange={e=>setDimensions({...dimensions,depth:+e.target.value})}/></label></div><Button onClick={resizeRoom}>Apply dimensions</Button>
          <label>Floor material color<input type="color" value={layout.floor} onChange={e=>commit({...layout,floor:e.target.value})}/></label>
          <label>Dining section for new objects<select value={layout.sections.includes(section)?section:layout.sections[0]} onChange={e=>setSection(e.target.value)}>{layout.sections.map(s=><option key={s}>{s}</option>)}</select></label>
          <form className="form-stack" onSubmit={e=>{e.preventDefault();const name=newSection.trim();if(name&&!layout.sections.includes(name)){commit({...layout,sections:[...layout.sections,name]});setSection(name);setNewSection('')}}}><label>New section<input value={newSection} onChange={e=>setNewSection(e.target.value)} maxLength={100}/></label><Button type="submit" disabled={!newSection.trim()||layout.sections.includes(newSection.trim())}>Add section</Button></form>
        </>}
      </aside>
    </div>
  </section>
}
function ObjectFields({fixture:o,layout,update,duplicate,remove}:{fixture:Fixture;layout:Layout;update:(patch:Partial<Fixture>)=>void;duplicate:()=>void;remove:()=>void}){
  const [name,setName]=useState(o.label);
  useEffect(()=>setName(o.label),[o.label]);
  return <div className="form-stack">
    <label>{isTable(o.kind)?'Table number':'Object name'}<input value={name} maxLength={100} onChange={e=>setName(e.target.value)} onBlur={()=>{if(name.trim()&&name.trim()!==o.label)update({label:name.trim()});else setName(o.label)}} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>
    {isTable(o.kind)&&<label>Table shape<select value={o.kind} onChange={e=>{
      const kind=e.target.value as typeof tableShapes[number];
      update({kind,w:kind==='rectangle'?Math.min(100,Math.max(o.w,o.h*1.55)):o.h});
    }}>{tableShapes.map(kind=><option key={kind} value={kind}>{fixtureLabels[kind]}</option>)}</select></label>}
    <label>Section<select value={o.section} onChange={e=>update({section:e.target.value})}>{layout.sections.map(s=><option key={s}>{s}</option>)}</select></label>
    <div className="form-pair"><NumberField label="X (m)" value={o.x} min={0} max={layout.width} change={x=>update({x})}/><NumberField label="Y (m)" value={o.y} min={0} max={layout.depth} change={y=>update({y})}/></div>
    {o.kind==='round'||o.kind==='square'?
      <NumberField label={o.kind==='round'?'Diameter (m)':'Side length (m)'} value={o.w} min={.15} max={100} change={size=>update({w:size,h:size})}/>
      :<div className="form-pair"><NumberField label="Width (m)" value={o.w} min={.15} max={100} change={w=>update({w})}/><NumberField label="Depth (m)" value={o.h} min={.15} max={100} change={h=>update({h})}/></div>}
    <div className="form-pair"><NumberField label="Rotation (°)" value={o.angle} min={-360} max={360} change={angle=>update({angle})}/>{isTable(o.kind)&&<NumberField label="Seats" value={o.seats} min={1} max={50} change={seats=>update({seats:Math.round(seats)})}/>}</div>
    <label>Furniture material color<input type="color" value={o.material} onChange={e=>update({material:e.target.value})}/></label>
    <div className="row wrap"><Button aria-label="Rotate object" onClick={()=>update({angle:(o.angle+45)%360})}><RotateCw size={17}/></Button><Button aria-label="Duplicate object" onClick={duplicate}><Copy size={17}/></Button><Button className="button-danger" aria-label="Remove object" onClick={remove}><Trash2 size={17}/></Button></div>
  </div>;
}
function NumberField({label,value,min,max,change}:{label:string;value:number;min:number;max:number;change:(value:number)=>void}){
  const rounded=Math.round(value*100)/100;
  const display=String(rounded);
  const [draft,setDraft]=useState(display);
  useEffect(()=>setDraft(display),[display]);
  return <label>{label}<input type="number" min={min} max={max} step="any" value={draft}
    onChange={e=>setDraft(e.target.value)}
    onBlur={()=>{
      const next=Number(draft);
      if(draft&&Number.isFinite(next)&&next>=min&&next<=max&&next!==rounded)change(next);
      else setDraft(display);
    }}
    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/></label>;
}
