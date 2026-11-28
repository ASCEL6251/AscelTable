import { useEffect,useRef,useState,type DragEvent } from 'react';
import { Stage, Layer, Group, Rect, Circle, Line, Text, Transformer } from 'react-konva';
import Konva from 'konva';
import { fixtureDragType } from './FloorPalette';
import { isTable,kinds,type Fixture,type Layout,type Table } from '../lib/model';
type Props={layout:Layout;tables:Table[];selected:string;select:(id:string)=>void;update:(id:string,patch:Partial<Fixture>)=>void;zoom:number;pan:boolean;snap:boolean;readonly:boolean;fitVersion:number;add:(kind:Fixture['kind'],position:{x:number;y:number})=>void};
const chairPlaces=(o:Fixture)=>Array.from({length:o.seats},(_,i)=>{
  const t=i/Math.max(1,o.seats)*Math.PI*2;
  return {x:Math.sin(t)*(o.w/2+.22),y:Math.cos(t)*(o.h/2+.22),rotation:180-t*180/Math.PI};
});
export default function Plan2D({layout,tables,selected,select,update,zoom,pan,snap,readonly,fitVersion,add}:Props){
  const box=useRef<HTMLDivElement>(null), transformer=useRef<Konva.Transformer>(null),nodes=useRef<Record<string,Konva.Group|null>>({});
  const [size,setSize]=useState({width:680,height:450}),[position,setPosition]=useState({x:0,y:0});
  const [dropPoint,setDropPoint]=useState<{x:number;y:number}|null>(null);
  useEffect(()=>setPosition({x:0,y:0}),[fitVersion]);
  useEffect(()=>{
    const current=box.current;
    if(!current)return;
    const ro=new ResizeObserver(entries=>{const rect=entries[0].contentRect;setSize({width:rect.width,height:rect.height})});
    ro.observe(current);return()=>ro.disconnect();
  },[]);
  useEffect(()=>{
    const node=nodes.current[selected];
    transformer.current?.nodes(node&&!pan&&!readonly?[node]:[]);
  },[selected,pan,readonly,layout.objects.length]);
  const selectedShape=layout.objects.find(object=>object.id===selected)?.kind;
  const fixedRatio=selectedShape==='round'||selectedShape==='square';
  const scale=Math.max(.1,Math.min((size.width-30)/layout.width,(size.height-30)/layout.depth)*zoom);
  const origin={x:(size.width-layout.width*scale)/2+position.x,y:(size.height-layout.depth*scale)/2+position.y};
  const grid=Math.max(1,Math.ceil(13/scale));
  const point=(v:number,max:number)=>Math.max(0,Math.min(max,snap?Math.round(v*4)/4:Math.round(v*100)/100));
  function locateDrop(event:DragEvent<HTMLDivElement>){
    const bounds=event.currentTarget.getBoundingClientRect();
    const x=(event.clientX-bounds.left-origin.x)/scale;
    const y=(event.clientY-bounds.top-origin.y)/scale;
    return x>=0&&x<=layout.width&&y>=0&&y<=layout.depth
      ?{x:point(x,layout.width),y:point(y,layout.depth)}:null;
  }
  function acceptDrag(event:DragEvent<HTMLDivElement>){
    return !readonly&&layout.objects.length<350&&event.dataTransfer.types.includes(fixtureDragType);
  }
  const renderFixture=(o:Fixture)=>{
    const table=isTable(o.kind), occupied=tables.find(t=>t.id===o.id)?.visit_id;
    const fill=table?occupied?'#b8c9a0':'#d9c8a8':o.material;
    const stroke=selected===o.id?'#3b674e':table?occupied?'#5c7959':'#ac997c':'#665d50';
    const face=o.kind==='round'?<Circle radius={o.w*scale/2} scaleY={o.h/o.w} fill={fill} stroke={stroke} strokeWidth={1.5}/>:<Rect x={-o.w*scale/2} y={-o.h*scale/2} width={o.w*scale} height={o.h*scale} cornerRadius={o.kind==='wall'?0:4} fill={fill} stroke={stroke} strokeWidth={1.5}/>;
    return <Group key={o.id} ref={node=>{nodes.current[o.id]=node}} x={o.x*scale} y={o.y*scale} rotation={o.angle} draggable={!pan&&!readonly}
      onClick={e=>{e.cancelBubble=true;select(o.id)}} onTap={e=>{e.cancelBubble=true;select(o.id)}}
      onDragEnd={e=>{
        e.cancelBubble=true;
        const x=point(e.target.x()/scale,layout.width),y=point(e.target.y()/scale,layout.depth);
        e.target.position({x:x*scale,y:y*scale});
        if(x!==o.x||y!==o.y)update(o.id,{x,y});
        select(o.id);
      }}
      onTransformEnd={()=>{
        const node=nodes.current[o.id];
        if(!node)return;
        const w=Math.max(.15,Math.min(100,o.w*node.scaleX()));
        const h=Math.max(.15,Math.min(100,o.h*node.scaleY()));
        node.scale({x:1,y:1});
        update(o.id,{x:point(node.x()/scale,layout.width),y:point(node.y()/scale,layout.depth),w:Math.round(w*100)/100,h:Math.round(h*100)/100,angle:Math.round(node.rotation()%360)});
      }}>
      {table&&chairPlaces({...o,seats:Math.min(o.seats,16)}).map((c,i)=><Rect key={i} x={c.x*scale} y={c.y*scale} rotation={c.rotation} width={scale*.35} height={scale*.24} offsetX={scale*.175} offsetY={scale*.12} fill={occupied?'#a2b487':'#ccbb99'} cornerRadius={2} listening={false}/>)}
      {face}
      {(table||o.w*scale>55)&&<Text text={o.label} x={-o.w*scale/2} y={-7} width={o.w*scale} align="center" height={16} ellipsis wrap="none" fill={table?'#26352a':'#fff'} fontFamily="DM Sans, sans-serif" fontStyle="bold" fontSize={Math.min(14,Math.max(8,scale*.25))} listening={false}/>}
    </Group>;
  };
  return <div className={'plan-canvas'+(pan?' panning':'')} ref={box} aria-label="Floor plan canvas"
    onDragOver={event=>{
      if(!acceptDrag(event))return;
      event.preventDefault();
      const target=locateDrop(event);
      event.dataTransfer.dropEffect=target?'copy':'none';
      setDropPoint(previous=>previous?.x===target?.x&&previous?.y===target?.y?previous:target);
    }}
    onDragLeave={event=>{if(!(event.relatedTarget instanceof Node)||!event.currentTarget.contains(event.relatedTarget))setDropPoint(null)}}
    onDrop={event=>{
      setDropPoint(null);
      if(!acceptDrag(event))return;
      event.preventDefault();
      const target=locateDrop(event);
      const kind=kinds.find(k=>k===event.dataTransfer.getData(fixtureDragType));
      if(target&&kind)add(kind,target);
    }}>
    <Stage width={size.width} height={size.height} x={origin.x} y={origin.y} draggable={pan} onDragEnd={e=>{if(e.target===e.currentTarget)setPosition(p=>({x:p.x+e.target.x()-origin.x,y:p.y+e.target.y()-origin.y}))}}
      onClick={e=>{if(e.target===e.currentTarget)select('')}} onTap={e=>{if(e.target===e.currentTarget)select('')}}>
      <Layer>
        <Rect width={layout.width*scale} height={layout.depth*scale} fill={layout.floor} stroke="#a3967c" strokeWidth={2} cornerRadius={3} listening={false}/>
        {Array.from({length:Math.floor(layout.width/grid)},(_,i)=>i+1).map(i=><Line key={'x'+i} points={[i*grid*scale,0,i*grid*scale,layout.depth*scale]} stroke="#665c42" opacity={.17} listening={false}/>)}
        {Array.from({length:Math.floor(layout.depth/grid)},(_,i)=>i+1).map(i=><Line key={'y'+i} points={[0,i*grid*scale,layout.width*scale,i*grid*scale]} stroke="#665c42" opacity={.17} listening={false}/>)}
        {layout.objects.map(renderFixture)}
        {dropPoint&&<Group x={dropPoint.x*scale} y={dropPoint.y*scale} listening={false}>
          <Circle radius={14} stroke="#204e3a" strokeWidth={2} fill="#e2eee1" opacity={.9}/>
          <Line points={[-6,0,6,0]} stroke="#204e3a" strokeWidth={2}/>
          <Line points={[0,-6,0,6]} stroke="#204e3a" strokeWidth={2}/>
        </Group>}
        {!readonly&&<Transformer ref={transformer} keepRatio={fixedRatio} enabledAnchors={fixedRatio
          ?['top-left','top-right','bottom-left','bottom-right']
          :['top-left','top-center','top-right','middle-left','middle-right','bottom-left','bottom-center','bottom-right']} flipEnabled={false} borderStroke="#3b674e" anchorStroke="#3b674e" anchorSize={8} rotateAnchorOffset={23} boundBoxFunc={(old,next)=>next.width<10||next.height<10?old:next}/>}
      </Layer>
    </Stage>
  </div>;
}
