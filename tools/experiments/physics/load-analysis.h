#pragma once
#include "../../../engine/physics/world/support-control.h"
#include "load-state.h"

namespace transfer {
enum Decision { Off, Waiting, Passive, Transient, Outside, Friction, MotionLimit,
    Keep, Partial, Unload, Uncertain, Assisted, RateLimit, NoGround, PowerLimit };
enum { Foot0=Groups, Foot1 };
struct Report {
    Decision state=Off;
    int from=Feet,to=Hip;
    double measured=0,received=0,geometric=-1,minimum=-1,maximum=-1;
    double available=-1,request=-1,margin=-1,net=0,expected=-1,residual=-1;
    int separation=-1;
    Row torque{};
    bool hasTrial()const{return state==Partial||state==Unload||state==Keep;}
    Report done(Decision next)const{Report r=*this;r.state=next;return r;}
};
inline int tag(const Pad& p,bool split){
    return split&&p.group==Feet?Foot0+p.side:int(p.group);
}
struct Body {
    std::array<Expr,N> motor{},velocity{};
    std::vector<Expr> costs;
    void restrict(Reactions& r,const Dynamics& a,const Sensors& s,int point,V grip,bool relaxed=false,int remove=-1){
        auto& lp=r.lp;
        Matrix m{};Row rhs{},free=a.v,loT{},hiT{};
        Skeleton future;
        a.linearize(grip,std::max(0,point),future,m,rhs);
        const Matrix inv=inverse(m);
        for(int i=0;i<N;i++)free[i]+=dot(inv[i],rhs)*h;
        const double scale=a.motorBounds(free,loT,hiT);
        add(rhs,s.boundary,1);
        // Internal contacts keep their previous impulse estimate. They
        // may affect articulation but cannot add external support.
        for(const auto& c:a.arms.rows)add(rhs,c.jac,c.lambda/h);
        std::array<Expr,N> drive{};
        for(int i=0;i<N;i++){
            drive[i]=rhs[i];
            if(i<6)continue;
            double maxT=cap[joint(i)];
            const double low=relaxed?-maxT:loT[i]*scale,high=relaxed?maxT:hiT[i]*scale;
            motor[i]=lp.variable(high-low,low);
            lp.below(motor[i],high);
            drive[i].plus(motor[i],1);
            costs.push_back((motor[i]-a.motor[i])*(1/maxT));
        }
        int k=0;
        for(const auto& p:s.pads){
            const auto& b=a.now.points[p.index];
            for(int j=0;j<3;j++)for(int i=0;i<N;i++)drive[i].plus(r.contact[k][j],b.J[j][i]);
            costs.push_back((r.contact[k][1]-p.measured)*(1/s.weight));
            k++;
        }
        auto env=a.envelope;
        Row lower{},upper{};
        // Include the passive joint impulse once in the predicted velocity.
        auto predicted=free;
        env.prepare(a.q,inv,lower,upper,predicted,a.activation);
        for(int i=0;i<N;i++){
            velocity[i]=a.v[i]+(predicted[i]-free[i]);
            for(int j=0;j<N;j++)velocity[i].plus(drive[j],h*inv[i][j]);
            if(i>=6)lp.range(velocity[i],(lower[i]-a.q[i])/h,(upper[i]-a.q[i])/h);
        }
        auto project=[&](const Row& J){
            Expr e;
            for(int i=0;i<N;i++)e.plus(velocity[i],J[i]);
            return e;
        };
        if(env.enabled)for(const auto& arc:env.arcs)if(arc.rate)
            lp.below(project(arc.normal),arc.bound);
        for(const auto& p:s.pads)if(!p.excluded){
            const auto& sample=a.now.points[p.index];
            const auto& J=sample.J;
            double gap=sample.p.y-sample.radius;
            const double contactBias=gap>0?gap/h:std::max(-.6,.24*gap/h);
            if(tag(p,remove>=Groups)==remove){
                lp.below(project(J[1])*(-1),std::min(contactBias,0.));
                continue;
            }
            const auto& K=future.points[p.index].J;
            for(int j=0;j<3;j++){
                if(j!=1&&p.slip.length()>.035)continue;
                double bias=(dot(K[j],a.v)-dot(J[j],a.v))*1e6*h;
                lp.equal(project(J[j]),-bias-(j==1?contactBias:0.),j==1?.008:.035);
            }
        }
    }
};
inline Report evaluate(const Support& a,const Sensors& s,int point=-1,V grip={}){
    Report out;
    try{
        const double W=s.weight;
        const int target=a.posture.wanted;
        if(target==1||target==2){
            out.from=Feet;out.to=target==1?Hip:Knees;
        }else if(a.posture.current==1||s.history[Hip].confirmed){
            out.from=Hip;out.to=Feet;
        }else if(a.posture.current==2||s.history[Knees].confirmed){
            out.from=Knees;out.to=Feet;
        }else{out.from=Foot0;out.to=Foot1;}
        // Resting low poses report the cost of unloading their main support.
        if(a.posture.current==target&&target!=0)std::swap(out.from,out.to);
        const bool split=out.from>=Groups;
        if(split&&s.foot[0].filtered<s.foot[1].filtered)std::swap(out.from,out.to);
        auto channel=[&](int id){return id>=Groups?s.foot[id-Foot0]:s.history[id];};
        out.measured=channel(out.from).filtered;out.received=channel(out.to).filtered;
        if(!a.activation)return out.done(Passive);
        if(a.assist.x>1e-6)return out.done(Assisted);
        if(s.pads.empty())return out.done(NoGround);
        if(s.impactAge<.04)return out.done(Transient);
        const Demand d=s.demand(a,point,grip);
        out.net=d.force.y;
        if(out.net<=0)return out.done(Outside);
        Footprint support;
        double excluded=0;
        Reactions r(d);
        Expr donor,receiver;
        for(auto p:s.pads){
            if(!p.excluded)support.samples.push_back(ground(p.at));
            else excluded+=p.measured;
            r.addPad(p,d.center);
            const int id=tag(p,split);
            if(id==out.from)donor.plus(r.contact.back()[1],1);
            if(id==out.to)receiver.plus(r.contact.back()[1],1);
        }
        if(excluded>.02*W||support.samples.empty())return out.done(Uncertain);
        support.build();out.margin=support.margin(d.cop());
        if(!channel(out.from).confirmed||!channel(out.to).confirmed)return out.done(Waiting);
        const double ft=.005*W,mt=ft*d.span;
        r.require(d,ft,mt);
        Range bound=capacity(r.lp,donor);
        if(bound.status==Unknown)return out.done(Uncertain);
        if(bound.status==Impossible){
            Reactions relaxed(d);
            for(auto p:s.pads){p.mu=2;p.slip={};relaxed.addPad(p,d.center);}
            relaxed.require(d,ft,mt);
            Values dummy{};
            auto test=Basis(relaxed.lp).maximize({},dummy);
            return out.done(test==Feasible?Friction:test==Impossible?Outside:Uncertain);
        }
        out.geometric=bound.min;
        const auto baseRows=r.lp.rows.size();
        const int baseSize=r.lp.size;
        Body body;body.restrict(r,a,s,point,grip);
        auto full=capacity(r.lp,donor);
        if(full.status==Unknown)return out.done(Uncertain);
        if(full.status==Impossible){
            r.lp.rows.resize(baseRows);r.lp.size=baseSize;
            Body relaxed;relaxed.restrict(r,a,s,point,grip,true);
            Values dummy{};
            auto test=Basis(r.lp).maximize({},dummy);
            return out.done(test==Feasible?PowerLimit:test==Impossible?MotionLimit:Uncertain);
        }
        out.minimum=full.min;out.maximum=full.max;
        // A zero reaction in the fixed contact mode is insufficient:
        // test a separate candidate with the donor removed, without
        // allowing its points to move through the ground.
        if(out.minimum<1e-5){
            Reactions freed(d);
            for(auto p:s.pads){
                if(tag(p,split)==out.from)p.excluded=true;
                freed.addPad(p,d.center);
            }
            freed.require(d,ft,mt);
            Body lift;lift.restrict(freed,a,s,point,grip,false,out.from);
            Values dummy{};
            out.separation=Basis(freed.lp).maximize({},dummy);
        }
        double total=0;
        for(int i=0;i<Groups;i++){
            total+=s.filtered[i];
            if(i==out.from||i==out.to||(split&&i==Feet))continue;
            if(s.filtered[i]>0)r.lp.equal(r.group[i],s.filtered[i],ft);
        }
        const double delta=d.force.y-total;
        auto plan=allocate(r.lp,donor,receiver,out.measured,out.received,delta,2*W*h,body.costs);
        if(plan.status!=Feasible)return out.done(plan.status==Impossible?RateLimit:Uncertain);
        out.available=plan.available;out.request=plan.request;
        out.expected=receiver.at(plan.candidate);
        out.residual=std::abs(r.force[1].at(plan.candidate)-out.net)/W;
        for(int j=6;j<N;j++)out.torque[j]=body.motor[j].at(plan.candidate);
        return out.done(out.available<.005*W?Keep:out.separation==Feasible?Unload:Partial);
    }catch(const std::exception&){return out.done(Uncertain);}
}
}
