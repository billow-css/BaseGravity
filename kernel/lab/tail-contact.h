#pragma once
// Included by articulated.h after Segment. Velocities use the same time
// level as the free pelvis, ground constraints and implicit motors.
namespace active {
struct Tail {
    struct Node {
        V rest,p,v{};
        double radius,w,length;
    };
    struct Constraint {
        V n;
        int end;
        // Coefficients for end, end-1, end-2; node zero is the pelvis anchor.
        double coeff[3]{1,0,0};
        Row jac{},response{};
        bool body=false,unilateral=false,arm=false;
        double bias=0,soft=0,rate=0,lambda=0;
        double project(const Row& v)const{
            if(unilateral)return dot(jac,v);
            // Elastic reactions only reference the six pelvis coordinates.
            double value=0;
            for(int j=0;j<6;j++)value+=jac[j]*v[j];
            return value;
        }
        void attach(Segment s,double t,double factor){
            body=true;
            for(int j=0;j<N;j++)jac[j]=factor*s.jac(j,t,n);
        }
    };
    struct Floor {int id;double lambda=0;V tangent{};};
    bool armContact=true,floorContact=true,prescribed=false;
    double elasticity=1,loss=1;
    double clearance=0;
    bool recovering=false,held=false;
    double release=1;
    std::vector<Node> nodes;
    std::vector<Constraint> rows;
    std::vector<Floor> ground;
    double depth=0,stretch=0,rootImpulse=0,armImpulse=0,below=0;
    Point anchor(const Skeleton& sk,V offset)const{
        Point a{sk.pose[0]+sk.body.map(offset),0,0,0};
        for(int j=0;j<3;j++)a.J[j][j]=1;
        for(int j=3;j<6;j++){
            V r=cross(sk.axes[j].dir,a.p-sk.pose[0]);
            a.J[0][j]=r.x;a.J[1][j]=r.y;a.J[2][j]=r.z;
        }
        return a;
    }
    template<class Input> void read(Input& in,const Skeleton& sk){
        int count;
        if(!(in>>count)||count<2||count>128)invalidState("tail count");
        for(int i=0;i<count;i++){
            V rest;double radius,m;
            if(!(in>>rest>>radius>>m)||!(radius>0&&m>0))invalidState("tail node");
            V p=anchor(sk,rest).p;
            double l=0;
            if(i){
                const auto& prev=nodes.back();
                l=(rest-prev.rest).length();
                if(!(l>.001))invalidState("short tail segment");
                // Seed low poses along the floor without stretching or launching
                // buried particles. This projection is initialization only.
                V d=sk.body.map(rest-prev.rest);
                double y=std::clamp(std::max(d.y,radius-prev.p.y),-l,l);
                V flat{d.x,0,d.z};
                if(flat.length()<1e-8)flat=Z*(-1);
                p=prev.p+Y*y+flat*(std::sqrt(std::max(0.,l*l-y*y))/flat.length());
            }
            nodes.push_back({rest,p,{},radius,i?1/m:0,l});
        }
        // A mass cap alone cannot bound the torque of a long chain.
        // Limit sum(m*r^2) about the pelvis to 1% of M*leg^2, preserving
        // relative node masses. Contacts still exchange equal impulses.
        const double leg=(sk.pose[4]-sk.pose[5]).length()+(sk.pose[5]-sk.pose[6]).length();
        double inertia=0;
        for(size_t i=1;i<nodes.size();i++){
            const auto& b=nodes[i];
            inertia+=b.rest.dot(b.rest)/b.w;
        }
        const double scale=std::max(1.,inertia/std::max(1e-8,.01*sk.mass*leg*leg));
        for(size_t i=1;i<nodes.size();i++)nodes[i].w*=scale;
    }
    V tipForce(V target,double gain)const{
        const Node& tip=nodes.back();
        const double k=145*gain,d=6*std::sqrt(gain)+h*k;
        // Implicit drag stays dissipative even for a light terminal sample.
        return ((target-tip.p)*k-tip.v*d)*(1/(1+h*tip.w*d));
    }
    void prepare(const Skeleton& sk,const Matrix& inv){
        rows.clear();ground.clear();
        // Relax the distributed springs during a grab. Length and
        // contact constraints remain active as the springs recover.
        release+=((held?0.:1.)-release)*(-std::expm1(-h/(held?.045:.06)));
        const double omega=2+10*release,drag=1.68*omega*loss,k=omega*omega*elasticity;
        Point root=anchor(sk,nodes[0].rest);
        nodes[0].p=root.p;
        auto insert=[&](Constraint c){
            double w=c.soft;
            for(int k=0;k<3&&c.end>k;k++)w+=nodes[c.end-k].w*c.coeff[k]*c.coeff[k];
            if(c.body&&!prescribed){
                for(int j=0;j<N;j++)c.response[j]=c.project(inv[j]);
                w+=c.project(c.response);
            }
            c.rate=1/w;
            rows.push_back(c);
        };
        const auto& p=sk.points;
        // A chain pinned across the torso cannot sweep through it.
        // Limit the combined guide couple in recovery, independently
        // of sampling density. Actual contacts and rods remain active.
        double guide=clearance;
        if(recovering&&guide){
            double moment=0;
            for(size_t i=1;i<nodes.size();i++){
                const auto& b=nodes[i];
                const V behind=nodes[0].rest-Z*((b.rest-nodes[0].rest).length());
                const V r=sk.body.map(behind);
                const V error=b.p-(sk.pose[0]+r);
                moment+=r.length()*std::hypot(error.x,error.z)*90;
            }
            guide=std::min(guide,12/std::max(1.,moment));
        }
        for(int i=1;i<(int)nodes.size();i++){
            Node& b=nodes[i];auto& a=nodes[i-1];
            // Attached soft samples retain inertia, without a second
            // gravity load. Damping is relative to the moving pelvis.
            V d=b.p-a.p;
            double l=d.length();
            Constraint rod{d*(1/std::max(l,1e-9)),i,{1,-1}};
            if(i==1)rod.attach({root,root,0},0,-1);
            rod.bias=.35*(l-b.length)/h;
            insert(rod);
            // Subtract the authored second difference in the pelvis frame.
            // A straightness constraint would erase a curled rest shape.
            const double ratio=i==1?0:b.length/a.length;
            const Point socket=anchor(sk,b.rest);
            const V curve=i==1?V{}:sk.body.map(b.rest-a.rest-(a.rest-nodes[i-2].rest)*ratio);
            const V bend=i==1?b.p-socket.p:d-(a.p-nodes[i-2].p)*ratio-curve;
            double stiffness=(i==1?90:320)*elasticity,damping=(i==1?2:3)*loss;
            for(V axis:{X,Y,Z}){
                Constraint c{axis,i,{1,-1-ratio,ratio}};
                if(i==1)c.attach({socket,socket,0},0,-1);
                if(i==2)c.attach({root,root,0},0,ratio);
                if(i>1){
                    // The rotating rest curvature contributes a pure couple.
                    c.body=true;
                    for(int j=3;j<6;j++)c.jac[j]-=axis.dot(cross(sk.axes[j].dir,curve));
                }
                c.bias=axis.dot(bend)*stiffness/(damping+h*stiffness);
                c.soft=1/(h*(damping+h*stiffness));
                insert(c);
            }
            // Restore long bends gently. Scale both terms by mass so adding
            // samples does not stiffen the tail. The socket takes the reaction.
            if(i>1){
                V offset=b.p-socket.p;
                // Do not press the chain into the floor when a low pelvis
                // puts the authored reference below the contact surface.
                if(floorContact)offset.y=b.p.y-std::max(b.radius,socket.p.y);
                for(V axis:{X,Y,Z}){
                    Constraint c{axis,i};
                    c.attach({socket,socket,0},0,-1);
                    c.bias=axis.dot(offset)*k/(drag+h*k);
                    c.soft=b.w/(h*(drag+h*k));
                    insert(c);
                }
            }
            // Sweep the chain behind the hips before loading the seat.
            // Reaction goes through the socket; floor normals remain active.
            if(guide){
                const V behind=nodes[0].rest-Z*((b.rest-nodes[0].rest).length());
                Point target=anchor(sk,behind);
                for(V axis:{X,Z}){
                    Constraint c{axis,i};
                    c.attach({target,target,0},0,-1);
                    c.bias=axis.dot(b.p-target.p)*18;
                    c.soft=1/(h*guide*5);
                    insert(c);
                }
            }
            if(floorContact&&b.p.y-b.radius<.045)ground.push_back({i});
            auto contact=[&](Segment s,bool arm=false){
                V u=s.dir();
                double t=std::clamp((b.p-s.a.p).dot(u)/std::max(1e-12,u.dot(u)),0.,1.);
                V delta=b.p-s.at(t);
                double dist=delta.length(),gap=dist-s.radius-b.radius;
                if(gap>.045)return;
                depth=std::max(depth,-gap);
                Constraint c{dist>1e-9?delta*(1/dist):Y,i};
                c.attach(s,t,-1);
                c.arm=arm;c.unilateral=true;
                c.bias=gap>=0?gap/h:std::max(-.6,.22*gap/h);
                c.soft=.18;
                insert(c);
            };
            if(i>1)contact({p[0],p[1],.115});
            contact({p[2],p[2],p[2].radius});
            for(int side:{0,1}){
                int k=sk.hips[side],j=sk.shoulders[side],w=sk.wrists[side];
                if(i>1)contact({p[k],p[k+2],.085});
                contact({p[k+2],p[k+4],.058});
                if(!armContact)continue;
                contact({p[j],p[j+1],.052},true);
                contact({p[j+1],p[w],.049},true);
                contact({p[w],p[w+1],p[w+1].radius},true);
            }
        }
    }
    void solve(Row& v){
        for(auto& c:rows){
            double speed=c.bias+c.soft*c.lambda;
            if(c.body)speed+=c.project(v);
            for(int k=0;k<3&&c.end>k;k++)speed+=c.coeff[k]*c.n.dot(nodes[c.end-k].v);
            double dl=-speed*c.rate;
            if(c.unilateral)dl=std::max(dl,-c.lambda);
            c.lambda+=dl;
            if(c.body&&!prescribed)add(v,c.response,dl);
            for(int k=0;k<3&&c.end>k;k++){
                auto& b=nodes[c.end-k];
                b.v=b.v+c.n*(b.w*c.coeff[k]*dl);
            }
        }
        for(auto& f:ground){
            auto& b=nodes[f.id];
            double gap=b.p.y-b.radius;
            double bias=gap>0?gap/h:std::max(-.6,.24*gap/h);
            double dl=std::max(-f.lambda,-(b.v.y+bias)/b.w);
            f.lambda+=dl;b.v.y+=dl*b.w;
            V t=f.tangent-V{b.v.x,0,b.v.z}*(1/b.w);
            t=t*std::min(1.,(.35-.32*clearance)*f.lambda/std::max(1e-12,t.length()));
            b.v=b.v+(t-f.tangent)*b.w;f.tangent=t;
        }
    }
    void finish(const Skeleton& sk){
        nodes[0].p=anchor(sk,nodes[0].rest).p;
        for(size_t i=1;i<nodes.size();i++){
            auto& b=nodes[i];
            b.p=b.p+b.v*h;
            stretch=std::max(stretch,std::abs((b.p-nodes[i-1].p).length()-b.length));
            below=std::max(below,b.radius-b.p.y);
        }
        V reaction{};
        for(auto& c:rows){
            if(c.body&&!c.unilateral)reaction=reaction+V{c.jac[0],c.jac[1],c.jac[2]}*c.lambda;
            if(c.arm)armImpulse+=c.lambda;
        }
        rootImpulse+=reaction.length();
    }
};
} // namespace active
