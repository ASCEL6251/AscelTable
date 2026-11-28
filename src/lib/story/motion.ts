import { CatmullRomCurve3,MathUtils,Vector3 } from 'three';

export const diningTables=[
  [-4.48,1.42,.78],[-6.18,-1.25,.64],[-.66,2.9,.73],[-.7,-1.23,.7],
] as const;
export const seat={x:diningTables[0][0],z:2.72,height:.46};
export const plate={x:-3.93,y:.902,z:1.67};
type Waypoint=[number,number];

export function route(points:Waypoint[]){
  const curve=new CatmullRomCurve3(points.map(([x,z])=>new Vector3(x,0,z)),false,'centripetal');
  const length=curve.getLength();
  const facing=new Vector3();
  return {
    length,
    sample(progress:number,position:Vector3){
      const fraction=MathUtils.clamp(progress,0,1);
      curve.getPointAt(fraction,position);
      curve.getTangentAt(fraction,facing);
      return Math.atan2(facing.x,facing.z);
    },
  };
}
export function turn(a:number,b:number,amount:number){
  const change=MathUtils.euclideanModulo(b-a+Math.PI,Math.PI*2)-Math.PI;
  return a+change*amount;
}

// Waypoints follow the dining-room aisles. The seated guest leaves the walking
// track from the side of the chair. The waiter stops outside the table radius.
export const guestRoute=route([[-5.85,5.62],[-5.85,4.77],[-5.74,3.70],[-5.33,3.13],[-5.04,2.82]]);
export const kitchenPickup={x:3.95,y:1.015,z:-2.15};
export const waiterApproach=route([[5.04,.53],[5.15,-.46],[4.94,-1.31],[4.45,-1.49],[4.10,-1.52]]);
export const waiterRoute=route([[4.10,-1.52],[3.31,-1.32],[2.53,-1.22],[1.66,-1.13],[1.46,-.29],[1.36,.63],[.62,.92],[-.42,.68],[-1.58,.57],[-2.55,1.05],[-2.63,1.86],[-3.32,2.08]]);
