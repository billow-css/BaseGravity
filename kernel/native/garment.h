// Match the portable guard. Use the outward garment normal even when
// the limb centre has just crossed the panel, rather than flipping sides.
struct MovingLimb {V a,b,oldA,oldB,restA,restB;double radius,kind;};
static_assert(sizeof(MovingLimb)==160);
INLINE double along(V p,V a,V b){
 const V d=b-a;const double size=d.dot(d);
 return mini(1,maxi(0,(p-a).dot(d)/(size?size:1)));
}
EXPORT(garments) void garments(const int* ids,int count,const MovingLimb* limbs,int n,
 const float* data,const float* pose,int size,const float* base,float* out,const unsigned char* hidden,const Cloth* state,const ClothInfo* info,const int* seams,int links,
 const int* heads,const int* next,const unsigned* to){
 for(int i=0;i<count;i++){
  const int id=ids[4*i],kind=ids[4*i+1],idx=ids[4*i+3];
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
   if(bind.dot(normal)<.012)continue;
   const double gap=d.dot(N),side2=maxi(0,d.dot(d)-gap*gap);
   if(gap<-.55*c.radius||side2>=radius*radius)continue;
   const double lead=mini(.008,maxi(0,(axis-motion-(c.oldA*(1-t)+c.oldB*t)).dot(N)));
   push=maxi(push,__builtin_sqrt(radius*radius-side2)-gap+lead);
  }
  if(push>0||deepest>0){
   const V offset=push>0?N*mini(push,.16):radial;
   out[id*4]+=offset.x;out[id*4+1]+=offset.y;out[id*4+2]+=offset.z;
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
    out[a+k]+=.62*gap;out[b+k]-=.18*gap;
   }
  }
  for(int i=0;i<count;i++){
   const int* row=ids+4*(pass%2?count-1-i:i);
   if(row[1]!=5||hidden[row[2]])continue;
   const int a=row[0];
   for(int e=heads[a];e>=0;e=next[e]){
    const int b=to[e];if(b<=a)continue;
    const V gap=xyz(out+4*b)-xyz(out+4*a);
    const double mag=gap.length();
    if(mag<=.002)continue;
    const double limit=.002+.20*(xyz(data+16*b)-xyz(data+16*a)).length();
    if(mag<=limit)continue;
    const V shift=gap*(.48*(1-limit/mag));
    out[4*a]+=shift.x;out[4*a+1]+=shift.y;out[4*a+2]+=shift.z;
    out[4*b]-=shift.x;out[4*b+1]-=shift.y;out[4*b+2]-=shift.z;
   }
  }
 }
}
