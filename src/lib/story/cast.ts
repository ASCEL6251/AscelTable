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

export function rig(parent:T.Object3D,asset:GLTF,{hide=[],clips=[],chefTap=false}:{hide?:string[];clips?:string[];chefTap?:boolean}={}){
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
  const fingers=(side:Side)=>Object.fromEntries(['index','middle','ring','pinky','thumb'].map(finger=>[
    finger,[1,2,3].map(segment=>model.getObjectByName(`${finger}_0${segment}_${side[0]}`)),
  ]));
  const digits={left:fingers('left'),right:fingers('right')};
  const mixer=new T.AnimationMixer(model);
  const actions=new Map(asset.animations.filter(clip=>clips.includes(clip.name)).map(clip=>{
    const action=mixer.clipAction(clip).play();
    action.paused=true;
    return [clip.name,action] as const;
  }));
  root.updateMatrixWorld(true);
  const tapShapes: {mesh:T.SkinnedMesh;index:number}[]=[];
  const tapWrist=joints.right[2];
  // The chef has wrist weights but no finger bones. Bend only the tips
  // below the index so the palm and the tapping finger keep their shape.
  if(chefTap&&tapWrist)model.traverse(node=>{
    if(!(node instanceof T.SkinnedMesh))return;
    const wristIndex=node.skeleton.bones.indexOf(tapWrist as T.Bone);
    if(wristIndex<0)return;
    const {position,skinIndex,skinWeight}=node.geometry.attributes;
    const delta=new Float32Array(position.count*3);
    const point=new T.Vector3(),offset=new T.Vector3();
    const toMesh=new T.Matrix3().setFromMatrix4(node.skeleton.boneInverses[wristIndex].clone()
      .multiply(node.bindMatrix).invert());
    for(let i=0;i<position.count;i++){
      if(![0,1,2,3].some(slot=>skinIndex.getComponent(i,slot)===wristIndex&&skinWeight.getComponent(i,slot)>.8))continue;
      tapWrist.worldToLocal(node.localToWorld(node.getVertexPosition(i,point)));
      if(point.y>20||Math.abs(point.x)>6||Math.abs(point.z)>5)continue;
      const curl=T.MathUtils.smoothstep(point.y,13,17)*(1-T.MathUtils.smoothstep(point.z,-.90,.35))*.32;
      if(curl===0)continue;
      const y=point.y-13;
      const sine=Math.sin(curl),cosine=Math.cos(curl)-1;
      offset.set(cosine*point.x-sine*y,sine*point.x+cosine*y,0).applyMatrix3(toMesh).toArray(delta,i*3);
    }
    node.geometry.morphTargetsRelative=true;
    const shapes=node.geometry.morphAttributes.position??=[];
    const index=shapes.length;
    shapes.push(new T.BufferAttribute(delta,3));
    node.updateMorphTargets();
    tapShapes.push({mesh:node,index});
  });
  function shapeTap(amount:number){
    for(const {mesh,index} of tapShapes)mesh.morphTargetInfluences![index]=amount;
  }
  const authoredPose=new Map<T.Object3D,T.Quaternion>();
  for(const joint of [...joints.left,...joints.right,head,spine,...Object.values(digits.left).flat(),...Object.values(digits.right).flat()]){
    if(joint)authoredPose.set(joint,joint.quaternion.clone());
  }
  function pose(cues:Cue[]=[]){
    // The mixer may skip writing a joint if its sampled rotation is unchanged.
    // Restore the previous authored rotation before applying this frame's IK.
    for(const [joint,rotation] of authoredPose)joint.quaternion.copy(rotation);
    for(const action of actions.values())action.setEffectiveWeight(0);
    for(const {clip,time,weight=1} of cues){
      const action=actions.get(clip);
      if(!action)continue;
      const length=action.getClip().duration;
      action.time=T.MathUtils.euclideanModulo(time,length||1);
      action.setEffectiveWeight(weight);
    }
    mixer.update(0);
    for(const [joint,rotation] of authoredPose)rotation.copy(joint.quaternion);
    root.updateWorldMatrix(true,true);
  }
  const base=new T.Vector3(),mid=new T.Vector3(),end=new T.Vector3(),goal=new T.Vector3(),bend=new T.Vector3(),axis=new T.Vector3();
  const from=new T.Vector3(),to=new T.Vector3(),pivot=new T.Vector3(),sideVector=new T.Vector3();
  const rotation=new T.Quaternion(),correction=new T.Quaternion(),inverseParent=new T.Quaternion();
  const upperStart=new T.Quaternion(),lowerStart=new T.Quaternion();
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
  const shoulderSide=(side:Side)=>{
    const shoulder=joints[side][0];
    if(!shoulder)return side==='left'?1:-1;
    shoulder.getWorldPosition(sideVector);
    return Math.sign(root.worldToLocal(sideVector).x)||1;
  };
  const sides={left:shoulderSide('left'),right:shoulderSide('right')};
  const anatomicalSide=(side:Side)=>sides[side];
  const reachTarget=new T.Vector3();
  function reach(side:Side,target:Point,strength=1){
    reachWorld(side,root.localToWorld(reachTarget.set(...target)),strength);
  }
  function reachWorld(side:Side,target:T.Vector3,strength:number){
    const [upper,lower,hand]=joints[side];
    if(!upper||!lower||!hand||strength<=0)return;
    upper.getWorldPosition(base);lower.getWorldPosition(mid);hand.getWorldPosition(end);
    const outward=anatomicalSide(side);
    const armLength=base.distanceTo(mid),forearmLength=mid.distanceTo(end);
    goal.copy(target);
    axis.copy(goal).sub(base);
    if(axis.lengthSq()<.00001||armLength<=0||forearmLength<=0)return;
    const distance=T.MathUtils.clamp(axis.length(),Math.abs(armLength-forearmLength)+.012,armLength+forearmLength-.009);
    axis.normalize();
    goal.copy(base).addScaledVector(axis,distance);
    root.localToWorld(bend.set(outward,.26,.20)).sub(base);
    bend.addScaledVector(axis,-bend.dot(axis)).normalize();
    const part=(distance*distance+armLength*armLength-forearmLength*forearmLength)/(2*distance);
    mid.copy(base).addScaledVector(axis,part).addScaledVector(bend,Math.sqrt(Math.max(0,armLength*armLength-part*part)));
    upperStart.copy(upper.quaternion);
    lowerStart.copy(lower.quaternion);
    point(upper,lower,mid);
    point(lower,hand,goal);
    if(strength<1){
      upper.quaternion.slerp(upperStart,1-strength);
      lower.quaternion.slerp(lowerStart,1-strength);
      upper.updateWorldMatrix(false,true);
    }
  }
  function hand(side:Side,result:T.Vector3){
    const wrist=joints[side][2];
    if(wrist)return wrist.getWorldPosition(result);
    return root.localToWorld(result.set(0,1,.32));
  }
  function lookDown(amount:number){
    if(head)head.rotateX(amount);
  }
  function lookAt(target:T.Vector3,weight:number){
    if(!head||weight<=0)return;
    head.getWorldPosition(pivot);
    root.worldToLocal(to.copy(target)).sub(root.worldToLocal(pivot));
    const yaw=T.MathUtils.clamp(Math.atan2(to.x,to.z),-.72,.72);
    const pitch=T.MathUtils.clamp(Math.atan2(-to.y,Math.hypot(to.x,to.z)),-.24,.63);
    to.set(Math.sin(yaw)*Math.cos(pitch),-Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch)).transformDirection(root.matrixWorld);
    head.getWorldQuaternion(rotation);
    from.set(0,0,1).applyQuaternion(rotation);
    correction.setFromUnitVectors(from,to);
    rotation.premultiply(correction);
    if(head.parent)rotation.premultiply(head.parent.getWorldQuaternion(inverseParent).invert());
    head.quaternion.slerp(rotation,weight);
  }
  const handBasis=new T.Matrix4(),handY=new T.Vector3(),handZ=new T.Vector3(),handX=new T.Vector3();
  const contact=new T.Vector3(),wristGoal=new T.Vector3(),handScale=new T.Vector3();
  const handRotation=new T.Quaternion();
  function placeHand(side:Side,device:T.Object3D,anchor:Point,pad:Point,
    along:Point,normal:Point,strength:number,indexTip=false){
    const wrist=joints[side][2];
    if(!wrist||strength<=0)return;
    const tip=digits[side].index[2];
    contact.set(...pad);
    if(indexTip&&tip)wrist.worldToLocal(tip.localToWorld(contact));
    handY.set(...along).transformDirection(device.matrixWorld);
    handZ.set(...normal).transformDirection(device.matrixWorld);
    handX.crossVectors(handY,handZ).normalize();
    handZ.crossVectors(handX,handY);
    handRotation.setFromRotationMatrix(handBasis.makeBasis(handX,handY,handZ));
    wrist.getWorldScale(handScale);
    wristGoal.copy(contact).multiply(handScale).applyQuaternion(handRotation).negate()
      .add(device.localToWorld(reachTarget.set(...anchor)));
    reachWorld(side,wristGoal,strength);
    if(wrist.parent)handRotation.premultiply(wrist.parent.getWorldQuaternion(inverseParent).invert());
    wrist.quaternion.slerp(handRotation,strength);
    wrist.updateWorldMatrix(false,true);
  }
  function curlFingers(side:Side,strength:number,tapping=false){
    const hand=joints[side][2];
    if(!hand||strength<=0)return;
    // Flex about the hand's crosswise axis, expressed in each knuckle's frame.
    hand.getWorldQuaternion(rotation);
    from.set(1,0,0).applyQuaternion(rotation);
    for(const [finger,bones] of Object.entries(digits[side])){
      const amount=finger==='thumb'?.14:tapping&&finger==='index'?-.28:tapping?.77:.51;
      for(const [index,bone] of bones.entries()){
        if(!bone)continue;
        bone.getWorldQuaternion(inverseParent).invert();
        to.copy(from).applyQuaternion(inverseParent);
        bone.rotateOnAxis(to,amount*strength*(index===0?.71:1));
      }
    }
  }
  const thumbPad=new T.Vector3();
  function restThumb(side:Side,device:T.Object3D,anchor:Point,strength:number){
    const [base,,tip]=digits[side].thumb;
    if(!base||!tip||strength<=0)return;
    base.getWorldPosition(pivot);
    tip.localToWorld(thumbPad.set(0,.012,0));
    from.copy(thumbPad).sub(pivot).normalize();
    device.localToWorld(to.set(...anchor)).sub(pivot).normalize();
    correction.setFromUnitVectors(from,to);
    rotation.identity().rotateTowards(correction,.65*strength);
    base.getWorldQuaternion(correction).premultiply(rotation);
    if(base.parent)correction.premultiply(base.parent.getWorldQuaternion(inverseParent).invert());
    base.quaternion.copy(correction);
    base.updateWorldMatrix(false,true);
  }
  return {root,pose,reach,hand,placeHand,curlFingers,restThumb,shapeTap,lookDown,lookAt,anatomicalSide,lean:(amount:number)=>spine?.rotateX(amount)};
}
