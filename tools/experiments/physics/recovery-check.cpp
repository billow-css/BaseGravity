#include "../../../engine/physics/world/support-control.h"
#include <sstream>
#include <stdexcept>
// Run with a fitted shape from sandbox-engine.cjs on stdin.
static void require(bool ok,const char* why){
    if(!ok)throw std::runtime_error(why);
}
static void equivalentAngles(Shape s){
    for(double roll:{-5.,-3.,-2.,-.2,.5,1.9,2.9,4.8}){
        Support b(s,"idle");
        b.q[3]=1.2;b.q[4]=roll;b.q[5]=-4.2;
        for(int i=0;i<N;i++)b.v[i]=std::sin(.21*i);
        b.now.build(s,b.q);
        const Skeleton before=b.now;
        const Row rates=b.v;
        require(FallRecovery::chart(b),"expected chart change");
        require(!FallRecovery::chart(b),"repeated chart change");
        for(size_t i=0;i<before.points.size();i++){
            const auto& p=before.points[i];
            const auto& q=b.now.points[i];
            require((p.p-q.p).length()<1e-10,"world point jumped");
            require((p.velocity(rates)-q.velocity(b.v)).length()<1e-10,"world velocity jumped");
        }
    }
}
static void sideRoll(Shape s){
    Support b(s,"idle");
    auto& plan=b.planner;
    plan.mode=2;
    b.posture.busy=b.posture.recovering=true;
    // The side roll used to pass the entry check, then cancel itself
    // because hypot(roll,pitch) overstates inclination in this chart.
    b.q[4]=-1.24;b.q[5]=-2.27;
    b.now.build(s,b.q);
    plan.observe(b,-1,{},{},true);
    require(plan.action==Rise,"side roll cancelled a direct rise");
    b.q[4]=0;b.q[5]=3.1;
    b.now.build(s,b.q);
    plan.observe(b,-1,{},{},true);
    require(plan.guarding(),"inversion should still trigger protection");
}
int main(){
    Shape s{};s.fitted=s.mobile=s.tracking=true;
    bool t,p;
    if(!(std::cin>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
         >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight>>t>>p))return 2;
    equivalentAngles(s);sideRoll(s);
    Support a(s,"idle");
    a.predictive=a.adaptive=a.responsive=true;a.braceEnabled=false;
    Tail tail;Cloth cloth;Garment patch;
    if(t){tail.read(std::cin,a.now);a.tail=&tail;}
    if(p){patch.init(std::cin,a.now);a.garment=&patch;}
    a.envelope.read(std::cin);cloth.init(a.now);a.cloth=&cloth;
    auto& plan=a.planner;
    plan.mode=2;plan.transferAssist=true;
    int start=-1,again=-1;
    for(int i=-180;i<1800;i++){
        if(i==0)a.v[2]-=2.25;
        const int hand=a.now.wrists[0]+1;
        const bool held=start>=0&&i>=start&&i<start+144;
        const bool drive=again<0;
        a.run((i+180)*h,"idle",held?hand:1,{},drive,held?a.now.points[hand].p:V{},held);
        if(!drive){
            require(plan.action==Passive&&!a.posture.busy&&a.assist.x==0,"motor shutdown");
            require(dot(a.motor,a.motor)==0,"motor torque after shutdown");
            std::cout<<"chart, interruption, restart and shutdown OK\n";
            return 0;
        }
        if(held){
            require(!a.posture.busy&&a.assist.x==0,"fighting a grab");
            require(plan.helper()!=0,"held hand selected");
        }else if(a.posture.recovering){
            if(start<0)start=i+1;
            else{
                require(i>=start+144+80,"premature retry");
                again=i;
            }
        }
    }
    throw std::runtime_error(start<0?"no recovery":"no restart after release");
}
