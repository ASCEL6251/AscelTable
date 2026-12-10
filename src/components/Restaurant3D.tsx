import { useEffect,useRef,useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { gsap } from 'gsap';
import { isTable,type Layout,type Table } from '../lib/model';
export default function Restaurant3D({layout,tables,select,selected,perspective,focus,focusKey=0,dark=false}:{layout:Layout;tables:Table[];select:(id:string)=>void;selected:string;perspective:boolean;focus?:string;focusKey?:number;dark?:boolean}){
  const mount=useRef<HTMLDivElement>(null), runtime=useRef<{angle:(value:boolean)=>void;paint:(current:Table[],selected:string)=>void;look:(id?:string)=>void}|null>(null);
  const pick=useRef(select),[failed,setFailed]=useState(false);
  pick.current=select;
  useEffect(()=>{
    const host=mount.current;
    if(!host)return;
    let renderer:THREE.WebGLRenderer;
    try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false})}catch{setFailed(true);return}
    const scene=new THREE.Scene();
    scene.background=new THREE.Color(dark?'#16231c':'#dfe6dc');scene.fog=new THREE.Fog(dark?'#16231c':'#dfe6dc',extentOf(layout)*2.2,extentOf(layout)*6);
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFShadowMap;
    renderer.domElement.setAttribute('aria-label','Orbitable 3D restaurant. Select a table from the table list for keyboard access.');
    host.appendChild(renderer.domElement);
    const extent=Math.max(layout.width,layout.depth);
    const left=layout.width/2,top=layout.depth/2;
    const far=Math.max(500,extent*12);
    const perspectiveCamera=new THREE.PerspectiveCamera(40,1,.1,far);
    const isoCamera=new THREE.OrthographicCamera(-1,1,1,-1,.1,far);
    let camera:THREE.PerspectiveCamera|THREE.OrthographicCamera=isoCamera;
    const controls=new OrbitControls<THREE.PerspectiveCamera|THREE.OrthographicCamera>(camera,renderer.domElement);
    controls.target.set(left,0,top);controls.enableDamping=true;controls.minDistance=2;controls.maxDistance=extent*4;
    controls.minZoom=.3;controls.maxZoom=4;controls.maxPolarAngle=Math.PI*.49;
    function resizeView(){
      const {clientWidth:w,clientHeight:h}=host!;
      if(!w||!h)return;
      const aspect=w/h;
      const radius=extent*.63/Math.min(1,aspect);
      perspectiveCamera.aspect=aspect;
      perspectiveCamera.updateProjectionMatrix();
      Object.assign(isoCamera,{left:-radius*aspect,right:radius*aspect,top:radius,bottom:-radius});
      isoCamera.updateProjectionMatrix();
      renderer.setSize(w,h);
    }
    const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
    let tween:gsap.core.Tween|undefined;
    const angle=(value:boolean,animate=true)=>{
      tween?.kill();
      const next=value?perspectiveCamera:isoCamera;
      if(next!==camera){
        next.position.copy(camera.position);
        next.quaternion.copy(camera.quaternion);
        camera=next;
        controls.object=next;
      }
      const coords={x:left+extent*(value?.62:.82),y:extent*(value?.57:.82),z:top+extent*(value?1:.82)};
      if(animate&&!reduced)tween=gsap.to(camera.position,{...coords,duration:.55,onUpdate:()=>controls.update(),ease:'power2.inOut'});
      else{camera.position.set(coords.x,coords.y,coords.z);controls.update()}
    };
    // Fly to one table ("view this spot"); without an id, return to the whole room.
    const look=(id?:string)=>{
      const object=id?layout.objects.find(o=>o.id===id):undefined;
      if(!object){angle(camera===perspectiveCamera);gsap.to(controls.target,{x:left,y:0,z:top,duration:reduced?0:.6,ease:'power2.inOut'});return}
      tween?.kill();
      if(camera!==perspectiveCamera){perspectiveCamera.position.copy(camera.position);camera=perspectiveCamera;controls.object=perspectiveCamera}
      const span=Math.max(object.w,object.h)+2.6;
      const to={x:object.x+span*.9,y:span*.95,z:object.y+span*1.15};
      if(reduced){camera.position.set(to.x,to.y,to.z);controls.target.set(object.x,.6,object.y);controls.update();return}
      gsap.to(controls.target,{x:object.x,y:.6,z:object.y,duration:.8,ease:'power2.inOut'});
      tween=gsap.to(camera.position,{...to,duration:.8,ease:'power2.inOut',onUpdate:()=>controls.update()});
    };
    const sunlight=new THREE.DirectionalLight(0xffeed5,2.4);
    sunlight.position.set(left-extent/2,extent+2,top+extent/2);sunlight.target.position.set(left,0,top);
    sunlight.castShadow=true;sunlight.shadow.mapSize.set(1024,1024);sunlight.shadow.bias=-.0003;
    Object.assign(sunlight.shadow.camera,{left:-extent,right:extent,top:extent,bottom:-extent,far:extent*4});
    scene.add(new THREE.HemisphereLight(0xffffef,0x63765d,2),sunlight,sunlight.target);
    const mat=(color:string)=>new THREE.MeshStandardMaterial({color,roughness:.82});
    function box(group:THREE.Object3D,w:number,h:number,d:number,x:number,y:number,z:number,color:string){
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(color));
      mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);return mesh;
    }
    box(scene,layout.width,.18,layout.depth,left,-.10,top,layout.floor);
    const targets:THREE.Object3D[]=[];
    const indicators=new Map<string,THREE.Mesh<THREE.SphereGeometry,THREE.MeshStandardMaterial>>();
    for(const object of layout.objects){
      const group=new THREE.Group();group.position.set(object.x,0,object.y);group.rotation.y=-object.angle*Math.PI/180;scene.add(group);
      if(isTable(object.kind)){
        group.userData.id=object.id;targets.push(group);
        let surface:THREE.Mesh;
        if(object.kind==='round'){
          surface=new THREE.Mesh(new THREE.CylinderGeometry(object.w/2,object.w/2,.10,28),mat(object.material));
          surface.scale.z=object.h/object.w;surface.position.y=.76;surface.castShadow=true;surface.receiveShadow=true;group.add(surface);
        }else surface=box(group,object.w,.10,object.h,0,.76,0,object.material);
        box(group,.14,.72,.14,0,.36,0,object.material);
        for(let i=0;i<Math.min(object.seats,16);i++){
          const t=i/Math.min(object.seats,16)*Math.PI*2;
          const chair=new THREE.Group();chair.position.set(Math.sin(t)*(object.w/2+.24),0,Math.cos(t)*(object.h/2+.24));chair.rotation.y=t;group.add(chair);
          box(chair,.33,.1,.33,0,.37,0,'#63755c');box(chair,.33,.30,.075,0,.53,.15,'#63755c');
          for(const dx of [-.12,.12])for(const dz of [-.11,.11])box(chair,.048,.35,.048,dx,.175,dz,'#665440');
        }
        group.add(labelSprite(object.label||'',object.w));
        const indicator=new THREE.Mesh(new THREE.SphereGeometry(.09,14,10),mat('#abc495'));indicator.position.y=.95;group.add(indicator);indicators.set(object.id,indicator);
      }else{
        const heights={wall:2.2,partition:1.35,entrance:.12,exit:.12,chair:.47,kitchen:1.05,counter:.88};
        const height=heights[object.kind as keyof typeof heights]||.85;
        box(group,object.w,height,object.h,0,height/2,0,object.material);
        if(object.kind==='chair')box(group,object.w,.28,.08,0,.6,object.h/2,object.material);
      }
    }
    const paint=(current:Table[],id:string)=>{
      for(const [key,indicator] of indicators){
        const table=current.find(entry=>entry.id===key);
        indicator.material.color.set(key===id?'#fffab0':table?.bill?'#e6ae64':table?.visit_id?'#73b358':'#c2c9b9');
        indicator.material.emissive.set(key===id?'#756626':'#000000');
      }
    };
    const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
    let pressed=[0,0];
    const down=(event:PointerEvent)=>{pressed=[event.clientX,event.clientY]};
    const up=(event:PointerEvent)=>{
      if(Math.hypot(event.clientX-pressed[0],event.clientY-pressed[1])>5)return;
      const rect=renderer.domElement.getBoundingClientRect();
      pointer.set((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1);
      ray.setFromCamera(pointer,camera);
      let hit:THREE.Object3D|null=ray.intersectObjects(targets,true)[0]?.object||null;
      while(hit&&!hit.userData.id)hit=hit.parent;
      if(hit)pick.current(hit.userData.id);
    };
    renderer.domElement.addEventListener('pointerdown',down);renderer.domElement.addEventListener('pointerup',up);
    const resize=new ResizeObserver(resizeView);
    resize.observe(host);resizeView();
    angle(perspective,false);paint(tables,selected);runtime.current={angle,paint,look};if(focus)look(focus);
    renderer.setAnimationLoop(()=>{controls.update();renderer.render(scene,camera)});
    return ()=>{
      runtime.current=null;tween?.kill();resize.disconnect();renderer.setAnimationLoop(null);controls.dispose();
      scene.traverse(obj=>{if(obj instanceof THREE.Mesh){obj.geometry.dispose();(obj.material as THREE.Material).dispose()}if(obj instanceof THREE.Sprite){obj.material.map?.dispose();obj.material.dispose()}});
      renderer.dispose();renderer.domElement.remove();
    };
  },[layout,dark]);
  const firstLook=useRef(true);
  useEffect(()=>{if(firstLook.current){firstLook.current=false;return}runtime.current?.look(focus)},[focus,focusKey]);
  const firstAngle=useRef(true);
  useEffect(()=>{if(firstAngle.current){firstAngle.current=false;return}runtime.current?.angle(perspective)},[perspective]);
  useEffect(()=>runtime.current?.paint(tables,selected),[tables,selected]);
  return failed?<div className="empty-box plan-canvas"><div><h3>3D is unavailable on this device</h3><p className="muted">Switch to the 2D floor plan to continue.</p></div></div>:<div className="plan-canvas three-canvas" ref={mount} tabIndex={0} onKeyDown={e=>{if(e.key==='Escape')runtime.current?.look()}}/>;
}

function extentOf(layout:Layout){return Math.max(layout.width,layout.depth)}
/** Table number floating above the table, readable from any angle. */
function labelSprite(text:string,width:number){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=128;
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='rgba(16,30,24,.86)';ctx.beginPath();ctx.roundRect(28,24,200,80,40);ctx.fill();
  ctx.fillStyle='#f4f4e5';ctx.font='700 52px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text.slice(0,6),128,66);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false,transparent:true}));
  const size=Math.max(.55,Math.min(.9,width*.6));sprite.scale.set(size,size/2,1);sprite.position.y=1.35;sprite.renderOrder=10;
  return sprite;
}
