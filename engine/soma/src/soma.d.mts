export const versionInfo: Readonly<{ kernel: string; build: number; solver: '1.x' }>;
export const fixedDelta: number;
export type Vec3 = [number, number, number];
export type XYZ = readonly [number,number,number] | Float32Array | Float64Array;
export interface Spawn { x?: number; z?: number; height?: number; cloth?: number }
export interface SurfaceHit {
 readonly body: PhysicsBody;
 readonly point: Vec3;
 readonly normal: Vec3;
 readonly distance: number;
 readonly material: string;
}
export interface Joint {
 index:number; label:string; position:Vec3; velocity:Vec3;
 inverseMass:number; fixed:boolean; radius:number; groundDepth:number; groundLoad:number;
}
export interface Hinge {
 index:number; label:string; parent:number; child:number;
 angle:number; axis:Vec3; speed:number;
}
export interface TorqueJoint {
 index:number; label:string; hinge:boolean; segments:[number,number,number,number];
}
export interface Tuning {
 stiffness?:number; friction?:number; range?:number; freeRange?:number; compliance?:number;
}
export class PhysicsBody {
 private constructor();
 readonly kind:'ball'|'humanoid';
 readonly solver:'ball'|'classic';
 readonly backend:'ball'|'wasm'|'portable';
 readonly position:Vec3;
 readonly joints:Joint[];
 readonly hinges:Hinge[];
 readonly torqueJoints:TorqueJoint[];
 readonly environmentContacts:number;
 readonly vertexCount:number;
 readonly mesh:{
  indices:Uint32Array; uv:Float32Array;
  groups:{start:number;count:number;name:string;texture:string|null;color:number[]}[];
 };
 /** Six scalars per joint, XYZ in metres followed by XYZ in metres/second. */
 writeState(target?:Float64Array):Float64Array;
 writePositions(target?:Float32Array):Float32Array;
 /** One tick. Optional point and force are in world coordinates. */
 applyForce(index:number,force:XYZ,at?:XYZ):void;
 applyImpulse(index:number,impulse:XYZ,at?:XYZ):void;
 /** Scalar flexion at elbow/knee, or a world moment projected onto the segment pair. */
 applyTorque(index:number,torque:number|XYZ):void;
 clearLoads():void;
 tune(values:Tuning & {softness?:number}):void;
 configureParts(parts:Record<string,Tuning>):void;
 push(velocity:XYZ):void;
 drag(index:number,target:XYZ):void;
 release():void;
 freeze(index:number):void;
 unfreeze(index?:number):void;
 reset():void;
}
export class PhysicsWorld {
 constructor(options?:{gravity?:number});
 gravity:number;
 readonly ticks:number;
 readonly size:number;
 addBall(options?:Spawn):PhysicsBody;
 addPMX(bytes:ArrayBuffer|ArrayBufferView,options?:Spawn):PhysicsBody;
 /** Decoded, structured-cloneable BG model. */
 addModel(asset:object,options?:Spawn):PhysicsBody;
 addStaticMesh(positions:ArrayLike<number>,indices:readonly number[]|Uint16Array|Uint32Array):()=>boolean;
 raycast(origin:XYZ,direction:XYZ):SurfaceHit|null;
 press(hit:SurfaceHit):void;
 nudge(hit:SurfaceHit,strength?:number):boolean;
 step(ticks?:number):void;
 advance(seconds:number):number;
 remove(body:PhysicsBody):boolean;
 dispose():void;
}
export {PhysicsBody as Body,PhysicsWorld as World};
