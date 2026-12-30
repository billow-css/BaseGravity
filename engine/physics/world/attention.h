#pragma once
#include "articulated.h"

namespace active {
// Reference angles only. All reactions still pass through the joint motors,
// contact solve and the fitted neck cone. Positive pitch looks down.
struct Attention {
    bool gaze=true,response=true,viewer=false;
    V eye{},focus{};
    double touch=0,yaw=0,pitch=0,roll=0,settled=0,age=0;
    int held=-1;
    static void follow(double& a,double b,double tau){
        a+=(b-a)*(-std::expm1(-h/tau));
    }
    static double ramp(double v){
        v=std::clamp(v,0.,1.);
        return v*v*(3-2*v);
    }
    // In double support, carry a fraction of the torso's gravitational
    // moment. Relax the elbows and leave room beside the thigh capsules.
    template<class Body>
    void stand(Body& a,Row& goal,double t,bool supported,int point){
        const bool arm=point==a.now.wrists[0]+1||point==a.now.wrists[1]+1;
        const bool rest=supported&&(point<0||arm);
        follow(settled,rest?1.:0.,rest?.30:.19);
        const double w=settled;
        const double breath=std::sin(1.94*t+.35);
        const double shift=std::sin(1.45*t)+.34*std::sin(.84*t+.73);
        const double relax=a.relaxation;
        // The shoulder girdle settles slightly behind the pelvis. Do not
        // hold this target against an external pull or the lean of a stride.
        goal[20]+=w*(-.19+.014*breath);
        goal[21]+=relax*.042*shift;
        goal[22]+=relax*.038*std::sin(1.19*t);
        // Continue supporting the upper body's own weight during a
        // stride. A relaxed torso should not collapse onto the neck.
        const double support=1-ramp((std::abs(a.q[5])-.32)/.34);
        a.unload[20]=(.48+.30*w)*support*(1-a.yield[20]);
        const double gap=a.s.width+.105+a.s.handRadius-a.s.shoulder;
        const double spread=std::atan2(std::max(0.,gap),a.s.back);
        for(int i:{0,1}){
            const double free=w*(1-a.compliance.demand[i]);
            const int j=11+7*i;
            const double flex=.275+.04*relax*(i?-shift:shift);
            goal[extra(i)+1]-=.20*free;
            goal[j+1]+=free*(flex-goal[j+1]);
            goal[j]+=free*(-.205-goal[j]);
            goal[23+i]+=free*(std::clamp(.34*spread,.05,.22)-goal[23+i]);
            a.unload[23+i]+=free*(.25-a.unload[23+i]);
        }
    }
    template<class Body>
    void aim(Body& a,Row& goal,double t,int point,bool available){
        if(!available||point==2){
            yaw=pitch=roll=age=0;held=-1;return;
        }
        auto& sk=a.now;
        const auto& frame=sk.chest;
        const bool hand=point==sk.wrists[0]+1||point==sk.wrists[1]+1;
        if(held!=point){held=point;age=0;}
        age+=h;
        // Start with the horizon. The neck compensates a forward lean,
        // rather than adding a second forward lean on top of it.
        const double level=std::asin(std::clamp(frame.z.y,-1.,1.));
        double y=0,p=.038+level*.92;
        a.unload[25]=.68*(1-a.yield[25]);
        auto toward=[&](V d,double w,bool nearby){
            const double x=d.dot(frame.x),z=d.dot(frame.z),side=std::hypot(x,z);
            if(!nearby)w*=ramp((z+.36*side)/(.52*side+.01));
            w*=ramp(d.length()/.14);
            const double turn=std::clamp(std::atan2(x,std::max(z,.12)),-1.04,1.04);
            const double tilt=level+std::clamp(-std::atan2(d.dot(frame.y),side)-level,-.36,.40);
            y+=(turn-y)*w;
            p+=(tilt-p)*w;
        };
        if(gaze&&viewer)toward(eye-sk.pose[3],.64,false);
        if(hand){
            // Glance at the actual hand, then look along a sustained pull.
            // The spring target can be metres away or behind the shoulder.
            if(response)toward(sk.points[point].p-sk.pose[3],.49*(1-ramp((age-.24)/.59)),true);
            if(gaze){
                const V path=a.motion.velocity;
                toward(path,.78*ramp((path.length()-.10)/.52)*ramp(age/.42),false);
            }
        }
        if(response&&touch>0)toward(focus-sk.pose[3],.80*touch,true);
        const double idle=settled*(1-touch);
        const double pulse=std::pow(std::max(0.,std::sin(t*1.07-.74)),4)*idle;
        p+=pulse*.085*std::sin(.51*t)+.016*idle*std::sin(1.6*t);
        y+=.095*pulse*std::sin(.65*t);
        double r=-.5*frame.x.y-.118*y+.069*pulse*std::cos(.51*t);
        follow(yaw,std::clamp(y,-.76,.76),.13);
        follow(pitch,std::clamp(p,-.41,.43),.16);
        follow(roll,std::clamp(r,-.16,.16),.22);
        goal[25]+=pitch;goal[26]+=roll;goal[27]+=yaw;
    }
};
}
