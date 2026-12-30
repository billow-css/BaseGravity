#pragma once
// One-time projection of the live 1.x rig onto the fitted skeleton.
// The same packet initializes the main-thread instance and its worker.
// No position targets or additional forces survive the handoff.
template<class Input>
void importWorldPose(Support& a,Tail& tail,Input& in){
    struct Marker{V p,v;};
    std::array<Marker,19> marks;
    auto limited=[](V v,double cap){return v*(cap/std::max(cap,v.length()));};
    for(auto& m:marks){
        in>>m.p>>m.v;
        m.v=limited(m.v,5.);
    }
    auto& sk=a.now;
    const V root=(marks[3].p+marks[11].p)*.5;
    const V across=marks[3].p-marks[11].p,up=marks[0].p-root;
    a.q[0]=root.x;a.q[1]=root.y;a.q[2]=root.z;
    a.q[3]=std::atan2(-across.z,across.x);
    a.q[4]=std::atan2(across.y,std::hypot(across.x,across.z));
    a.q[5]=0;sk.build(a.s,a.q);
    a.q[5]=std::atan2(up.dot(sk.body.z),up.dot(sk.body.y));
    a.envelope.configure(in);a.envelope.bands=a.envelope.targets;
    // Seed flexion from the bend planes. A straight-leg start can land
    // on the wrong side of the knee stop after a long suspended pose.
    sk.build(a.s,a.q);
    auto unit=[](V d){return d*(1/std::max(1e-8,d.length()));};
    auto angle=[](V p,V q){return std::acos(std::clamp(p.dot(q),-1.,1.));};
    for(int side:{0,1}){
        const int k=3+8*side,j=6+7*side;
        V thigh=unit(marks[k+1].p-marks[k].p),shin=unit(marks[k+2].p-marks[k+1].p);
        const auto& b=sk.body;
        V hinge=cross(thigh,shin);
        if(hinge.length()>.12){
            hinge=unit(hinge);
            a.q[swivel(side)]=std::atan2(-hinge.dot(b.z),hinge.dot(b.x));
            a.q[j]=std::asin(std::clamp(hinge.dot(b.y),-1.,1.));
        }else a.q[j]=std::asin(std::clamp(thigh.dot(b.x),-1.,1.));
        a.envelope.projectGoal(a.q);
        const auto leg=b.turn(b.y,a.q[swivel(side)]);
        a.q[j+1]=std::atan2(thigh.dot(leg.z),-thigh.dot(leg.turn(leg.z,a.q[j]).y));
        a.q[j+2]=angle(thigh,shin);
        V upper=unit(marks[k+5].p-marks[k+4].p),fore=unit(marks[k+6].p-marks[k+5].p);
        const double sign=side?-1:1;
        const auto& c=sk.chest;
        a.q[23+side]=std::atan2(sign*upper.dot(c.x),-upper.dot(c.y));
        if(a.q[23+side]<-pi*.5)a.q[23+side]+=2*pi;
        const auto arm=c.turn(c.z,sign*a.q[23+side]);
        a.q[j+5]=std::atan2(upper.dot(arm.z),-upper.dot(arm.y));
        a.q[j+6]=angle(upper,fore);
        if(a.q[j+6]>.08){
            const auto basis=arm.turn(arm.x,-a.q[j+5]);
            a.q[extra(side)+2]=std::atan2(fore.dot(basis.x),fore.dot(basis.z));
        }
    }
    a.envelope.projectGoal(a.q);
    // Fit positions, then velocities, using the actual contact Jacobians.
    // Damping resolves unobservable roll around a straight limb.
    Row lower{},upper;
    a.envelope.bounds(lower,upper);
    double error=0;
    auto solve=[&](bool velocity){
        error=0;
        Matrix normal{};Row rhs{};
        auto sample=[&](const Point& p,int i){
            const V e=velocity?marks[i].v:marks[i].p-p.p;
            const double w=i==3||i==11?4.:(i<3?2.:1.);
            error+=w*e.dot(e);
            for(const auto& row:p.J)for(int j=0;j<N;j++)
                if(row[j]!=0)add(normal[j],row,w*row[j]);
            add(rhs,p.J[0],w*e.x);add(rhs,p.J[1],w*e.y);add(rhs,p.J[2],w*e.z);
        };
        for(int k:{0,1,2})sample(sk.points[k],k);
        for(int side:{0,1}){
            const int i=3+side*8,leg=sk.hips[side],arm=sk.shoulders[side];
            for(int k=0;k<3;k++)sample(sk.points[leg+2*k],i+k);
            // The two forefoot pads straddle the 1.x toe marker.
            Point toe=sk.points[leg+6];
            const Point& outer=sk.points[leg+8];
            toe.p=(toe.p+outer.p)*.5;
            for(int k=0;k<3;k++)for(int j=0;j<N;j++)toe.J[k][j]=(toe.J[k][j]+outer.J[k][j])*.5;
            sample(toe,i+3);
            for(int k=0;k<4;k++)sample(sk.points[arm+k],i+4+k);
        }
        if(!velocity)for(const auto& p:sk.points)if(p.p.y<p.radius){
            const double depth=p.radius-p.p.y;
            error+=4*depth*depth;
            add(rhs,p.J[1],4*depth);
            for(int j=0;j<N;j++)if(p.J[1][j]!=0)add(normal[j],p.J[1],4*p.J[1][j]);
        }
        for(int j=0;j<N;j++)normal[j][j]+=.008;
        // Solve within the angular stops, so a saturated hip cannot keep
        // absorbing the residual while the rest of the leg stands still.
        Row step{};
        if(velocity){
            const auto inv=inverse(normal);
            for(int j=0;j<N;j++)step[j]=dot(inv[j],rhs);
        }else for(int pass=0;pass<24;pass++){
            for(int i=0;i<N;i++){
                const int j=(pass&1)?N-1-i:i;
                const double s=step[j]+(rhs[j]-dot(normal[j],step))/normal[j][j];
                step[j]=j<6?s:std::clamp(s,lower[j]-a.q[j],upper[j]-a.q[j]);
            }
        }
        return step;
    };
    double best=1e30;Row fitted=a.q;
    const auto seed=a.q;
    for(int n=0;n<36;n++){
        if(n==18){
            if(best<.018)break;
            // The same bent hip can put the clamped seed on either
            // side of the pelvis. Try the leg's neutral branch too.
            a.q=seed;
            for(int i:{0,1}){
                const int j=6+7*i;
                a.q[j]=a.q[swivel(i)]=0;
                a.q[j+1]=.5;
                a.q[j+2]=1.;
            }
        }
        sk.build(a.s,a.q);
        const Row step=solve(false);
        if(error<best){best=error;fitted=a.q;}
        for(int j=0;j<N;j++){
            const double maxStep=j<3?.06:.38;
            a.q[j]+=.85*std::clamp(step[j],-maxStep,maxStep);
        }
        a.envelope.projectGoal(a.q);
        if(dot(step,step)<1e-9){if(n<18)n=17;else break;}
    }
    a.q=fitted;sk.build(a.s,a.q);
    double lift=0;
    for(const auto& p:sk.points)lift=std::max(lift,p.radius-p.p.y);
    a.q[1]+=lift;sk.build(a.s,a.q);
    a.v=solve(true);
    for(int j=0;j<N;j++){
        const double speed=j<3?5.:8.;
        a.v[j]=std::clamp(a.v[j],-speed,speed);
    }
    for(size_t i=0;i<tail.nodes.size();i++){
        auto& node=tail.nodes[i];V p,v;in>>p>>v;
        if(!i){node.p=tail.anchor(sk,node.rest).p;continue;}
        const V prev=tail.nodes[i-1].p;
        V d=p-prev;
        if(d.length()<1e-8)d=sk.body.map(node.rest-tail.nodes[i-1].rest);
        const double l=node.length,y=std::clamp(std::max(d.y*l/d.length(),node.radius-prev.y),-l,l);
        V flat{d.x,0,d.z};
        if(flat.length()<1e-8)flat=Z*(-1);
        node.p=prev+Y*y+flat*(std::sqrt(std::max(0.,l*l-y*y))/flat.length());
        node.v=limited(v,4.);
    }
}
