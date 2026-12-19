#pragma once
#include "support-planner.h"

namespace active {
// All pose requests share the current simulation. A change between different
// low supports passes through double support, with the latest request queued.
struct Posture {
    int current=0,wanted=0,from=0,to=0;
    double time=0,settle=0,footShare=0;
    bool busy=false,recovering=false,faceUp=false;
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
    // A fall has one destination: standing. Read the initial chest
    // orientation once; never enqueue a seated or kneeling pose.
    template<class Body>
    void standFromFloor(Body& a,Row& goal){
        const auto ramp=[](double x){x=std::clamp(x,0.,1.);return x*x*(3-2*x);};
        // Roll and palm support overlap with gathering the feet. Keep
        // one continuous joint reference all the way to double support.
        const double lift=ramp(time/1.6);
        const double extend=ramp((time-1.32)/1.76);
        const double release=1-extend;
        const double side=start[4]<0?-1.:1.;
        const double turn=faceUp?ramp(time/.55)*(1-ramp((time-.70)/.92))*
            ramp((.35-std::abs(start[4]))/.3):0;
        const double roll=(1-lift)*start[4]+side*.55*turn;
        const double pitch=(1-lift)*start[5]+lift*.03;
        const double lean=ramp((time-.65)/1.15)*release;
        if(a.tail&&faceUp)a.tail->clearance=ramp(time/.28)*release;
        if(a.planner.transferAssist)a.assist={ramp(time/.42)*(1-ramp((time-2.94)/.45)),roll,pitch};
        const double blend=ramp(time/2.5);
        for(int j=6;j<N;j++)goal[j]=start[j]+(finish[j]-start[j])*blend;
        goal[20]+=(faceUp?.54:.32)*lean+.28*turn;
        goal[21]-=side*.22*turn;
        const double reach=faceUp?ramp(time/.58)*(1-ramp((time-1.08)/.85)):
            ramp(time/.34)*(1-ramp((time-.72)/.88));
        const double angle=std::atan2(-a.now.chest.z.y,a.now.chest.y.y);
        const double elbow=faceUp?.29:1.62-1.25*ramp(time/.88);
        const double fold=ramp(time/(faceUp?1.7:1.4));
        for(int i:{0,1}){
            const int j=6+7*i;
            auto bend=[&](int k,double limit){
                goal[k]=(start[k]+(limit-start[k])*fold)*release+finish[k]*extend;
            };
            bend(j+1,faceUp?1.86:.95);
            bend(j+2,faceUp?1.85:2.08);
            bend(j+3,faceUp?-.34:-.86);
            goal[j+4]+=lift*(.7*(a.q[4]-roll)+.18*a.v[4]);
            goal[j+3]+=lift*(.85*(a.q[5]-pitch)+.23*a.v[5]);
            for(int k=j;k<=j+4;k++)a.unload[k]=.82*lean;
            goal[j+5]+=.54*lean;
            goal[23+i]+=.42*lean;
            if((a.planner.state.occupied&(1<<i))||(faceUp&&i!=(side>0?1:0)))continue;
            goal[j+5]+=reach*((faceUp?-.73:angle-.48*elbow)-goal[j+5]);
            goal[j+6]+=reach*(elbow-goal[j+6]);
            goal[23+i]+=reach*((faceUp?.35:.24)-goal[23+i]);
        }
    }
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
        if(coop&&recovering&&(point>=0||!plan.autoRise)){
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
            recovering=coop&&plan.recovery;
            if(recovering){
                faceUp=plan.fall.direction==FallRecovery::Back;
                if(a.tail)a.tail->recovering=true;
            }
            request=wanted;
            // Retarget a descent through standing. A new low request
            // while rising leaves that rise intact and stays queued.
            from=redirect&&to?to:current;
            to=(recovering||(from&&wanted!=from))?0:wanted;
            elapsed=0;
            start=a.q;
            const bool sit=a.sitting,kneel=a.kneeling;
            a.sitting=to==1;a.kneeling=to==2;
            finish=a.support(to==1?-.075:to==2?.015:.03,to==1?a.s.leg()*.91:to==2?.077+.56*a.s.thigh:0);
            a.sitting=sit;a.kneeling=kneel;
            finish[23]=finish[24]=to==1?.78:.19;
            if(!coop)a.compliance={};
            a.yield={};a.unload={};a.slide={};
            time=settle=footShare=0;busy=true;
        }
        if(!busy)return false;
        elapsed+=h;
        // In a rise, begin with the feet tucked. Blend into extension
        // as the soles take the load. A landing spike cannot skip a phase.
        const double feet=a.load[0]+a.load[1];
        const double share=std::clamp(feet/std::max(1.,.66*a.now.mass*a.gravity),0.,1.);
        footShare+=(share-footShare)*(-std::expm1(-h/.085));
        a.stance=1;a.tone=.7;
        if(recovering){
            const double work=std::clamp((time-1.3)/.54,0.,1.);
            time+=h*(1.-work*.8*(1.-footShare));
            standFromFloor(a,goal);
        }else{
            if(!coop||to||time<1.74||feet>120){
                const double work=coop&&!to&&time<1.74?std::clamp(time/.45,0.,1.):0.;
                time+=h*(1.-work*.75*(1.-footShare));
            }
            const bool seat=(from==1||to==1);
            const double u=std::min(1.,time/2.4);
            const double t=u*u*(3-2*u);
            const double arc=std::sin(t*3.14159265359);
            if(seat&&a.tail)a.tail->clearance=std::min(1.,std::min(time/.28,std::max(0.,(2.9-time)/.38)));
            for(int j=6;j<N;j++)goal[j]=start[j]+(finish[j]-start[j])*t;
            for(int i:{0,1}){
                int j=6+7*i;
                goal[23+i]+=(seat?.45:.46)*arc;
                goal[j+5]+=.55*arc;
                goal[j+1]+=(seat?.7:.14)*arc;
                goal[j+2]+=(seat?1.65:.34)*arc;
                goal[j+3]-=(seat?.95:.20)*arc;
                goal[j+4]+=.7*a.q[4]+.18*a.v[4];
                goal[j+3]+=.85*(a.q[5]-.03)+.23*a.v[5];
                for(int k=j;k<=j+4;k++)a.unload[k]=.82*arc;
            }
            goal[20]+=(seat?.63:.18)*arc;
            // A bounded assist couple supplies the missing support during a
            // two-leg transfer. It cannot translate the pelvis or lift the body.
            double pitch=.03+((seat?-.075:.015)-.03)*(to?t:1-t);
            const double weight=std::min(1.,std::max(0.,(2.9-time)/.48));
            if(!coop||plan.transferAssist)a.assist={weight,0,pitch};
        }
        bool landed=to==1?a.load[6]>110:to==2?a.load[2]+a.load[3]>110:
            a.load[0]>70&&a.load[1]>70&&a.q[1]>.88*(a.s.ankle+a.s.leg());
        settle=time>(recovering?3.39:2.9)&&landed&&std::abs(a.q[5])<.32&&std::abs(a.q[4])<.22?settle+h:0;
        if((coop?elapsed:time)>4.5){
            if(coop)cancel(a);
            else{busy=false;a.stance=0;a.unload={};}
            wanted=current;return false;
        }
        if(settle>.16){
            if(coop){plan.cooldown=.24;plan.retry=true;recovering=false;}
            current=to;busy=false;a.sitting=to==1;a.kneeling=to==2;
            a.slide={};a.base=finish;a.base[23]=a.base[24]=.19;a.stance=0;a.unload={};a.release=a.stable=0;
        }
        return true;
    }
};
}
