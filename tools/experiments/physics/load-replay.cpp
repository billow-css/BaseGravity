#include "load-analysis.h"
#include "../../../engine/physics/world/traction.h"
#include <chrono>
#include <sstream>
using namespace transfer;
using Clock=std::chrono::steady_clock;
static std::string mode(const Support& a){return a.sitting?"sit":a.kneeling?"kneel":"idle";}
struct Snapshot {
    Support a;
    Tail tail;
    Cloth cloth;
    Garment garment;
    Sensors sensor;
    Traction spring;
    int tick=0;
    V hand{},force{};
    int point=-1;
    Snapshot(Shape s,std::string start):a(s,start){}
    Snapshot(const Snapshot& b):a(b.a),tail(b.tail),cloth(b.cloth),garment(b.garment),
        sensor(b.sensor),spring(b.spring),tick(b.tick),hand(b.hand),force(b.force),point(b.point){
        a.tail=b.a.tail?&tail:nullptr;a.garment=b.a.garment?&garment:nullptr;a.cloth=&cloth;
        // Ground contacts point at the original step's points. Readers use
        // indices only and step() rebuilds contacts before applying impulses.
        for(auto& c:a.contacts)c.p=&a.now.points[c.index];
    }
    void advance(bool held,const Row* pulse=nullptr){
        int i=a.now.wrists[0]+1;
        const auto& b=a.now.points[i];
        if(tick==192)hand=b.p;
        point=held?i:-1;
        spring.begin(point,b.p);
        V target=hand+Z*(.33*std::clamp((tick-191)*h,0.,1.));
        force=held?spring.sample(target,1,b.p,b.velocity(a.v),false,1):V{};
        if(pulse){
            a.assist={};
            a.step(a.base,force,1,.8,held?point:1,pulse);
        }else a.run(tick*h,mode(a),held?point:1,force,1,held?spring.cursor:V{},held);
        sensor.update(a,SupportSense::hands(a.now,point));tick++;
    }
};
static double actual(const Sensors& s,int group){
    double f=0;
    for(const auto& pad:s.pads)if(tag(pad,group>=Groups)==group)f+=pad.measured;
    return f;
}
static void vec(V v){std::cout<<"["<<v.x<<","<<v.y<<","<<v.z<<"]";}
static void row(const Row& values){
    std::cout<<"[";
    for(int j=0;j<N;j++)std::cout<<(j?",":"")<<values[j];
    std::cout<<"]";
}
// One motor pulse, then the existing controller resumes. Ground constraints
// are never deleted. The reference uses the very same cursor trajectory.
static void branch(const Snapshot& source,const Report& r,bool hold,bool pulse){
    Snapshot b(source);
    double donor=0,pickup=0,peak=0,slip=0,work=0,first=0,torqueError=0;
    bool lost=false,hit=false,air=false;
    for(int k=0;k<24;k++){
        b.advance(hold||(k==0&&source.point>=0),k==0&&pulse?&r.torque:nullptr);
        double f=actual(b.sensor,r.from);
        if(!k){
            first=f;
            if(pulse)for(int j=6;j<N;j++)torqueError=std::max(torqueError,std::abs(b.a.motor[j]-r.torque[j]));
        }
        hit|=lost&&f>.05*b.sensor.weight;
        lost|=f<.005*b.sensor.weight;
        air|=b.sensor.pads.empty();
        donor+=f/24;pickup+=actual(b.sensor,r.to)/24;
        for(auto p:b.sensor.pads){
            slip=std::max(slip,p.slip.length());
            peak=std::max(peak,p.measured*h);
        }
        for(int j=6;j<N;j++)work+=std::max(0.,b.a.motor[j]*b.a.v[j])*h;
    }
    auto last=evaluate(b.a,b.sensor,b.point,b.force);
    std::cout<<"{\"first\":"<<first<<",\"mean\":"<<donor<<",\"pickup\":"<<pickup
        <<",\"lost\":"<<lost<<",\"recontact\":"<<hit<<",\"air\":"<<air<<",\"impulse\":"<<peak
        <<",\"slip\":"<<slip<<",\"work\":"<<work<<",\"clamp\":"<<torqueError
        <<",\"speed\":"<<ground(b.sensor.speed).length()<<",\"end\":"<<last.state<<"}";
}
static void sample(const Snapshot& b,int test,bool verify){
    const auto& a=b.a;
    const auto& s=b.sensor;
    auto start=Clock::now();
    Report r=evaluate(a,s,b.point,b.force);
    double elapsed=std::chrono::duration<double,std::milli>(Clock::now()-start).count();
    std::cout<<"{\"test\":"<<test<<",\"step\":"<<b.tick<<",\"pose\":"<<a.posture.current
        <<",\"target\":"<<a.posture.wanted<<",\"mode\":"<<a.planner.action<<",\"assist\":"<<a.assist.x
        <<",\"weight\":"<<s.weight<<",\"occupied\":"<<s.occupied<<",\"point\":"<<b.point
        <<",\"force\":";vec(b.force);
    std::cout<<",\"com\":";vec(a.now.center);
    std::cout<<",\"velocity\":";vec(s.speed);
    std::cout<<",\"angular\":";vec(s.angular);
    std::cout<<",\"from\":"<<r.from<<",\"to\":"<<r.to<<",\"raw\":"<<actual(s,r.from)
        <<",\"filtered\":"<<r.measured<<",\"received\":"<<r.received<<",\"state\":"<<r.state
        <<",\"separation\":"<<r.separation<<",\"margin\":"<<r.margin<<",\"externalMin\":"<<r.geometric<<",\"min\":"<<r.minimum
        <<",\"max\":"<<r.maximum<<",\"available\":"<<r.available<<",\"request\":"<<r.request
        <<",\"expected\":"<<r.expected<<",\"residual\":"<<r.residual<<",\"ms\":"<<elapsed
        <<",\"pads\":[";
    int k=0;
    for(const auto& p:s.pads){
        std::cout<<(k++?",":"")<<"["<<p.index<<","<<p.group<<","<<p.site<<","<<p.side<<","<<p.mu
            <<","<<p.excluded<<","<<p.measured<<",";
        vec(p.at);std::cout<<",";vec(p.slip);
        for(const auto& c:a.contacts)if(c.index==p.index){
            std::cout<<",";vec({c.lambda[0],c.lambda[1],c.lambda[2]});
        }
        std::cout<<"]";
    }
    std::cout<<"],\"q\":";row(a.q);
    std::cout<<",\"v\":";row(a.v);
    std::cout<<",\"motor\":";row(a.motor);
    if(r.hasTrial()){
        if(r.minimum>r.maximum+1e-4||r.available+1e-4<r.request||r.residual>.00501)
            throw std::runtime_error("invalid trial");
        std::cout<<",\"candidate\":";row(r.torque);
    }
    const bool held=b.point>=0;
    if(held){
        const auto released=evaluate(a,s);
        std::cout<<",\"releaseState\":"<<released.state<<",\"releaseMin\":"<<released.minimum;
    }
    if(verify||r.state==Unload){
        std::cout<<",\"reference\":";branch(b,r,held,false);
        if(r.hasTrial()){std::cout<<",\"pulse\":";branch(b,r,held,true);}
        if(held){
            std::cout<<",\"released\":";branch(b,r,false,false);
            if(r.hasTrial()){std::cout<<",\"interrupted\":";branch(b,r,false,true);}
        }
    }
    std::cout<<"}\n";
}
int main(){
    std::string setup;
    std::getline(std::cin,setup);std::cout<<std::setprecision(10);
    for(int test=0;test<5;test++){
        std::istringstream in(setup);
        Shape s{};s.fitted=s.mobile=s.tracking=true;
        bool tail,patch;
        if(!(in>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
            >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight>>tail>>patch))return 2;
        Snapshot b(s,test==1?"sit":test==3?"kneel":"idle");
        auto& a=b.a;
        a.adaptive=a.predictive=a.responsive=true;a.braceEnabled=false;
        a.planner.mode=2;a.planner.transferAssist=false;
        if(tail){b.tail.read(in,a.now);a.tail=&b.tail;}
        if(patch){b.garment.init(in,a.now);a.garment=&b.garment;}
        a.envelope.read(in);a.envelope.deep=a.sitting||a.kneeling?1:0;
        b.cloth.init(a.now);a.cloth=&b.cloth;
        int mask=0;
        for(int i=0;i<(test==4?720:1392);i++){
            if(i==192&&test!=4){a.posture.wanted=test==0?1:test==2?2:0;a.planner.retry=true;}
            b.advance(test==4&&i>=192&&i<432);
            int now=0;
            for(auto p:b.sensor.pads)now|=1<<p.group;
            const bool event=now!=mask||i==432;
            if(event||b.tick%24==0)
                sample(b,test,b.tick==120||b.tick==192||b.tick==216||b.tick==240||b.tick==264||b.tick==432||b.tick==624||b.tick==1152);
            mask=now;
        }
    }
}
