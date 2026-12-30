// Each actor owns an isolated WebAssembly instance. Only numeric rig
// dimensions, controls and solved points cross the frame boundary.
#include "support-control.h"
#include "traction.h"
#include "vmd-motion.h"
#include "world-handoff.h"
#include <memory>

namespace {
constexpr int capacity=131072;
double input[capacity],output[1024];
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
    MotionTrace diagnostics;
    VmdMotion clip;
    VmdExit release;
    bool attachedLast=false;
    double leading=0;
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
        if(rd.at<rd.count)for(int i:{0,1}){
            auto& p=a.s.palm[i];
            rd>>p.x>>p.y>>a.s.twistBone[i];
            if(std::abs(p.x.length()-1)>.001||std::abs(p.y.length()-1)>.001||
               std::abs(p.x.dot(p.y))>.001)invalidState("wrist frame");
            p.z=cross(p.x,p.y);
        }
        a.now.build(a.s,a.q);
        for(int i:{0,1}){
            int leg=a.now.hips[i],arm=a.now.shoulders[i];
            handles.insert(handles.end(),{arm,arm+1,a.now.wrists[i]+1,leg,leg+2,leg+4});
        }
        if(t)handles.push_back(-1);
        if(rd.at<rd.count)importWorldPose(a,tail,rd);
    }
    // Script-authored local references use the same motors as marker poses.
    // A packet has no root coordinates, external support or solver handles.
    void localTracks(Reader& rd,int id){
        int tag;rd>>tag;
        clip=VmdMotion{};
        clip.heading=a.q[3];clip.angle=a.q;
        const int held=id<0||id>14?-1:id<2?1:id==2?0:2+3*((id-3)/6)+((id-3)%6>=3?2:0);
        for(int j=6;j<N;j++){
            double angle,rate,weight;
            rd>>angle>>rate>>weight;
            if(std::abs(angle)>7||std::abs(rate)>10||weight<0||weight>1)invalidState("local track");
            int region=JointEnvelope::region(j);
            if(!weight||region==held||((region==3||region==6)&&held==region-1)||
               (contacts.manual.frozen&(1<<region)))continue;
            clip.weight[j]=weight;clip.angle[j]=angle;clip.speed[j]=rate;
        }
        a.envelope.projectGoal(clip.angle);
        for(double& roll:a.s.roll)roll*=std::exp(-h*12);
    }
    // Read host interaction impulses and environment samples once.
    double travel=0,strength=1;
    V lever{},anchor{};
    void scene(int count,bool controls,bool viewer,bool attached,bool limits,bool motion,int id,int steps,double drive){
        Reader rd(count);
        int hits,n;rd>>hits>>n;
        if(controls)contacts.manual.read(rd,a.now);
        if(motion){
            if(rd.at<count&&input[rd.at]==8192)localTracks(rd,id);
            else clip.read(rd,a,id,steps,drive,contacts.manual.frozen);
            if(a.observer)a.observer->frame(clip.home,clip.heading);
            a.animation=&clip;
        }
        if(limits)a.envelope.configure(rd);
        if(attached){
            rd>>travel>>strength>>lever>>anchor;
            if(travel<=0||travel>1||strength<0||strength>2)invalidState("soft grip");
        }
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
        a.scene=(hits||n||attached||controls)?&contacts:nullptr;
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
        // Align live VMD displacement samples with the unrotated target.
        output[n++]=clip.heading;
        for(double roll:a.s.roll)output[n++]=roll;
        // Report the weights actually passed to the substep. Preserve
        // the last ten support values at their existing offsets.
        output[n++]=release.active?-1:a.trackingClip?(a.performing?2:1):0;
        for(int j:{11,6,18,13,20,25})output[n++]=a.trackingClip&&!release.active?clip.weight[j]:0;
        // Only the distal palm contact can ask a hand to open. Elbow and
        // forearm impulses share its group but must not spread the digits.
        for(int wrist:a.now.wrists){
            double normal=0;
            for(const auto& c:a.contacts)if(c.index==wrist+1)normal+=c.lambda[1]/h;
            output[n++]=normal;
        }
        output[n++]=a.posture.current;output[n++]=a.posture.busy;
        output[n++]=a.planner.action;output[n++]=a.motion.steps;
        output[n++]=a.motion.gear;output[n++]=a.assist.x;
        output[n++]=a.posture.recovering;output[n++]=a.planner.following;
        return n;
    }
    void run(int steps,int id,V target,double gain,double drive,bool passive){
        if(id< -1||id>=int(handles.size())||steps<1||steps>24)invalidState("control");
        const int point=id<0?1:handles[id];
        const double payload=passive&&travel==0&&id>=0&&id<=2?a.now.mass:0;
        const bool direct=travel>0||(id>=0&&id<=6)||(id>=9&&id<=12);
        if(travel>0){
            if(id<0||point<0)invalidState("unbound grip");
            // Host chest and hand markers may differ from the reactor's
            // point. Preserve the offset for this entire sample.
            const V offset=id==0||id==2?V{}:anchor-a.now.points[point].p;
            target=target-offset;
            lever=lever+offset;
            gain*=strength;
        }
        if(attachedLast!=(travel>0)||grip.held!=point){grip={};leading=0;}
        attachedLast=travel>0;
        grip.begin(direct?point:-1,direct?a.now.points[point].p:V{});
        tail.held=point<0;
        for(int i=0;i<steps;i++){
            V force{};
            if(point<0){
                auto& tip=tail.nodes.back();
                const V f=tail.tipForce(target,gain);
                tip.v=tip.v+f*(h*tip.w*std::min(1.,32/std::max(1e-9,f.length())));
            }else if(id>=0&&!contacts.manual.turning){
                const auto& b=a.now.points[point];
                if(direct){
                    force=grip.sample(target,steps-i,b.p,b.velocity(a.v),id<3||b.group==6,gain,travel,payload);
                    if(travel>0&&id<=2){
                        // J^T F already translates the marker. Add only the
                        // off-centre moment along its ancestor axes.
                        V torque=cross(lever,force);
                        torque=torque*std::min(1.,9./std::max(1e-9,torque.length()));
                        for(int j:{3,4,5,20,21,22,25,26,27}){
                            if((j>=20&&id==0)||(j>=25&&id!=2))continue;
                            contacts.kick[j]+=h*a.now.axes[j].dir.dot(torque);
                        }
                    }
                }
                else{
                    force=(target-b.p)*(680*gain)-b.velocity(a.v)*(32*std::sqrt(gain));
                    force=force*std::min(1.,360/std::max(1e-9,force.length()));
                }
            }
            // A light touch already exerts force but must not disable
            // standing balance or nominate a walking target. Hysteresis
            // keeps a sustained lead during the unloaded half of a step.
            if(travel>0){
                const V gap=grip.cursor-a.now.points[point].p;
                const double extension=std::hypot(gap.x,gap.z);
                const bool loaded=extension>std::max(.064,.43*travel)&&std::hypot(force.x,force.z)>7;
                leading=std::clamp(leading+(loaded?h:-h*.30),0.,.08);
            }
            a.run(tick++*h,a.sitting?"sit":a.kneeling?"kneel":"idle",
                point,force,drive,direct?grip.cursor:target,id>=0&&(!travel||leading>.028));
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
#include "passive-tail.h"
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
// Optional, per-instance diagnostic buffer. Normal scene frames retain
// their original input, result length and integration path.
API(observationSize) int observationSize(){
    return world?int(world->diagnostics.data.size()):0;
}
API(observe) double* observe(int enabled){
    if(!world)return nullptr;
    world->a.observer=enabled?&world->diagnostics:nullptr;
    return enabled?world->diagnostics.data.data():nullptr;
}
API(advance) int advance(int steps,int id,double x,double y,double z,double gain,
                          double drive,double gravity,double idle,int flags,int pose,
                          double dx,double dy,double dz,int samples){
    if(!world||samples<0||samples>capacity||(!samples&&(flags&1024)))return 0;
    auto& a=world->a;
    if(a.observer)a.observer->begin();
    a.attention.gaze=!(flags&8);a.attention.response=!(flags&16);
    a.attention.viewer=flags&32;a.attention.touch=0;
    world->travel=0;
    a.animation=nullptr;
    auto& release=world->release;
    if((flags&512)||id>=0||pose>=0||drive<=0||gravity<=0)release.active=false;
    else if(world->clip.started&&a.performing)release.begin(a);
    const double r0=a.s.roll[0],r1=a.s.roll[1];
    if(!(flags&512)){
        world->clip.started=false;
        for(double& x:a.s.roll)x*=std::exp(-steps*h*12);
    }
    if(release.active&&release.update(a,steps*h,drive))a.animation=&release;
    if(!(flags&1024))world->contacts.manual.clear();
    if(samples)world->scene(samples,flags&1024,a.attention.viewer,flags&64,flags&256,flags&512,id,steps,drive);
    else a.scene=nullptr;
    // Both samples of the finite-difference Jacobian must use the
    // same external roll. A stale frame amplifies its delta by 1e6.
    if(r0!=a.s.roll[0]||r1!=a.s.roll[1])a.now.build(a.s,a.q);
    a.braceEnabled=flags&1;a.planner.transferAssist=flags&2;a.planner.autoRise=flags&4;
    a.idleStrength=idle;a.gravity=gravity;
    if(pose>=0&&pose<=2){a.posture.wanted=pose;a.planner.retry=true;}
    a.v[0]+=dx;a.v[1]+=dy;a.v[2]+=dz;
    world->run(steps,id,{x,y,z},gain,gravity>0?drive:0,flags&128);
    return world->emit();
}
