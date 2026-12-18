#pragma once
// Included inside active, after Row, Matrix and the scalar joint stops.
// The 1.x rig supplies dimensions in the parent frame. Keep one velocity
// solve: never feed projected particle positions back into the skeleton.
struct JointEnvelope {
    struct Cone {
        int first,count;
        double positive,negative,side,twist;
        Row normal{},response{};
        double rate=0,lambda=0,bound=0;
        double value(const Row& q,int k)const{
            double x=q[first+k];
            return x/(k==0?(x>0?positive:negative):k==1?side:twist);
        }
        double usage(const Row& q)const{
            double r=0;
            for(int k=0;k<count;k++){double x=value(q,k);r+=x*x;}
            return std::sqrt(r);
        }
        void prepare(const Row& q,const Matrix& inv){
            rate=lambda=0;
            const double r=usage(q);
            if(r<.55)return;
            for(int k=0;k<count;k++){
                const int j=first+k;
                const double scale=k==0?(q[j]>0?positive:negative):k==1?side:twist;
                normal[j]=value(q,k)/(r*scale);
            }
            response={};
            for(int j=first;j<first+count;j++)add(response,inv[j],normal[j]);
            rate=1/dot(normal,response);
            // Cushion only outward motion over the last part of the arc.
            bound=(1-r)/h;
            if(r>.84)bound=std::min(bound,40*(1-r));
        }
        void solve(Row& v){
            if(!rate)return;
            double next=std::min(0.,lambda+(bound-dot(normal,v))*rate);
            add(v,response,next-lambda);lambda=next;
        }
        void project(Row& q)const{
            const double r=usage(q);
            if(r>1)for(int k=0;k<count;k++)q[first+k]/=r;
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
        arcs[0]={20,3,.92,.44,.48,.54};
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
    void prepare(const Row& q,const Matrix& inv,Row& lower,Row& upper){
        for(int j=6;j<N;j++){lower[j]=lo[joint(j)];upper[j]=hi[joint(j)];}
        if(!enabled)return;
        lower[27]=-neckYaw;upper[27]=neckYaw;
        for(int i:{0,1}){
            upper[8+7*i]=2.36+.36*deep;
            upper[12+7*i]=2.48;
            // The existing toe-supported kneel needs plantar flexion.
            // Keep lateral deviation limited even in deep flexion.
            auto& foot=arcs[4+i];
            foot.positive=ankle[i]+deep*(1.32-ankle[i]);
            foot.negative=ankle[i]+deep*(1.2-ankle[i]);
        }
        for(auto& c:arcs)c.prepare(q,inv);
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
