#pragma once
// Included inside active, after Row, Matrix and the scalar joint stops.
// The 1.x rig supplies dimensions in the parent frame. Keep one velocity
// solve: never feed projected particle positions back into the skeleton.
struct JointEnvelope {
    struct Band {
        double cap=1,free=.94,compliance=.6;
        // Return the inward velocity increment along an outward normal.
        // Use the contact's effective inertia, including the floating root.
        double recoil(double x,double radius,double speed)const{
            if(x<=radius*free||free>=1||radius<=0)return 0;
            double over=std::min(x,radius)-radius*free;
            double u=over/(radius*(1-free)),firm=1-compliance;
            double k=(120+2100*firm*firm)*(1+4*u*u);
            double drag=1.2*std::sqrt(k)*u;
            // Backward Euler and a unilateral reaction. A joint already
            // returning fast enough must not get a second inward kick.
            return std::max(0.,h*(k*over+(drag+h*k)*speed)/(1+h*drag+h*h*k));
        }
    };
    // Neck, trunk, then arm/palm/leg on each side. Keep per-actor targets
    // separate from the eased values so a running scene need not respawn.
    std::array<Band,8> bands{},targets{};
    static int region(int j){
        if(j>=25&&j<=27)return 0;
        if(j>=20&&j<=22)return 1;
        if(j>=swivel(0))return 4+3*(j-swivel(0));
        if(j>=extra(0))return 2+3*((j-28)/5)+((j-28)%5>=3);
        if(j>=23)return 2+3*(j-23);
        return 2+3*((j-6)/7)+((j-6)%7<5?2:0);
    }
    template<class Input> void configure(Input& in){
        for(auto& b:targets){
            in>>b.cap>>b.free>>b.compliance;
            if(!(b.cap>=.1&&b.cap<=1&&b.free>=.1&&b.free<=1&&
                 b.compliance>=0&&b.compliance<=1))invalidState("invalid joint bands");
        }
    }
    struct Cone {
        int first,count;
        double positive,negative,side,twist;
        Row normal{},response{};
        double rate=0,lambda=0,bound=0,cap=1;
        double value(const Row& q,int k)const{
            double x=q[first+k];
            return x/(k==0?(x>0?positive:negative):k==1?side:twist);
        }
        double usage(const Row& q)const{
            double r=0;
            for(int k=0;k<count;k++){double x=value(q,k);r+=x*x;}
            return std::sqrt(r);
        }
        void prepare(const Row& q,const Matrix& inv,const Band& b,Row& v,double gain){
            cap=b.cap;
            rate=lambda=0;
            const double r=usage(q);
            if(r<1e-10||r<cap*std::min(b.free,.55))return;
            for(int k=0;k<count;k++){
                const int j=first+k;
                const double scale=k==0?(q[j]>0?positive:negative):k==1?side:twist;
                normal[j]=value(q,k)/(r*scale);
            }
            response={};
            for(int j=first;j<first+count;j++)add(response,inv[j],normal[j]);
            rate=1/dot(normal,response);
            const double correction=gain*b.recoil(r,cap,dot(normal,v));
            if(correction)add(v,response,-rate*correction);
            // Keep the original 25 ms look-ahead for fast approaches to
            // the structural stop. It cannot push a resting joint inward.
            bound=(cap-r)/h;
            if(r>.84*cap)bound=std::min(bound,40*(cap-r));
        }
        void solve(Row& v){
            if(!rate)return;
            double next=std::min(0.,lambda+(bound-dot(normal,v))*rate);
            add(v,response,next-lambda);lambda=next;
        }
        void project(Row& q)const{
            const double r=usage(q);
            if(r>cap)for(int k=0;k<count;k++)q[first+k]/=r/cap;
        }
    };
    bool enabled=false;
    double deep=0,neckYaw=0;
    double radii[2][3]{};
    double ankle[2]{};
    std::array<Cone,6> arcs{};
    template<class Input> void read(Input& in){
        auto number=[&](){
            double x;
            if(!(in>>x)||!(x>0&&x<3.2))invalidState("invalid rig limit");
            return x;
        };
        arcs[0]={20,3,hi[7],-lo[7],hi[8],hi[9]};
        arcs[1]={25,2,number(),number(),number(),1};
        neckYaw=number();
        for(int i:{0,1}){
            const double wrist=number(),side=number();
            arcs[2+i]={extra(i)+3,2,wrist,wrist,side,1};
            ankle[i]=number();
            arcs[4+i]={9+7*i,2,ankle[i],ankle[i],number(),1};
            for(double& r:radii[i])r=number();
        }
        enabled=true;
    }
    // Use one structural envelope for both servo targets and contact
    // constraints. Free travel is the onset of recoil, never a second stop.
    void bounds(Row& lower,Row& upper){
        for(int j=6;j<N;j++){lower[j]=lo[joint(j)];upper[j]=hi[joint(j)];}
        if(!enabled)return;
        lower[27]=-neckYaw;upper[27]=neckYaw;
        for(int i:{0,1}){
            upper[8+7*i]=hi[2]+(deepKnee-hi[2])*deep;
            auto& foot=arcs[4+i];
            foot.positive=ankle[i]+deep*(deepFlex-ankle[i]);
            foot.negative=ankle[i]+deep*(deepExtend-ankle[i]);
        }
        for(const auto& c:arcs){
            const int j=c.first;
            lower[j]=-c.negative;upper[j]=c.positive;
            lower[j+1]=-c.side;upper[j+1]=c.side;
        }
        for(int j=6;j<N;j++){
            const double scale=bands[region(j)].cap;
            lower[j]*=scale;upper[j]*=scale;
        }
    }
    void projectGoal(Row& q){
        Row lower{},upper{};
        bounds(lower,upper);
        // A radial projection must precede scalar guard rails to retain
        // the direction at the corner of a two-axis movement.
        if(enabled)for(auto& arc:arcs){
            arc.cap=bands[region(arc.first)].cap;
            arc.project(q);
        }
        for(int j=6;j<N;j++)q[j]=std::clamp(q[j],lower[j],upper[j]);
    }
    void prepare(const Row& q,const Matrix& inv,Row& lower,Row& upper,Row& v,double effort){
        const double gain=1/(1+3*effort);
        if(!enabled){bounds(lower,upper);return;}
        for(int i=0;i<8;i++){
            auto ease=[](double& x,double goal){x+=std::clamp(goal-x,-1.65*h,1.65*h);};
            auto& b=bands[i];const auto& t=targets[i];
            ease(b.cap,t.cap);ease(b.free,t.free);ease(b.compliance,t.compliance);
        }
        bounds(lower,upper);
        for(int j=6;j<N;j++){
            const Band& b=bands[region(j)];
            const int type=joint(j);
            // Combined wrist, ankle, neck and spine arcs have one shared
            // radial spring, never an additional spring on each component.
            if(type==3||type==4||(type>=7&&type<=9)||type==11||type==16||type==17)continue;
            const double sign=q[j]<0?-1.:1.;
            const double loss=gain*b.recoil(std::abs(q[j]),sign<0?-lower[j]:upper[j],sign*v[j]);
            if(loss)add(v,inv[j],-sign*loss/inv[j][j]);
        }
        for(auto& c:arcs)c.prepare(q,inv,bands[region(c.first)],v,gain);
    }
    void solve(Row& v){
        if(enabled)for(auto& c:arcs)c.solve(v);
    }
    // Guard the residual from the last contact iteration and the curvature
    // missed by a tangent plane. Only correct internal coordinates.
    void finish(Row& q,Row& v,const Row& before,const Row& lower,const Row& upper)const{
        if(!enabled)return;
        Row trial=q;
        for(int j=6;j<N;j++)q[j]=std::clamp(q[j],lower[j],upper[j]);
        for(auto& c:arcs)c.project(q);
        for(int j=6;j<N;j++)if(q[j]!=trial[j])v[j]=(q[j]-before[j])/h;
    }
};
