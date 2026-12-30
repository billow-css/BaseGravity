#pragma once
#include "support-sense.h"
#include "fall-recovery.h"

namespace active {
enum Action { Hold,StepL,StepR,Turn,Lower,Seat,Knees,PalmL,PalmR,Guard,Rise,Rest,Passive,Actions };
enum Rejection { NoContact=1,Occupied=2,TooFar=4,TooLate=8,Exhausted=16,OtherGoal=32 };
struct Proposal {
    int reject=0,foot=-1;
    V point{};
    double cost=0,space=0,seconds=0;
};

struct SupportPlanner {
    SupportSense state;
    FallRecovery fall;
    std::array<Proposal,Actions> options{};
    int mode=0,action=Hold,previous=-1,priorMask=0,priorHands=0,priorGoal=-1,revision=0;
    bool transferAssist=false,retry=true,following=false,autoRise=true;
    double lostBalance=0;
    bool recovery=false;
    int reserved=0;
    double age=0,stationary=0,shock=0,cooldown=0;
    // A planned reach has a finite travel time. Do not redirect both
    // arms every time an impact changes a single contact sample.
    int reaching=-1;
    double reachTime=0,grounded=0;
    V lastForce{};
    bool active()const{return mode==2;}
    const Proposal& pick()const{return options[action];}
    int helper()const{return action==PalmL?0:action==PalmR?1:-1;}
    bool transfer()const{return action==Seat||action==Knees||action==Rise;}
    bool guarding()const{return action==Guard||helper()>=0||action==Rest;}
    static double square(double a){return a*a;}

    // Decisions are advisory. Contacts and motor limits are still solved
    // once, in Dynamics::step. No candidate supplies a force.
    template<class Body>
    void observe(const Body& a,int point,V force,V target,bool drive,int unavailable=0){
        const auto& sk=a.now;
        auto& b=state;
        b.read(a,point,force,unavailable|reserved);
        const double L=a.s.leg();
        const bool low=a.posture.current!=0;
        const bool down=b.mask&(64|128);
        const bool contact=down||((b.mask&12)&&a.q[1]<.6*L);
        grounded=std::clamp(grounded+(contact?h:-2*h),0.,.2);
        if(active())fall.sample(a,grounded>.07);
        reachTime=std::max(0.,reachTime-h);
        if(!drive||(reaching>=0&&(b.occupied&(1<<reaching)))){
            reaching=-1;reachTime=0;
        }
        const bool disturbed=force.length()>48;
        shock=disturbed?shock+h:0;
        cooldown=std::max(0.,cooldown-h);
        const bool quiet=b.load>.4*sk.mass*g&&b.velocity.length()<.24&&
            std::hypot(a.v[4],a.v[5])<.6&&!disturbed;
        stationary=quiet&&!(active()&&guarding()&&point>=0)?stationary+h:0;
        if(active()&&fall.interrupted&&drive&&point<0&&stationary>.35&&cooldown<=0){
            retry=true;fall.interrupted=false;
        }
        if(!drive)fall.interrupted=false;
        const double hazard=std::max({b.tilt/.42,b.air/.15,
            (!low&&!a.posture.busy)?(.78*L-a.q[1])/(.20*L):0.});
        // One controller owns the whole grip, swing and braking sequence.
        // A moving support can briefly put the capture point outside the
        // measured hull. That is not an instruction to re-aim the foot.
        const bool leading=SupportSense::lead(sk,point,a.responsive)!=SupportSense::Lead::None;
        const bool prior=following;
        if(!drive||low||a.posture.busy||guarding())following=false;
        else if(leading)following=true;
        else if(!a.motion.balance.engaged&&a.motion.swing<0&&a.motion.blend==0&&
                stationary>.12&&a.load[0]>45&&a.load[1]>45)following=false;
        lostBalance=following&&!a.motion.canWalk(a)?lostBalance+h:0;
        const bool lost=down||b.air>.15||lostBalance>.05;
        const bool tailContact=a.posture.recovering&&b.air>.26&&b.air<.55&&
            a.q[1]<.6*L&&b.velocity.length()<1.2&&FallRecovery::supportedTail(a);
        // Near side-lying, roll and pitch are coupled. Their Euclidean
        // norm can report an inversion even while the pelvis rolls upright.
        const bool tipped=a.posture.recovering?sk.body.y.y<std::cos(2.55):b.tilt>1.12;
        const bool falling=a.posture.busy?(tipped||(b.air>.26&&!tailContact)):
            (following?lost:hazard>=1||(!low&&down));
        age+=h;
        bool event=prior!=following||previous!=point||priorMask!=b.mask||priorHands!=b.occupied||
            priorGoal!=a.posture.wanted||(force-lastForce).length()>12||
            (drive==(action==Passive))||(transfer()&&!a.posture.busy&&cooldown>0)||(falling&&!guarding());
        if(!event&&age<4*h)return;
        age=0;previous=point;priorMask=b.mask;priorHands=b.occupied;lastForce=force;
        priorGoal=a.posture.wanted;revision++;
        int best=-1;
        const bool emergency=falling||(guarding()&&!a.posture.busy&&
            (b.tilt>.31||b.air>.05||(!low&&a.q[1]<.68*L)));
        const double gap=point>=0?(target-sk.points[point].p).length()/L:0;
        const double risk=bounded(std::max(-b.margin/L,hazard*.45));
        auto offer=[&](Action kind,int reject,double balance,double effort,double error,
                       double danger,double space=0,double seconds=0,V aim={},int foot=-1){
            const double change=kind==action?0.:1.;
            const double cost=3*square(balance)+.42*square(effort)+.09*change+
                .8*square(error)+2*square(danger);
            options[kind]={reject,foot,aim,cost,space,seconds};
            if(!reject&&(best<0||cost<options[best].cost))best=kind;
        };
        // A pending pose change waits for a confirmed base. A second low
        // pose is reached via a loaded stand unless interrupted.
        const bool landed=emergency&&grounded>.07&&
            (stationary>.15||(action==Rest&&b.velocity.length()<.6));
        // A fall direction selects how to brace, never a low pose request.
        recovery=autoRise&&drive&&!a.posture.busy&&landed&&retry&&point<0&&stationary>.46&&cooldown<=0&&
            std::max(std::abs(a.q[4]),std::abs(a.q[5]))<2.28&&fall.direction!=FallRecovery::Unknown;
        const bool requested=a.posture.wanted!=a.posture.current;
        const int goal=recovery?0:a.posture.busy?a.posture.to:low?0:a.posture.wanted;
        const bool ready=low?(a.posture.current==1?((b.mask&64)&&a.load[6]>110):
            ((b.mask&12)&&a.load[2]+a.load[3]>110)):
            (b.mask&3)==3&&a.load[0]>45&&a.load[1]>45&&a.motion.swing<0&&b.tilt<.16;
        const bool transfer=drive&&(recovery||(!emergency&&(a.posture.busy||
            (requested&&ready&&stationary>.08&&cooldown<=0&&shock<.055))));
        const bool step=drive&&!emergency&&!low&&!transfer&&!a.posture.busy;
        const bool move=step&&(a.motion.swing>=0||b.margin<-.018||gap>.10);
        const int skip=!drive||transfer||emergency?OtherGoal:0;
        offer(Hold,skip,low?0:risk,0,gap,move?.7:0);
        for(int i:{0,1}){
            const int other=1-i;
            const V foot=ground(sk.pose[6+8*i]),support=ground(sk.pose[6+8*other]);
            const V lateral=spin(X,Y,a.q[3])*(i?-1.:1.);
            V goalPoint=b.capture+lateral*(.60*a.s.width)-spin(Z,Y,a.q[3])*.045;
            // Avoid crossing the planted ankle even when pulled diagonally.
            goalPoint=goalPoint+lateral*std::max(0.,.75*a.s.width-(goalPoint-support).dot(lateral));
            double length=(goalPoint-foot).length();
            double room=.82*L-length;
            double eta=(a.motion.swing==i?std::max(0.,1-a.motion.phase):1.)*
                std::max(.18,length/(3.2*L));
            int fail=!move?OtherGoal:0;
            if(!(b.mask&(1<<other)))fail|=NoContact;
            if(a.motion.swing>=0&&a.motion.swing!=i)fail|=Occupied;
            if(room<0)fail|=TooFar;
            if(eta>b.deadline)fail|=TooLate;
            if(b.reserve<-.08||b.slip>1.2)fail|=Exhausted;
            offer(i?StepR:StepL,fail,.25*risk,.3*length/L+.4*a.load[i]/std::max(1.,b.load),
                .4*gap,.25*risk,room,b.deadline-eta,goalPoint,i);
        }
        const int better=options[StepL].reject?StepR:options[StepR].reject?StepL:
            options[StepL].cost<options[StepR].cost?StepL:StepR;
        const auto lead=options[better];
        const double steer=std::abs(a.motion.turn);
        offer(Turn,lead.reject|(steer<.18?OtherGoal:0),.12*risk,.12,0,.10*risk,
            lead.space,lead.seconds,lead.point,lead.foot);
        const bool lower=step&&!following&&hazard>.68&&lead.reject&&b.load>80;
        offer(Lower,lower?0:OtherGoal,.12,.3,.3*gap,.15);
        for(auto kind:{Seat,Knees,Rise}){
            const int dest=kind==Seat?1:kind==Knees?2:0;
            int fail=!transfer||dest!=goal?OtherGoal:0;
            if(!ready&&!a.posture.busy&&!recovery)fail|=NoContact;
            offer(kind,fail,.12,.55,gap,.13);
        }
        // Reaching and bearing weight are distinct. The hand may be
        // moving toward the floor, but is never counted before impact.
        for(int i:{0,1}){
            const V shoulder=sk.points[sk.shoulders[i]].p;
            const V out=spin(X,Y,a.q[3])*(i?-1.:1.);
            const double arm=a.s.upper+a.s.lower;
            const V aim=ground(shoulder)+out*(.16*arm)+b.direction*(.38*arm/std::max(.12,b.direction.length()));
            const double downSpeed=std::max(0.,-sk.points[sk.shoulders[i]].velocity(a.v).y);
            const double until=(std::sqrt(downSpeed*downSpeed+2*g*std::max(0.,shoulder.y))-downSpeed)/g;
            // Aim relative to the dropping shoulder. A vertical approach
            // shortens the reach but does not add a supporting impulse.
            const double leadTime=std::min(.13,until);
            const V drop=Y*(downSpeed*leadTime+.5*g*leadTime*leadTime);
            const double room=arm-(aim+Y*a.s.handRadius-shoulder+drop).length();
            const double eta=(aim+Y*a.s.handRadius-sk.pose[10+i*8]+drop).length()/(5*arm);
            int fail=(!drive||!emergency||landed)?OtherGoal:0;
            if(b.occupied&(1<<i))fail|=Occupied;
            if(reachTime>0&&i!=reaching)fail|=OtherGoal;
            // After the torso bears weight, do not start another catch.
            if(grounded>.08&&helper()!=i)fail|=OtherGoal;
            if(room<0)fail|=TooFar;
            if(eta>until&&b.palm[i]<8)fail|=TooLate;
            if(b.reserve<-.1)fail|=Exhausted;
            offer(i?PalmR:PalmL,fail,.1,eta,.1*gap,.1,room,until-eta,aim);
        }
        offer(Guard,drive&&emergency&&!landed?0:OtherGoal,.48,.4,gap,.35);
        offer(Rest,drive&&landed&&!recovery?0:OtherGoal,.6,0,0,.2);
        offer(Passive,!drive?0:OtherGoal,0,0,0,0);
        // Free fall is always preferable to inventing a support.
        if(best<0){best=Guard;options[Guard].reject=0;}
        action=best;
        if(guarding())following=false;
        if(!guarding()||action==Rest){reaching=-1;reachTime=0;}
        else if(helper()>=0&&reaching!=helper()){
            reaching=helper();reachTime=.16;
        }
    }
};
}
