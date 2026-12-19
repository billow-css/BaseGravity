#pragma once
#include "articulated.h"

namespace active {
inline V ground(V p){return {p.x,0,p.z};}
inline double bounded(double x){return std::clamp(x,0.,1.);}

// Convex hull of *loaded* contact samples. Point and line support are
// deliberately degenerate; the sole rectangle is never inferred in air.
struct Footprint {
    std::vector<V> samples,edge;
    static double side(V a,V b,V c){
        return (b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
    }
    void build(){
        edge.clear();
        std::sort(samples.begin(),samples.end(),[](V a,V b){
            return a.x<b.x||(a.x==b.x&&a.z<b.z);
        });
        auto push=[&](V p,size_t stop){
            while(edge.size()>stop&&side(edge[edge.size()-2],edge.back(),p)<=0)edge.pop_back();
            edge.push_back(p);
        };
        for(V p:samples)push(p,1);
        if(edge.size()<2)return;
        const size_t n=edge.size();
        for(int i=int(samples.size())-2;i>=0;i--)push(samples[i],n);
        edge.pop_back();
    }
    double margin(V p)const{
        if(edge.empty())return -1;
        bool inside=edge.size()>2;
        double nearest=1e6;
        for(size_t i=0;i<edge.size();i++){
            V a=edge[i],b=edge[(i+1)%edge.size()],d=b-a;
            if(side(a,b,p)<0)inside=false;
            V delta=p-a;
            double u=bounded(delta.dot(d)/std::max(d.dot(d),1e-12));
            nearest=std::min(nearest,(delta-d*u).length());
        }
        return inside?nearest:-nearest;
    }
};

struct SupportSense {
    // Walk and protection must agree on which physical pull owns the gait.
    enum class Lead {None,Body,UpperArm,Hand};
    static Lead lead(const Skeleton& sk,int point,bool responsive){
        if(point<0)return Lead::None;
        if(responsive&&point<=2)return Lead::Body;
        for(int i:{0,1}){
            if(point==sk.wrists[i]+1)return Lead::Hand;
            if(responsive&&(point==sk.shoulders[i]||point==sk.shoulders[i]+1))return Lead::UpperArm;
        }
        return Lead::None;
    }
    Footprint hull;
    V com{},velocity{},angular{},capture{},pressure{},cop{},direction{};
    double load=0,margin=0,power=0,reserve=0,deadline=0,tilt=0,slip=0,air=0;
    double palm[2]{};
    int mask=0,occupied=0;
    static int hands(const Skeleton& sk,int point){
        for(int i:{0,1})if(point>=sk.shoulders[i]&&point<=sk.wrists[i]+1)return 1<<i;
        return 0;
    }
    void read(const Dynamics& a,int point,V force,int unavailable=0){
        const auto& sk=a.now;
        occupied=hands(sk,point)|unavailable;
        hull.samples.clear();cop={};load=slip=palm[0]=palm[1]=0;
        mask=0;
        // Last solve's normal impulses, projected onto this pose. Do not
        // use c.p here; the original point storage has been rebuilt.
        for(const auto& c:a.contacts){
            const auto& b=sk.points[c.index];
            const double n=c.lambda[1]/h;
            if(n<1||b.p.y>b.radius+.008)continue;
            for(int i:{0,1})if(c.index==sk.wrists[i]+1)palm[i]+=n;
            mask|=1<<b.group;
            hull.samples.push_back(ground(b.p));cop=cop+ground(b.p)*n;
            load+=n;slip+=n*ground(b.velocity(a.v)).length();
        }
        if(load>0){cop=cop*(1/load);slip/=load;}
        air=load<20?air+h:0;
        hull.build();
        com=sk.center;
        velocity=angular={};
        for(const auto& b:sk.points)velocity=velocity+b.velocity(a.v)*(b.mass/sk.mass);
        for(const auto& b:sk.points)angular=angular+cross(b.p-com,b.velocity(a.v)-velocity)*b.mass;
        double z=std::max(.08,com.y),tau=std::sqrt(z/g);
        V at=point>=0?sk.points[point].p:com;
        double normal=std::max(.3*sk.mass*g,sk.mass*g-force.y);
        V moment=ground(force*at.y-(at-com)*force.y)*(1/normal);
        pressure=point<0?V{}:pressure+(moment-pressure)*(-std::expm1(-h/.09));
        capture=ground(com+(velocity+cross(angular,Y)*(1/(sk.mass*z)))*tau+pressure);
        margin=hull.margin(capture);
        direction=capture-(load>0?cop:ground(com));
        power=0;
        double torque=0;
        for(int j=6;j<N;j++){
            power+=std::max(0.,a.motor[j]*a.v[j]);
            if(j<20&&joint(j)<5)torque=std::max(torque,std::abs(a.motor[j])/cap[joint(j)]);
        }
        // A short average avoids treating a single saturated impact as
        // sustained muscle exhaustion. This is a budget estimate, not a QP.
        double available=1-std::max({power/480.,torque,ground(force).length()/(.8*normal)});
        reserve+=(available-reserve)*(-std::expm1(-h/.06));
        tilt=std::hypot(a.q[4],a.q[5]-.03);
        // Time to reach the lean envelope for an inverted pendulum.
        // Limit the extrapolation to the next two seconds.
        double outward=(a.q[4]*a.v[4]+(a.q[5]-.03)*a.v[5])/std::max(.02,tilt);
        double rate=std::max(0.,outward);
        double accel=std::max(.001,g*std::sin(std::min(1.5,tilt))/z);
        double room=std::max(0.,.55-tilt);
        deadline=std::min(2.,2*room/std::max(1e-6,rate+std::sqrt(rate*rate+2*accel*room)));
    }
};
}
