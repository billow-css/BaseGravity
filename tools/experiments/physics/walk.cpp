#include "../../../engine/physics/world/articulated.h"
#include <iostream>
#include <iomanip>
#include <string>
using namespace active;
constexpr int count=6;
constexpr double spacing=.19, swing=.52, transfer=.56, start=.55, period=swing+transfer;
double ease(double t){
    t=std::clamp(t,0.,1.);
    return t*t*t*(10+t*(-15+t*6));
}
struct Path {
    double width;
    int first;
    double height()const{return .700-.12*std::max(0.,width-.14);}
    double begin(int k)const{return start+transfer+k*period;}
    V foot(int i,double t)const{
        V p{i?-.062:.062,0,0};
        for(int k=i^first;k<count;k+=2){
            double phase=(t-begin(k))/swing;
            double u=ease(phase);
            p.z+=spacing*(k?2:1)*u;
            p.y+=.052*std::pow(std::sin(3.14159265*std::clamp(phase,0.,1.)),2);
        }
        return p;
    }
    V pressure(double t)const{
        V p{};
        for(int k=0;k<=count;k++){
            double a=ease((t-begin(k)+transfer)/transfer);
            V support=k==count?(foot(0,t)+foot(1,t))*.5:foot(1^(k%2)^first,begin(k));
            p=p+(support-p)*a;
        }
        return p;
    }
    // Symmetric exponential preview of the planned support centre. This
    // sets relative joint angles only; no root motor or pinned feet.
    V preview(double t)const{
        V p{};double sum=0;
        for(int i=-36;i<=36;i++){
            double weight=std::exp(-std::abs(i)*.05*3.55);
            p=p+pressure(t+.05*i)*weight;sum+=weight;
        }
        return p*(1/sum);
    }
    // Two-link IK in the rolled leg plane, keeping the sole level.
    Row target(double t)const{
        V hip=preview(t);
        Row r{};
        for(int i:{0,1}){
            int j=6+7*i;
            V f=foot(i,t);
            double dx=f.x-(i?-width:width)-hip.x,dz=f.z-hip.z;
            double y=height()-f.y;
            double l=std::sqrt(dx*dx+dz*dz+y*y);
            double knee=std::acos(std::clamp((l*l-.36*.36-.39*.39)/(.72*.39),-.999,.999));
            double roll=std::atan2(dx,y);
            double a=std::atan2(dz,std::hypot(dx,y))+std::atan2(.39*std::sin(knee),.36+.39*std::cos(knee));
            r[j]=roll;r[j+1]=a+.03;r[j+2]=knee;r[j+3]=a-knee;r[j+4]=-roll;
            r[j+5]=-.12-.86*dz;r[j+6]=.29;
        }
        return r;
    }
};
int main(int argc,char** argv){
    if(argc!=3)return 1;
    Path path{std::stod(argv[1]),std::stoi(argv[2])};
    if(!(path.width>=.10&&path.width<=.20)||(path.first!=0&&path.first!=1))return 2;
    Dynamics a({path.width,.162,.44,.54,.8,.23,.30,.36,.39,.095,.15});
    a.q=path.target(-3);a.q[1]=path.height()+a.s.ankle;a.q[5]=.03;a.now.build(a.s,a.q);
    // Pause the reference clock on missed support or landing. A timeout
    // is a failed trial, never an instruction to teleport the foot.
    int k=0,landed=0,loaded=0,delay=0;
    bool airborne=false;
    double t=0;
    std::cout<<std::setprecision(9);
    for(int n=0;n<2400;n++){
        Row goal=path.target(t);
        for(int j:{6,13}){
            goal[j+3]+=.85*(a.q[5]-.03)+.23*a.v[5];
            goal[j+4]+=.85*a.q[4]+.23*a.v[4];
        }
        a.step(goal,{},1,.8);
        if(!(a.q[1]>.68)||std::abs(a.q[3])>.30||std::abs(a.q[4])>.15||std::abs(a.q[5])>.18)return 3;
        bool wait=false;
        if(k<count){
            int i=path.first^(k%2);
            double phase=t-path.begin(k);
            loaded=a.load[1-i]>300?loaded+1:0;
            if(phase<0&&phase+h>=0&&loaded<6)wait=true;
            if(phase>=0&&a.load[i]<1&&a.now.pose[11+8*i].y>.02)airborne=true;
            landed=airborne&&a.load[i]>(k==count-1?150:300)?landed+1:0;
            if(phase>=swing+.36){
                if(landed<6)wait=phase>=period-h;
                else{++k;loaded=landed;landed=0;airborne=false;}
            }
        }
        if(wait){
            if(++delay>96)return 4;
        }else{t+=h;delay=0;}
        double impulse[2]{};
        for(const auto& c:a.contacts)if(c.p->group<2)impulse[c.p->group]+=c.lambda[2];
        std::cout<<t<<" "<<k<<" "<<a.load[0]<<" "<<a.load[1]<<" "<<impulse[0]<<" "<<impulse[1]
                 <<" "<<a.now.center.z<<" "<<a.q[3];
        for(V p:a.now.pose)std::cout<<" "<<p.x<<" "<<p.y<<" "<<p.z;
        std::cout<<"\n";
    }
    std::cout<<a.peakTorque<<" "<<a.peakPower<<" "<<a.penetration<<" "<<a.excess<<"\n";
    return k==count?0:5;
}
