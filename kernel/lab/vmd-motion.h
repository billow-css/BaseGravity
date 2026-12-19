#pragma once
#include "articulated.h"
namespace active {
// A sample contains bind-hip-relative marker positions, not simulation
// state. Invert the same rotation order as Skeleton::build. The previous
// solution selects branches at a straight elbow or raised shoulder.
struct VmdMotion : MotionServo {
    static constexpr double pi=3.141592653589793;
    bool started=false;
    double blend=0;
    std::array<double,8> amount{};
    V home{};
    Row previous{};
    double heading=0;
    struct ArmHint { V pole{},side{},sole{}; double roll=0; };
    ArmHint hints[2]{};
    double targetRoll[2]{};
    static double wrap(double a){return std::remainder(a,2*pi);}
    static double asinSafe(double x){return std::asin(std::clamp(x,-1.,1.));}
    static V normal(V v,V backup){
        double n=v.length();return n>1e-6?v*(1/n):backup;
    }
    static Axes basis(V right,V up){
        V y=normal(up,Y),z=normal(cross(right,y),Z);
        return {normal(cross(y,z),X),y,z};
    }
    static void tilt(Row& t,int j,Axes parent,Axes child){
        t[j]=std::atan2(child.y.dot(parent.z),child.y.dot(parent.y));
        t[j+1]=-asinSafe(child.y.dot(parent.x));
        Axes f=parent.turn(parent.x,t[j]);
        f=f.turn(f.z,t[j+1]);
        t[j+2]=std::atan2(child.z.dot(f.x),child.z.dot(f.z));
    }
    // The elbow bends toward +Z, the knee toward -Z. Resolve axial
    // rotation from the bending plane before decomposing the end joint.
    void arm(Row& t,int i,Axes chest,V center,const V* p,const Shape& s){
        int j=11+7*i,k=extra(i);
        const double side=i?-1.:1.;
        V collar=normal(p[0]-center,chest.x*side);
        t[k]=asinSafe(collar.dot(chest.y));
        t[k+1]=std::atan2(collar.dot(chest.z),side*collar.dot(chest.x));
        V upper=normal(p[1]-p[0],chest.y*(-1)),fore=normal(p[2]-p[1],upper);
        double spread=std::atan2(side*upper.dot(chest.x),-upper.dot(chest.y));
        double reach=asinSafe(upper.dot(chest.z));
        if(reach>0){
            // Two equivalent Euler branches. Favor the one in the
            // shoulder envelope and near the last valid configuration.
            double alternate=spread+(spread<0?pi:-pi);
            auto score=[&](double x,double y){
                double dx=x-std::clamp(x,lo[10],hi[10]),dy=y-std::clamp(y,lo[5],hi[5]);
                return 5*(dx*dx+dy*dy)+.09*(std::abs(x-previous[23+i])+std::abs(y-previous[j]));
            };
            if(score(alternate,pi-reach)<score(spread,reach)){
                spread=alternate;reach=pi-reach;
            }
        }
        t[23+i]=std::abs(std::cos(reach))<.035?previous[23+i]:spread;
        t[j]=reach;
        Axes f=chest.turn(chest.z*side,t[23+i]);
        f=f.turn(f.x*(-1),reach);
        t[j+1]=std::acos(std::clamp(upper.dot(fore),-1.,1.));
        double twist=std::atan2(fore.dot(f.x),fore.dot(f.z));
        double trust=std::clamp((t[j+1]-.03)*6.,0.,1.);
        // When straight the bend plane is unobservable. Use the actual
        // PMX upper twist frame rather than the last bent elbow forever.
        const auto& hint=hints[i];
        double pole=previous[k+2];
        if(hint.pole.length()>.5)
            pole=std::atan2(hint.pole.dot(f.x),hint.pole.dot(f.z));
        const double preferred=pole+trust*wrap(twist-pole);
        t[k+2]=wrap(preferred);
        f=f.turn(f.y,t[k+2]);f=f.turn(f.x*(-1),t[j+1]);
        // Transport the PMX wrist plane onto this elbow. A tracked
        // forearm twist is already present in that plane. Never add it
        // a second time. Use the key directly for a degenerate projection.
        const auto base=s.wristFrame(f,i,0);
        const V u=cross(f.y,base.x),v=cross(f.y,hint.side);
        double roll=hint.roll;
        if(u.length()>.2&&v.length()>.2)
            roll=std::atan2(-f.y.dot(cross(u,v)),u.dot(v));
        const double max=s.twistBone[i]?foreRollLimit:plainRollLimit;
        if(std::abs(roll)>pi-.14&&roll*s.roll[i]<0&&std::abs(s.roll[i])>1.)
            roll=std::copysign(std::abs(roll),s.roll[i]);
        targetRoll[i]=std::clamp(roll,-max,max);
        f=s.wristFrame(f,i,targetRoll[i]);
        V palm=normal(p[3]-p[2],fore);
        t[k+3]=std::atan2(palm.dot(f.z),-palm.dot(f.y));
        t[k+4]=asinSafe(side*palm.dot(f.x));
    }
    // The neck is relative to the chest. Estimate both in the same
    // moving frames before sharing any angular demand between them.
    struct Upper {
        V hip,waist,shoulders,chest,head;
        void fit(Row& t,const Shape& s)const{
            Axes body=basis(hip,waist),back=basis(shoulders,chest);
            tilt(t,20,body,back);
            neckGoal(t,back,head,s);
        }
    };
    static void neckGoal(Row& t,Axes chest,V delta,const Shape& s){
        const V neck=normal(delta,chest.y);
        t[25]=std::atan2(neck.dot(chest.z),neck.dot(chest.y))-
              std::atan2(s.headForward,s.head-s.neck);
        t[26]=-asinSafe(neck.dot(chest.x));
    }
    void coordinate(Row& t,const Dynamics& a,const Upper* hint,double w){
        // Same rotation, different head lever. Short rigs need very
        // little advance. Use the head point's transverse inertia in
        // kg m², independent of the current lean or camera scale.
        const double arm=a.s.head-a.s.neck;
        const double inertia=a.now.points[2].mass*(arm*arm+a.s.headForward*a.s.headForward);
        w*=std::clamp((inertia-.07)/.18,.15,1.);
        coordination=w;
        if(!(w>0))return;
        Row near{},far{};
        hint[0].fit(near,a.s);hint[1].fit(far,a.s);
        // While bent forward the head has little extension torque left
        // after gravity. Start unrolling before the chest brakes.
        const double lean=std::clamp((t[20]+t[25]-.35)*1.75,0.,1.);
        const double release=std::clamp(t[25]-far[25],0.,1.);
        near[25]-=.92*lean*release;
        // Transfer part of a sustained return to the waist. A moving
        // chest also changes the local neck rotation needed for the nod.
        const double rising=std::clamp(-2*near[25],0.,1.);
        near[20]+=.4*rising*std::clamp(far[20]-t[20],-.65,.65);
        const double lag=std::clamp(near[20]-a.q[20],-.5,.5);
        near[25]+=.55*lag;
        near[20]+=.25*lag;
        for(int j:{20,21,25,26})t[j]+=w*(near[j]-t[j]);
    }
    struct Swing {
        double weight=0;
        V right{},up{},thigh{},shin{},upper{},lower{};
    };
    static void hipGoal(Row& t,int i,Axes body,V thigh,V shin){
        const int j=6+7*i;
        V axis=cross(thigh,shin);
        double twist=std::atan2(-axis.dot(body.z),axis.dot(body.x));
        if(std::abs(twist)>pi/2)twist+=twist>0?-pi:pi;
        const double trust=std::clamp(axis.length()*6.,0.,1.);
        t[swivel(i)]=std::clamp(twist,lo[18],hi[18])*trust;
        Axes f=body.turn(body.y,t[swivel(i)]);
        t[j+1]=std::atan2(thigh.dot(f.z),std::hypot(thigh.dot(f.x),thigh.dot(f.y)));
        t[j]=std::atan2(thigh.dot(f.x),-thigh.dot(f.y));
        if(std::abs(t[j])>pi/2){
            t[j]+=t[j]>0?-pi:pi;t[j+1]=pi-t[j+1];
        }
    }
    void leg(Row& t,int i,Axes body,const V* p,const Shape& s,const Swing& lead)const{
        const int j=6+7*i;
        V thigh=normal(p[1]-p[0],body.y*(-1)),shin=normal(p[2]-p[1],thigh);
        hipGoal(t,i,body,thigh,shin);
        t[j+2]=std::acos(std::clamp(thigh.dot(shin),-1.,1.));
        if(lead.weight>0){
            Row goal{};
            hipGoal(goal,i,basis(lead.right,lead.up),normal(lead.thigh,thigh),normal(lead.shin,shin));
            const V u=normal(lead.upper,thigh),v=normal(lead.lower,shin);
            goal[j+2]=std::acos(std::clamp(u.dot(v),-1.,1.));
            for(int k:{j,j+1,j+2,swivel(i)})t[k]+=lead.weight*(goal[k]-t[k]);
        }
        // Compensate at the ankle for the advanced hip and knee, keeping
        // the authored sole orientation and contact target on this tick.
        Axes f=body.turn(body.y,t[swivel(i)]);
        f=f.turn(f.z,t[j]);f=f.turn(f.x,t[j+2]-t[j+1]);
        // Toe yaw is not ankle inversion. Use the sole normal when FK
        // supplies it, and the marker-only fallback for older packets.
        const V sole=hints[i].sole;
        if(sole.length()>.5){
            t[j+3]=std::atan2(sole.dot(f.z),sole.dot(f.y));
            t[j+4]=-asinSafe(sole.dot(f.x));
            return;
        }
        const V toe=normal(p[3]-p[2],f.z);
        t[j+3]=wrap(std::atan2(-toe.dot(f.y),toe.dot(f.z))-std::atan2(s.ankle-.034,s.toe));
        t[j+4]=asinSafe(toe.dot(f.x));
    }
    template<class Input>void read(Input& rd,Dynamics& a,int id,int steps,double drive,int frozen=0){
        int mask;double power,yaw;
        std::array<V,20> p;
        rd>>mask>>power>>yaw;
        if(mask<0||mask>8191||power<0||power>1||steps<1||steps>24)invalidState("VMD controls");
        for(V& x:p){rd>>x;if(x.length()>1000)invalidState("VMD position");}
        for(auto& hint:hints){
            hint={};
            if(mask&512){
                rd>>hint.pole>>hint.side>>hint.roll>>hint.sole;
                if(hint.pole.length()>1.001||hint.side.length()>1.001||hint.sole.length()>1.001||std::abs(hint.roll)>pi+.001)
                    invalidState("VMD twist frame");
            }
        }
        Swing swing[2]{};
        for(int i:{0,1})if(mask&(1024<<i)){
            auto& l=swing[i];
            rd>>l.weight>>l.right>>l.up>>l.thigh>>l.shin>>l.upper>>l.lower;
            if(!(mask&64)||!(mask&(2<<(2*i)))||l.weight<0||l.weight>1)
                invalidState("VMD swing weight");
            for(V v:{l.right,l.up,l.thigh,l.shin,l.upper,l.lower})
                if(v.length()>1000)invalidState("VMD swing frame");
        }
        Upper upper[2]{};
        double preview=0;
        if(mask&4096){
            rd>>preview;
            if((mask&112)!=112||preview<0||preview>1)invalidState("VMD torso weight");
            for(auto& frame:upper){
                for(V* v:{&frame.hip,&frame.waist,&frame.shoulders,&frame.chest,&frame.head}){
                    rd>>*v;
                    if(v->length()>1000||v->length()<1e-6)invalidState("VMD torso frame");
                }
            }
        }
        const double dt=steps*h;
        const bool discontinuity=mask&128;
        if(!started||(mask&256)){
            previous=angle=a.q;speed={};blend=0;amount.fill(1);
            heading=a.q[3];home={a.q[0],a.s.ankle+a.s.leg()*std::cos(.11),a.q[2]};
        }
        full=mask&64;
        // Keep supporting the body's weight when a timeline is scrubbed.
        // Only the reference velocity is discontinuous across a seek.
        blend=std::min(power,blend+dt*3.4);
        // L/R arm, L/R leg, torso and neck are independent masks.
        // A grip releases just its chain. Re-engage on the current beat.
        int held=id<0||id>14?-1:id<2?1:id==2?0:2+3*((id-3)/6)+((id-3)%6>=3?2:0);
        const int bits[]={32,16,1,1,2,4,4,8};
        for(int i=0;i<8;i++){
            bool busy=(frozen&(1<<i))||i==held||((i==3||i==6)&&held==i-1);
            amount[i]=busy?0:std::min(1.,amount[i]+dt*2.8);
        }
        Axes body=basis(p[8]-p[16],p[1]-p[0]);
        Axes chest=basis(p[4]-p[12],p[2]-p[1]);
        Row t{};
        V offset=spin(p[0],Y,heading);
        if(frozen||(id>=0&&id<15)){
            // Let dragging move the stage horizontally. There is no
            // accumulated rubber band back to a distant world anchor.
            V gap=a.now.pose[0]-home-offset;gap.y=0;
            home=home+gap*std::clamp(1-.20/std::max(gap.length(),1e-6),0.,1.);
        }
        V root=home+offset;
        t[0]=root.x;t[1]=root.y;t[2]=root.z;
        double azimuth=heading+std::atan2(-body.x.z,body.x.x);
        t[3]=angle[3]+wrap(azimuth-angle[3]);
        t[4]=asinSafe(body.x.y);
        Axes hips=Axes{}.turn(Y,azimuth-heading);
        hips=hips.turn(hips.z,t[4]);
        t[5]=std::atan2(body.y.dot(hips.z),body.y.dot(hips.y));
        tilt(t,20,body,chest);
        neckGoal(t,chest,p[3]-p[2],a.s);
        t[27]=yaw;
        coordinate(t,a,upper,preview*amount[0]*amount[1]*std::min(1.,blend/.8));
        const V center=p[1]+chest.y*(a.s.back-a.s.waistHeight);
        for(int i:{0,1}){
            arm(t,i,chest,center,p.data()+4+8*i,a.s);
            const int region=3+3*i;
            const double gain=(mask&bits[region])?blend*amount[region]:0;
            const double limit=(a.s.twistBone[i]?foreRollLimit:plainRollLimit)*a.envelope.bands[region].cap;
            double& roll=a.s.roll[i];
            const double target=std::clamp(targetRoll[i],-limit,limit)*gain;
            roll+=std::clamp((target-roll)*(-std::expm1(-dt*26)),-dt*8,dt*8);
            leg(t,i,body,p.data()+8+8*i,a.s,swing[i]);
            // A late knee points the toe down even if the target sole
            // is level. Cancel part of that pitch error before projection.
            // Never press a raised toe down to chase the reference.
            const int j=6+7*i;
            const double lag=t[j+2]-t[j+1]-a.q[j+2]+a.q[j+1];
            t[j+3]+=.75*swing[i].weight*std::clamp(lag,-1.,0.);
            const double lift=p[10+8*i].y+.94*a.s.leg();
            clearance[i]=swing[i].weight*std::clamp(lift,0.,.40);
            // A foot already well off its authored contact cannot stay
            // welded to the old footprint while the hips turn above it.
            const V gap=home+spin(p[10+8*i],Y,heading)-a.now.pose[6+8*i];
            const double error=std::hypot(gap.x,gap.z)/a.s.leg();
            const double slip=std::clamp((error-.06)*6.,0.,.87)*amount[4+i*3];
            glide[i]+=(slip-glide[i])*(-std::expm1(-dt/.045));
        }
        if(a.observer)a.observer->requested=t;
        a.envelope.projectGoal(t);
        for(int j=0;j<N;j++){
            const int type=j<6?-1:joint(j);
            if(j>=6){
                const int region=JointEnvelope::region(j);
                weight[j]=(mask&bits[region])?blend*amount[region]:0;
            }
            // Critically damped reference, integrated analytically. Limit
            // both the position increment and its feed-forward speed.
            // A large seek never enters the solver as instantaneous motion.
            const bool arm=type==5||type==6||type==10;
            const double omega=j<6?57:arm?41:47;
            const double limit=j<3?2.8:j<6?4.8:arm?8.:9.;
            const double e=angle[j]-t[j],decay=std::exp(-omega*dt);
            const double v=discontinuity?0:speed[j];
            const double step=(e+(v+omega*e)*dt)*decay-e;
            if(a.observer&&j>=6&&weight[j]){
                a.observer->clipped[j]=t[j]-a.observer->requested[j];
                a.observer->slowed[j]=std::clamp(step,-dt*limit,dt*limit)-step;
            }
            angle[j]+=std::clamp(step,-dt*limit,dt*limit);
            speed[j]=std::clamp((v-(v+omega*e)*omega*dt)*decay,-limit,limit);
        }
        previous=t;started=true;
        support=full?blend*std::clamp(drive,0.,1.)*(held==1||(frozen&2)?.26:1.):0;
    }
};

// A stopped full-body clip may leave crossed legs, an unloaded foot or
// angular momentum outside the support polygon. Transfer from the measured
// pose, preserving velocity, contacts and the same motor history.
struct VmdExit : MotionServo {
    bool active=false;
    double time=0,stable=0,fade=0,duration=0;
    Row start{},end{};
    static double ease(double x){
        x=std::clamp(x,0.,1.);
        return x*x*(3-2*x);
    }
    template<class Body>void begin(const Body& a){
        full=active=true;time=stable=fade=0;
        start=angle=a.q;end=a.base;speed={};
        for(int j:{0,2,3})end[j]=start[j]+std::clamp(.095*a.v[j],-.14,.14);
        end[1]=a.s.ankle+a.s.leg()*std::cos(.11);
        end[5]=.03;end[20]=.065;
        for(int i:{0,1}){
            end[23+i]=.19;end[11+7*i]=-.08;
            end[12+7*i]=.32;
        }
        duration=std::clamp(.44+std::abs(start[1]-end[1])*.74,.46,.87);
    }
    template<class Body>bool update(const Body& a,double dt,double drive){
        time+=dt;
        const double u=std::min(1.,time/duration);
        const bool planted=a.load[0]>40&&a.load[1]>40;
        const bool balanced=planted&&std::hypot(a.q[4],a.q[5]-.03)<.10&&
            std::hypot(a.v[0],a.v[2])<.15&&std::abs(a.v[1])<.12&&
            std::hypot(a.v[4],a.v[5])<.47;
        stable=balanced?stable+dt:0;
        if(fade>0||(u>=1&&stable>.06)||time>duration+.85)fade+=dt/.30;
        if(fade>=1){active=false;return false;}
        const double gain=1-ease(fade);
        support=gain*std::min(1.,drive);
        for(int j=0;j<N;j++){
            angle[j]=start[j]+(end[j]-start[j])*ease(u);
            speed[j]=std::clamp((end[j]-start[j])*6*u*(1-u)/duration,-4.,4.);
            if(j>=6)weight[j]=.94*gain;
        }
        for(int i:{0,1}){
            const V foot=a.now.pose[6+8*i];
            const V gap=foot-a.now.pose[4+8*i];
            const double error=std::hypot(gap.x,gap.z)/a.s.leg();
            glide[i]=gain*std::clamp((error-.035)*8.,0.,.90);
        }
        return true;
    }
};
}
