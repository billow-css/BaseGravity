#pragma once
#include "articulated.h"
#include "compliance.h"
#include "posture.h"
#include "motion.h"
#include "attention.h"
#include "support-coordinator.h"
#include <iostream>
#include <iomanip>
#include <string>
using namespace active;
constexpr double pi=3.141592653589793;
inline double smooth(double a){a=std::clamp(a,0.,1.);return a*a*(3-2*a);}
struct Support: Dynamics {
    bool sitting,kneeling;
    double stable=0,release=0,armActivity=0,idleStrength=1;
    Row base{};
    Compliance compliance;
    Posture posture{0};
    bool adaptive=false,braceEnabled=true,responsive=false,predictive=false;
    Motion motion;
    Attention attention;
    SupportPlanner planner;
    bool performing=false,trackingClip=false;
    Coordination coordination;
    // Ground geometry sets the joint reference, never the integrated state.
    Row support(double pitch,double reach){
        Row a{};
        for(int j:{6,13}){
            double thigh=.11,shin=.11,foot=0;
            if(sitting){
                // Heel forward, knees bent, hip and heel at their contact heights.
                double x=std::clamp(reach,std::abs(s.thigh-s.shin)+.02,s.leg()-.012);
                double y=s.ankle-.105;
                double d=std::hypot(x,y);
                double angle=std::atan2(x,-y);
                double bend=std::acos(std::clamp((d*d-s.shin*s.shin-s.thigh*s.thigh)/(2*s.shin*s.thigh),-1.,1.));
                thigh=angle+std::atan2(s.shin*std::sin(bend),s.thigh+s.shin*std::cos(bend));
                shin=bend-thigh;
            }else if(kneeling){
                shin=std::acos((.077-.048)/s.shin);
                thigh=std::acos((reach-.077)/s.thigh);
                // Rest the toe pad on the plane without lifting the knees.
                double offset=s.ankle-.034;
                foot=pi-std::atan2(offset,s.toe)-std::asin(.014/std::hypot(s.toe,offset));
            }
            a[j+1]=thigh+pitch;a[j+2]=thigh+shin;a[j+3]=foot-shin;
            a[j+5]=sitting?.28:kneeling?.22:-.14;a[j+6]=.32;
        }
        a[20]=sitting?.09:.065;
        return a;
    }
    Support(Shape s,std::string mode):Dynamics(s),sitting(mode=="sit"||mode=="sweep"),kneeling(mode=="kneel"){
        double pitch=sitting?-.075:kneeling?.015:.03;
        double reach=sitting?s.leg()*.91:kneeling?.077+.56*s.thigh:0;
        posture=Posture(sitting?1:kneeling?2:0);
        base=support(pitch,reach);
        q=base;q[5]=pitch;
        q[1]=sitting?.105:kneeling?reach:s.ankle+s.leg()*std::cos(.11);
        // Start clear of thighs, then let arms settle under gravity.
        q[23]=q[24]=.68;
        if(sitting){
            // Arm spread sufficient for the palm to start above the floor.
            now.build(s,q);
            while(now.pose[10].y<s.handRadius+.002&&q[23]<1.35){
                q[23]+= .01;q[24]=q[23];now.build(s,q);
            }
        }
        base[23]=base[24]=q[23];
        now.build(s,q);
        activation=1;
    }
    void run(double t,std::string mode,int point=-1,V external={},double drive=1,V target={},bool grabbed=false){
        trackingClip=false;
        // A full performance owns support while authored knees bend or
        // both feet leave the floor. Preserve the normal controller for
        // partial clips, zero weight, falls already in progress and release.
        if(animation&&animation->support>0&&drive&&!sitting&&!kneeling&&
           !posture.busy&&!posture.recovering&&!planner.guarding()){
            if(!performing){
                performing=true;motion={};compliance={};stance=0;relaxation=0;
                yield={};unload={};slide={};assist={};
                planner.action=Hold;planner.following=false;
            }
            trackingClip=true;tone=1;stable=release=0;
            envelope.deep=std::min(1.,envelope.deep+3*h);
            Row goal=base;
            for(int i:{0,1})goal[23+i]=.19;
            if(s.mobile)compliance.apply(*this,goal,point,external,false,true,target,true);
            for(int i:{0,1})slide[i]=std::max(slide[i],animation->glide[i]);
            step(goal,external,drive,.8,point<0?1:point);
            return;
        }
        performing=false;
        MotionServo* track=animation;
        if(track&&track->full)animation=nullptr;
        if(planner.active()&&drive&&planner.guarding()&&planner.grounded>.07&&
           planner.stationary>.08&&!posture.busy)FallRecovery::chart(*this);
        const bool low=sitting||kneeling;
        bool loaded=sitting?load[6]>140&&load[0]+load[1]>20:
            kneeling?load[2]+load[3]>100&&load[0]+load[1]>30:load[0]+load[1]>350;
        stable=loaded&&std::abs(v[5])<.22?stable+h:0;
        double relax=stable>.16?1:0;
        release+=(relax-release)*(1-std::exp(-h/.28));
        tone=1-release*(low?.93:.58);
        Row goal=base;
        // Balance upper mass over the available support interval.
        if(low){
            double fromHip=now.center.z-now.pose[0].z;
            double target=sitting?.17*(now.pose[6].z-now.pose[0].z):
                .5*(now.pose[5].z+now.pose[6].z)-now.pose[0].z;
            goal[20]+=std::clamp(1.4*(target-fromHip)-.035*v[5],-.24,.24);
        }
        for(int i:{0,1}){
            goal[23+i]=base[23]+(.19-base[23])*smooth(t/1.25);
            goal[11+7*i]*=1-.6*release;
            if(mode=="press")goal[23+i]-=.52*smooth((t-1.3)/1.1);
        }
        bool push=point<0&&!grabbed&&!cloth&&!garment&&t>2&&t<2.18;
        V f=push?V{9,0,14}:external;
        if(planner.mode)planner.observe(*this,grabbed?point:-1,f,target,drive>0);
        bool changing=adaptive&&posture.update(*this,goal,drive>0,grabbed?point:-1);
        const bool coop=planner.active(),guard=coop&&planner.guarding();
        if(coop)coordination.prepare(*this);
        if(s.mobile&&!changing&&!guard)compliance.apply(*this,goal,point,f,low,drive>0,target,adaptive);
        if(adaptive){
            if(changing||low||!drive||guard){
                int count=motion.steps;
                motion={};
                if(coop)motion.steps=count;
            }
            else {
                motion.update(*this,goal,point,target,t,grabbed,responsive,predictive?&f:nullptr,braceEnabled);
                if(responsive&&!predictive){
                    for(int i:{0,1}){
                        const double weight=motion.blend*smooth(load[i]/165.);
                        int j=6+i*7;
                        goal[j+3]+=weight*std::clamp(.85*(q[5]-.03)+.23*v[5],-.24,.24);
                        goal[j+4]+=weight*std::clamp(.85*q[4]+.23*v[4],-.24,.24);
                    }
                }
            }
        }
        if(!braceEnabled&&!changing&&!low)assist={};
        if(coop)coordination.apply(*this,goal,changing);
        const bool supported=adaptive&&drive&&!low&&!changing&&!guard&&
            motion.swing<0&&motion.blend<.02&&stable>.24&&load[0]>65&&load[1]>65&&
            std::hypot(q[4],q[5]-.03)<.11&&std::hypot(v[0],v[2])<.12;
        const bool resting=supported&&!grabbed;
        if(!drive||guard||changing||low)relaxation=0;
        else relaxation+=((resting?1-idleStrength:0)-relaxation)*(-std::expm1(-h/(resting?.58:.054)));
        if(adaptive&&s.mobile){
            const bool available=drive>0&&!guard&&!changing&&!posture.recovering;
            if(!available||low)attention.settled=0;
            if(available&&!low)attention.stand(*this,goal,t,supported,grabbed?point:-1);
            attention.aim(*this,goal,t,grabbed?point:-1,available);
        }
        if(envelope.enabled){
            // Open the sagittal range ahead of the low-pose reference;
            // close only after the legs have unfolded.
            const double deep=low||posture.busy?1.:0.;
            envelope.deep+=std::clamp(deep-envelope.deep,-h*2,h*3);
        }
        if(guard||changing||!drive)animation=nullptr;
        trackingClip=animation!=nullptr;
        step(goal,f,mode=="off"&&t>1?0:drive*(guard?(planner.action==Rest?.12:.38):1.),.8,point<0?1:point);
        animation=track;
        armActivity=std::max(armActivity,std::abs(q[23]-base[23]));
    }
};
