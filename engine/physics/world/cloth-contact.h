#pragma once
// Two small material grids on the moving upper torso. The common normal
// approximation is local to this patch; it is not mesh-wide collision.
namespace active {
struct Cloth {
    static constexpr int side=5,count=side*side,mid=count/2;
    static constexpr double spacing=.04,skin=.012,gap=.004;
    struct Particle { V p{},v{};double w=0; };
    struct Constraint {
        int a,b; // positive impulse on a; b=-1 means upper torso
        V dir;
        double bias,soft,rate=0,lambda=0;
        bool contact=false;
        double stop=0,hard=0;
        Row jac{},resp{};
    };
    struct Bend {
        int i,stride;
        V normal;
        double bias,soft,rate,lambda=0;
    };
    std::vector<Bend> bends;
    std::array<Particle,2*count> nodes{};
    std::vector<Constraint> rows;
    std::array<int,count> inner{},outer{};
    bool feedback=true;
    double push=0,pull=0,stopError=0,layerError=0,strain=0;
    double transmitted=0,hard=0,innerLoad=0;
    struct Frame {
        V origin,x,y,z;
        V base(int i)const{
            return origin+x*((i%side-2)*spacing)+y*((i%count/side-2)*spacing);
        }
        double offset(V p)const{return z.dot(p-origin);}
    };
    static Frame frame(const Skeleton& sk){
        if(sk.mobile)return {sk.points[1].p+sk.chest.z*.11,sk.chest.x,sk.chest.y,sk.chest.z};
        V x=(sk.pose[8]-sk.pose[16]),y=sk.pose[1]-sk.pose[20];
        x=x*(1/x.length());y=y*(1/y.length());
        V z=cross(x,y);
        return {sk.points[1].p+z*.11,x,y,z};
    }
    void init(const Skeleton& sk){
        auto f=frame(sk);
        for(int i=0;i<2*count;i++){
            auto& b=nodes[i];
            b.p=f.base(i)+f.z*(skin+gap*(i/count));
            double area=spacing*spacing;
            if(i%side==0||i%side==side-1)area*=.5;
            if(i%count/side==0||i%count/side==side-1)area*=.5;
            b.w=1/(area*(i<count?.32:.48));
        }
    }
    // Implicit spring: lambda = -h[k(C + h*u) + d*u]. The rigid
    // stop takes only the load left over when the soft layer bottoms out.
    void prepare(const Skeleton& sk,const Matrix& inv){
        rows.clear();bends.clear();
        Frame f=frame(sk);
        auto make=[&](int i,int j,V axis,double c,double k,double d,bool contact=false){
            double denom=d+k*h;
            double bias=k?c*k/denom:c/h;
            if(contact&&c>0)bias=c/h;
            Constraint r{i,j,axis,bias,k?1/(h*denom):0};
            r.contact=contact;
            if(k&&contact)r.stop=(c+skin)/h;
            double w=nodes[i].w+r.soft;
            if(j>=0)w+=nodes[j].w;
            else{
                // The contact plane rotates with the chest. For normal
                // contact use the projection below the current particle.
                V at=contact?nodes[i].p:f.base(i)+f.z*(skin+gap*(i/count));
                r.jac[0]=-axis.x;r.jac[1]=-axis.y;r.jac[2]=-axis.z;
                for(int a:{3,4,5,20,21,22})
                    r.jac[a]=-axis.dot(cross(sk.axes[a].dir,at-sk.axes[a].origin));
                if(feedback){
                    for(int a=0;a<N;a++)r.resp[a]=torsoDot(inv[a],r.jac);
                    w+=torsoDot(r.jac,r.resp);
                }
            }
            r.rate=1/w;rows.push_back(r);
        };
        for(int i=0;i<2*count;i++){
            auto& b=nodes[i];
            // Attached layers have inertia but no independent weight.
            int x=i%side,y=i%count/side;
            auto link=[&](int j,double l,double k){
                V diff=b.p-nodes[j].p;
                double s=diff.length();
                strain=std::max(strain,std::abs(s/l-1));
                make(i,j,diff*(1/std::max(1e-12,s)),s-l,k,1.8);
            };
            if(x)link(i-1,spacing,4800);
            if(y)link(i-side,spacing,4800);
            if(x&&y)link(i-side-1,spacing*std::sqrt(2.),1400);
            if(x<side-1&&y)link(i-side+1,spacing*std::sqrt(2.),1400);
            // Signed second difference in the torso normal. End weights
            // sum to zero with the centre, so bending adds no net force.
            auto bend=[&](int stride){
                auto& a=nodes[i-stride];auto& c=nodes[i+stride];
                constexpr double k=35,damping=.09,soft=1/(h*(damping+k*h));
                double error=f.z.dot(a.p+c.p-b.p*2);
                bends.push_back({i,stride,f.z,error*k/(damping+k*h),soft,1/(a.w+4*b.w+c.w+soft)});
            };
            if(x&&x<side-1)bend(1);
            if(y&&y<side-1)bend(side);
            bool edge=!x||!y||x==side-1||y==side-1;
            if(edge){
                V delta=b.p-f.base(i)-f.z*(skin+(i/count)*gap);
                for(V n:{X,Y,Z})make(i,-1,n,delta.dot(n),1100,2.8);
            }
            if(i<count){
                double z=f.offset(b.p);
                inner[i]=rows.size();
                make(i,-1,f.z,z-skin,1000,18,true);
            }else{
                double dz=f.z.dot(b.p-nodes[i-count].p);
                outer[i-count]=rows.size();
                make(i,i-count,f.z,dz-gap,0,0,true);
            }
        }
        // Load only the outer material. No force is applied to the skeleton.
        auto& b=nodes[count+mid];
        b.v=b.v+(f.z*(pull-push)+f.x*(.35*pull))*(h*b.w);
    }
    void solve(Row& v){
        auto apply=[&](Constraint& r){
            auto& b=nodes[r.a];
            double u=r.dir.dot(b.v)+(r.b<0?torsoDot(r.jac,v):-r.dir.dot(nodes[r.b].v));
            double dl=-(r.bias+u+r.soft*r.lambda)*r.rate;
            if(r.contact)dl=std::max(dl,-r.lambda);
            // Solve the spring and its hard stop as one piecewise law.
            // Both have the same Jacobian, so no competing impulses.
            if(r.contact&&r.soft){
                double hardDelta=-(u+r.stop)/(1/r.rate-r.soft);
                dl=std::max(dl,hardDelta);
                r.hard=std::max(0.,r.lambda+dl-(r.stop-r.bias)/r.soft);
            }
            if(!dl)return;
            r.lambda+=dl;
            b.v=b.v+r.dir*(dl*b.w);
            if(r.b<0){
                if(feedback)add(v,r.resp,dl);
            }else{
                auto& p=nodes[r.b];
                p.v=p.v-r.dir*(dl*p.w);
            }
        };
        for(auto& r:rows)if(!r.contact)apply(r);
        for(auto& r:bends){
            auto& a=nodes[r.i-r.stride];auto& b=nodes[r.i];auto& c=nodes[r.i+r.stride];
            double speed=r.normal.dot(a.v+c.v-b.v*2);
            double dl=-(speed+r.bias+r.lambda*r.soft)*r.rate;
            r.lambda+=dl;
            a.v=a.v+r.normal*(dl*a.w);c.v=c.v+r.normal*(dl*c.w);
            b.v=b.v-r.normal*(2*dl*b.w);
        }
        // A clamped stack has two strongly coupled normal constraints.
        // Finish each material column together after all tangential rows.
        for(int i=0;i<count;i++){
            auto& liner=rows[inner[i]];
            auto& surface=rows[outer[i]];
            apply(liner);apply(surface);
            for(int k=0;k<12&&surface.lambda>0&&liner.lambda>0;k++){
                apply(liner);apply(surface);
            }
        }
    }
    void finish(const Skeleton& sk){
        auto f=frame(sk);
        V sum{};
        hard=0;innerLoad=0;
        for(auto& r:rows){
            if(r.b<0){
                sum=sum-r.dir*r.lambda;
                hard+=r.hard/h;
            }else if(r.contact)innerLoad+=r.lambda/h;
        }
        transmitted=feedback?sum.dot(f.z)/h:0;
        for(auto& b:nodes)b.p=b.p+b.v*h;
        for(int i=0;i<count;i++){
            stopError=std::max(stopError,-f.offset(nodes[i].p));
            layerError=std::max(layerError,gap-f.z.dot(nodes[i+count].p-nodes[i].p));
        }
    }
};
}
