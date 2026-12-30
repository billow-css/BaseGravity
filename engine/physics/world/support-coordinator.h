#pragma once
#include "support-planner.h"

namespace active {
// The plan may redirect a recovery step. Normal strides and braking stay
// under the contact-paced gait's control. Never force an airborne swap.
struct Coordination {
    double flex=0,protect=0,settle=0;
    Row reference{};
    bool initialized=false;
    template<class Body>
    void prepare(Body& a){
        auto& m=a.motion;
        const auto& plan=a.planner;
        const auto& b=plan.state;
        m.recoveryFoot=-1;
        if(!plan.following&&plan.pick().foot>=0&&(b.tilt>.28||(!m.balance.engaged&&!b.occupied&&b.tilt>.10&&b.margin<-.05))){
            m.recoveryFoot=plan.pick().foot;
            m.recoveryPoint=plan.pick().point;
        }
    }
    template<class Body>
    void apply(Body& a,Row& goal,bool changing){
        auto& plan=a.planner;
        const auto& b=plan.state;
        bool guarding=plan.guarding();
        if(plan.action==Passive){
            settle=protect=flex=0;initialized=false;a.assist={};return;
        }
        if(guarding){a.stance=0;a.unload={};a.slide={};a.assist={};}
        double sink=plan.action==Lower?1:0;
        flex+=(sink-flex)*(-std::expm1(-h/.095));
        protect+=((guarding?1.:0.)-protect)*(-std::expm1(-h/.07));
        if(!changing&&!a.posture.current&&flex>.001){
            for(int j:{6,13}){
                goal[j+1]+=.13*flex;goal[j+2]+=.26*flex;goal[j+3]-=.13*flex;
            }
            goal[20]-=flex*std::clamp(a.q[5],-.2,.2);
        }
        if(guarding){
            for(int j=6;j<N;j++)goal[j]=a.q[j];
            // Flex away from the plane using the local height gradient.
            // Curl on a backward fall without extending the lumbar spine.
            goal[20]=.24*std::max(0.,a.now.body.z.y);
            goal[25]=std::clamp(.53*a.now.chest.z.y,-.5,.5);
            goal[26]=std::clamp(-.46*a.now.chest.x.y,-.43,.43);
            for(int j:{6,13}){
                goal[j+1]=.55;goal[j+2]=.98;goal[j+3]=-.38;
            }
        }
        for(int i:{0,1}){
            int j=11+i*7;
            if(changing||guarding)for(int k:{j,j+1,23+i})a.yield[k]=0;
            if(b.occupied&(1<<i)){
                if(changing||guarding){
                    // A grabbed arm is free to follow the traction spring.
                    for(int k:{j,j+1,23+i}){goal[k]=a.q[k];a.yield[k]=.78;}
                }
                continue;
            }
            if(!guarding){
                goal[23+i]+=.32*flex;
                continue;
            }
            const auto& sk=a.now;
            // Yield at the elbow only once the actual palm is loaded.
            if(b.palm[i]>8){
                const double give=bounded(b.palm[i]/(sk.mass*g));
                goal[j]=a.q[j];goal[23+i]=a.q[23+i];
                goal[j+1]=std::min(1.6,a.q[j+1]+.18*give);
            }else if(plan.helper()==i){
                const auto& f=sk.chest;
                V direction=plan.pick().point+Y*a.s.handRadius-sk.points[sk.shoulders[i]].p;
                const double z=direction.dot(f.z),x=direction.dot(f.x)*(i?-1.:1.);
                const double y=-direction.dot(f.y);
                goal[j]=std::clamp(std::atan2(z,std::hypot(x,y))-.13,-1.1,1.55);
                goal[23+i]=std::clamp(std::atan2(x,y),.04,1.45);
                goal[j+1]=.25;
            }else{
                goal[23+i]=.55;goal[j]=1.22;goal[j+1]=1.42;
            }
        }
        // Once the body is supported, fade the protective pose into
        // velocity damping. Do not keep pulling the palms off the ground.
        const double relax=guarding?bounded((plan.grounded-.08)/.12):0;
        settle+=(relax-settle)*(-std::expm1(-h/.095));
        if(guarding)for(int j=6;j<N;j++)goal[j]+=(a.q[j]-goal[j])*settle;
        // Slew only at a handover. Never rewrite q, v or an impulse.
        if(!initialized){reference=a.q;initialized=true;}
        for(int j=6;j<N;j++){
            if(guarding||protect>.03||changing)
                goal[j]=reference[j]+std::clamp(goal[j]-reference[j],-h*7.,h*7.);
            reference[j]=goal[j];
        }
    }
};
}
