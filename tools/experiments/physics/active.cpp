#include "../../../engine/physics/world/articulated.h"
#include <iostream>
#include <iomanip>
#include <string>
using namespace active;
double ease(double x){x=std::clamp(x,0.,1.);return x*x*(3-2*x);}
Row blend(Row a,const Row& b,double t){
    for(int i=6;i<N;i++)a[i]+=(b[i]-a[i])*t;
    return a;
}
Row angles(double hip,double knee,double ankle,double arm,double elbow){
    Row q{};
    for(int j:{6,13}){
        q[j+1]=hip;q[j+2]=knee;q[j+3]=ankle;
        q[j+5]=arm;q[j+6]=elbow;
    }
    return q;
}
Row pose(double a,double b,double c,double d,double e,double w){
    Row x=angles(a,b,c,d,e);x[20]=w;return x;
}
Row path(Row start,Row a,Row b,Row end,double t,double x,double y,double z){
    if(t<x)return blend(start,a,ease(t/x));
    if(t<x+y)return blend(a,b,ease((t-x)/y));
    return blend(b,end,ease((t-x-y)/z));
}
struct Control: Dynamics {
    Row stand=angles(.14,.22,-.11,-.12,.29);
    Row sit=angles(2.1,1.25,.89,-.63,.12);
    Row kneel=angles(.72,2.39,1.24,.55,.18);
    Row squat=angles(1.93,2.62,-.97,.85,.24);
    double age=0,stable=0;
    int phase=0;
    explicit Control(Shape shape):Dynamics(shape){
        q=stand;q[5]=.03;
        q[1]=s.ankle+s.leg()*std::cos(.11);
        now.build(s,q);
    }
    void enter(int n){age=stable=0;phase=n;}
    bool confirmed(bool ok,double duration){
        stable=ok?stable+h:0;
        return stable>=duration;
    }
    Row rise(double t){
        return path(sit,pose(2.602,2.632,.355,.775,.12,1.041),
                    pose(2.078,2.483,-.647,.139,.12,.22),squat,t,.454,.583,.934);
    }
    Row roll(double t){
        return path(stand,pose(2.353,.801,.774,1.264,.16,.941),
                    pose(1.314,.819,-.469,.383,.18,.452),sit,t,.874,.384,.864);
    }
    Row descend(bool seated,double t){
        Row tuck=seated?angles(2.05,2.72,-.89,.48,.15):angles(1.67,2.56,-1.18,1.12,.3);
        Row brace=seated?angles(2.47,2.72,-.44,-.57,.1):angles(1.19,2.69,-.59,1.57,.23);
        if(t<1.6)return blend(stand,tuck,ease(t/1.5));
        if(t<2.5)return blend(tuck,brace,ease((t-1.6)/.8));
        if(seated)return blend(brace,sit,ease((t-2.5)/.97));
        return path(brace,pose(1.372,2.534,1.025,1.009,.14,.428),
                    pose(.468,2.294,.954,1.602,.12,-.611),kneel,t-2.5,.966,.767,.793);
    }
    Row recoverKnee(double t){
        return path(kneel,pose(.523802,2.62718,-.671474,2.03419,.14,-.301679),
                    pose(2.01396,2.54197,-.727812,1.96743,.12,.202687),squat,t,.809244,.36901,.667474);
    }
    void run(double t,std::string name){
        V f{};
        Row goal=stand;
        age+=h;
        double strength=1;
        if(name=="push"&&t>.6&&t<.77)f={20,0,35};
        if(name=="fall"&&t>.6&&t<.79)f.z=-210;
        if(name=="step"||name=="right"||name=="push"){
            bool right=name=="right";
            if(name!="push"&&t>.6&&t<.79)f.z=65;
            if(!phase&&v[2]>.075&&f.z>45)enter(1);
            if(phase>=1){
                double w=phase==1?ease(age/1.35):phase==2?1:1-ease(age/1.2);
                for(int j:{6,13}){goal[j]=(s.width-.021)/s.leg()*w;goal[j+4]=-goal[j];}
                if(phase==1&&age>1.32&&load[right?0:1]>400)enter(2);
                if(phase>=2){
                    double a=phase==2?ease(age/.42):1;
                    double lift=std::sin(a*3.14159265);
                    goal[14]-=.065*a*(1-w);goal[16]-=.065*a*(1-w);
                    goal[15]+=.22*lift;goal[14]+=.11*lift;goal[16]-=.11*lift;
                    goal[7]+=.13*a-.065*a*(1-w)+.29*lift;goal[8]+=.65*lift;goal[9]+=.13*a-.065*a*(1-w)-.36*lift;
                    if(phase==2&&age>.42)enter(3);
                }
                if(right){
                    for(int i=0;i<7;i++)std::swap(goal[6+i],goal[13+i]);
                    for(int j:{6,10,13,17})goal[j]*=-1;
                }
            }
        }
        if(name=="sit"||name=="kneel"||name=="fall"){
            bool knee=name=="kneel",fallen=name=="fall";
            if(!phase&&t>.5&&!fallen)enter(1);
            if(!phase&&fallen&&t>=2&&load[7]>100&&q[5]<-1.2)enter(1);
            if(phase==1){
                goal=fallen?roll(age):descend(!knee,age);
                if(confirmed(age>(knee?5.15:3.6)&&(knee?load[2]+load[3]>100:load[6]>100)&&std::abs(q[5])<.43&&std::abs(v[5])<.13,.65))enter(2);
            }else if(phase==2){
                goal=knee?recoverKnee(age):rise(age);
                if(confirmed(age>2&&load[0]+load[1]>415&&q[1]>.19&&std::abs(q[5])<.38&&std::abs(v[5])<.26,.12))enter(3);
            }else if(phase==3){
                double a=ease(age/1.85);
                goal=blend(squat,stand,a);

            }
        }
        if(name=="off"&&t>.6)strength=0;
        step(goal,f,strength,.8);
    }
};
int main(int argc,char** argv){
    if(argc!=3)return 1;
    std::string mode=argv[1];
    // Shared dynamics proxy; only the lateral stance changes per binding.
    Shape s{std::stod(argv[2]),.162,.44,.54,.8,.23,.30,.36,.39,.095,.15};
    if(!(s.width>=.10&&s.width<=.20))return 2;
    Control a(s);
    std::cout<<std::setprecision(9);
    for(int i=0;i<3120;i++){
        if(std::abs(a.q[4])>1.15)return 3;
        a.run(i*h,mode);
        if(i%12==11){
            std::cout<<a.phase<<" "<<a.q[5]<<" "<<a.q[20]<<" "<<a.v[1]<<" ";
            for(double x:a.load)std::cout<<x<<" ";
            for(V p:a.now.pose)std::cout<<p.x<<" "<<p.y<<" "<<p.z<<" ";
            std::cout<<"\n";
        }
    }
    std::cout<<a.peakTorque<<" "<<a.peakPower<<" "<<a.penetration<<" "<<a.excess<<"\n";
}
