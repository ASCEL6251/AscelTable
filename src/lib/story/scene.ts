import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { box,chefActionY,cylinder,group,meal,officeDashboard,oval,qrPlacard,roundedBox,screen,smartphone } from './props';
import { loadStoryAssets,rig } from './cast';
import { cameraPath,diningTables,guestRoute,kitchenPickup,plate,seat,turn,waiterApproach,waiterRoute } from './motion';
import { chefPresses,guestPresses } from './timing';

const wood='#856247',brass='#c19b5f',green='#315347',wall='#b7bc9f',stone='#d0c5a6',ink='#24372f';
const unit=(value:number,start:number,end:number)=>T.MathUtils.clamp((value-start)/(end-start),0,1);
const ease=(value:number)=>value*value*(3-2*value);
const mix=(a:number,b:number,x:number)=>T.MathUtils.lerp(a,b,x);
function phonePress(progress:number,presses:number[]){
  return Math.max(...presses.map(at=>
    ease(unit(progress,at-.012,at))*(1-ease(unit(progress,at+.002,at+.013)))));
}
const frameCamera=cameraPath([
  {at:0,eye:[14,10.5,19],target:[0,.15,0]},
  {at:.12,eye:[-3.65,5.15,12.65],target:[-4.55,.87,3.15]},
  {at:.24,eye:[-1.1,3.75,8.7],target:[-4.45,.88,2.12]},
  {at:.36,eye:[-3.72,2.14,4.28],target:[-4.48,1.11,2.26]},
  {at:.46,eye:[10.0,5.8,7.40],target:[3.2,1.0,-2.15]},
  {at:.525,eye:[6.94,2.60,-3.64],target:[5.39,1.12,-2.62]},
  {at:.59,eye:[6.51,2.37,-4.08],target:[5.38,1.13,-2.63]},
  {at:.632,eye:[6.68,2.46,-3.84],target:[5.33,1.12,-2.62]},
  {at:.68,eye:[8.1,4.2,3.9],target:[4.06,1.03,-2.02]},
  {at:.733,eye:[7.68,3.20,1.24],target:[4.00,1.13,-2.03]},
  {at:.77,eye:[4.6,5.35,10.65],target:[-.95,.85,1.60]},
  {at:.86,eye:[-1.18,2.85,5.85],target:[-3.89,1.0,2.16]},
  {at:.95,eye:[-2.94,4.20,1.36],target:[-5.10,1.02,-3.56]},
  {at:1,eye:[-3.72,2.92,-.42],target:[-5.11,1.10,-3.57]},
]);

function batchRoom(room:T.Group){
  const batches=new Map<T.Material,T.Mesh[]>();
  const geometries=new Set<T.BufferGeometry>();
  room.updateMatrixWorld(true);
  room.traverse(node=>{
    if(!(node instanceof T.Mesh)||Array.isArray(node.material)||node.material.transparent||
      !node.castShadow||!node.receiveShadow)return;
    const batch=batches.get(node.material)??[];
    batch.push(node);
    batches.set(node.material,batch);
    geometries.add(node.geometry);
  });
  const retained=new Set<T.BufferGeometry>();
  for(const [surface,meshes] of batches){
    if(meshes.length===1){retained.add(meshes[0].geometry);continue}
    const parts=meshes.map(mesh=>(mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry.clone())
      .applyMatrix4(mesh.matrixWorld));
    const geometry=mergeGeometries(parts);
    parts.forEach(part=>part.dispose());
    if(!geometry){
      meshes.forEach(mesh=>retained.add(mesh.geometry));
      continue;
    }
    const batch=new T.Mesh(geometry,surface);
    batch.castShadow=batch.receiveShadow=true;
    batch.matrixAutoUpdate=false;
    room.add(batch);
    meshes.forEach(mesh=>mesh.removeFromParent());
  }
  // The plant geometry is also used later by the animated plate.
  for(const geometry of geometries)if(!retained.has(geometry))geometry.dispose();
}
function chair(parent:T.Object3D,x:number,z:number,angle:number){
  const seatHeight=seat.height;
  const chairGroup=group(parent,x,0,z);
  chairGroup.rotation.y=angle;
  roundedBox(chairGroup,.50,.084,.47,0,seatHeight-.042,0,green,.032);
  roundedBox(chairGroup,.458,.21,.065,0,.675,-.214,green,.027);
  for(const dx of [-.174,.174])for(const dz of [-.175,.175])box(chairGroup,.059,.39,.059,dx,.197,dz,wood);
  for(const dx of [-.176,.176])box(chairGroup,.053,.28,.054,dx,.56,-.175,wood);
}
function diningTable(parent:T.Object3D,x:number,z:number,radius:number,surface:T.Material){
  const table=group(parent,x,0,z);
  cylinder(table,radius,radius,.096,0,.85,0,wood).material=surface;
  cylinder(table,.10,.16,.76,0,.41,0,'#5b4637');
  cylinder(table,.23,.27,.055,0,.035,0,ink);
  for(const dx of [-.32,.32]){
    if(x!==seat.x||dx<0)cylinder(table,.15,.145,.026,dx,.914,.088,'#efe5c9');
    cylinder(table,.038,.03,.114,dx,.967,-.18,'#b6cbc0');
    box(table,.125,.012,.065,dx+(dx>0?.19:-.19),.915,.08,'#a1a886');
  }
  if(x===seat.x){
    const placard=group(table,0,.99,-.24);
    placard.rotation.x=-.09;
    qrPlacard(placard);
  }
}
function plant(parent:T.Object3D,x:number,z:number,scale=1){
  const plant=group(parent,x,0,z);
  plant.scale.setScalar(scale);
  cylinder(plant,.27,.19,.39,0,.2,0,'#9c7150');
  cylinder(plant,.035,.055,.74,0,.61,0,'#625641');
  const leaves=[
    [-.21,.84,.04,.30],[.23,.91,-.03,-.43],[-.09,1.06,-.12,.4],[.07,1.18,.02,-.14],
    [.17,1.06,.19,-.3],[-.17,1.06,.15,.5],
  ];
  leaves.forEach(([x,y,z,a],i)=>{oval(plant,.13,.29,.09,x,y,z,i%2?'#5f8059':'#42674c').rotation.z=a});
}
function buildRoom(world:T.Group,assets:Awaited<ReturnType<typeof loadStoryAssets>>){
  box(world,16.4,.26,10.6,0,-.32,0,'#364c40');
  box(world,16.30,.105,10.48,0,-.14,0,brass);
  box(world,16.15,.14,10.32,0,-.069,0,'#a39b76').material=assets.floorMaterial;
  box(world,6.36,.022,7.98,4.68,.009,-1.04,'#a0a38d');
  for(let i=1;i<9;i++)box(world,.014,.002,7.98,1.5+i*.7,.021,-1.04,'#727b6c');
  for(let i=1;i<13;i++)box(world,6.36,.002,.014,4.68,.021,-5.03+i*.64,'#727b6c');
  box(world,16.08,2.8,.22,0,1.40,-5.08,wall);
  box(world,16.10,.19,.28,0,2.80,-5.07,brass);
  box(world,.235,2.78,7.9,8.02,1.39,-1.15,wall);
  box(world,.27,.18,7.96,8.02,2.78,-1.15,brass);
  for(const x of [-7.42,-4.02,-.65,2.70,6.15]){
    box(world,.21,2.65,.34,x,1.325,-4.94,green);
    box(world,.135,2.47,.06,x+.18,1.29,-4.755,brass);
  }
  box(world,15.75,.14,.11,.02,.116,-4.92,ink);
  for(const x of [-5.78,-2.35,1.02]){
    box(world,2.16,1.39,.076,x,1.67,-4.928,green);
    box(world,1.96,1.19,.082,x,1.67,-4.875,'#516c59');
    box(world,.052,1.18,.095,x,1.67,-4.818,brass);
    box(world,1.95,.044,.10,x,1.68,-4.808,brass);
    const amber=new T.MeshBasicMaterial({color:'#d4a764',toneMapped:false});
    const sconce=new T.Mesh(new T.BoxGeometry(.14,.32,.10),amber);
    sconce.position.set(x+.94,2.12,-4.72);world.add(sconce);
  }
  box(world,2.70,.135,1.13,-5.85,-.066,5.64,'#344740');
  box(world,2.72,.022,.034,-5.85,-.002,6.206,brass);
  const portal=group(world,-5.85,0,4.96);
  for(const x of [-.96,.96]){
    box(portal,.184,2.42,.29,x,1.21,0,green);
    box(portal,.033,2.35,.033,x+(x>0?-.09:.09),1.18,.16,brass);
    box(portal,.25,.094,.37,x,.051,0,brass);
  }
  box(portal,2.12,.34,.32,0,2.36,0,green);
  box(portal,2.03,.045,.35,0,2.58,0,brass);
  box(portal,2.05,.017,.57,0,.020,0,brass);
  for(const [x,z,r] of diningTables){
    diningTable(world,x,z,r,assets.wood);
    chair(world,x,x===seat.x?seat.z:z+r+.48,Math.PI);
    chair(world,x-r-.46,z,Math.PI*.5);
    chair(world,x+r+.46,z,-Math.PI*.5);
  }
  plant(world,-7.45,3.66,1.2);plant(world,-7.37,-3.58,1.12);plant(world,.96,-3.9,.96);
  plant(world,7.08,3.68,1.13);

  // Cutaway office with acoustic flooring, glazing and an open doorway.
  box(world,4.46,.021,2.74,-5.55,.013,-3.52,'#515d4a');
  box(world,2.17,.013,1.41,-5.22,.03,-3.36,'#8b876d');
  box(world,.12,.56,2.8,-3.31,.28,-3.52,'#2c4639');
  box(world,2.46,.56,.12,-4.49,.28,-2.14,'#2c4639');
  box(world,1.01,.56,.12,-7.26,.28,-2.14,'#2c4639');
  const divider=new T.MeshPhysicalMaterial({color:'#9db3a0',transparent:true,opacity:.17,roughness:.2,depthWrite:false});
  const window=box(world,.028,1.12,2.7,-3.31,1.12,-3.52,green);
  window.material=divider;window.castShadow=false;window.receiveShadow=false;
  for(const z of [-4.92,-3.57,-2.14])box(world,.073,1.64,.075,-3.31,.82,z,'#374a3e');
  box(world,.077,.077,2.81,-3.31,1.66,-3.52,brass);
  box(world,1.62,.085,.46,-6.85,.86,-4.52,wood).material=assets.wood;
  for(const x of [-7.45,-7.24,-6.83,-6.57])box(world,.102,.25,.23,x,1.03,-4.52,x<-7?'#587260':'#af8462');
  box(world,.66,.068,.34,-6.62,1.17,-4.38,'#cbb999');

  box(world,2.43,.06,.87,-5.25,.777,-3.85,wood).material=assets.wood;
  for(const x of [-6.38,-4.12])box(world,.095,.745,.67,x,.371,-3.85,'#35443b');
  box(world,.43,.022,.145,-5.08,.82,-3.58,'#2b372c');
  box(world,.086,.035,.125,-4.75,.83,-3.58,'#29362d');
  box(world,.84,.51,.053,-5.01,1.09,-3.85,'#26312b');
  const ownerScreen=group(world,-5.01,1.09,-3.827);
  const updateOwner=officeDashboard(ownerScreen);
  box(world,.093,.923,.075,-5.02,.479,-3.88,'#354638');
  box(world,.34,.019,.27,-5.02,.821,-3.84,'#354638');
  cylinder(world,.061,.054,.108,-5.93,.86,-3.68,'#ded2b8');
  cylinder(world,.109,.133,.03,-6.2,.822,-4.01,'#33493d');
  cylinder(world,.012,.017,.27,-6.2,.958,-4.01,brass);
  cylinder(world,.104,.163,.121,-6.2,1.11,-4.01,'#c8af79');
  const deskLight=new T.PointLight(0xffdda6,2.4,2.3);
  deskLight.position.set(-6.18,1.04,-3.98);world.add(deskLight);

  const officeChair=group(world,-5.16,0,-3.10);
  box(officeChair,.64,.112,.64,0,.420,0,'#263c34');
  box(officeChair,.61,.54,.095,0,.75,.26,'#304a40');
  cylinder(officeChair,.049,.052,.37,0,.207,0,'#2a352e');
  for(const angle of [0,1.26,2.51,3.77,5.03]){
    const arm=group(officeChair,0,.075,0);arm.rotation.y=angle;
    box(arm,.045,.041,.27,0,0,.13,'#2a352e');
    oval(arm,.040,.042,.037,0,-.018,.27,'#1b2922');
  }
  for(const x of [-.27,.27]){
    box(officeChair,.052,.20,.045,x,.536,.084,'#2c3930');
    box(officeChair,.055,.033,.29,x,.635,.021,'#2e4136');
  }

  box(world,4.92,.90,.79,5.34,.45,-2.22,'#425b50');
  box(world,4.97,.10,.87,5.34,.956,-2.22,stone);
  box(world,4.92,.11,.035,5.34,.81,-1.804,brass);
  box(world,3.88,.85,.685,5.83,.425,-4.44,'#465c4e');
  box(world,3.92,.095,.72,5.83,.901,-4.44,stone);
  box(world,2.53,.11,.69,3.29,1.038,-.38,stone);
  box(world,2.47,1.00,.60,3.29,.506,-.38,green);
  box(world,2.52,.065,.037,3.29,.85,-.052,brass);
  box(world,1.3,.05,.48,5.03,1.027,-2.22,'#253b32');
  for(const dx of [-.45,-.15,.15,.45])cylinder(world,.10,.11,.043,5.03+dx,1.059,-2.22,'#586155');
  const skillet=group(world,5.15,1.065,-2.18);
  const panSurface=new T.MeshStandardMaterial({color:'#2c3932',metalness:.58,roughness:.39});
  const pan=new T.Mesh(new T.LatheGeometry([
    new T.Vector2(0,0),new T.Vector2(.14,0),new T.Vector2(.168,.012),new T.Vector2(.195,.069),
    new T.Vector2(.196,.077),new T.Vector2(.184,.077),new T.Vector2(.162,.021),new T.Vector2(0,.021),
  ],46),panSurface);
  pan.castShadow=true;pan.receiveShadow=true;skillet.add(pan);
  roundedBox(skillet,.264,.040,.055,.286,.047,0,'#313a35',.012);
  for(const x of [4.55,5.36,6.17,6.98]){cylinder(world,.066,.065,.24,x,1.065,-4.39,'#aa8250');cylinder(world,.069,.068,.04,x,1.205,-4.39,ink)}
  const steel=new T.MeshStandardMaterial({color:'#a7afa7',metalness:.56,roughness:.40});
  box(world,4.94,.027,.04,5.34,1.020,-1.78,'#afb7af').material=steel;
  box(world,1.56,.024,.33,7.02,.993,-2.2,'#b0b5ab').material=steel;
  for(const x of [6.57,6.94,7.3])cylinder(world,.101,.093,.095,x,1.054,-2.21,'#a4a48d').material=steel;
  const chefDisplay=group(world,6.32,1.35,-2.14);
  chefDisplay.rotation.y=-.13;
  const updateKitchen=screen(chefDisplay,.77,.48,'Kitchen',['Awaiting orders','Dine-in line']);
  for(const x of [4.56,5.36,6.16]){
    box(world,.8,.082,.45,x,1.70,-4.68,wood);
    for(const off of [-.19,0,.19])cylinder(world,.055,.064,.28,x+off,1.88,-4.60,off===0?'#ad8651':'#526d54');
  }
  return {updateOwner,updateKitchen};
}
function burst(parent:T.Object3D,x:number,y:number,z:number,color:string){
  const root=group(parent,x,y,z);
  const mat=new T.MeshBasicMaterial({color,transparent:true,depthWrite:false,side:T.DoubleSide});
  const object=new T.Mesh(new T.RingGeometry(.19,.222,32),mat);
  root.add(object);
  return (clock:number,amount:number,camera:T.Camera)=>{
    const pulse=(clock*1.24)%1;
    root.visible=amount>0;
    root.quaternion.copy(camera.quaternion);
    root.scale.setScalar(.65+pulse*1.85);
    mat.opacity=(1-pulse)*amount;
  };
}
export async function createServiceScene(host:HTMLElement,onContextChange:(available:boolean)=>void){
  const assets=await loadStoryAssets();
  // Phones and low-core devices get a lighter pipeline: no MSAA, a capped
  // pixel ratio that drops further if frames run long, and smaller shadows.
  const lowPower=matchMedia('(pointer:coarse)').matches||Math.min(window.screen.width,window.screen.height)<700||
    (navigator.hardwareConcurrency??8)<=4;
  const maxRatio=Math.min(devicePixelRatio,lowPower?1.35:1.65),minRatio=Math.min(devicePixelRatio,lowPower?.9:1.2);
  let ratio=maxRatio;
  const renderer=new T.WebGLRenderer({alpha:true,antialias:!lowPower,powerPreference:'high-performance'});
  renderer.setClearColor(0x000000,0);renderer.setPixelRatio(ratio);
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;
  renderer.domElement.setAttribute('aria-hidden','true');
  renderer.domElement.className='story-model';
  const scene=new T.Scene();
  const camera=new T.PerspectiveCamera(38,1,.055,95);
  const world=group(scene);
  const wide=new T.HemisphereLight(0xffe9d3,0x515a4e,1.76);
  const sun=new T.DirectionalLight(0xffe0b9,3.0);sun.position.set(-7,13,5);
  sun.castShadow=true;sun.shadow.mapSize.setScalar(lowPower?512:1024);
  Object.assign(sun.shadow.camera,{left:-10,right:10,top:10,bottom:-10,far:36});sun.shadow.bias=-.00015;sun.shadow.normalBias=.030;sun.shadow.radius=3;
  const rim=new T.DirectionalLight(0xa6cecd,1.55);rim.position.set(6,5,-8);
  const diningLight=new T.PointLight(0xffc486,9.5,7,2);
  diningLight.position.set(-4.3,3.18,1.40);
  const passLight=new T.PointLight(0xffe2c0,8,7,2);
  passLight.position.set(5.45,3.45,-2.18);
  scene.add(wide,sun,rim,diningLight,passLight);
  const room=group(world);
  const displays=buildRoom(room,assets);
  batchRoom(room);
  const guest=rig(world,assets.guest,{hide:['Phone'],clips:['Idle_Standing','Walk_Relaxed','Sit_Stand']});
  const chef=rig(world,assets.chef,{chefTap:true});
  const waiter=rig(world,assets.waiter,{hide:['attach-righthand','attach-righthand-mesh'],clips:['Idle','Walk']});
  const owner=rig(world,assets.owner);
  const phone=group(world);
  const updateGuest=smartphone(phone,'menu');
  const tray=group(world);
  cylinder(tray,.246,.233,.028,0,0,0,'#6b6550');
  const food=meal(world,plate.x,plate.y,plate.z);
  const phoneChef=group(world,5.57,1.099,-2.598);
  phoneChef.rotation.set(-.41,Math.PI,0,'YXZ');
  const updateChef=smartphone(phoneChef,'standby');
  roundedBox(world,.096,.021,.073,5.57,1.019,-2.581,'#333c33',.009);
  const phoneRest=roundedBox(world,.081,.047,.015,5.57,1.043,-2.563,'#3a4339',.005);
  phoneRest.rotation.x=-.41;
  const serviceTerminal=group(world,4.12,1.235,-.265);
  serviceTerminal.rotation.y=.22;
  const updateWaiter=screen(serviceTerminal,.37,.235,'Floor service',['No dishes ready']);
  roundedBox(world,.17,.031,.135,4.12,1.105,-.26,'#21372e',.012);
  const utensil=cylinder(world,.010,.013,1,0,0,0,'#a2ada4');
  const trayAtPass=new T.Vector3(kitchenPickup.x,kitchenPickup.y+.013,kitchenPickup.z);
  const plateOnTable=new T.Vector3(plate.x,plate.y,plate.z);
  const wrist=new T.Vector3(),spoonEnd=new T.Vector3(),up=new T.Vector3(0,1,0);
  const handPlate=new T.Vector3(),deliveryTarget=new T.Vector3(),chefPlate=new T.Vector3();
  const carryCenter=new T.Vector3(),followPosition=new T.Vector3(),followEye=new T.Vector3();
  const followOffset=new T.Vector3(-2.3,2.65,3.7);
  const orderDisplay=new T.Vector3(4.12,1.25,-.265);
  const servingPose=group(world);
  const notice=burst(world,6.25,1.73,-2.12,'#f5d18e');
  const alertOwner=burst(world,-4.64,1.68,-3.65,'#d6edaa');
  const alertWaiter=burst(world,4.23,1.43,-.12,'#f4da94');
  const vapor=document.createElement('canvas');
  vapor.width=vapor.height=64;
  const vaporBrush=vapor.getContext('2d');
  if(vaporBrush){
    const fade=vaporBrush.createRadialGradient(32,32,1,32,32,31);
    fade.addColorStop(0,'rgba(246,239,215,0.54)');
    fade.addColorStop(.42,'rgba(246,239,215,0.245)');
    fade.addColorStop(1,'rgba(246,239,215,0)');
    vaporBrush.fillStyle=fade;vaporBrush.fillRect(0,0,64,64);
  }
  const vaporTexture=new T.CanvasTexture(vapor);
  const steams=Array.from({length:6},()=>{
    const wisp=new T.Sprite(new T.SpriteMaterial({map:vaporTexture,transparent:true,opacity:.46,depthWrite:false}));
    world.add(wisp);return wisp;
  });
  const target=new T.Vector3();
  let width=0,height=0,lastMoment=-1,lastGuestView='',lastChefView='',lastWaiterView=-1;
  let lastProgress=-1,lastTime=-1;
  let lastFrame=0,frameCost=0,frameSamples=0;
  function adapt(moving:boolean){
    const now=performance.now(),gap=now-lastFrame;
    lastFrame=now;
    if(!moving)return;
    if(gap<=0||gap>250){frameSamples=0;frameCost=0;return}
    frameCost=frameSamples?frameCost*.9+gap*.1:gap;
    if(++frameSamples<40||frameCost<24||ratio<=minRatio)return;
    ratio=Math.max(minRatio,ratio-.15);
    renderer.setPixelRatio(ratio);
    renderer.setSize(width,height,false);
    frameSamples=0;
  }
  let contextLost=false;
  function onContextLost(){
    contextLost=true;
    onContextChange(false);
  }
  function onContextRestored(){
    contextLost=false;
    lastProgress=-1;
    onContextChange(true);
  }
  renderer.domElement.addEventListener('webglcontextlost',onContextLost);
  renderer.domElement.addEventListener('webglcontextrestored',onContextRestored);
  function plotCamera(progress:number){
    frameCamera(progress,camera.position,target);
    const follow=ease(unit(progress,.757,.785))*(1-ease(unit(progress,.821,.86)));
    if(follow>0){
      waiterRoute.sample(ease(unit(progress,.752,.849)),followPosition);
      followEye.copy(followPosition).add(followOffset);
      camera.position.lerp(followEye,follow);
      followPosition.y=1.04;
      target.lerp(followPosition,follow);
    }
    const zoom=ease(unit(progress,0,.18));
    camera.fov=mix(39,35,zoom)+Math.max(0,1.35-camera.aspect)*mix(37,23,zoom);
    camera.updateProjectionMatrix();
    camera.lookAt(target);
  }
  function render(progress:number,time:number,moment:number,resize:boolean){
    if(contextLost)return false;
    let resized=false;
    if(resize||!width){
      const nextWidth=host.clientWidth,nextHeight=host.clientHeight;
      if(!nextWidth||!nextHeight)return false;
      resized=nextWidth!==width||nextHeight!==height;
      if(resized){
        width=nextWidth;height=nextHeight;
        camera.aspect=width/height;
        renderer.setSize(width,height,false);
      }
    }
    if(progress===lastProgress&&time===lastTime&&moment===lastMoment&&!resized)return true;
    adapt(progress!==lastProgress);
    if(progress!==lastProgress||resized)plotCamera(progress);
    lastProgress=progress;lastTime=time;
    if(moment!==lastMoment){
      lastMoment=moment;
      displays.updateOwner(moment>=5,moment>=2);
      displays.updateKitchen('Kitchen',moment>=4?['Ready to serve','Table 07']:moment>=3?['Preparing','Table 07','Gnocchi']:moment>=2?['New · Table 07','Order #107']:['Awaiting orders','Dine-in line']);
    }
    const guestView=progress>=guestPresses[2]?'sent':progress>=guestPresses[1]?'checkout':progress>=guestPresses[0]?'menu':'scan';
    if(guestView!==lastGuestView){lastGuestView=guestView;updateGuest(guestView)}
    const chefView=progress>=chefPresses[1]?'ready':progress>=chefPresses[0]?'cooking':'standby';
    if(chefView!==lastChefView){lastChefView=chefView;updateChef(chefView)}
    const waiterView=progress>=.889?3:progress>=.754?2:progress>=.682?1:0;
    if(waiterView!==lastWaiterView){
      lastWaiterView=waiterView;
      updateWaiter('Floor service',[
        ['No dishes ready'],['Ready · Table 07','Collect from chef'],['On the way','Table 07'],['Served · Table 07'],
      ][waiterView]);
    }
    const walked=ease(unit(progress,.028,.183));
    const seatEnter=ease(unit(progress,.183,.217));
    const seated=ease(unit(progress,.224,.292));
    const heading=guestRoute.sample(walked,guest.root.position);
    const seatFront=seat.z-.337;
    const alongside=ease(unit(seatEnter,0,.55));
    const lineUp=ease(unit(seatEnter,.47,1));
    guest.root.position.x=mix(guest.root.position.x,seat.x,lineUp);
    guest.root.position.z=mix(guest.root.position.z,seatFront,alongside);
    const approachAngle=turn(heading,Math.PI/2,Math.sin(seatEnter*Math.PI)*.71);
    guest.root.rotation.y=turn(approachAngle,Math.PI,ease(unit(seatEnter,.63,1)));
    const walkWeight=ease(unit(progress,.023,.049))*(1-ease(unit(progress,.194,.216)));
    const sitWeight=ease(unit(progress,.213,.228));
    const phoneWeight=ease(unit(progress,.248,.290))*(1-ease(unit(progress,.782,.837)));
    guest.pose([
      {clip:'Idle_Standing',time:time*.68,weight:Math.max(0,1-walkWeight-sitWeight)},
      {clip:'Walk_Relaxed',time:(walked*guestRoute.length+alongside*.355+lineUp*.56)/1.3+.16,weight:walkWeight},
      {clip:'Sit_Stand',time:.65+seated*2.20,weight:sitWeight},
    ]);
    phone.visible=phoneWeight>.05;
    if(phone.visible){
      const tapping=ease(unit(progress,.275,.290))*(1-ease(unit(progress,.402,.429)));
      const press=phonePress(progress,guestPresses);
      guest.root.localToWorld(phone.position.set(-.057,mix(.81,1.095,phoneWeight),mix(.02,.15,phoneWeight)));
      phone.rotation.set(-.34,guest.root.rotation.y+Math.PI,-.075,'YXZ');
      phone.updateWorldMatrix(true,false);
      guest.curlFingers('right',phoneWeight);
      guest.placeHand('right',phone,[.034,-.048,-.032],[.012,.075,.012],[-.81,.44,-.38],[.12,.24,1],ease(unit(phoneWeight,0,.35)));
      guest.restThumb('right',phone,[.041,-.024,.000],phoneWeight);
      guest.curlFingers('left',tapping,true);
      guest.placeHand('left',phone,[mix(-.037,-.009,press),mix(-.077,-.059,press),mix(.045,.007,press)],
        [0,.015,0],[.63,.24,-.71],[0,-1,-.25],tapping,true);
      guest.lookAt(phone.position,phoneWeight*.9);
    }

    const plateKitchen=ease(unit(progress,.645,.682));
    const shiftChef=ease(unit(progress,.633,.670));
    chef.root.position.set(mix(5.25,4.16,shiftChef),.02,-2.93);
    chef.root.rotation.y=.08;
    chef.pose();
    const chefPhone=ease(unit(progress,.508,.535))*(1-ease(unit(progress,.628,.650)));
    const cooking=ease(unit(progress,.387,.46))*(1-ease(unit(progress,.496,.521)));
    const stirPhase=time*4.6;
    const chefRight=chef.anatomicalSide('right'),chefLeft=chef.anatomicalSide('left');
    chef.reach('left',[chefLeft*.22,.87,.07]);chef.reach('right',[chefRight*.23,.88,.07]);
    chef.reach('left',[chefLeft*.14,1.07,.33],cooking);
    chef.reach('right',[chefRight*.085+Math.sin(stirPhase)*.029,1.158,.47+Math.cos(stirPhase)*.028],cooking);
    const chefTap=ease(unit(progress,.526,.541))*(1-ease(unit(progress,.617,.633)));
    chef.shapeTap(chefTap);
    if(chefPhone>0){
      const lift=ease(unit(chefPhone,.18,1));
      const press=phonePress(progress,chefPresses);
      phoneChef.position.set(mix(5.57,5.39,lift),mix(1.099,1.17,lift),mix(-2.598,-2.606,lift));
      phoneChef.rotation.set(mix(-.41,-.64,lift),Math.PI-.40*lift,.055*lift,'YXZ');
      phoneChef.updateWorldMatrix(true,false);
      chef.placeHand('left',phoneChef,[-.029,-.032,-.011],[5.2,9.8,-.2],[.64,.77,-.15],[-.77,.64,0],ease(unit(chefPhone,0,.25)));
      chef.placeHand('right',phoneChef,[mix(.047,.008,press),chefActionY+mix(.019,0,press),mix(.057,.007,press)],
        [-3.1,18.85,1.1],[-.84,-.18,-.51],[-.49,.27,.71],chefTap);
      chef.lookAt(phoneChef.position,chefPhone*.93);
    }else{
      phoneChef.position.set(5.57,1.099,-2.598);
      phoneChef.rotation.set(-.41,Math.PI,0,'YXZ');
    }
    chef.lookDown(.095*cooking);
    utensil.visible=cooking>.32;
    chef.hand('right',wrist);
    spoonEnd.set(5.15+Math.sin(stirPhase)*.072,1.138,-2.20+Math.cos(stirPhase)*.068);
    utensil.position.copy(wrist).lerp(spoonEnd,.5);
    spoonEnd.sub(wrist);utensil.scale.y=spoonEnd.length();
    utensil.quaternion.setFromUnitVectors(up,spoonEnd.normalize());

    const placeOnCounter=Math.sin(Math.PI*unit(progress,.650,.701));
    chefPlate.copy(trayAtPass);
    chefPlate.y=kitchenPickup.y;
    chefPlate.z-=mix(.28,.0,plateKitchen);
    chefPlate.y+=Math.sin(Math.PI*plateKitchen)*.082;
    if(placeOnCounter>0){
      chef.lean(.12*placeOnCounter);
      deliveryTarget.copy(chefPlate);deliveryTarget.y+=.023;
      chef.root.worldToLocal(deliveryTarget);
      chef.reach('right',deliveryTarget.toArray(),placeOnCounter);
    }

    const approach=ease(unit(progress,.671,.726));
    const carried=ease(unit(progress,.752,.849));
    const ready=ease(unit(progress,.641,.674))*(1-ease(unit(progress,.686,.712)));
    const grasp=ease(unit(progress,.713,.738));
    const take=ease(unit(progress,.738,.758));
    const serve=ease(unit(progress,.851,.889));
    const placing=Math.sin(serve*Math.PI);
    const entering=progress<.744;
    const waiterHeading=entering
      ?waiterApproach.sample(approach,waiter.root.position)
      :waiterRoute.sample(carried,waiter.root.position);
    const headingAtPickup=turn(waiterHeading,Math.PI,ease(unit(progress,.707,.727)));
    waiter.root.rotation.y=entering?headingAtPickup
      :turn(Math.PI,waiterHeading,ease(unit(progress,.748,.769)));
    waiter.root.rotation.y=turn(waiter.root.rotation.y,-2.17,serve);
    const facingDisplay=Math.atan2(4.12-waiter.root.position.x,-.265-waiter.root.position.z);
    waiter.root.rotation.y=turn(waiter.root.rotation.y,facingDisplay,ready*.65);
    const incoming=ease(unit(progress,.674,.687))*(1-ease(unit(progress,.710,.729)));
    const outgoing=ease(unit(progress,.748,.77))*(1-ease(unit(progress,.825,.852)));
    const waiterStride=entering?incoming:outgoing;
    const strideDistance=entering?approach*waiterApproach.length:carried*waiterRoute.length;
    waiter.pose([
      {clip:'Idle',time:time*.72,weight:1-waiterStride},
      {clip:'Walk',time:strideDistance/1.48+.12,weight:waiterStride},
    ]);
    waiter.lean(.14*placing+.16*grasp*(1-take));
    waiter.root.localToWorld(carryCenter.set(mix(0,.18,serve),mix(1.095,.98,serve),mix(.37,.21,serve)));
    tray.position.copy(trayAtPass).lerp(carryCenter,take);
    tray.position.y+=Math.sin(Math.PI*take)*.072;
    tray.rotation.y=waiter.root.rotation.y;
    tray.updateWorldMatrix(true,false);
    waiter.placeHand('left',tray,[.16,-.028,-.09],[.065,-.009,.007],[0,-1,0],[1,0,.18],grasp);
    waiter.placeHand('right',tray,[-.16,-.028,-.09],[-.065,-.009,.007],[0,-1,0],[-1,0,.18],grasp*(1-serve));
    handPlate.copy(tray.position);
    handPlate.y+=.024;
    const transfer=ease(unit(progress,.677,.695));
    food.position.copy(chefPlate).lerp(handPlate,transfer).lerp(plateOnTable,serve);
    food.position.y+=placing*.073;
    food.visible=progress>=.651;
    const plating=ease(unit(progress,.847,.861))*(1-ease(unit(progress,.887,.902)));
    if(plating>0){
      servingPose.position.copy(food.position);
      servingPose.rotation.y=waiter.root.rotation.y;
      servingPose.updateWorldMatrix(true,false);
      waiter.placeHand('right',servingPose,[-.105,.017,-.067],[-.081,-.007,.006],[0,-.92,.38],[-1,0,.16],plating);
    }
    waiter.lookAt(orderDisplay,ready*.85);
    waiter.lookAt(tray.position,grasp*(1-take)*.86);
    waiter.lookAt(food.position,plating*.88);
    deliveryTarget.copy(waiter.root.position);deliveryTarget.y=1.49;
    guest.lookAt(deliveryTarget,ease(unit(progress,.833,.87))*(1-ease(unit(progress,.895,.92)))*.85);

    owner.root.position.set(-5.15,.015,-3.20);
    owner.root.rotation.y=Math.PI-.12+Math.sin(time*.74)*.012;
    owner.pose();
    notice(time,moment===2?1:0,camera);alertOwner(time,moment===2?.8:0,camera);alertWaiter(time,progress>.63&&progress<.755?1:0,camera);
    steams.forEach((mesh,i)=>{
      const t=(time*.48+i*.173)%1;
      mesh.visible=moment>=2&&moment<=3;mesh.position.set(5.14+Math.sin(t*5+i)*.095,1.16+t*.69,-2.18+Math.cos(t*5+i)*.08);
      mesh.scale.set(.11+t*.20,.15+t*.21,1);
      mesh.material.opacity=(1-t)*.53;
    });
    renderer.render(scene,camera);
    return true;
  }
  // Compile shaders and upload textures before the first frame so the
  // first scroll after load does not stall on the GPU driver.
  camera.aspect=(host.clientWidth||1)/(host.clientHeight||1);
  plotCamera(0);
  try{await renderer.compileAsync(scene,camera)}catch{}
  for(const texture of [assets.floorMaterial.map,assets.floorMaterial.normalMap,assets.wood.map,assets.wood.normalMap])
    if(texture)renderer.initTexture(texture);
  host.append(renderer.domElement);
  return {
    render,
    lowPower,
    dispose(){
      renderer.domElement.removeEventListener('webglcontextlost',onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored',onContextRestored);
      renderer.dispose();renderer.domElement.remove();
      steams.forEach(steam=>steam.material.dispose());vaporTexture.dispose();
      const resources=new Set<T.BufferGeometry|T.Material|T.Texture>();
      scene.traverse(node=>{
        if(node instanceof T.Mesh){
          resources.add(node.geometry);
          for(const surface of Array.isArray(node.material)?node.material:[node.material]){
            for(const property of Object.values(surface))if(property instanceof T.Texture)resources.add(property);
            resources.add(surface);
          }
        }
      });
      resources.forEach(resource=>resource.dispose());
    },
  };
}
