#pragma once
// Included inside active. Pose references share the existing joint impulse,
// slew, power, contact and envelope solve. Only full-body tracks have a
// separate, bounded external stage support at the floating pelvis.
struct MotionServo {
    Row angle{},speed{},weight{};
    double support=0,coordination=0;
    bool full=false;
    double glide[2]{},clearance[2]{};
    // Dissipate overspeed without adding a second drive. The passive
    // impulse always opposes the current velocity. At the authored speed
    // the damper is idle, and grabbed joints have zero tracking weight.
    void damp(const Row& v,Matrix& mass,Row& rhs)const{
        for(int j=6;j<N;j++){
            if(!weight[j])continue;
            const int i=joint(j);
            const double reference=speed[j]*weight[j];
            const double excess=v[j]-std::clamp(reference,std::min(0.,v[j]),std::max(0.,v[j]));
            if(std::abs(excess)<1e-5)continue;
            const double k=i<=4?1600:i<=6||i==10?145:i<=9?700:i==11?80:30;
            const double viscous=std::sqrt(k*mass[j][j])*weight[j]*
                (.6+1.35*std::clamp((std::abs(excess)-2)*.16,0.,1.));
            rhs[j]-=viscous*excess;
            mass[j][j]+=h*viscous;
        }
    }
    // A descending toe can reach the floor before the knee motor has
    // time to brake. Bound the requested approach speed in the vertical
    // foot Jacobian. No ground impulse is generated before contact.
    void landing(const Skeleton& sk,const Row& v,Row& target)const{
        if(!full)return;
        for(int i:{0,1}){
            const int first=6+7*i;
            if(!weight[first])continue;
            auto joints={first,first+1,first+2,first+3,first+4,swivel(i)};
            const Row* row=nullptr;
            double excess=0;
            for(int k=5;k<=8;k++){
                const auto& p=sk.points[sk.hips[i]+k];
                const double gap=p.p.y-p.radius;
                if(gap>.32)continue;
                const Row& y=p.J[1];
                const double current=dot(y,v);
                if(current>=-.22)continue;
                double request=current;
                for(int j:joints)request+=y[j]*(target[j]-v[j]);
                // While the authored ankle is still aloft, reserve part
                // of its clearance for braking. Contacts use the real gap.
                const double bound=.22+std::sqrt(32*std::max(0.,gap-.4*clearance[i]));
                const double correction=-bound-request+.45*std::max(0.,-bound-current);
                if(correction>excess){excess=correction;row=&y;}
            }
            if(!row)continue;
            double norm=.025;
            for(int j:joints)norm+=(*row)[j]*(*row)[j];
            const double gain=std::min(1.,weight[first]*1.35)*std::min(1.,excess/.65);
            for(int j:joints)target[j]+=gain*std::clamp(excess*(*row)[j]/norm,-6.,6.);
        }
    }
    // Change the stiffness of the existing motor. Do not add a second
    // position constraint after the collision solver.
    void tune(int j,double& kp,double& kd)const{
        const int i=joint(j);
        const double k=i<=4?2300:i==18?395:i==5||i==10?198:i==6?118:
            i<=9?930:i==11?78:i==12?18:i<=14?116:i==15?36:12;
        const double d=i<=4?145:i==18?31:i==5||i==10?24:i==6?11:
            i<=9?110:i==11?10:i==12?1.6:i<=14?10:i==15?2.4:1.1;
        kp+=weight[j]*(k-kp);kd+=weight[j]*(d-kd);
    }
    // Given a torque slew S, even an immediate request to stop leaves
    // a triangular residual impulse of tau*abs(tau)/(2*S). Anticipate it
    // in the velocity request, excluding the moment supporting gravity.
    void brake(int j,double& request,double tau,double inertia,double w)const{
        const int i=joint(j);
        if(i!=5&&i!=6&&i!=10)return;
        const double residual=tau*std::abs(tau)/(360*std::max(.025,inertia));
        request=std::clamp(request,speed[j]*w-8.,speed[j]*w+8.)-residual;
    }
    struct Stage {
        Row lambda{},target{},soft{},rate{},limit{};
        void prepare(const MotionServo& track,const Row& q,const Matrix& inv,double mass,double gravity){
            for(int j=0;j<6;j++){
                const double w=track.support;
                const double k=(j<3?mass*350:j==3?1400:3900)*w;
                const double d=(j<3?mass*46:j==3?164:485)*std::sqrt(w);
                const double bound=j<3?.26:.72;
                const double error=std::clamp(track.angle[j]-q[j],-bound,bound);
                const double lift=j==1?mass*gravity*w*.72:0.;
                target[j]=(k*error+d*track.speed[j]+lift)/(d+h*k);
                soft[j]=1/(h*(d+h*k));rate[j]=1/(inv[j][j]+soft[j]);
                limit[j]=h*w*(j<3?mass*(j==1?24:14):j==3?185:420);
            }
        }
        void solve(const Matrix& inv,Row& v){
            for(int j=0;j<6;j++){
                double x=lambda[j]+(target[j]-v[j]-soft[j]*lambda[j])*rate[j];
                x=std::clamp(x,-limit[j],limit[j]);
                add(v,inv[j],x-lambda[j]);lambda[j]=x;
            }
        }
    };
};
