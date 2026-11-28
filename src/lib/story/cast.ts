import * as T from 'three';
import { GLTFLoader,type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { group } from './props';
type Point=[number,number,number];
type Side='left'|'right';
type Cue={clip:string;time:number;weight?:number};

const jointNames={
  left:[
    ['upperarm_l','LeftArm','leftUpperArm','upper_arm.L','mixamorigLeftArm'],
    ['lowerarm_l','LeftForeArm','leftLowerArm','forearm.L','mixamorigLeftForeArm'],
    ['hand_l','LeftHand','leftHand','hand.L','mixamorigLeftHand'],
  ],
  right:[
    ['upperarm_r','RightArm','rightUpperArm','upper_arm.R','mixamorigRightArm'],
    ['lowerarm_r','RightForeArm','rightLowerArm','forearm.R','mixamorigRightForeArm'],
    ['hand_r','RightHand','rightHand','hand.R','mixamorigRightHand'],
  ],
};

export async function loadStoryAssets(){
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const textures=new T.TextureLoader();
  const floor=textures.loadAsync('/story/oak-floor.webp');
  const bump=textures.loadAsync('/story/oak-normal.webp');
  const model=(name:string)=>loader.loadAsync('/story/'+name+'.glb');
  const [guest,waiter,chef,owner,diffuse,normal]=await Promise.all([
    model('guest'),model('waiter'),model('chef'),model('owner'),floor,bump,
  ]);
  diffuse.colorSpace=T.SRGBColorSpace;
  const wood=new T.MeshStandardMaterial({
    color:'#e0c9a9',map:diffuse,normalMap:normal,normalScale:new T.Vector2(.47,.47),roughness:.61,
  });
  const floorMaterial=wood.clone();
  for(const slot of ['map','normalMap'] as const){
    const tiled=wood[slot]!.clone();
    tiled.wrapS=tiled.wrapT=T.RepeatWrapping;tiled.repeat.set(9,6);tiled.anisotropy=4;tiled.needsUpdate=true;
    floorMaterial[slot]=tiled;
  }
  return {guest,waiter,chef,owner,wood,floorMaterial};
}

export function rig(parent:T.Object3D,asset:GLTF,{hide=[]}:{hide?:string[]}={}){
  const root=group(parent);
  const model=asset.scene;
  root.add(model);
  model.traverse(object=>{
    if(hide.includes(object.name))object.visible=false;
    if(object instanceof T.Mesh){
      object.castShadow=true;object.receiveShadow=true;
      if(object instanceof T.SkinnedMesh)object.frustumCulled=false;
    }
  });
  function find(names:string[]){
    return names.map(name=>model.getObjectByName(name)).find(Boolean);
  }
  const joints={
    left:jointNames.left.map(find),
    right:jointNames.right.map(find),
  };
  const head=find(['head','Head','mixamorigHead']);
  const spine=find(['Spine','spine_01']);
  const mixer=new T.AnimationMixer(model);
  const actions=new Map(asset.animations.map(clip=>{
    const action=mixer.clipAction(clip).play();
    action.paused=true;
    return [clip.name,action] as const;
  }));
  root.updateMatrixWorld(true);
  const palmOffsets=new Map<Side,T.Vector3>();
  for(const side of ['left','right'] as const){
    const wrist=joints[side][2];
    if(!wrist)continue;
    const offset=new T.Vector3(),vertex=new T.Vector3();
    let samples=0;
    model.traverse(object=>{
      if(!(object instanceof T.SkinnedMesh)||!object.visible)return;
      const joint=object.skeleton.bones.indexOf(wrist as T.Bone);
      const indexes=object.geometry.getAttribute('skinIndex'),weights=object.geometry.getAttribute('skinWeight');
      if(joint<0||!indexes||!weights)return;
      const stride=Math.max(1,Math.floor(indexes.count/16000));
      for(let i=0;i<indexes.count;i+=stride){
        const influences=[indexes.getX(i),indexes.getY(i),indexes.getZ(i),indexes.getW(i)];
        const powers=[weights.getX(i),weights.getY(i),weights.getZ(i),weights.getW(i)];
        if(!influences.some((value,index)=>value===joint&&powers[index]>.62))continue;
        object.getVertexPosition(i,vertex);
        object.localToWorld(vertex);
        wrist.worldToLocal(vertex);
        if(vertex.length()<.21){offset.add(vertex);samples++}
      }
    });
    if(samples)palmOffsets.set(side,offset.divideScalar(samples));
  }
  const rest=new Map<T.Object3D,T.Quaternion>();
  for(const joint of [...joints.left,...joints.right,head,spine])if(joint)rest.set(joint,joint.quaternion.clone());
  function pose(cues:Cue[]=[]){
    for(const [joint,rotation] of rest)joint.quaternion.copy(rotation);
    for(const action of actions.values())action.setEffectiveWeight(0);
    for(const {clip,time,weight=1} of cues){
      const action=actions.get(clip);
      if(!action)continue;
      const length=action.getClip().duration;
      action.time=T.MathUtils.euclideanModulo(time,length||1);
      action.setEffectiveWeight(weight);
    }
    mixer.update(0);
    root.updateWorldMatrix(true,true);
  }
  const base=new T.Vector3(),mid=new T.Vector3(),end=new T.Vector3(),goal=new T.Vector3(),bend=new T.Vector3(),axis=new T.Vector3();
  const from=new T.Vector3(),to=new T.Vector3(),pivot=new T.Vector3(),sideVector=new T.Vector3();
  const rotation=new T.Quaternion(),correction=new T.Quaternion(),inverseParent=new T.Quaternion();
  function point(joint:T.Object3D,child:T.Object3D,target:T.Vector3){
    joint.getWorldPosition(pivot);
    child.getWorldPosition(from).sub(pivot).normalize();
    to.copy(target).sub(pivot).normalize();
    if(from.lengthSq()<.5||to.lengthSq()<.5)return;
    correction.setFromUnitVectors(from,to);
    joint.getWorldQuaternion(rotation).premultiply(correction);
    if(joint.parent)rotation.premultiply(joint.parent.getWorldQuaternion(inverseParent).invert());
    joint.quaternion.copy(rotation);
    joint.updateWorldMatrix(false,true);
  }
  const anatomicalSide=(side:Side)=>{
    const shoulder=joints[side][0];
    if(!shoulder)return side==='left'?1:-1;
    shoulder.getWorldPosition(sideVector);
    return Math.sign(root.worldToLocal(sideVector).x)||1;
  };
  function reach(side:Side,target:Point,strength=1){
    const [upper,lower,hand]=joints[side];
    if(!upper||!lower||!hand||strength<=0)return;
    upper.getWorldPosition(base);lower.getWorldPosition(mid);hand.getWorldPosition(end);
    const outward=anatomicalSide(side);
    const armLength=base.distanceTo(mid),forearmLength=mid.distanceTo(end);
    root.localToWorld(goal.set(...target));
    goal.lerp(end,1-strength);
    axis.copy(goal).sub(base);
    if(axis.lengthSq()<.00001||armLength<=0||forearmLength<=0)return;
    const distance=T.MathUtils.clamp(axis.length(),Math.abs(armLength-forearmLength)+.012,armLength+forearmLength-.009);
    axis.normalize();
    goal.copy(base).addScaledVector(axis,distance);
    root.localToWorld(bend.set(outward,.26,.20)).sub(base);
    bend.addScaledVector(axis,-bend.dot(axis)).normalize();
    const part=(distance*distance+armLength*armLength-forearmLength*forearmLength)/(2*distance);
    mid.copy(base).addScaledVector(axis,part).addScaledVector(bend,Math.sqrt(Math.max(0,armLength*armLength-part*part)));
    point(upper,lower,mid);
    point(lower,hand,goal);
  }
  function hand(side:Side,result:T.Vector3){
    const wrist=joints[side][2];
    if(wrist)return wrist.getWorldPosition(result);
    return root.localToWorld(result.set(0,1,.32));
  }
  function palm(side:Side,result:T.Vector3){
    const wrist=joints[side][2],offset=palmOffsets.get(side);
    if(wrist&&offset)return wrist.localToWorld(result.copy(offset));
    return hand(side,result);
  }
  function alignPalm(side:Side,direction:Point,strength:number){
    const wrist=joints[side][2],offset=palmOffsets.get(side);
    if(!wrist||!offset||strength<=0)return;
    wrist.getWorldPosition(pivot);
    wrist.localToWorld(from.copy(offset)).sub(pivot).normalize();
    to.set(...direction).transformDirection(root.matrixWorld);
    correction.setFromUnitVectors(from,to);
    wrist.getWorldQuaternion(rotation).premultiply(correction);
    if(wrist.parent)rotation.premultiply(wrist.parent.getWorldQuaternion(inverseParent).invert());
    wrist.quaternion.slerp(rotation,strength);
    wrist.updateWorldMatrix(false,true);
  }
  function lookDown(amount:number){
    if(head)head.rotateX(amount);
  }
  return {root,pose,reach,hand,palm,alignPalm,lookDown,anatomicalSide,lean:(amount:number)=>spine?.rotateX(amount)};
}
