// Optional scene extension. Keep the standard R3 module and training build intact.
const fs=require('node:fs');
module.exports=file=>{
 function patch(name,changes){
  let s=fs.readFileSync(file(name),'utf8');
  for(const [key,value] of changes){
   if(s.split(key).length!==2)throw Error('Unexpected R3 fragment '+key);
   s=s.replace(key,()=>value)
  }
  fs.writeFileSync(file(name),s)
 }
 patch('articulated.h',[
  ['struct Contact {',`
struct Deck {double x,z,w,d,y;};
static Deck decks[128];
static int deckCount=0;
extern "C" __attribute__((export_name("deck")))
int deck(double x,double z,double w,double d,double y){
    if(deckCount>=128||w<=0||d<=0)return 0;
    decks[deckCount++]={x,z,w*.5,d*.5,y};
    return 1;
}
inline double circuitFloor(V p){
    for(int j=deckCount-1;j>=0;j--){
        const auto& b=decks[j];
        if(std::abs(p.z-b.z)<=b.d&&std::abs(p.x-b.x)<=b.w)return b.y;
    }
    return -1.65;
}
struct Contact {`],
  ['const double top=supportTop(b);','const double top=circuitFloor(b.p);'],
  ['point(pose[3],4,.125,7','point(pose[3],4,.245,7']
 ]);
 patch('vmd-servo.h',[
  ['const double gap=p.p.y-p.radius;','const double gap=p.p.y-p.radius-circuitFloor(p.p);']
 ]);
 patch('world.cpp',[
  ['if(contacts.attached()){','if(contacts.attached()&&!clip.full){'],
  ['clip.read(rd,a,id,steps,drive,contacts.manual.frozen);',`clip.read(rd,a,id,steps,drive,contacts.manual.frozen);
            if(contacts.attached())clip.support*=.32;`]
 ]);
 patch('r3-api.h',[
  ['API(r3Bar) int r3Bar(', 'static bool rail[2]{};\nAPI(r3Bar) int r3Bar('],
  ['if(force<=0){c.release();return 1;}','if(force<=0){if(!rail[side])c.release();return 1;}'],
  ['API(r3Read) double* r3Read()',`// Independent scene hand contacts survive the ordinary VMD bar reset.
API(catchRail) int catchRail(int i,double y,double z,double radius){
    if(!world||i<0||i>1)return 0;
    auto& c=world->contacts.hands[i];
    if(radius<=0){c.release();rail[i]=false;return 1;}
    if(c.held)return 1;
    if(!r3Bar(i,-.86,.86,y,z,radius,1800,170,.8))return 0;
    rail[i]=true;
    // Seat a closed palm on the cylinder. The reaction stays force limited.
    const double dy=y-c.anchor.y,dz=z-c.anchor.z;
    const double k=std::min(1.,.064/std::max(.001,std::hypot(dy,dz)));
    c.anchor.y+=dy*k;c.anchor.z+=dz*k;
    return 1;
}
// The visible glove may end before the collision proxy. Trim the
// contact lever in bounded increments, never rewrite a solved position.
API(trimRail) void trimRail(int i,double y,double z,double dy,double dz){
    if(!world||i<0||i>1||!rail[i])return;
    auto& c=world->contacts.hands[i];
    if(!c.held)return;
    const double w=std::min(.42,.012/std::max(.00001,std::hypot(dy,dz)));
    V d=c.anchor+V{0,dy,dz}*w-V{c.anchor.x,y,z};
    const double scale=std::min(1.,.13/std::max(.00001,d.length()));
    c.anchor.y=y+d.y*scale;c.anchor.z=z+d.z*scale;
}
API(r3Read) double* r3Read()`],
  ['gap=std::min(gap,b.p.y-b.radius);','gap=std::min(gap,b.p.y-b.radius-active::circuitFloor(b.p));']
 ])
}
