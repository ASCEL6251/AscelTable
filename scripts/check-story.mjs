import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AnimationMixer, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { cameraPath,diningTables,guestRoute,kitchenPickup,plate,seat,waiterApproach,waiterRoute } from '../src/lib/story/motion.ts';

const camera=cameraPath([
  {at:0,eye:[0,0,3],target:[0,0,0]},
  {at:.25,eye:[1,2,3],target:[2,0,1]},
  {at:1,eye:[3,0,6],target:[3,1,4]},
]);
const eye=new Vector3(),look=new Vector3();
camera(.25,eye,look);
assert.ok(eye.distanceTo(new Vector3(1,2,3))<1e-10);
assert.ok(look.distanceTo(new Vector3(2,0,1))<1e-10);
camera(.25-.00001,eye,look);
const before=(1-eye.x)/.00001;
camera(.25+.00001,eye,look);
const after=(eye.x-1)/.00001;
assert.ok(before>0&&Math.abs(before-after)<.001,'Camera speed stays continuous at a keyframe');
assert.ok(eye.y<=2,'Camera does not overshoot a change of direction');

const fixtures=diningTables.flatMap(([x,z,r],i)=>[
  [x,z,r], [x,i===0?seat.z:z+r+.48,.28],
  [x-r-.46,z,.28], [x+r+.46,z,.28],
]);
const counters=[[2.025,4.555,-.725,-.035],[2.85,7.825,-2.655,-1.785]];
const point=new Vector3();
for(const [name,path] of [['Guest',guestRoute],['Pickup',waiterApproach],['Delivery',waiterRoute]]){
  for(let i=0;i<=500;i++){
    path.sample(i/500,point);
    for(const [x,z,r] of fixtures){
      assert.ok(Math.hypot(point.x-x,point.z-z)-r>=.26,name+' route intersects dining furniture');
    }
    if(name==='Guest'&&Math.abs(point.z-4.96)<.20)assert.ok(Math.abs(point.x+5.85)<.55,'The guest clears the entrance posts');
    if(name!=='Guest')for(const [x1,x2,z1,z2] of counters){
      assert.ok(Math.hypot(Math.max(x1-point.x,0,point.x-x2),Math.max(z1-point.z,0,point.z-z2))>=.24,name+' route intersects a counter');
    }
  }
}
waiterApproach.sample(1,point);
assert.ok(Math.hypot(point.x-kitchenPickup.x,point.z-kitchenPickup.z)<.70,'The pickup position is within reach');
waiterRoute.sample(1,point);
assert.ok(Math.hypot(point.x-plate.x,point.z-plate.z)<.78,'The delivery position is within reach');
assert.ok(Math.hypot(plate.x-diningTables[0][0],plate.z-diningTables[0][1])+.166<diningTables[0][2],'The served plate fits on Table 07');

// The GLB parser needs an image factory in Node. This test samples the rig,
// so a placeholder bitmap keeps the assertions independent of WebGL.
globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1,close(){}});
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function model(name){
  const bytes=await readFile(new URL('../public/story/'+name+'.glb',import.meta.url));
  return loader.parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
}
const guest=await model('guest');
const mixer=new AnimationMixer(guest.scene);
const ankle=new Vector3(),knee=new Vector3();
function world(name,result){
  const object=guest.scene.getObjectByName(name);
  assert.ok(object,'Missing guest joint '+name);
  return object.getWorldPosition(result);
}
for(const [name,sampleEnd] of [['Walk_Relaxed',1.99],['Sit_Stand',3.32]]){
  const clip=guest.animations.find(value=>value.name===name);
  assert.ok(clip,'Missing guest animation '+name);
  mixer.stopAllAction();
  const action=mixer.clipAction(clip).play();
  action.paused=true;
  for(let i=0;i<=120;i++){
    action.time=i/120*sampleEnd;
    mixer.update(0);
    guest.scene.updateMatrixWorld(true);
    const pelvis=world('pelvis',point);
    assert.ok(pelvis.y>=.55&&pelvis.y<=.89,name+' pelvis leaves its authored height range');
    if(name==='Walk_Relaxed'){
      assert.ok(Math.abs(pelvis.z-.023)<.025,'The walk clip contains unintended root translation');
    }
    for(const side of ['l','r']){
      world('foot_'+side,ankle);
      world('calf_'+side,knee);
      assert.ok(ankle.distanceTo(knee)>.35&&ankle.distanceTo(knee)<.45,name+' separates the shoe from the calf');
      if(name==='Sit_Stand')assert.ok(Math.abs(ankle.y-.071)<.017,'The feet lift during the sit');
    }
  }
}
console.log('Camera continuity, guest walk and sit keyframes, floor clearance, kitchen pickup and table delivery passed.');
