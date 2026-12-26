// Match the portable guard. Use the outward garment normal even when
// the limb centre has just crossed the panel, rather than flipping sides.
struct MovingLimb {V a,b,oldA,oldB,restA,restB;double radius,kind;};
static_assert(sizeof(MovingLimb)==160);
INLINE double along(V p,V a,V b){
 const V d=b-a;const double size=d.dot(d);
 return mini(1,maxi(0,(p-a).dot(d)/(size?size:1)));
}
EXPORT(garments) int garments(const int* ids,int count,const MovingLimb* limbs,int n,
 const float* data,const float* pose,int size,const float* base,float* out,const unsigned char* hidden,const Cloth* state,const ClothInfo* info,const int* seams,int links,
 const int* heads,const int* next,const unsigned* to,unsigned char* pins){
 bool changed=false;
 for(int i=0;i<count;i++){
  const int id=ids[4*i],code=ids[4*i+1],kind=code&7,arm=code>>3,idx=ids[4*i+3];
  if(kind==5||arm)pins[id]=arm&&!hidden[ids[4*i+2]]?2:0;
  if(hidden[ids[4*i+2]])continue;
  const float* v=data+16*id;
  const V p=xyz(base+3*id)+xyz(out+4*id),origin=xyz(v),normal=xyz(v+3);
  V N={};
  for(int k=0;k<4;k++){
   const double w=v[12+k];if(!w||!(v[8+k]>=0&&v[8+k]<size/16))continue;
   const float* m=pose+int(v[8+k])*16;
   N=N+(xyz(m)*normal.x+xyz(m+4)*normal.y+xyz(m+8)*normal.z)*w;
  }
  if(N.length()<.1)continue;
  N=N.unit();double push=0;
  const V last=state[idx].p;
  const V motion=__builtin_isnan(last.x)?V{}:xyz(base+3*info[idx].id)-last;
  V radial={};double deepest=0;
  for(int j=0;j<n;j++){
   if(arm&&j!=arm-1)continue;
   const auto& c=limbs[j];if(!(kind&int(c.kind)))continue;
   const double t=along(p,c.a,c.b),reach=c.radius+.055;
   const V axis=c.a*(1-t)+c.b*t,d=p-axis;
   if(d.dot(d)>reach*reach)continue;
   const double u=along(origin,c.restA,c.restB);
   const V bind=origin-(c.restA*(1-u)+c.restB*u);
   const double radius=mini(c.radius+.005,bind.length());
   // Inward-facing lining and grazing contacts have no trustworthy outward
   // normal. Only recover actual overlap, never exceed the bind clearance.
   const double distance=d.length();
   if(distance>.0001&&radius-distance>deepest){
    deepest=radius-distance;radial=d*(deepest/distance);
   }
   if(arm||bind.dot(normal)<.012)continue;
   const double gap=d.dot(N),side2=maxi(0,d.dot(d)-gap*gap);
   if(gap<-.55*c.radius||side2>=radius*radius)continue;
   const double lead=mini(.008,maxi(0,(axis-motion-(c.oldA*(1-t)+c.oldB*t)).dot(N)));
   push=maxi(push,__builtin_sqrt(radius*radius-side2)-gap+lead);
  }
  if(push>0||deepest>0){
   V offset=push>0?N*mini(push,.16):radial;
   // Re-evaluate the closest point after an oblique normal correction.
   for(int j=0;j<n;j++){
    if(arm&&j!=arm-1)continue;
    const auto& c=limbs[j];if(!(kind&int(c.kind)))continue;
    const V q=p+offset;
    const double t=along(q,c.a,c.b);
    const V d=q-(c.a*(1-t)+c.b*t);
    const double distance=d.length();
    if(distance>=c.radius+.005||distance<.0001)continue;
    const double u=along(origin,c.restA,c.restB);
    const V bind=origin-(c.restA*(1-u)+c.restB*u);
    const double radius=mini(c.radius+.005,bind.length());
    if(distance<radius)offset=offset+d*(radius/distance-1);
   }
   const double amount=offset.length();
   const double limit=arm?.018:.16;
   if(amount>limit)offset=offset*(limit/amount);
   out[id*4]+=offset.x;out[id*4+1]+=offset.y;out[id*4+2]+=offset.z;
   if(kind==5)pins[id]=1;
   changed=true;
  }
 }
 // Limit differential displacement, not the length of the posed mesh.
 for(int pass=0;pass<5;pass++){
  for(int i=0;i<links;i++){
   const int* pair=seams+4*i;
   if(hidden[pair[2]]||hidden[pair[3]])continue;
   const int a=4*pair[0],b=4*pair[1];
   for(int k=0;k<3;k++){
    const double gap=double(out[b+k])-out[a+k];
    const double share=pins[pair[1]]?0:.18;
    out[a+k]+=(.8-share)*gap;out[b+k]-=share*gap;
   }
  }
  for(int i=0;i<count;i++){
   const int* row=ids+4*(pass%2?count-1-i:i);
   const bool sleeve=row[1]>=8;
   if((sleeve?pass>=3:row[1]!=5)||hidden[row[2]])continue;
   const int a=row[0];
   for(int e=heads[a];e>=0;e=next[e]){
    const int b=to[e];if(b<=a||(sleeve?pins[b]!=2:pins[a]&&pins[b]))continue;
    const V gap=xyz(out+4*b)-xyz(out+4*a);
    const double mag=gap.length();
    if(mag<=.002)continue;
    const double limit=.002+.20*(xyz(data+16*b)-xyz(data+16*a)).length();
    if(mag<=limit)continue;
    const double share=sleeve?.5:pins[a]?0:pins[b]?1:.5;
    const V shift=gap*(.96*(1-limit/mag));
    out[4*a]+=shift.x*share;out[4*a+1]+=shift.y*share;out[4*a+2]+=shift.z*share;
    out[4*b]-=shift.x*(1-share);out[4*b+1]-=shift.y*(1-share);out[4*b+2]-=shift.z*(1-share);
   }
  }
 }
 return changed;
}
