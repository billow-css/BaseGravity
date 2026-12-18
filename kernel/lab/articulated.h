#pragma once
#include "vector3.h"
#include <array>
#include <algorithm>
#include <vector>
#include <stdexcept>

// Floating pelvis. Lab assistance can apply an external roll/pitch couple;
// coordinates 0..5 have no muscle motors.
namespace active {
constexpr double h=1./240,g=9.81;
[[noreturn]] inline void invalidState(const char* message){
#ifdef __wasm__
    (void)message;
    __builtin_trap(); // Discard just the failed instance in the world adapter.
#else
    throw std::runtime_error(message);
#endif
}
// 27: neck yaw. Per side: clavicle elevation/protraction, humeral
// rotation, wrist flexion/deviation. Legacy rigs leave these axes inert.
constexpr int extra(int side){return 28+5*side;}
constexpr int swivel(int side){return extra(2)+side;}
constexpr int N=swivel(2);
using Row=std::array<double,N>;
using Matrix=std::array<Row,N>;
inline double dot(const Row& a,const Row& b){
    double s=0;for(int i=0;i<N;i++)s+=a[i]*b[i];return s;
}
// Cloth and garment anchors live on the root and three spine axes.
// Preserve dot's accumulation order, skipping only identically zero entries.
inline double torsoDot(const Row& a,const Row& b){
    double sum=0;
    for(int j:{0,1,2,3,4,5,20,21,22})sum+=a[j]*b[j];
    return sum;
}
inline void add(Row& a,const Row& b,double k){
    if(k==0)return;
    for(int i=0;i<N;i++)a[i]+=b[i]*k;
}
inline V cross(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
inline V spin(V v,V axis,double t){
    return v*std::cos(t)+cross(axis,v)*std::sin(t)+axis*(axis.dot(v)*(1-std::cos(t)));
}
constexpr V X{1,0,0},Y{0,1,0},Z{0,0,1};
struct Axes {
    V x=X,y=Y,z=Z;
    Axes turn(V a,double t)const{return {spin(x,a,t),spin(y,a,t),spin(z,a,t)};}
    V map(V p)const{return x*p.x+y*p.y+z*p.z;}
};
struct Shape {
    double width,shoulder,back,neck,head,upper,lower,thigh,shin,ankle,toe;
    // Fitted rig: spine roll/yaw, independent shoulder abduction.
    bool fitted=false;
    double wrist=0,handRadius=.057,waistHeight=0;
    bool mobile=false,tracking=false;
    double headForward=.025;
    double leg()const{return thigh+shin;}
};
struct Point {
    V p;
    double mass,radius;
    int group;
    std::array<Row,3> J{};
    V velocity(const Row& v)const{return {dot(J[0],v),dot(J[1],v),dot(J[2],v)};}
};
struct Skeleton {
    struct Axis{V origin,dir;};
    std::array<Axis,N> axes{};
    std::vector<Point> points;
    std::array<V,21> pose{};
    Axes body,chest,head;
    std::array<Axes,2> humerus{},thighFrame{},footFrame{};
    bool mobile=false,tracking=false;
    bool fitted=false;
    std::array<int,2> hips{},shoulders{},wrists{};
    double sole[2]{};
    V center{};
    double mass=0;
    void point(V p,double kg,double r,int group,int first=6,int count=0,bool upper=false,int reach=0){
        auto& b=points.emplace_back(Point{p,kg,r,group});
        mass+=kg;center=center+p*kg;
        for(int j=0;j<3;j++)b.J[j][j]=1;
        for(int j=3;j<N;j++){
            bool trunk=upper&&(j==20||(fitted&&(j==21||j==22)));
            bool spread=fitted&&upper&&count&&first<20&&j==23+(first-11)/7;
            if(j>=6&&!(j>=first&&j<first+count)&&!trunk&&!spread)continue;
            V d=cross(axes[j].dir,p-axes[j].origin);
            b.J[0][j]=d.x;b.J[1][j]=d.y;b.J[2][j]=d.z;
        }
        if(tracking&&count&&(first==6||first==13)){
            int j=swivel((first-6)/7);
            V d=cross(axes[j].dir,p-axes[j].origin);
            b.J[0][j]=d.x;b.J[1][j]=d.y;b.J[2][j]=d.z;
        }
        if(mobile&&reach){
            int side=(first-11)/7,k=extra(side);
            for(int j=k;j<k+reach;j++){
                // The socket translates; the humerus rotates relative to
                // the chest, not relative to the clavicle.
                V pivot=j<k+2?pose[8+8*side]:p;
                V d=cross(axes[j].dir,pivot-axes[j].origin);
                b.J[0][j]=d.x;b.J[1][j]=d.y;b.J[2][j]=d.z;
            }
        }
    }
    // Contact groups: feet 0/1, knees 2/3, hands 4/5, seat 6, trunk 7.
    void build(const Shape& s,const Row& q){
        points.clear();center={};mass=0;
        const V hip{q[0],q[1],q[2]};
        body=Axes{};
        auto turn=[&](Axes f,V p,V axis,int j){
            axes[j]={p,axis};return f.turn(axis,q[j]);
        };
        body=turn(body,hip,Y,3);
        body=turn(body,hip,body.z,4);
        body=turn(body,hip,body.x,5);
        auto at=[&](double y,double z=0.){return hip+body.y*y+body.z*z;};
        fitted=s.fitted;mobile=s.mobile;tracking=s.tracking;
        const double pivot=fitted?s.waistHeight:s.back*.36;
        V waist=at(pivot);
        auto spine=turn(body,waist,body.x,20);
        if(fitted){
            spine=turn(spine,waist,spine.z,21);
            spine=turn(spine,waist,spine.y,22);
        }
        chest=spine;
        auto high=[&](double y){return waist+spine.y*(y-pivot);};
        pose[0]=hip;pose[1]=high(s.back);pose[2]=high(s.neck);pose[3]=high(s.head);
        pose[20]=waist;
        point(waist,10,.11,7);
        point(high(s.back*.82),10,.13,7,6,0,true);
        if(fitted){
            auto neck=turn(spine,pose[2],spine.x,25);
            neck=turn(neck,pose[2],neck.z,26);
            head=mobile?turn(neck,pose[2],neck.y,27):neck;
            pose[3]=pose[2]+head.y*(s.head-s.neck);
            if(mobile)pose[3]=pose[3]+head.z*s.headForward;
        }
        point(pose[3],4,.125,7,25,mobile?3:fitted?2:0,true);
        for(int i:{0,1}){
            const double side=i?-1:1;
            const int j=6+7*i,k=4+8*i;
            V a=hip+body.x*(side*s.width);
            hips[i]=points.size();
            point(a,2,.105,6);
            auto socket=tracking?turn(body,a,body.y,swivel(i)):body;
            auto t=turn(socket,a,socket.z,j);
            t=turn(t,a,t.x*(-1),j+1);
            V b=a-t.y*s.thigh;
            point((a+b)*.5,4,.075,2+i,j,2);
            point(b,1,.077,2+i,j,2);
            auto u=turn(t,b,t.x,j+2);
            V c=b-u.y*s.shin;
            point((b+c)*.5,2.5,.057,2+i,j,3);
            point(c,.5,.048,i,j,3);
            auto foot=turn(u,c,u.x,j+3);
            foot=turn(foot,c,foot.z,j+4);
            thighFrame[i]=t;footFrame[i]=foot;
            sole[i]=foot.y.y;
            const V d=c+foot.z*s.toe-foot.y*(s.ankle-.034);
            for(double x:{-.049,.049})for(double z:{-.078,s.toe})
                point(c+foot.map({x,.034-s.ankle,z}),.25,.034,i,j,5);
            const int e=extra(i);
            auto collar=spine;
            if(mobile){
                collar=turn(collar,pose[1],collar.z*side,e);
                collar=turn(collar,pose[1],collar.y*(-side),e+1);
            }
            V shoulder=pose[1]+collar.x*(side*s.shoulder);
            pose[k+4]=shoulder;
            shoulders[i]=points.size();
            point(shoulder,.5,.083,7,j+5,0,true,2);
            auto arm=fitted?turn(spine,shoulder,spine.z*side,23+i):spine;
            arm=turn(arm,shoulder,arm.x*(-1),j+5);
            if(mobile)arm=turn(arm,shoulder,arm.y,e+2);
            humerus[i]=arm;
            V elbow=shoulder-arm.y*s.upper;
            point(elbow,1.5,.057,4+i,j+5,1,true,2);
            auto fore=turn(arm,elbow,arm.x*(-1),j+6);
            V hand=elbow-fore.y*s.lower;
            wrists[i]=points.size();
            V wrist=elbow-fore.y*s.wrist;
            if(fitted)point(wrist,.65,.049,4+i,j+5,2,true,3);
            if(mobile){
                auto palm=turn(fore,wrist,fore.x*(-1),e+3);
                palm=turn(palm,wrist,palm.z*side,e+4);
                hand=wrist-palm.y*(s.lower-s.wrist);
            }
            point(hand,fitted?.35:1,s.handRadius,4+i,j+5,2,true,5);
            pose[k]=a;pose[k+1]=b;pose[k+2]=c;pose[k+3]=d;
            pose[k+4]=shoulder;pose[k+5]=elbow;pose[k+6]=hand;pose[k+7]=c-foot.y*s.ankle;
        }
        center=center*(1/mass);
    }
};
// Cholesky inverse of the joint-space mass matrix.
inline Matrix inverse(Matrix a){
    Matrix inv{};
    for(int i=0;i<N;i++)for(int j=0;j<=i;j++){
        double v=a[i][j];
        for(int k=0;k<j;k++)v-=a[i][k]*a[j][k];
        if(i==j&&!(v>1e-10))invalidState("singular skeleton");
        a[i][j]=i==j?std::sqrt(v):v/a[j][j];
    }
    for(int i=0;i<N;i++){
        auto& r=inv[i];r[i]=1;
        for(int j=0;j<N;j++){
            for(int k=0;k<j;k++)r[j]-=a[j][k]*r[k];
            r[j]/=a[j][j];
        }
        for(int j=N-1;j>=0;j--){
            for(int k=j+1;k<N;k++)r[j]-=a[k][j]*r[k];
            r[j]/=a[j][j];
        }
    }
    return inv;
}
struct Contact {
    // Record the solved point by index. Skeleton::build recreates its points.
    int index;
    const Point* p;
    std::array<Row,3> response{};
    double lambda[3]{},inv[3]{},bias=0;
    Contact(const Point& b,const Matrix& m,int id):index(id),p(&b){
        for(int k=0;k<3;k++){
            for(int j=0;j<N;j++)response[k][j]=dot(m[j],b.J[k]);
            inv[k]=1/dot(b.J[k],response[k]);
        }
        double gap=b.p.y-b.radius;
        bias=gap>0?gap/h:std::max(-.6,.24*gap/h);
    }
    void solve(Row& v,double mu){
        auto apply=[&](int k,double next){
            add(v,response[k],next-lambda[k]);lambda[k]=next;
        };
        apply(1,std::max(0.,lambda[1]-(dot(p->J[1],v)+bias)*inv[1]));
        double x=lambda[0]-dot(p->J[0],v)*inv[0]*.75;
        double z=lambda[2]-dot(p->J[2],v)*inv[2]*.75;
        double scale=mu*lambda[1]/std::max(1e-12,std::hypot(x,z));
        apply(0,x*std::min(1.,scale));apply(2,z*std::min(1.,scale));
    }
};
inline int joint(int j){
    if(j>=swivel(0))return 18;
    if(j>=28)return 13+(j-28)%5;
    return j==27?12:j>=25?11:j<20?(j-6)%7:std::min(10,j-13);
}
constexpr double lo[]={-.7,-.65,0,-1.20,-.75,-1.65,0,-.64,-.46,-.75,-.68,-.68,-1.1,-.21,-.32,-1.12,-.83,-.42,-.65};
constexpr double hi[]={.7,2.68,2.72,1.32,.75,2.95,2.55,1.14,.46,.75,2.25,.68,1.1,.46,.50,1.12,.96,.42,.65};
constexpr double cap[]={155,185,170,100,80,72,52,155,85,75,45,18,10,28,22,15,9,7,60};
} // namespace active
#include "arm-contact.h"
#include "world-contact.h"
#include "tail-contact.h"
#include "cloth-contact.h"
#include "garment-contact.h"
namespace active {
#include "joint-envelope.h"
struct Dynamics {
    double gravity=g;
    WorldContacts* scene=nullptr;
    JointEnvelope envelope;
    ArmContacts arms;
    Tail* tail=nullptr;
    Cloth* cloth=nullptr;
    Garment* garment=nullptr;
    Shape s;
    Skeleton now,next;
    Row q{},v{},motor{};
    V assist{};
#ifdef LAB_TRACE
    double braceNm=0,braceWork=0,motorWork=0,stopWork=0,stopImpulse=0,projection=0,slip=0;
#endif
    std::array<double,8> load{};
    double tone=1,relaxation=0;
    // Only the upper body relaxes during a quiet two-foot stance.
    // Keep the legs' load capacity intact.
    double strength(int i)const{
        if(i<=4||i==18)return 1;
        double amount=i>=7&&i<=9?.44:i==11?.67:.90;
        return 1-amount*relaxation;
    }
    Row yield{},unload{};
    std::array<double,2> slide{};
    double stance=0;
    // Optional fast stance may spend stored positive work (J). Keep
    // motor torque, slew, contact and traction limits unchanged.
    double sprint=0,reserve=960,carry=0;
    double powerBudget()const{return 480.+std::min(900.*sprint,reserve/.28);}
    double penetration=0,excess=0,peakTorque=0,peakPower=0,activation=0;
    std::vector<Contact> contacts;
    explicit Dynamics(Shape shape):s(shape){}
    void linearize(V force,int forcePoint,Skeleton& future,Matrix& mass,Row& rhs)const{
        // Jdot v via directional derivative, all mass terms use the same points.
        Row predicted=q;add(predicted,v,1e-6);
        future.build(s,predicted);
        mass={};rhs={};
        for(size_t i=0;i<now.points.size();i++){
            auto& b=now.points[i];
            if(!b.mass)continue;
            for(int k=0;k<3;k++){
                const auto& r=b.J[k];
                double bias=(dot(future.points[i].J[k],v)-dot(r,v))*1e6;
                add(rhs,r,-b.mass*(bias+(k==1?gravity:0)));
                for(int j=0;j<N;j++)if(r[j]!=0)add(mass[j],r,r[j]*b.mass);
            }
        }
        const auto& at=now.points.at(forcePoint);
        add(rhs,at.J[0],force.x);add(rhs,at.J[1],force.y);add(rhs,at.J[2],force.z);
        mass[3][3]+=.006;mass[4][4]+=.006;mass[5][5]+=.006;
        for(int j=21;j<N;j++)mass[j][j]+=s.fitted?.003:1.;
        if(s.mobile){
            mass[27][27]+=.022;
            for(int i:{0,1})mass[extra(i)+2][extra(i)+2]+=.008;
        }
    }
    double motorBounds(const Row& freeVelocity,Row& low,Row& high)const{
        // Fixed per-step work envelope, evaluated at the free velocity.
        double demand=0;
        for(int j=6;j<N;j++){
            double bound=cap[joint(j)]*activation*strength(joint(j));
            if(s.fitted){
                double slew=h*(joint(j)==5||joint(j)==6||joint(j)==10?180:2200);
                low[j]=std::clamp(motor[j]-slew,-bound,bound);
                high[j]=std::clamp(motor[j]+slew,-bound,bound);
            }else{low[j]=-bound;high[j]=bound;}
            demand+=std::max({0.,low[j]*freeVelocity[j],high[j]*freeVelocity[j]});
        }
        return s.fitted?std::min(1.,powerBudget()/std::max(1.,demand)):1.;
    }
    double frictionAt(int group,double mu)const{
        double friction=mu;
        if(s.fitted&&group<2)
            friction*=.12+.88*std::clamp(now.sole[group]*2.,0.,1.);
        // A deliberately repositioned low leg can slide while
        // the other side retains its full friction cone.
        if(group<4)friction*=1-.91*slide[group%2];
        return friction;
    }
    void step(const Row& goal,V force,double effort,double mu,int forcePoint=1,const Row* trialTorque=nullptr){
        Matrix mass{};Row rhs{};
        linearize(force,forcePoint,next,mass,rhs);
        // Passive tissue: velocity loss and a soft end stop before the hard limit.
        // No balance target or root force after motor shutdown.
        if(s.fitted&&!effort){
            for(int j=6;j<N;j++){
                int i=joint(j);
                double damping=i==11?.45:i>=7&&i<=9?1.8:i==2?8:i<=2?2.5:.22;
                double margin=i==2?.65:.3;
                double k=i==2?45:i<=4?12:i==11?4:7;
                double slack=std::clamp(q[j],lo[i]+(i==2||i==6?0:margin),hi[i]-margin);
                // Local elastic recoil, not a world-space pose target.
                double recoil=i==1?-12*(q[j]-.22):i==2?-9*(q[j]-.32):i==7?-14*q[j]:0;
                rhs[j]+=recoil+k*(slack-q[j])-damping*v[j];
                mass[j][j]+=h*damping;
            }
        }
        const Matrix inv=inverse(mass);
        for(int i=0;i<N;i++)v[i]+=dot(inv[i],rhs)*h;
        if(scene)scene->prepare(now,inv,v);
        contacts.clear();
        for(auto& b:now.points)if(b.p.y-b.radius<.035)contacts.emplace_back(b,inv,int(&b-now.points.data()));
        if(garment)garment->prepare(now,inv);
        if(cloth)cloth->prepare(now,inv);
        if(tail)tail->prepare(now,inv);
        if(s.fitted)arms.prepare(now,s,inv);
        Row lower{},upper{};
        envelope.prepare(q,inv,lower,upper);
        if(envelope.enabled)arms.legs(now,inv,envelope.radii);
        activation+=(effort-activation)*(1-std::exp(-h/.055));
        if(!effort)activation=0;
        Row torque{},limit{},target{},soft{},rate{};
        for(int j=6;j<N;j++){
            int i=joint(j);
            double kp=(i==5||i==6)?410:i==3||i==4?2700:3500;
            double kd=(i==5||i==6)?32:i==3||i==4?85:135;
            if(s.fitted){
                if(i==18){
                    kp=390;kd=16;
                }else if(i>=12){
                    kp=i==12?8:i==13?35:i==14?20:i==15?4:5;
                    kd=i==12?.85:i==13?3:i==14?2:i==15?.52:.45;
                }else if(i==11){
                    kp=55;kd=6;
                }else if(i==5||i==6||i==10){
                    kp=7+40*tone;kd=2.2+4*tone;
                }else if(i>=7){
                    kp=i==7?560:200;kd=i==7?53:21;
                }else{
                    double k=.20+.28*tone,d=.46+.26*tone;
                    kp*=k+(1-k)*stance;kd*=d+(1-d)*stance;
                }
                if(s.mobile){
                    double scale=(1-yield[j])*strength(i);
                    kp*=scale;kd*=std::sqrt(scale);
                }
            }
            target[j]=(std::clamp(goal[j],lower[j],upper[j])-q[j])*kp/(kd+kp*h);
            // Gravity compensation is a motor request, subject to the
            // same torque, slew and power constraints as the posture servo.
            if(unload[j]){
                double moment=0;
                for(const auto& b:now.points)moment+=b.mass*gravity*b.J[1][j];
                target[j]+=unload[j]*moment/(kd+kp*h);
            }
            soft[j]=1/(h*(kd+kp*h));
            rate[j]=1/(inv[j][j]+soft[j]);
        }
        Row low{},high{};
        double scale=motorBounds(v,low,high);
        for(int j=6;j<N;j++){
            low[j]*=h*scale;high[j]*=h*scale;
            // Shadow rollouts only. Prescribe one bounded motor impulse
            // instead of adding a second motor or a predicted ground force.
            if(trialTorque)low[j]=high[j]=std::clamp(h*(*trialTorque)[j],low[j],high[j]);
        }
        double brace[2]{};
        for(int it=0;it<48;it++){
            if(assist.x)for(int j:{4,5}){
                const double d=470+4200*h;
                const double goal=(j==5?assist.z:assist.y);
                double& torque=brace[j-4];
                const double delta=(4200*(goal-q[j])-v[j]*d-torque/h)/(d*inv[j][j]+1/h);
                const double bound=h*assist.x*420;
                const double change=std::clamp(torque+delta,-bound,bound)-torque;
                add(v,inv[j],change);torque+=change;
            }
            for(int j=6;j<N;j++){
                double candidate=torque[j]+(target[j]-v[j]-soft[j]*torque[j])*rate[j];
                double x=std::clamp(candidate,low[j],high[j]);
                add(v,inv[j],x-torque[j]);torque[j]=x;
                double a=(lower[j]-q[j])/h,b=(upper[j]-q[j])/h;
                double free=v[j]-inv[j][j]*limit[j];
                double u=(std::clamp(free,a,b)-free)/inv[j][j];
                add(v,inv[j],u-limit[j]);limit[j]=u;
            }
            for(auto& c:contacts){
                double friction=frictionAt(c.p->group,mu);
                c.solve(v,friction);
            }
            if(scene)scene->solve(v);
            if(s.fitted)arms.solve(v);
            if(tail)tail->solve(v);
            if(garment)garment->solve(v);
            if(cloth)cloth->solve(v);
            envelope.solve(v);
        }
        if(scene)scene->finish(v);
        if(s.fitted)arms.record();
        load.fill(0);
        for(auto& c:contacts)load[c.p->group]+=c.lambda[1]/h;
        double power=0;
        const Row before=q;
        add(q,v,h);
#ifdef LAB_TRACE
        const Row trialAngles=q;
#endif
        envelope.finish(q,v,before,lower,upper);
        for(int j=6;j<N;j++){
            motor[j]=torque[j]/h;
            peakTorque=std::max(peakTorque,std::abs(motor[j]));
            power+=std::max(0.,motor[j]*v[j]);
            excess=std::max({excess,lower[j]-q[j],q[j]-upper[j]});
        }
#ifdef LAB_TRACE
        braceNm=std::hypot(brace[0],brace[1])/h;
        braceWork=(brace[0]*v[4]+brace[1]*v[5]);
        motorWork=stopWork=projection=slip=0;
        for(const auto& c:envelope.arcs)if(c.lambda!=0)add(limit,c.normal,c.lambda);
        stopImpulse=std::sqrt(dot(limit,limit));
        for(int j=6;j<N;j++){
            const double angle=q[j]-before[j];
            motorWork+=motor[j]*angle;
            stopWork+=limit[j]*angle/h;
            projection+=std::abs(q[j]-trialAngles[j]);
        }
        double normal=0;
        for(const auto& c:contacts)if(c.p->group<2&&c.lambda[1]>0){
            const V u=c.p->velocity(v);
            slip+=c.lambda[1]*std::hypot(u.x,u.z)*h;
            normal+=c.lambda[1];
        }
        if(normal>0)slip/=normal;
#endif
        reserve=std::clamp(reserve+h*std::min(150.,480.-power),0.,960.);
        // Preserve the budget during brief support handoffs, never the drive torque.
        carry=std::max(0.,carry-h);
        if(!effort||!carry)sprint=0;
        peakPower=std::max(power,peakPower);
        now.build(s,q);
        if(tail)tail->finish(now);
        if(garment)garment->finish(now);
        if(cloth)cloth->finish(now);
        for(auto& b:now.points)penetration=std::max(penetration,b.radius-b.p.y);
    }
};
} // namespace active
