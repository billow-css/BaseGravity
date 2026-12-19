#pragma once
#include "support-sense.h"
namespace active {
struct Balance {
    double sprint=0,pace=0,rest=0,axis=0;
    bool shuffle=false,armLead=false;
    V brake{};
    double landing=0;
    V disturbance{};
    V begin{},position{};
    static constexpr double minSwing=.225;
    double bend=0,bearing=0,urgency=0;
    bool oriented=false,guided=false;
    bool engaged=false,recovery=false,stepping=false;
    // d is relative to the midpoint of the two sole centres. Both axes
    // must admit the same point on the ankle segment, even in a split stance.
    static bool insideSupport(V d,V span,double toe){
        // Segment joining both ankles, swept by a sole rectangle.
        double lo=-.5,hi=.5;
        auto clip=[&](double t,double u,double pad){
            if(u<0){t=-t;u=-u;}
            if(u<1e-7){if(std::abs(t)>pad)lo=1;return;}
            lo=std::max(lo,(t-pad)/u);
            hi=std::min(hi,(t+pad)/u);
        };
        clip(d.x,span.x,.049);
        clip(d.z,span.z,std::max(0.,toe-.045));
        return lo<=hi;
    }
    template<class Gait>
    void update(Dynamics& a,Row& q,Gait& m,bool stable,SupportSense::Lead lead,V diff,V force,int point,bool brace,V target,V want,V speed,bool walk){
        const bool leading=lead!=SupportSense::Lead::None;
        auto& sk=a.now;const auto& s=a.s;
        const double L=s.leg(),w=s.width;
        a.sprint=a.carry=0;
        V forward=spin(Z,Y,a.q[3]),right=spin(X,Y,a.q[3]);
        auto local=[&](V p){return V{p.dot(right),0,p.dot(forward)};};
        V p[2]={sk.pose[6],sk.pose[14]};
        V midpoint=(p[0]+p[1])*.5,momentum{};
        for(auto& b:sk.points)momentum=momentum+b.velocity(a.v)*b.mass;
        V v=momentum*(1/sk.mass);
        const double tau=std::sqrt(std::max(sk.center.y,.05)/g);
        // On release, include the point masses' angular momentum about
        // the COM in the horizontal velocity equivalent at the ground.
        V angularMomentum{};
        if(!leading){
            for(auto& b:sk.points)angularMomentum=angularMomentum+cross(b.p-sk.center,b.velocity(a.v)-v)*b.mass;
        }
        V travel=v+cross(angularMomentum,Y)*(1./(sk.mass*std::max(.05,sk.center.y)));
        V d=local(sk.center-midpoint+travel*tau);
        d.z-=.045;
        // Pressure-centre offset in metres from the actual grip moment.
        const V lever=point>=0?sk.points[point].p:V{};
        const V pressure=(force*lever.y-(lever-sk.center)*force.y)*(1/std::max(.5*sk.mass*g,sk.mass*g-force.y));
        // Forget the removed load and commanded speed, never body momentum.
        if(!leading&&force.dot(force)==0)disturbance={};
        disturbance=disturbance+(pressure-disturbance)*(-std::expm1(-h/.14));
        d=d+local(disturbance)*.80;
        const double load=a.load[0]+a.load[1];
        if(!stable){*this={};m.gear=0;a.stance=0;return;}
        if(leading||m.recoveryFoot>=0)engaged=true;
        if(!engaged)return;
        if(leading)guided=true;
        if(!leading&&armLead&&brace){
            // A short-lever pull can leave forward momentum even
            // below the commanded sprint speed. Seed the existing brake once.
            sprint=std::max(sprint,Gait::ease((local(v).z-.48)/.76));
        }
        armLead=lead==SupportSense::Lead::UpperArm;
        brace=brace&&guided;
        const double risk=std::max(std::abs(d.x)/(w+.049),std::abs(d.z)/(.128*L));
        // Retain fast gait through a loaded deceleration. Once released
        // only measured momentum can ask for another catch step.
        const double intentSpeed=local(m.velocity).z;
        const double reverse=armLead&&brace?Gait::ease((-intentSpeed-.85)/.75):0.;
        const double catchUp=Gait::ease((local(diff).z-.74*L)/(.68*L));
        // A shoulder or elbow grip has little free reach. Anticipate the
        // extra support demand from forward and lateral travel.
        const double demandSpeed=armLead?Gait::ease((std::hypot(local(m.velocity).x,std::max(0.,intentSpeed))-.85)/.75):0.;
        const double requested=brace&&leading?std::max({Gait::ease((intentSpeed-1.35)/.44),
            demandSpeed,sprint*catchUp}):0;
        sprint+=(requested-sprint)*(-std::expm1(-h/(requested>sprint?.08:leading?.79:.58)));
        const double run=a.sprint=brace?sprint:0;
        a.carry=.05;
        // If the pointer has slowed within reach, the arm can absorb the
        // remaining extension. Do not walk the pelvis all the way to the wrist.
        const bool hand=lead==SupportSense::Lead::Hand;
        const V gap=local(target-lever);
        const double stop=leading&&hand&&brace?Gait::ease((.55-local(m.velocity).length())/.40)*
            Gait::ease((.48*L-gap.length())/(.38*L))*Gait::ease(run/.06)*.60:0;
        const V reachOffset=local(diff)*(1.-stop)+gap*stop;
        const double speedGoal=std::clamp(1.4*reachOffset.z+.55*local(m.velocity).z,-L,L);
        if(!leading){pace=0;stepping=false;}
        else pace+=(speedGoal-pace)*(-std::expm1(-h/.18));
        V span=local(p[0]-p[1]);
        // A lateral reach inside the arm span can be handled in place.
        // Include the estimated lateral travel through a reversal. A loss
        // of support may still request an independent recovery step.
        const V path=m.cursor-m.grip;
        const V offset=local(path),intent=local(m.velocity);
        // Once the grip has a clear direction, classify against the starting
        // heading. A one-sided load can yaw the pelvis even on a straight path.
        const double distance=std::hypot(path.x,path.z);
        if(!shuffle&&distance<.1*L)axis=a.q[3];
        const bool reachOnly=lead!=SupportSense::Lead::UpperArm&&m.quickReach&&distance<=s.upper+s.lower;
        const double sideways=path.dot(spin(X,Y,axis)),depth=path.dot(spin(Z,Y,axis));
        // A lateral upper-arm pull needs the same lead/trailing foot order
        // as a hand pull, without the hand's free reaching distance.
        const bool across=(lead==SupportSense::Lead::UpperArm||(hand&&!reachOnly))&&
            std::abs(sideways)>std::abs(depth);
        const double armLength=s.upper+s.lower;
        const double track=hand&&!across?Gait::ease((std::abs(depth)-s.upper-s.lower)/L):0;
        const bool sidestep=across&&std::abs(offset.x)>.22*L;
        if(!oriented){bearing=a.q[3];oriented=true;}
        // Rotate the reference gradually. Filter the direction of travel,
        // not the angle relative to a pelvis oscillating under a one-arm pull.
        auto wrap=[](double a){return std::remainder(a,6.283185307179586);};
        const V course=path*.10+diff*.29+m.velocity*.50;
        if(leading&&!reachOnly&&distance>.22*L&&std::hypot(course.x,course.z)>.06){
            double angle=std::atan2(course.x,course.z);
            if(std::abs(wrap(angle-axis))>2.55)angle=wrap(angle+3.14159265359);
            bearing+=std::clamp(wrap(angle-bearing),-1.35*h,1.35*h);
        }
        const double steer=std::clamp(wrap(bearing-a.q[3]),-.58,.58);
        const double demand=Gait::ease((std::max(intent.length(),local(v).length())-.34*L)/(.82*L));
        urgency+=((leading?demand:0)-urgency)*(-std::expm1(-h/.12));
        shuffle=across;
        const bool reaching=!sidestep&&hand&&std::abs(offset.x)<=s.upper+s.lower&&
            std::abs(offset.z)<.26*L&&std::abs(offset.x)+tau*std::abs(intent.x)>.25*std::abs(offset.z);
        const bool following=leading&&!reaching;
        const bool advance=walk&&(sidestep||!hand||(!reaching&&std::abs(reachOffset.z+.18*intent.z)>.26*L)||
            std::abs(reachOffset.x)>s.upper+s.lower);
        // Shorten the next reach on a compressed landing with growing
        // forward pitch. A long swing here can jam both loaded knees.
        const double compression=Gait::ease((s.ankle+.895*L-a.q[1])/(.14*L));
        const double buckle=run*compression*Gait::ease((a.q[5]+.055*a.v[5]-.045)/.18);
        const double coast=leading?0.:run*Gait::ease((local(v).z-.14)/.58);
        const bool need=coast>.13||m.recoveryFoot>=0||(leading?(risk>1||advance):!insideSupport(d,span,s.toe));
        if(a.load[0]>45&&a.load[1]>45)recovery=false;
        if(!recovery&&m.swing<0&&need&&load>220){
            stepping=following;
            if(stepping){
                if(brace){
                    m.swing=m.last<0?(want.dot(right)>0?0:1):1-m.last;
                    m.turn=std::clamp(steer,-.46,.46);
                    m.gear=urgency>.80?3:urgency>.24?2:1;
                    m.duration=.36-.13*urgency;
                }else{
                    m.plan(a,target,diff,want,speed,true,true);
                    if(across){m.turn=0;m.end.z=0;}
                    m.duration=std::max(minSwing,m.duration*.72);
                }
                // In side steps keep the lead / trailing sequence. Selecting by load
                // alone can repeatedly lift the trailing foot as the COM moves out.
                if(!across&&a.load[m.swing]>load*.8){
                    m.swing=1-m.swing;
                    m.end=m.end*(-1);
                }
            }else{
                // Prefer alternating steps unless the chosen foot is supporting most of the load.
                int foot=d.x>=0?0:1;
                if(std::abs(d.x)<.5*w)foot=(d.z*local(p[0]-p[1]).z>0)?1:0;
                if(m.last>=0)foot=1-m.last;
                if(a.load[foot]>load*.80)foot=1-foot;
                m.swing=foot;
                m.duration=minSwing;
            }
            if(m.recoveryFoot>=0){
                if(m.swing!=m.recoveryFoot)m.end=m.end*(-1);
                m.swing=m.recoveryFoot;
                m.duration=minSwing;
            }
            m.phase=m.wait=0;m.airborne=false;
            begin=position;
        }
        double lift=0;
        if(m.swing>=0){
            int i=m.swing;
            double side=i?-1:1;
            m.phase=std::min(1.,m.phase+h/m.duration);
            V dist=local(sk.center-p[1-i]+travel*tau+disturbance*.7);
            dist.z-=.045+.40*tau*pace;
            const double stride=dist.z*.55+std::clamp(local(diff).z*.21,-.095,.095);
            V goal={std::clamp(side*dist.x*.36-w*.50,-.6*w,.10*L),0,
                std::clamp(side*stride,-.215*L,.215*L)};
            double u=Gait::ease(m.phase/(brace?.80:.83));
            // A full stride advances both sides. Plan half of the inter-foot
            // separation, then compensate for pelvis tilt and the yaw offset.
            if(leading&&stepping&&brace){
                const V comSpeed=local(v);
                // For a fast rear pull, leave room for a catch step behind
                // the hips instead of saturating at the walking stride.
                const double command=std::clamp(intent.z+.48*reachOffset.z,
                    -(1.4+reverse)*L,(1.4+1.42*run)*L);
                const double stride=(.5+.02*run)*m.duration*command+
                    .21*tau*(comSpeed.z-command)+.20*local(disturbance).z+
                    L*(.58*(a.q[5]-.03)+.070*a.v[5]);
                goal.z=side*std::clamp(stride,-(.265+.08*reverse)*L,(.30+.045*run)*L)+
                    w*std::clamp(.68*steer-.14*a.v[3],-.33,.33);
                const double lateral=(.48*m.duration*intent.x+.1*reachOffset.x)*(1.-.47*run);
                goal.x=side*std::clamp(lateral+.25*tau*(comSpeed.x-intent.x)-
                    L*(.34*a.q[4]+.04*a.v[4]),-.70*w,.70*w);
                m.steer=m.turn*u;
                const double twist=std::clamp(steer-.18*a.v[3],-.40,.40);
                q[swivel(i)]=twist*(1.-u)*(1.-.42*run);
                q[swivel(1-i)]=-twist*u*(1.-.42*run);
                q[22]+=.43*steer;
                q[27]+=.29*steer;
            }else if(leading&&stepping){
                // Reserve part of the stride for correcting velocity
                // and tilt errors. Both terms are lengths in the yaw frame.
                const V error=local(v-m.velocity);
                goal=m.end*.43+goal*.34;
                goal.z+=side*std::clamp(error.z*tau*.42+L*(.38*(a.q[5]-.03)+.045*a.v[5]),-.13,.13);
                m.steer=m.turn*u;
                if(across){
                    // Half-stride about the stance centre. Limit closure by hip width.
                    const double lateral=intent.x+1.8*local(m.cursor-lever).x;
                    goal.x=side*std::clamp(lateral*m.duration*.45,-.54*w,.54*w);
                    const double overrun=std::max(0.,-side*dist.x-w*.5);
                    goal.x-=std::min(.32*w,.42*overrun);
                    goal.z*=.67;
                    // Align to diagonal travel, with the same yaw dead zone and
                    // turn limit as the straight walking proposal.
                    const double slant=std::atan(depth/sideways);
                    const double heading=axis-(std::abs(slant)<.045?0.:std::clamp(slant,-.28,.28));
                    const double twist=std::clamp(1.2*(a.q[3]-heading)+.26*a.v[3],-.4,.4);
                    q[swivel(i)]=-twist;
                    q[swivel(1-i)]=twist;
                }else{
                    goal.x+=side*std::clamp(error.x*tau*.35-L*(.26*a.q[4]+.03*a.v[4]),-.085,.085);
                    const double damping=std::clamp(.17*s.back/L,.10,.14);
                    for(int k:{0,1})q[swivel(k)]=(k==i?m.turn:0)-m.steer+
                        std::clamp(.48*(a.q[3]-m.heading-m.steer)+damping*a.v[3],-.18,.18);
                }
            }
            if(buckle>0){
                goal.z*=1.-.55*buckle;
            }
            if(coast>0){
                const double catchStep=std::clamp(.60*m.duration*local(v).z+.06+L*(.42*(a.q[5]-.03)+.062*a.v[5]),0.,.34*L);
                goal.z+=(side*catchStep-goal.z)*coast;
                goal.x*=1.-coast*.75;
            }
            if(m.recoveryFoot==i&&m.phase<.8){
                V offset=local(m.recoveryPoint-p[1-i])*(side*.5);
                offset.x=std::clamp(offset.x-w*.5,-.6*w,.10*L);
                offset.z=std::clamp(offset.z,-.215*L,.215*L);
                goal=goal*.76+offset*.24;
            }
            // Commit the landing once the swing finishes. Re-aiming the
            // airborne foot indefinitely can prevent it from taking load.
            if(m.wait==0)position=begin+(goal-begin)*u;
            lift=std::sin(3.14159265*m.phase);
            if(a.load[i]<15&&a.load[1-i]>160&&p[i].y>p[1-i].y+.005)m.airborne=true;
            if(m.phase==1||(m.airborne&&m.phase>(leading&&stepping?.82:.6)&&a.load[i]>105)){
                m.wait+=h;
                if(a.load[i]>105){
                    if(m.airborne)m.steps++;
                    m.last=i;m.swing=-1;
                }else if(m.wait>3*tau){
                    // Missed landing. Withdraw the plan without counting a
                    // step. Require double support before another attempt.
                    m.last=m.swing=-1;
                    recovery=true;
                }
            }
        }else if(leading){
            position=position*std::exp(-h/.28);
        }else{
            // Keep the landed stride while the ankles absorb momentum.
            const V restTarget=V{span.x*.5-w,0,span.z*.5}*m.blend;
            position=position+(restTarget-position)*(-std::expm1(-h/.28));
        }
        if(m.swing<0)m.gear=0;
        else if(!stepping)m.gear=1;
        // Release stance only after support and velocity agree.
        const bool quiet=!leading&&m.swing<0&&load>220&&!need&&
            std::abs(a.q[5]-.03)<.12&&std::abs(a.q[4])<.12&&std::hypot(v.x,v.z)<.3;
        rest=quiet?rest+h:0;
        const bool settling=rest>=.09;
        m.blend+=((settling?0.:1.)-m.blend)*(-std::expm1(-h/(settling?.05:.09)));
        if(m.blend<.001&&settling){*this={};m.blend=a.stance=0;m.last=-1;return;}
        a.stance=m.blend;
        const V cv=local(v);
        const double tilt=std::hypot(a.q[4]+.12*a.v[4],a.q[5]-.03+.12*a.v[5]);
        const double rescue=Gait::ease((tilt-.045)/.23);
        // Optional pelvis couple, never a force on the grip. Drop it as
        // the stance settles and let reach-only gestures stay compliant.
        const double gain=std::min(1.,.09+.15*urgency+.24*rescue+.39*std::max(run,reverse)+.15*coast+.3*buckle);
        const double pitchGoal=.03+std::clamp(.04*cv.z,-.045,.045)-.052*(run-reverse)-.025*coast-.105*buckle;
        a.assist={brace?m.blend*gain:0,std::clamp(-.045*cv.x,-.04,.04),pitchGoal};
        V lean=local(disturbance);
        // Project the target onto the arm sphere. Yield at the knees for vertical shortfall.
        double reach=0;
        for(int i:{0,1})if(point==sk.wrists[i]+1){
            V arm=m.cursor-sk.points[sk.shoulders[i]].p;
            const double length=s.upper+s.lower;
            const double height=-arm.y*length/std::max(length,arm.length());
            double drop=std::clamp(-arm.y-height,0.,.18);
            reach=std::clamp(2*std::acos(std::clamp((a.q[1]-s.ankle-drop)/L,.8,1.))-.22,0.,.74);
        }
        bend+=(reach-bend)*(-std::expm1(-h/(reach>bend?.24:.95)));
        const double flexion=reaching?bend:std::min(bend,.36);
        q[21]-=across?std::clamp(-2.*lean.x,-.18,.18):std::clamp(lean.x*.95,-.14,.14);
        q[20]+=std::clamp(lean.z*.8,-.12,.12);
        // The external roll/pitch couple already holds the pelvis level.
        // Only use differential leg length and extra hip feedback
        // when the body must arrest its own rotation.
        const bool freeBrake=!leading&&!brace;
        // Fade trunk braking in as the moving hand comes within reach.
        const double braking=Gait::ease((.85*L-intent.length())/(.7*L))*
            Gait::ease((.88*L-reachOffset.length())/(.45*L));
        const V aim=leading?(intent-cv)*(.72*braking*run):cv*(-1.3+1.12*run);
        brake=brake+(aim-brake)*(-std::expm1(-h/.09));
        q[20]+=std::clamp(brake.z,-.32,.45);
        q[21]-=std::clamp(brake.x,-.32,.32);
        // Bend the supporting knee to bring the other foot down. Once
        // settled, use the ankle height difference to unload the bias.
        double supportBias=0;
        if(!brace&&!reaching&&m.swing>=0&&m.phase>.7){
            const int foot=m.swing;
            const double height=std::max(0.,p[foot].y-s.ankle);
            supportBias=(foot?-1:1)*std::clamp(4*height/L,0.,.18);
        }
        if(freeBrake&&rest>.045){
            supportBias=std::clamp((p[0].y-p[1].y)*4/L,-.14,.14);
        }
        landing+=(supportBias-landing)*(-std::expm1(-h/.055));
        for(int i:{0,1}){
            int j=6+i*7;
            double side=i?-1:1;
            double roll=std::atan2(side*position.x,L);
            double pitch=std::atan2(side*position.z,L);
            double flex=(i==m.swing?.4:0)*lift+flexion-side*landing;
            if(track>0||coast>0){
                // Absorb rebound at load transfer before both soles lose contact.
                const double height=a.q[1]-s.ankle-L*std::cos(.11+.5*flexion);
                const double rate=std::clamp(3*height/L+.25*a.v[1],-.16,.20);
                flex+=std::max(track,coast)*rate;
            }
            // During a backward shoulder or elbow pull the off-centre
            // load can turn the body sideways before the next foot lands.
            if(across||(armLead&&depth<0)){
                // Aim ahead of lateral momentum and compensate for unequal hip heights.
                if(following)roll+=std::clamp(local(v).x*tau*.24/L-.25*a.q[4],-.14,.14);
                if(i==m.swing){
                    roll-=std::clamp(a.q[4]*.8,-.20,.20)*lift;
                    flex+=std::clamp(-3*side*a.q[4],-.22,.38)*lift;
                }
            }
            const double weight=std::clamp(a.load[i]/300.,0.,1.)*m.blend;
            const double error=std::clamp(1.2*(a.q[5]-.03)+.18*a.v[5],-.20,.20);
            const double bank=std::clamp(1.2*a.q[4]+.18*a.v[4],-.20,.20);
            const double align=brace||reaching?.15:leading?.90:.15+.5*m.blend;
            q[j+1]-=align*weight*error;
            q[j]+=align*weight*bank;
            q[j]+=roll;q[j+4]-=roll;
            // Convert the load moment into an ankle motor target using joint stiffness.
            const V cop=local(sk.center-p[i]+(v-forward*pace)*(tau*1.55)+disturbance);
            const double support=std::clamp(a.load[i]/250.,0.,1.)*m.blend;
            const double k=std::clamp(a.load[i],0.,520.)/2700.;
            q[j+4]+=support*(a.q[j+4]-q[j+4]-k*std::clamp(cop.x,-.044,.044));
            q[j+3]+=support*(a.q[j+3]-q[j+3]+k*std::clamp(cop.z,-.07,.14)-pitch+.5*flex);
            if(following){
                // Counter the loaded sole's pitch and roll at the ankle.
                q[j+3]+=weight*std::clamp(a.q[j+1]-a.q[j+2]-a.q[5]-a.q[j+3]+.25*error,-.1,.1);
                q[j+4]+=weight*std::clamp(-a.q[4]-a.q[j]-a.q[j+4]+.25*bank,-.1,.1);
            }
            if(hand&&!across&&!reaching){
                // Move pressure toward the heel for forward acceleration and
                // the forefoot for reverse. Only the loaded ankle can push.
                const double push=Gait::ease(std::abs(reachOffset.z)/armLength);
                q[j+3]-=std::copysign(push*weight*.04,reachOffset.z);
            }
            q[j+1]-=buckle*weight*.17;
            q[j+1]+=pitch+.5*flex;q[j+2]+=flex;q[j+3]+=pitch-.5*flex;
        }
    }
};
}
