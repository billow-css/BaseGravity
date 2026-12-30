#pragma once
#include "load-transfer.h"

namespace transfer {
inline Pad classify(const Skeleton& sk,int k){
    const auto& pt=sk.points[k];
    Pad p;p.index=k;p.at=pt.p;
    p.group=Other;p.site=Trunk;
    for(int i:{0,1}){
        int start=sk.hips[i],arm=sk.shoulders[i];
        if(k>=start&&k<arm){
            p.side=i;
            int j=k-start;
            if(!j){p.site=Seat;p.group=Hip;}
            else if(j<=3){
                p.site=j==1?Thigh:j==2?Knee:Shin;
                if(j>=2)p.group=Knees;
            }else if(j==4)p.site=Ankle;
            else{p.site=(j-5)%2?Toe:Heel;p.group=Feet;}
        }
        if(k>arm&&k<=sk.wrists[i]+1){
            p.side=i;
            if(k==sk.wrists[i]+1){p.site=Palm;p.group=Hands;}
            else p.site=Arm;
        }
    }
    return p;
}
using Loads=std::array<double,Groups>;
struct Sensors {
    struct Channel {double filtered=0,age=0,low=0;bool confirmed=false;};
    std::array<Channel,Groups> history{};
    std::array<Channel,2> foot{};
    std::vector<Pad> pads;
    Loads raw{},filtered{};
    double weight=0,impactAge=0;
    V speed{},angular{},cop{};
    Row boundary{};
    int occupied=0;
    bool impact=false;
    // Read the completed step, with point indices rather than stale
    // pointers. No part of this history is a ground constraint.
    void update(const Dynamics& a,int occupiedMask){
        const auto& sk=a.now;
        weight=sk.mass*g;occupied=occupiedMask;
        pads.clear();raw={};speed=angular=cop={};
        for(const auto& p:sk.points)speed=speed+p.velocity(a.v)*(p.mass/sk.mass);
        for(const auto& p:sk.points)angular=angular+cross(p.p-sk.center,p.velocity(a.v)-speed)*p.mass;
        double total=0;
        impact=false;
        for(const auto& c:a.contacts){
            const auto& b=sk.points[c.index];
            double n=c.lambda[1]/h,gap=b.p.y-b.radius;
            if(n<=.05||gap>.003)continue;
            Pad p=classify(sk,c.index);
            V v=b.velocity(a.v);
            p.slip={v.x,0,v.z};
            p.excluded=p.site==Arm||p.site==Trunk||p.site==Thigh||p.site==Ankle||
                (p.site==Palm&&(occupied&(1<<p.side)));
            p.measured=n;p.mu=a.frictionAt(b.group,.8);
            pads.push_back(p);
            raw[p.group]+=n;total+=n;
            cop=cop+V{b.p.x,0,b.p.z}*n;
            impact|=gap<-.004||std::abs(v.y)>.55;
        }
        impact|=total>2.2*weight;
        impactAge=impact?0:impactAge+h;
        if(total>0)cop=cop*(1./total);
        double side[2]{};
        for(const auto& p:pads)if(p.group==Feet)side[p.side]+=p.measured;
        for(int i=0;i<Groups+2;i++){
            auto& r=i<Groups?history[i]:foot[i-Groups];
            double f=i<Groups?raw[i]:side[i-Groups];
            if(f==0)r={};
            else{
                if(!impact)r.filtered+=(f-r.filtered)*(-std::expm1(-h/.04));
                const double enter=i==Hands?.0125:.05;
                r.age=!impact&&f>weight*enter?r.age+h:0;
                r.low=f<weight*enter*.4?r.low+h:0;
                if(r.age>=.06)r.confirmed=true;
                if(r.low>=.08)r.confirmed=false;
            }
            if(i<Groups)filtered[i]=r.filtered;
        }
        // The skeleton is the system boundary. Constraint impulses from
        // external nodes are known disturbances, never extra floor pads.
        boundary={};
        if(a.tail)for(const auto& r:a.tail->rows)if(r.body)add(boundary,r.jac,r.lambda/h);
        if(a.cloth&&a.cloth->feedback)for(const auto& r:a.cloth->rows)if(r.b<0)add(boundary,r.jac,r.lambda/h);
        if(a.garment&&a.garment->feedback)for(const auto& r:a.garment->rows)add(boundary,r.jac,r.lambda/h);
    }
    Demand demand(const Dynamics& a,int point,V grip)const{
        const auto& sk=a.now;
        auto clip=[](V v,double limit){return v*std::min(1.,limit/std::max(1e-8,v.length()));};
        const V acc=clip(speed*(-1/.40),2.0);
        const V rate=clip(angular*(-1/.40),.18*weight*a.s.leg());
        V load{boundary[0],boundary[1],boundary[2]};
        const V x=sk.axes[3].dir,y=sk.axes[4].dir,z=sk.axes[5].dir;
        const double det=x.dot(cross(y,z));
        if(std::abs(det)<.08)throw std::domain_error("singular pelvis axes");
        const V aboutRoot=(cross(y,z)*boundary[3]+cross(z,x)*boundary[4]+cross(x,y)*boundary[5])*(1/det);
        V moment=aboutRoot+cross(sk.pose[0]-sk.center,load);
        if(point>=0)moment=moment+cross(sk.points[point].p-sk.center,grip);
        return Demand(sk.mass,g,a.s.leg(),sk.center,acc,rate,load+grip,moment);
    }
};
}
