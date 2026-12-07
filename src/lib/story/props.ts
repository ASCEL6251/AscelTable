import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import QRCode from 'qrcode';

type Color=T.ColorRepresentation;
type Point=[number,number,number];
const materials=new Map<Color,T.MeshStandardMaterial>();
const ball=new T.SphereGeometry(1,16,12);
export function material(color:Color){
  let value=materials.get(color);
  if(!value){
    value=new T.MeshStandardMaterial({color,roughness:.76});
    materials.set(color,value);
  }
  return value;
}
function mesh(parent:T.Object3D,geometry:T.BufferGeometry,surface:T.Material,point:Point){
  const part=new T.Mesh(geometry,surface);
  part.position.set(...point);
  part.castShadow=true;
  part.receiveShadow=true;
  parent.add(part);
  return part;
}
export function box(parent:T.Object3D,w:number,h:number,d:number,x:number,y:number,z:number,color:Color){
  return mesh(parent,new T.BoxGeometry(w,h,d),material(color),[x,y,z]);
}
export function roundedBox(parent:T.Object3D,w:number,h:number,d:number,x:number,y:number,z:number,color:Color,radius=.024){
  return mesh(parent,new RoundedBoxGeometry(w,h,d,3,radius),material(color),[x,y,z]);
}
export function cylinder(parent:T.Object3D,top:number,bottom:number,h:number,x:number,y:number,z:number,color:Color){
  return mesh(parent,new T.CylinderGeometry(top,bottom,h,Math.max(top,bottom)>.26?64:24),material(color),[x,y,z]);
}
export function oval(parent:T.Object3D,w:number,h:number,d:number,x:number,y:number,z:number,color:Color){
  const object=mesh(parent,ball,material(color),[x,y,z]);
  object.scale.set(w,h,d);
  return object;
}
export function group(parent:T.Object3D,x=0,y=0,z=0){
  const value=new T.Group();
  value.position.set(x,y,z);
  parent.add(value);
  return value;
}
export function screen(parent:T.Object3D,width:number,height:number,title:string,lines:string[],accent='#acdcc0'){
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=Math.round(512*height/width);
  const context=canvas.getContext('2d');
  if(!context)throw new Error('Screen drawing is unavailable');
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;
  const face=new T.Mesh(new T.PlaneGeometry(width,height),new T.MeshBasicMaterial({map:texture,toneMapped:false}));
  face.position.z=.019;
  box(parent,width+.035,height+.035,.035,0,0,0,'#101d18');
  parent.add(face);
  function write(heading:string,rows:string[]){
    const w=canvas.width,h=canvas.height;
    context!.fillStyle='#15362c';context!.fillRect(0,0,w,h);
    context!.fillStyle=accent;context!.fillRect(0,0,w,Math.max(6,h*.025));
    const head=Math.min(62,h*.155);
    context!.font='700 '+head+'px sans-serif';context!.fillStyle='#f7f8ed';
    context!.fillText(heading,w*.083,h*.21,w*.84);
    const size=Math.min(46,h*.135);
    context!.font='600 '+size+'px sans-serif';
    rows.forEach((line,i)=>{
      const y=h*(.35+i*.17);
      context!.fillStyle=i===0?'#2a5a45':'#214437';context!.fillRect(w*.074,y,w*.852,h*.125);
      context!.fillStyle=i===0?accent:'#f0f3e9';context!.fillText(line,w*.105,y+h*.088,w*.78);
    });
    texture.needsUpdate=true;
  }
  write(title,lines);
  return write;
}
export function meal(parent:T.Object3D,x:number,y:number,z:number){
  const plate=group(parent,x,y,z);
  const rim=new T.LatheGeometry([
    new T.Vector2(0,-.004),new T.Vector2(.082,-.004),new T.Vector2(.098,.002),new T.Vector2(.144,.012),
    new T.Vector2(.165,.024),new T.Vector2(.166,.027),new T.Vector2(.148,.026),new T.Vector2(.102,.011),new T.Vector2(0,.01),
  ],48);
  mesh(plate,rim,material('#e8e4d2'),[0,0,0]);
  for(const [i,[x,z]] of [[-.07,.021],[-.035,-.04],[.00,.038],[.036,-.018],[.064,.031],[.047,.065],[-.033,.06],[.015,-.066],[.067,-.055],[-.071,-.027],[.008,.006]].entries()){
    const gnocchi=oval(plate,.026,.013,.019,x,.024,z,i%3===0?'#bd8751':'#d4ab65');
    gnocchi.rotation.y=i*.83;
  }
  for(const [i,[x,z]] of [[-.028,.001],[.036,.027],[.005,-.038]].entries()){
    const leaf=oval(plate,.008,.0015,.027,x,.037,z,'#596945');
    leaf.rotation.y=i*1.92;
  }
  return plate;
}
export function qrPlacard(parent:T.Object3D){
  const canvas=document.createElement('canvas');
  canvas.width=256;canvas.height=300;
  const context=canvas.getContext('2d');
  if(!context)throw new Error('The table placard is unavailable');
  const qr=QRCode.create(location.origin+'/#experience',{errorCorrectionLevel:'M'}).modules;
  context.fillStyle='#fffdf3';context.fillRect(0,0,256,300);
  context.fillStyle='#213d30';
  context.font='700 24px sans-serif';
  context.fillText('TABLE 07',73,37);
  const cell=Math.floor(210/qr.size),start=Math.round((256-qr.size*cell)/2);
  for(let y=0;y<qr.size;y++)for(let x=0;x<qr.size;x++){
    if(qr.get(y,x))context.fillRect(start+x*cell,58+y*cell,cell,cell);
  }
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  const card=new T.Mesh(new T.PlaneGeometry(.157,.184),new T.MeshBasicMaterial({map:texture,toneMapped:false}));
  card.position.z=.004;
  parent.add(card);
  roundedBox(parent,.164,.191,.006,0,0,0,'#eae5cf',.003);
}
function roundedSurface(width:number,height:number,radius:number){
  const shape=new T.Shape();
  const x=-width/2,y=-height/2;
  shape.moveTo(x+radius,y);
  shape.lineTo(x+width-radius,y);shape.quadraticCurveTo(x+width,y,x+width,y+radius);
  shape.lineTo(x+width,y+height-radius);shape.quadraticCurveTo(x+width,y+height,x+width-radius,y+height);
  shape.lineTo(x+radius,y+height);shape.quadraticCurveTo(x,y+height,x,y+height-radius);
  shape.lineTo(x,y+radius);shape.quadraticCurveTo(x,y,x+radius,y);
  const geometry=new T.ShapeGeometry(shape,7);
  const positions=geometry.getAttribute('position'),uv=geometry.getAttribute('uv');
  for(let i=0;i<positions.count;i++)uv.setXY(i,positions.getX(i)/width+.5,positions.getY(i)/height+.5);
  return geometry;
}

type PhoneView='scan'|'menu'|'checkout'|'sent'|'standby'|'cooking'|'ready';
const chefActionTop=620;
export const chefActionY=.148*(.5-(chefActionTop+32.5)/810);
export function smartphone(parent:T.Object3D,view:PhoneView){
  const w=.073,h=.148;
  mesh(parent,new RoundedBoxGeometry(w+.005,h+.005,.007,3,.003),material('#212721'),[0,0,0]);
  const glass=roundedSurface(w,h,.008);
  const pixels=document.createElement('canvas');
  pixels.width=400;pixels.height=810;
  const context=pixels.getContext('2d');
  if(!context)throw new Error('The phone interface is unavailable');
  const ctx=context;
  const texture=new T.CanvasTexture(pixels);
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  const display=new T.Mesh(glass,new T.MeshBasicMaterial({map:texture,toneMapped:false}));
  display.position.z=.0037;
  parent.add(display);
  function rect(x:number,y:number,width:number,height:number,radius:number,color:string){
    ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,width,height,radius);ctx.fill();
  }
  function text(value:string,x:number,y:number,size:number,color='#1c3328',weight=600){
    ctx.font=weight+' '+size+'px sans-serif';ctx.fillStyle=color;ctx.fillText(value,x,y);
  }
  function draw(current:PhoneView){
    ctx.fillStyle='#e8ebe0';ctx.fillRect(0,0,400,810);
    text('9:41',25,29,19);text('‒▰',340,29,16);
    rect(151,15,98,19,10,'#171f1a');
    text('ASCELSTACK TABLE',24,79,13,'#4e6957',700);
    const entries:Record<PhoneView,[string,string,string,string]>={
      scan:['Scan table QR','Juniper House · Table 07','Opening the dine-in menu','Open menu'],
      menu:['Juniper House','Table 07 · Dine in','Brown butter gnocchi','Add to order'],
      checkout:['Your order','Table 07 · Review','1 × Brown butter gnocchi','Place order'],
      sent:['Order sent','Table 07 · Order #107','Brown butter gnocchi','Track order'],
      cooking:['Kitchen','Order #107 · Table 07','Brown butter gnocchi','Mark ready'],
      ready:['Kitchen','Order #107 · Table 07','Handoff at the kitchen counter','Ready to serve'],
      standby:['Kitchen','Juniper House','Waiting for the next ticket','Orders'],
    };
    const [title,detail,dish,action]=entries[current];
    text(title,24,132,39,'#1d382a',700);
    text(detail,24,169,20,'#537262');
    if(current==='scan'){
      rect(24,201,352,365,21,'#263b31');
      for(const [x,y,dx,dy] of [[89,270,1,1],[310,270,-1,1],[89,485,1,-1],[310,485,-1,-1]]){
        ctx.strokeStyle='#d9efbd';ctx.lineWidth=7;ctx.beginPath();
        ctx.moveTo(x+dx*39,y);ctx.lineTo(x,y);ctx.lineTo(x,y+dy*39);ctx.stroke();
      }
      text('Align with the table card',58,631,23,'#5e7465');
    }else if(current==='menu'||current==='checkout'){
      rect(24,201,352,228,20,'#32483a');
      ctx.fillStyle='#e6d6b3';ctx.beginPath();ctx.ellipse(200,314,108,78,0,0,Math.PI*2);ctx.fill();
      const spots=[[140,304],[183,283],[222,309],[254,334],[169,344],[215,354],[240,277]];
      for(const [i,[x,y]] of spots.entries()){
        ctx.fillStyle=i%2?'#b67b36':'#cd9250';ctx.beginPath();ctx.ellipse(x,y,22,12,i*.29,0,Math.PI*2);ctx.fill();
      }
      ctx.fillStyle='#476147';ctx.beginPath();ctx.ellipse(205,303,32,7,-.42,0,Math.PI*2);ctx.fill();
      text(dish,25,475,24,'#22372a',700);text('Sage, parmesan and lemon',25,508,18,'#537262');
      text('$18.00',25,552,25,'#22372a',700);
    }else{
      rect(24,211,352,76,13,'#dee9d9');
      text(current==='cooking'?'●  Preparing':current==='ready'?'●  Ready':current==='standby'?'●  Standby':'●  Received',43,259,26,'#2f5f41',700);
      rect(24,312,352,130,13,'#ffffff');
      text(dish,43,366,dish.length>27?18:23,'#22372a',700);
      text('1 dish  ·  Dine in',43,411,20,'#5e7465');
    }
    const actionTop=current==='standby'||current==='cooking'||current==='ready'?chefActionTop:696;
    rect(24,actionTop,352,65,16,'#244c38');text(action,48,actionTop+41,23,'#f4f6e9',700);
    rect(143,787,114,5,3,'#405347');texture.needsUpdate=true;
  }
  draw(view);
  return draw;
}

export function officeDashboard(parent:T.Object3D){
  const w=.77,h=.45;
  const canvas=document.createElement('canvas');
  canvas.width=960;canvas.height=560;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error('The dashboard interface is unavailable');
  const texture=new T.CanvasTexture(canvas);
  texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  const face=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:texture,toneMapped:false}));
  face.position.z=.015;
  parent.add(face);
  function draw(sales:boolean,newOrder:boolean){
    const text=(value:string,x:number,y:number,size:number,color:string,weight=600)=>{
      ctx!.fillStyle=color;ctx!.font=weight+' '+size+'px sans-serif';ctx!.fillText(value,x,y);
    };
    ctx!.fillStyle='#eef0e7';ctx!.fillRect(0,0,960,560);
    ctx!.fillStyle='#203b2d';ctx!.fillRect(0,0,187,560);
    text('Juniper House',18,52,23,'#f4f2e8',700);
    ['Overview','Floor plan','Orders','Menu','Staff'].forEach((label,i)=>text(label,28,108+i*47,19,i===0?'#d4eab9':'#b1c7b8'));
    text('Service overview',216,58,37,'#223b2d',700);
    for(const [i,[label,value]] of [
      ['Sales tonight',sales?'$1,846.00':'$1,828.00'],['Orders served',sales?'24':'23'],['Occupied',sales?'4 / 8':'5 / 8'],
    ].entries()){
      const x=217+i*239;
      ctx!.fillStyle='#ffffff';ctx!.fillRect(x,83,217,105);
      text(label,x+13,112,19,'#577364');text(value,x+13,157,30,'#254a39',700);
    }
    ctx!.fillStyle='#ffffff';ctx!.fillRect(217,210,457,312);ctx!.fillRect(695,210,217,312);
    text('Sales by hour',240,251,25,'#2b4e3a',700);
    for(const [i,height] of [29,53,78,65,104,151,119,173].entries()){
      ctx!.fillStyle=i===7?'#387755':'#a7c5a6';ctx!.fillRect(243+i*49,472-height,31,height);
    }
    text(newOrder&&!sales?'New order':'Table activity',714,251,23,'#2b4e3a',700);
    text(newOrder&&!sales?'#107 · Table 07':'Table 07 served',714,307,18,'#426453');
    text('Kitchen online',714,347,18,'#426453');
    texture.needsUpdate=true;
  }
  draw(false,false);
  return draw;
}
