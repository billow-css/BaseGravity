export const versionInfo: Readonly<{ version: string; kernel: string; build: number }>;
/** Seconds per physics tick, 1/120. */
export const fixedDelta: number;
export type Vec3 = [number, number, number];
export type XYZ = readonly [number,number,number] | Float32Array | Float64Array;
export type Bytes = ArrayBuffer | ArrayBufferView;
export interface Spawn { x?: number; z?: number; height?: number }
export interface CharacterSpawn extends Spawn { active?: boolean; autoRise?: boolean }
export interface SurfaceHit {
  readonly body: PhysicsBody;
  readonly point: Vec3;
  readonly normal: Vec3;
  readonly distance: number;
  readonly material: string;
}
export interface Mesh {
  indices: Uint32Array;
  uv: Float32Array;
  groups: {start:number; count:number; name:string; texture:string|null; color:number[]}[];
}
export class PhysicsBody {
  private constructor();
  readonly kind: 'ball' | 'pmx';
  readonly position: Vec3;
  readonly active: boolean;
  readonly phase: string;
  readonly solver: 'ball' | 'classic' | 'active';
  readonly fallbackReason: string | null;
  readonly joints: {index:number; label:string; position:Vec3}[];
  readonly vertexCount: number;
  readonly mesh: Mesh;
  readonly expressions: string[];
  readonly motionTime: number | null;
  /** World-space XYZ after skinning and surface deformation. */
  writePositions(target?: Float32Array): Float32Array;
  setActive(active: boolean): void;
  setExpression(key: string, amount?: number): boolean;
  playVMD(bytes: Bytes, options?: {loop?: boolean; weight?: number}): number;
  stopVMD(): void;
  push(velocity: XYZ): void;
  drag(index: number, target: XYZ): void;
  release(): void;
  freeze(index: number): void;
  unfreeze(index?: number): void;
  reset(): void;
}
export class PhysicsWorld {
  constructor(options?: {gravity?: number});
  gravity: number;
  readonly ticks: number;
  readonly size: number;
  addBall(options?: Spawn): PhysicsBody;
  addPMX(bytes: Bytes, options?: CharacterSpawn): PhysicsBody;
  /** Registers a world-space triangle mesh. Returns an unregister function. */
  addStaticMesh(positions: ArrayLike<number>, indices: readonly number[] | Uint16Array | Uint32Array): () => boolean;
  /** Only dynamic bodies are pickable. Use a hit before stepping the world. */
  raycast(origin: XYZ, direction: XYZ): SurfaceHit | null;
  press(hit: SurfaceHit): void;
  nudge(hit: SurfaceHit, strength?: number): boolean;
  step(ticks?: number): void;
  /** Accepts 0–1 seconds. Accumulates partial ticks, returns the number executed. */
  advance(seconds: number): number;
  remove(body: PhysicsBody): boolean;
  dispose(): void;
}
