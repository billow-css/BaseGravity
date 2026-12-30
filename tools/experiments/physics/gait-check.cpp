#include "../../../engine/physics/world/support-control.h"
#include "../../../engine/physics/world/traction.h"
#include <sstream>
#include <stdexcept>

V path(int test,double t){
    switch(test){
    case 0:return Z*(.57*t);
    case 1:return Z*(1.08*t);
    case 2:return Z*(-.57*t);
    case 3:return X*(.57*t);
    case 4:return X*(-.57*t);
    case 5:return V{.43,0,.44}*t;
    case 6:return V{.32*std::sin(3.7*t),.14+.12*std::sin(4*t),.64*t};
    case 7:return V{1.17,.0,-.23}*std::sin(2*t)+Y*.10;
    case 8:return V{.10*std::sin(4*t),.32,.512*t};
    case 9:return X*(.86*(1-std::cos(.84*t)))+Z*(.86*std::sin(.84*t));
    case 10:return Z*(.21*t);
    case 11:return V{.0,.0,.85*t};
    default:return {};
    }
}
int main(int argc,char** argv){
    std::string setup;std::getline(std::cin,setup);
    const bool extended=argc>1&&std::string(argv[1])=="--long";
    // 60 Hz grip updates drive the same 240 Hz solver as the interactive lab.
    int test;
    while(std::cin>>test){
        std::istringstream in(setup);Shape s{};s.fitted=s.mobile=s.tracking=true;
        bool t,p;
        if(!(in>>s.width>>s.shoulder>>s.back>>s.neck>>s.head>>s.upper>>s.lower
           >>s.thigh>>s.shin>>s.ankle>>s.toe>>s.wrist>>s.handRadius>>s.waistHeight>>t>>p))return 2;
        Support a(s,"idle");a.adaptive=a.responsive=a.predictive=true;
        if(test<0||test>12)return 3;
        a.idleStrength=argc>3?std::stod(argv[3])*.01:.5;
        if(!(a.idleStrength>=.15&&a.idleStrength<=1))return 4;
        a.planner.mode=2;a.planner.transferAssist=true;a.braceEnabled=argc>2&&std::string(argv[2])=="--assist";
        Tail tail;Garment patch;Cloth cloth;
        if(t){tail.read(in,a.now);a.tail=&tail;}
        if(p){patch.init(in,a.now);a.garment=&patch;}
        a.envelope.read(in);
        cloth.init(a.now);a.cloth=&cloth;
        Traction spring;
        const int hand=extended&&argc>4?std::stoi(argv[4]):int(test==6||test==8);
        if(hand<0||hand>1)return 5;
        const int point=test==11?1:a.now.wrists[hand]+1;
        V start{},origin{},delta{},last[2]{},atRelease{};
        double stride=0,peak=0,yaw=0,drift=0,maxF=0,head=0;
        int steps=0,guard=-1,fall=-1;
        const int stop=extended?1440:720;
        for(int i=-240;i<stop+480;i++){
            const bool held=i>=0&&i<stop&&test<12;
            const auto& b=a.now.points[point];
            if(i==0){start=b.p;origin=a.now.pose[0];last[0]=a.now.pose[6];last[1]=a.now.pose[14];}
            if(i==stop)atRelease=a.now.pose[0];
            spring.begin(held?point:-1,b.p);
            int remaining=4-(i+240)%4;
            const V target=start+path(test,(i+remaining)*h);
            V force=held?spring.sample(target,remaining,b.p,b.velocity(a.v),point==1,1):V{};
            const int previous=a.motion.steps;
            a.run((i+240)*h,"idle",held?point:1,force,1,held?spring.cursor:V{},held);
            if(i<0)continue;
            if(!std::isfinite(a.q[1])||!std::isfinite(a.q[3]))throw std::runtime_error("invalid pose");
            const auto& m=a.motion;
            if(a.planner.guarding()&&guard<0)guard=i;
            if(a.load[6]+a.load[7]>60||a.q[1]<.45*s.leg()){fall=i;break;}
            if(m.steps>previous&&m.last>=0){
                const V landed=a.now.pose[6+8*m.last];
                if(i<stop){steps++;stride+=ground(landed-last[m.last]).length();}
                last[m.last]=landed;
            }
            if(i<stop){
                delta=ground(a.now.pose[0]-origin);yaw=a.q[3];maxF=std::max(maxF,force.length());
                peak=std::max(peak,std::hypot(a.q[4],a.q[5]-.03));
            }else drift=std::max(drift,ground(a.now.pose[0]-atRelease).length());
            if(a.assist.x>0&&!a.braceEnabled&&!a.posture.busy)throw std::runtime_error("unrequested walking assistance");
            if(i>240&&test==12)head=std::max(head,std::abs(a.now.pose[3].x-origin.x));

        }
        std::cout<<test<<" "<<guard<<" "<<fall<<" "<<steps<<" "<<stride/std::max(steps,1)<<" "
            <<delta.x<<" "<<delta.z<<" "<<yaw<<" "<<peak<<" "<<drift<<" "<<head<<" "<<maxF<<std::endl;
    }
}
