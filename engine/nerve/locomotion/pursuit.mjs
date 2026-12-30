const continuousDrive=-2 // r5Catch running regime
const clamp=(x,l,h)=>Math.min(h,Math.max(l,x))
// Support leg s, native joint coordinates in radians.
function drive(a,v,s,c,open,clearance){
 const [push,flex,toe,threshold,fold,width,turn,edge,reach,heel,rest,arm,extend,drop,curl,split,side]=c
 const j=s?7:14,dir=s?1:-1
 const through=open||v[j]>=threshold
 const lean=v[5]+.04*v[45]
 const bank=clamp(.45*v[4]+.09*v[44],-.23,.23)
 const drift=clamp(.18*v[0]+.07*v[40]-.28*v[3],-.18,.18)
 const swingSide=side+drift-v[4]*.72
 const supportSide=width+bank
 // Keep driving the support knee through toe-off. Fold only once clear.
 const off=through&&clearance[s]>.018
 const stance=[(through?extend:push)+.72*(lean-.24),off?1.14:through?drop:flex,off?-.32:toe]
 const swing=through?[reach+.78*(lean-.24)+.08*(v[42]-2.6),curl,heel]:[1.64,1.54,-.28]
 // The arm opposite the advancing thigh comes forward.
 const pump=dir*clamp(split,.64,1.2)
 a.r5Catch(...(s?swing:stance),...(s?stance:swing),(through?rest:fold)-.45*(lean-.24),clamp(arm,-.32,.12),
  s?swingSide:supportSide,turn*dir+.8*v[3]+.08*v[43],pump,s?0:edge+bank,s?edge+bank:0,continuousDrive,s?supportSide:swingSide)
 return through
}

// Match impact states in the starting lane, independently of time and step count.
function select(rows,v,s){
 let best=Infinity,choice
 for(const [foot,x,yaw,roll,pitch,dx,dz,dp,params] of rows){
  if(foot!==s)continue
  const cost=9*(x-v[0])**2+4*(yaw-v[3])**2+9*(roll-v[4])**2+
   9*(pitch-v[5])**2+(dx-v[40])**2+(dz-v[42])**2+.05*(dp-v[45])**2
  if(cost<best){best=cost;choice=params}
 }
 return choice
}
export class Pursuit {
 support=1
 advance(p,a,d){
  const v=new Float64Array(a.memory.buffer,a.r4State(),93)
  const policy=v[85]>.8?long:short
  const next=1-this.support
  if(!this.params){
   this.params=policy.push
   p.plantedAt=p.clock
  }
  if(d.clearance[next]>.019)this.air=true
  if(this.air&&d.feetN[next]>60){
   this.support=next
   this.air=this.open=false
   this.params=select(policy.rows,v,next)
   p.fallStage='hold'
   p.plantedAt=p.clock
   p.steps++
   p.emit(p.steps===1?'plant':'step',p.steps)
   if(!p.leaning)return
  }
  if(p.clock-p.plantedAt>72||!this.params)return p.interrupt('未接住重心')
  this.open=drive(a,v,this.support,this.params,this.open,d.clearance)
 }
}
// Contact samples grouped by supporting foot. Radians and SI units.
const long={push:[-0.043,0.023,0.196,1.196,0.05,-0.028,0.198,0.179,0.888,-0.385,0.008,-0.115,-0.081,0.043,0.322,0.788,0.059],rows:[
 [0,0.067518,0.140139,-0.095603,0.456534,0.418705,1.779682,-1.882586,[0.487,0.453,-0.241,1.52,0.265,0.048,0.214,-0.088,0.76,-0.098,-0.164,-0.221,-0.241,-0.161,0.239,1.355,-0.053]],
 [0,0.112232,0.17195,-0.248856,0.424243,0.377202,2.060932,-1.094422,[0.318,0.469,-0.329,1.044,0.046,-0.153,0.115,0.095,0.659,-0.007,-0.159,-0.12,0.082,-0.071,-0.063,1.186,0.05]],
 [1,0.118868,0.084097,-0.050869,0.299452,0.013336,2.151329,0.78053,[0.637,0.783,-0.238,1.364,0.198,0.145,-0.063,-0.016,0.94,0.065,-0.036,-0.188,0.139,0.069,0.292,0.917,-0.022]]
]}
const short={push:[-0.238,-0.033,-0.972,1.536,0.075,0.019,0.146,-0.009,0.913,-0.269,0.048,-0.008,-0.138,0.265,0.546,1.171,-0.055],rows:[
 [0,-0.263512,-0.358445,-0.189036,0.31962,0.207255,1.097688,2.579527,[0.369,0.469,0.198,0.99,-0.52,-0.048,0.11,0.133,0.825,0.293,0.015,0.16,0.307,-0.311,0.224,1.145,0.001]],
 [0,-0.014554,-0.29965,-0.045357,0.543005,-0.173752,1.64905,1.266289,[0.112,0.548,-0.016,1.521,-0.07,0.108,0.073,-0.058,0.824,0.072,-0.093,0.068,-0.086,0.61,0.375,0.769,-0.152]],
 [0,0.041669,0.225012,0.105667,0.327753,0.505365,1.5897,-1.153981,[0.297,1.092,-0.73,1.783,-0.09,-0.071,-0.011,-0.133,0.676,0.199,-0.305,-0.155,-0.273,-0.018,0.175,1.298,-0.037]],
 [1,-0.199982,-0.109524,0.015069,0.167969,-0.84971,1.74046,0.678793,[0.098,0.571,0.103,0.9,0.199,-0.056,-0.277,0.056,0.774,0.088,-0.308,0.057,0.118,0.262,0.252,0.886,0.055]],
 [1,-0.132292,-0.405094,0.027142,0.52714,0.498983,0.85441,2.310573,[0.151,0.429,-0.156,1.15,-0.026,-0.301,0.14,0.064,0.926,0.07,-0.143,-0.047,-0.338,-0.141,0.365,0.886,0.057]],
 [1,0.025915,0.172267,0.232683,0.46451,-0.64574,1.065559,3.212814,[0.386,0.731,-0.317,1.55,-0.421,0.106,0.642,-0.259,0.72,0.021,0.05,0.32,0.196,0.075,0.323,0.537,-0.005]]
]}
