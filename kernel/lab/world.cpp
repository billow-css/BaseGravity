// Each actor owns an isolated WebAssembly instance. Only numeric rig
// dimensions, controls and solved points cross the frame boundary.
#include "support-control.h"
#include "traction.h"
#include <memory>

namespace {
constexpr int capacity=131072;
double input[capacity],output[512];
struct Reader {
    int at=0,count;
    explicit Reader(int n):count(n){}
    explicit operator bool()const{return true;}
    Reader& operator>>(double& x){
        if(at>=count||!std::isfinite(input[at]))invalidState("packet");
        x=input[at++];return *this;
    }
    Reader& operator>>(int& x){
        double v;*this>>v;
        if(std::abs(v)>capacity||v!=std::floor(v))invalidState("integer");
        x=int(v);return *this;
    }
    Reader& operator>>(bool& x){int v;*this>>v;x=v!=0;return *this;}
    Reader& operator>>(V& x){return *this>>x.x>>x.y>>x.z;}
};
struct World {
    Support a;
    Tail tail;
    WorldContacts contacts;
    Traction grip;
    int tick=0;
    std::vector<int> handles{0,1,2};
    World(Shape s,int pose):a(s,pose==1?"sit":pose==2?"kneel":"idle"){}
    void start(Reader& rd,int pose,double x,double y,double z,double yaw){
        a.q[0]=x;a.q[1]+=y;a.q[2]=z;a.q[3]=yaw;
        a.now.build(a.s,a.q);
        a.adaptive=a.responsive=a.predictive=true;
        a.planner.mode=2;
        bool t,p;rd>>t>>p;
        if(t){tail.read(rd,a.now);a.tail=&tail;}
        // The host already solves the visible outfit. The sandbox material
        // coupons do not correspond to a second garment in this scene.
        if(p)invalidState("unexpected lab patch");
        a.envelope.read(rd);a.envelope.deep=pose?1:0;
        // Older lab packets have no authored neck-to-head depth.
        if(rd.at<rd.count){
            double depth;rd>>depth;
            const double limit=.30*std::abs(a.s.head-a.s.neck);
            a.s.headForward=std::clamp(depth,-limit,limit);
            a.now.build(a.s,a.q);
        }
        for(int i:{0,1}){
            int leg=a.now.hips[i],arm=a.now.shoulders[i];
            handles.insert(handles.end(),{arm,arm+1,a.now.wrists[i]+1,leg,leg+2,leg+4});
        }
        if(t)handles.push_back(-1);
    }
    // Read host interaction impulses and environment samples once.
    void scene(int count,bool viewer){
        Reader rd(count);
        int hits,n;rd>>hits>>n;
        if(hits<0||hits>15||n<0||n>256)invalidState("contact count");
        auto endpoint=[&](){
            int id;rd>>id;
            if(id<0||id>=15)invalidState("contact point");
            return handles[id];
        };
        contacts.planes.clear();contacts.kick={};
        for(int i=0;i<hits;i++){
            const Point& p=a.now.points[endpoint()];
            V impulse;rd>>impulse;
            add(contacts.kick,p.J[0],impulse.x);
            add(contacts.kick,p.J[1],impulse.y);
            add(contacts.kick,p.J[2],impulse.z);
        }
        for(int i=0;i<n;i++){
            const int first=endpoint(),second=endpoint();
            double t,gap;V normal;rd>>t>>normal>>gap;
            contacts.planes.push_back({first,second,t,normal,gap});
        }
        a.scene=(hits||n)?&contacts:nullptr;
        if(viewer)rd>>a.attention.eye;
        if(rd.at<count)rd>>a.attention.focus>>a.attention.touch;
        if(rd.at!=count)invalidState("attention packet");
    }
    int emit(){
        int n=0;
        auto put=[&](V p){output[n++]=p.x;output[n++]=p.y;output[n++]=p.z;};
        for(auto p:a.now.pose)put(p);
        for(int k:a.now.wrists)put(a.now.points[k].p);
        for(auto& node:tail.nodes)put(node.p);
        put(a.now.chest.x);put(a.now.head.x);put(a.now.head.y);
        for(auto arm:a.now.humerus)put(arm.x);
        for(int i:{0,1}){put(a.now.thighFrame[i].x);put(a.now.footFrame[i].x);}
        output[n++]=a.posture.current;output[n++]=a.posture.busy;
        output[n++]=a.planner.action;output[n++]=a.motion.steps;
        output[n++]=a.motion.gear;output[n++]=a.assist.x;
        output[n++]=a.posture.recovering;output[n++]=a.planner.following;
        return n;
    }
    void run(int steps,int id,V target,double gain,double drive){
        if(id< -1||id>=int(handles.size())||steps<1||steps>24)invalidState("control");
        const int point=id<0?1:handles[id];
        const bool direct=(id>=0&&id<=6)||(id>=9&&id<=12);
        grip.begin(direct?point:-1,direct?a.now.points[point].p:V{});
        tail.held=point<0;
        for(int i=0;i<steps;i++){
            V force{};
            if(point<0){
                auto& tip=tail.nodes.back();
                const V f=tail.tipForce(target,gain);
                tip.v=tip.v+f*(h*tip.w*std::min(1.,32/std::max(1e-9,f.length())));
            }else if(id>=0){
                const auto& b=a.now.points[point];
                if(direct)force=grip.sample(target,steps-i,b.p,b.velocity(a.v),id<3||b.group==6,gain);
                else{
                    force=(target-b.p)*(680*gain)-b.velocity(a.v)*(32*std::sqrt(gain));
                    force=force*std::min(1.,360/std::max(1e-9,force.length()));
                }
            }
            a.run(tick++*h,a.sitting?"sit":a.kneeling?"kneel":"idle",
                point,force,drive,direct?grip.cursor:target,id>=0);
        }
    }
};
std::unique_ptr<World> world;
}

#ifdef __wasm__
#define API(name) extern "C" __attribute__((export_name(#name)))
#else
#define API(name) extern "C"
#endif
API(buffer) double* buffer(){return input;}
API(result) double* result(){return output;}
API(create) int create(int count,int pose,double x,double y,double z,double yaw){
    if(count<=0||count>capacity||pose<0||pose>2)return 0;
    Reader rd(count);
    Shape s{};s.fitted=s.mobile=s.tracking=true;
    rd>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
      >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight;
    world=std::make_unique<World>(s,pose);
    world->start(rd,pose,x,y,z,yaw);
    return rd.at==count?world->emit():0;
}
API(advance) int advance(int steps,int id,double x,double y,double z,double gain,
                          double drive,double gravity,double idle,int flags,int pose,
                          double dx,double dy,double dz,int samples){
    if(!world||samples<0||samples>capacity)return 0;
    auto& a=world->a;
    a.attention.gaze=!(flags&8);a.attention.response=!(flags&16);
    a.attention.viewer=flags&32;a.attention.touch=0;
    if(samples)world->scene(samples,a.attention.viewer);else a.scene=nullptr;
    a.braceEnabled=flags&1;a.planner.transferAssist=flags&2;a.planner.autoRise=flags&4;
    a.idleStrength=idle;a.gravity=gravity;
    if(pose>=0&&pose<=2){a.posture.wanted=pose;a.planner.retry=true;}
    a.v[0]+=dx;a.v[1]+=dy;a.v[2]+=dz;
    world->run(steps,id,{x,y,z},gain,gravity>0?drive:0);
    return world->emit();
}
