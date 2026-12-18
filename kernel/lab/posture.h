#pragma once
#include "support-planner.h"

namespace active {
// All pose requests share the current simulation. A change between different
// low supports passes through double support, with the latest request queued.
struct Posture {
    int current=0,wanted=0,from=0,to=0;
    double time=0,settle=0;
    bool busy=false,recovering=false;
    double elapsed=0;
    int request=0;
    // Leave body velocities and motor history to the integrator.
    template<class Body>
    void cancel(Body& a){
        busy=recovering=false;
        a.stance=0;a.unload={};a.slide={};a.yield={};a.assist={};
        a.planner.cooldown=.38;
        a.planner.retry=false;
    }
    Row start{},finish{};
    explicit Posture(int pose):current(pose),wanted(pose){}
    template<class Body>
    bool update(Body& a,Row& goal,bool drive,int point){
        a.assist={};
        if(a.tail){
            a.tail->clearance=0;
            if(!drive||(!busy&&!current&&!a.planner.guarding()))a.tail->recovering=false;
        }
        auto& plan=a.planner;
        const bool coop=plan.active();
        if(!drive){
            if(coop&&busy)cancel(a);
            busy=false;wanted=current;return false;
        }
        if(coop&&recovering&&point>=0){
            // Never pull against a player who takes over a recovery.
            cancel(a);plan.action=Rest;plan.fall.interrupted=true;
            plan.stationary=0;
            return false;
        }
        if(coop&&plan.guarding()){
            if(busy)cancel(a);
            return false;
        }
        if(coop&&busy&&plan.shock>.055){
            cancel(a);
            return false;
        }
        bool begin=!busy&&current!=wanted&&point<0&&a.motion.swing<0&&a.motion.blend<.12;
        if(coop)begin=!busy&&plan.transfer()&&plan.shock<.055&&plan.cooldown<=0;
        const bool redirect=coop&&busy&&request!=wanted&&!recovering&&(to||wanted==current);
        if(begin||redirect){
            if(!coop&&!current&&(a.load[0]<45||a.load[1]<45||std::abs(a.v[5])>.4))return false;
            recovering=coop&&plan.recovery!=0;
            if(recovering&&a.tail)a.tail->recovering=true;
            request=wanted;
            // Retarget a descent through standing. A new low request
            // while rising leaves that rise intact and stays queued.
            from=redirect&&to?to:current;
            to=recovering?plan.recovery:from&&wanted!=from?0:wanted;
            elapsed=0;
            start=a.q;
            const bool sit=a.sitting,kneel=a.kneeling;
            a.sitting=to==1;a.kneeling=to==2;
            finish=a.support(to==1?-.075:to==2?.015:.03,to==1?a.s.leg()*.91:to==2?.077+.56*a.s.thigh:0);
            a.sitting=sit;a.kneeling=kneel;
            finish[23]=finish[24]=to==1?.78:.19;
            if(!coop)a.compliance={};
            a.yield={};a.unload={};a.slide={};
            time=settle=0;busy=true;
        }
        if(!busy)return false;
        elapsed+=h;
        // Wait for weight transfer before the last part of extension.
        if(!coop||to||time<1.74||a.load[0]+a.load[1]>120)time+=h;
        const bool seat=(from==1||to==1);
        const double u=std::min(1.,time/2.4);
        const double t=u*u*(3-2*u);
        // A supine recovery already has hip support. Replaying the
        // standing descent's deep knee tuck here drives the legs upward.
        const double arc=recovering&&to==1?0:std::sin(t*3.14159265359);
        if(seat&&a.tail)a.tail->clearance=std::min(1.,std::min(time/.28,std::max(0.,(2.9-time)/.38)));
        a.stance=1;a.tone=.7;
        // Recover from the measured pelvis attitude. Driving straight
        // toward upright on the first tick saturates the brace and jerks
        // the legs before the new support has taken any weight.
        const auto ease=[](double u){u=std::clamp(u,0.,1.);return u*u*(3-2*u);};
        const double align=recovering?ease(time/1.6):1;
        const double supine=recovering&&to==1?ease((.35-std::abs(start[4]))/.3):0;
        // Transfer weight to one hip before sitting up. A two-sided
        // bridge can trap a tail under the sacrum and unload both feet.
        const double rollOut=ease(time/.55)*(1-ease((time-.70)/.92));
        const double side=start[4]<0?-1.:1.;
        const double rollRef=(1-align)*start[4]+side*.55*supine*rollOut;
        const double pitchRef=(1-align)*start[5]+align*.03;
        for(int j=6;j<N;j++)goal[j]=start[j]+(finish[j]-start[j])*t;
        for(int i:{0,1}){
            int j=6+7*i;
            goal[23+i]+=(seat?.45:.46)*arc;
            goal[j+5]+=.55*arc;
            goal[j+1]+=(seat?.7:.14)*arc;
            goal[j+2]+=(seat?1.65:.34)*arc;
            goal[j+3]-=(seat?.95:.20)*arc;
            goal[j+4]+=align*(.7*(a.q[4]-rollRef)+.18*a.v[4]);
            goal[j+3]+=align*(.85*(a.q[5]-pitchRef)+.23*a.v[5]);
            for(int k=j;k<=j+4;k++)a.unload[k]=.82*arc;
        }
        goal[20]+=(seat?.63:.18)*arc;
        if(supine>0){
            goal[21]-=side*.22*supine*rollOut;
            goal[20]+=.28*supine*rollOut;
        }
        // A bounded assist couple supplies the missing support during a
        // two-leg transfer. It cannot translate the pelvis or lift the body.
        double pitch=.03+((seat?-.075:.015)-.03)*(to?t:1-t);
        const double weight=std::min(1.,std::max(0.,(2.9-time)/.48));
        if(!coop||plan.transferAssist){
            const double gain=recovering?ease(time/.42):1;
            a.assist={weight*gain,rollRef,align*pitch+(1-align)*start[5]};
        }
        bool landed=to==1?a.load[6]>110:to==2?a.load[2]+a.load[3]>110:
            a.load[0]>70&&a.load[1]>70&&a.q[1]>.88*(a.s.ankle+a.s.leg());
        settle=time>2.9&&landed&&std::abs(a.q[5])<.32&&std::abs(a.q[4])<.22?settle+h:0;
        if(coop&&elapsed>4.5){cancel(a);wanted=current;return false;}
        if(time>4.5){busy=false;wanted=current;a.stance=0;a.unload={};return false;}
        if(settle>.16){
            if(coop){plan.cooldown=.24;plan.retry=true;recovering=false;}
            current=to;busy=false;a.sitting=to==1;a.kneeling=to==2;
            a.slide={};a.base=finish;a.base[23]=a.base[24]=.19;a.stance=0;a.unload={};a.release=a.stable=0;
        }
        return true;
    }
};
}
