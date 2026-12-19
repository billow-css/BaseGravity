#pragma once
#include "articulated.h"
#include "stance-plan.h"
namespace active {
// Contact-paced gait. No translation is prescribed. Sample one foothold in
// the support frame, then wait for load on that foot before swapping sides.
struct Motion {
    Balance balance;
    int recoveryFoot=-1;
    V recoveryPoint{};
    int held=-1,swing=-1,last=-1,steps=0,gear=0;
    V offset[2]{},origin{},grip{},cursor{},velocity{},vector{},begin{},end{};
    double bend=0,phase=0,duration=0,wait=0,steer=0,heading=0,turn=0,level=0,blend=0,coast=0;
    bool airborne=false,stopping=false,quickReach=false;
    static bool canWalk(const Dynamics& a){
        return std::abs(a.q[4])<.43&&std::abs(a.q[5])<.5&&a.q[1]>.66*a.s.leg();
    }
    static double ease(double x){
        x=std::clamp(x,0.,1.);
        return x*x*(3-2*x);
    }
    // Both physical follow modes share a single step proposal. The
    // support solver can shorten the swing and correct the touchdown.
    void plan(Dynamics& a,V target,V diff,V want,V speed,bool walk,bool responsive){
        const double leg=a.s.leg();
        auto plane=[](V v){v.y=0;return v;};
        const V forward=plane(a.now.body.z),right=plane(a.now.body.x);
        stopping=!walk&&coast<=0;
        const bool brake=!walk;
        double lateral=want.dot(right),fore=want.dot(forward);
        V course=plane(target-grip);
        double yaw=std::atan2(course.dot(right),course.dot(forward));
        // Back up for a straight rear pull. For an arc, steer toward
        // the lead tangent, including when it crosses the original grip.
        bool curve=std::abs(bend)>.35&&velocity.length()>.16;
        if(curve){
            V tangent=velocity+diff*.18;
            tangent=spin(tangent,Y,std::clamp(bend,-1.,1.)*.32);
            yaw=std::atan2(tangent.dot(right),tangent.dot(forward));
        }
        bool backward=!curve&&std::abs(yaw)>2.43;
        if(backward)yaw=std::remainder(yaw+3.14159265,6.2831853);
        heading=a.q[3];const double limit=curve?.61:.28;
        turn=brake?0:std::clamp(yaw,-limit,limit);
        if(std::abs(turn)<.045)turn=0;
        swing=last<0?(lateral>0?0:1):1-last;
        double side=swing?-1:1;
        const double rate=brake?.18:level;
        gear=stopping?0:rate>.72?3:rate>.30?2:1;
        duration=responsive?.39-.13*rate:.62-.31*rate;
        if(curve)duration=std::min(duration,.36);
        const double stride=leg*(.16+.20*rate);
        const double projected=std::clamp(speed.dot(forward)*.11,-.065,.065);
        double z=brake?std::clamp(speed.dot(forward)*.16,-.10,.10):
            std::clamp(fore/std::max(.01,want.length())*stride+projected,-.32*leg,.39*leg);
        double x=brake?0:std::clamp(lateral/std::max(.01,want.length())*stride,-.18*leg,.18*leg);
        begin=vector;
        end=stopping?V{}:V{side*x*.5,0,side*z*.5-a.s.width*turn*.5};
        phase=wait=0;airborne=false;coast=0;
    }
    void update(Dynamics& a,Row& goal,int point,V target,double clock,bool grabbed,bool responsive,const V* pull=nullptr,bool brace=false){
        auto& sk=a.now;
        const double leg=a.s.leg();
        const auto lead=SupportSense::lead(sk,grabbed?point:-1,responsive);
        const bool leading=lead!=SupportSense::Lead::None;
        // A shoulder or elbow pull loads the trunk before a full arm can extend.
        const bool leadBody=lead==SupportSense::Lead::Body||lead==SupportSense::Lead::UpperArm;
        auto plane=[](V v){v.y=0;return v;};
        const V forward=plane(sk.body.z),right=plane(sk.body.x);
        // The solver also uses point 1 for an empty grip. Only a real
        // leader may own an origin, especially when re-grabbing the chest.
        const int owner=leading?point:-1;
        if(held!=owner){
            if(!responsive&&!leading&&gear>=2&&swing>=0)coast=.48;
            held=owner;origin=sk.pose[0];cursor=grip=leading?sk.points[point].p:V{};velocity={};
            quickReach=balance.shuffle=false;
            balance.axis=a.q[3];balance.oriented=false;
            if(leading){coast=0;bend=0;}
        }
        V diff=leading?plane(target-grip-(sk.pose[0]-origin)):V{};
        if(leading){
            const V prior=velocity;
            const V input=plane(target-cursor)*(1/h);
            // A flick outruns a stance width in one swing. Let the arm take it
            // until the target goes beyond reach, without suppressing recovery.
            if(pull&&!balance.shuffle&&input.length()*Balance::minSwing>2*a.s.width)quickReach=true;
            velocity=velocity+(input-velocity)*(-std::expm1(-h/.21));
            if(prior.length()>.11&&velocity.length()>.11){
                const double angle=std::atan2(cross(prior,velocity).y,prior.dot(velocity));
                if(std::abs(angle)<.45)bend=std::clamp(bend+angle,-1.4,1.4);
            }
            cursor=target;
        }
        const V speed=plane({a.v[0],0,a.v[2]});
        const bool stable=canWalk(a);
        V want=diff+velocity*std::min(.16,.21*leg/std::max(.01,velocity.length()))-speed*.11;
        const double reach=leadBody?.085:.26;
        const double threshold=(swing<0&&blend<.1)?reach:(leadBody?.055:.18);
        const bool walk=stable&&leading&&diff.length()>threshold*leg;
        level+=(ease((want.length()/leg-.28)/.94)-level)*(-std::expm1(-h/.17));
        if(!stable){swing=last=-1;blend=coast=0;vector={};}
        if(pull&&(leading||balance.engaged||blend>0||recoveryFoot>=0)){
            balance.update(a,goal,*this,stable,lead,diff,*pull,point,brace,target,want,speed,walk);
            return;
        }
        if(swing<0&&stable&&(walk||coast>0||vector.length()>.02)&&a.load[0]+a.load[1]>230){
            plan(a,target,diff,want,speed,walk,responsive);
        }
        double lift=0,sway=0;
        if(swing>=0){
            phase=std::min(1.,phase+h/duration);
            const double u=ease((phase-.05)/.84),side=swing?-1:1;
            vector=begin+(end-begin)*u;
            lift=std::sin(3.14159265*phase);
            sway=side*(responsive?.025:.047)*lift;
            steer=turn*u;
            if(a.load[swing]<15&&a.load[1-swing]>160&&sk.pose[6+8*swing].y>sk.pose[14-8*swing].y+.005)airborne=true;
            for(int i:{0,1})goal[swivel(i)]=(i==swing?turn:0)-steer+
                std::clamp(.48*(a.q[3]-heading-steer)+.08*a.v[3],-.18,.18);
            if(phase>=1){
                wait+=h;
                if(a.load[swing]>105&&wait>.016){
                    if(airborne&&a.load[swing]>105)steps++;
                    last=swing;swing=-1;
                    if(stopping){gear=0;last=-1;}
                }else if(wait>.24){
                    // No confirmed exchange: unload the plan and rebalance.
                    swing=last=-1;vector={};coast=0;gear=0;
                }
            }
        }
        blend+=((swing>=0||walk||vector.length()>.02?1.:0.)-blend)*(-std::expm1(-h/.13));
        if(blend<.001&&swing<0)blend=0;
        if(!blend){a.stance=0;gear=0;offset[0]=offset[1]={};}
        if(blend>0){
            a.stance=blend;
            a.assist={blend*.55,0,.03+.026*level};
            for(int i:{0,1}){
                const double side=i?-1:1;
                int j=6+7*i;
                double pitch=std::atan2(side*vector.z,leg);
                double roll=std::atan2(side*vector.x+sway,leg);
                if(responsive){
                    // The divergent component is a swing-foot reference only.
                    // Ease the correction out on transfer.
                    V aim{};
                    if(i==swing&&!stopping){
                        V momentum{};
                        for(const auto& b:sk.points)momentum=momentum+b.velocity(a.v)*b.mass;
                        const V midpoint=(sk.pose[6]+sk.pose[14])*.5;
                        V capture=plane(sk.center-midpoint+momentum*(std::sqrt(leg/g)/sk.mass));
                        aim=V{std::clamp(capture.dot(right)/leg,-.19,.19),0,
                            std::clamp(capture.dot(forward)/leg,-.23,.23)}*.65;
                    }
                    offset[i]=offset[i]+(aim-offset[i])*(-std::expm1(-h/.08));
                    roll+=offset[i].x;pitch+=offset[i].z;
                }
                double flex=(swing==i?.76:.04)*lift+.10*blend;
                if(gear==3){
                    // Compress the stance leg, then extend it before touchdown.
                    if(i!=swing)flex+=.29*std::sin(3.14159265*std::min(1.,phase/.64));
                    else flex+=.16*lift;
                }
                goal[j]+=roll;goal[j+4]-=roll;
                goal[j+1]+=pitch+.5*flex;goal[j+2]+=flex;
                goal[j+3]+=pitch-.5*flex+.03*blend;
                if(point<sk.shoulders[i]||point>sk.wrists[i]+1){
                    goal[j+5]-=pitch*1.35;
                    goal[j+6]+=.22*level*lift;
                }
            }
            goal[22]-=vector.z*.56;
            goal[27]+=turn*blend*.5;
        }
        const double relaxed=(1-blend)*(!leading?1.:0.);
        goal[20]+=.013*std::sin(clock*1.66)*relaxed;
        goal[25]-=.012*std::sin(clock*1.66)*relaxed;
        goal[26]+=.022*std::sin(clock*.75)*relaxed;
        for(int i:{0,1})goal[12+7*i]+=.06*relaxed;
    }
};
}
