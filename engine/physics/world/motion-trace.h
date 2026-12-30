#pragma once
// Optional observer of one host sample, including both native substeps.
// The first 17 triples are desired markers relative to the hip. The rest
// hold the strongest outward contribution per marker and mechanism:
// projected speed (or target displacement), source ID, physical magnitude.
// These are local sensitivities of the solved rows, not counterfactuals.
struct MotionTrace {
    enum Kind {Self,Floor,Stop,Band,Torque,Rate,Range,Speed,Landing,Power,Count};
    static constexpr int points=17,start=3*points;
    std::array<double,start+3*points*Count+4> data{};
    Row initialLow{},initialHigh{};
    Row requested{},clipped{},slowed{},beforeBand{},afterBand{},beforeLanding{};
    void frame(V home,double heading){
        double* p=data.data()+data.size()-4;
        p[0]=home.x;p[1]=home.y;p[2]=home.z;p[3]=heading;
    }
    void begin(){
        std::fill(data.begin()+start,data.end(),0.);
        clipped={};slowed={};
    }
    static int tag(const Skeleton& sk,int k){
        if(k<3)return k==2?0:1;
        const int i=k>=sk.hips[1];
        if(k>=sk.shoulders[i])return 2+i*3+std::min(k-sk.shoulders[i],2);
        const int j=k-sk.hips[i];
        return !j?14+i:8+3*i+(j>4?2:j>2?1:0);
    }
    template<class Solver>
    void capture(const Solver& a,const Matrix& inv,const Row& limit,const Row& target,
                 const Row& torque,const Row& soft,const Row& rate,const Row& low,const Row& high){
        const Skeleton& sk=a.now;
        Row blocked{},braking{};
        for(int j=6;j<N;j++){
            if(!a.animation||!a.animation->weight[j])continue;
            // Unfulfilled impulse of one additional unconstrained motor
            // iteration at the final velocity. Count only an active bound.
            const double d=(target[j]-a.v[j]-soft[j]*torque[j])*rate[j];
            if((d>0&&torque[j]>=high[j]-1e-10)||(d<0&&torque[j]<=low[j]+1e-10))
                blocked[j]=-d;
            braking[j]=(target[j]-beforeLanding[j])*rate[j];
        }
        // The neck pivot is a pose marker, not a massive contact point.
        Point neck{};
        neck.p=sk.pose[2];
        for(int j:{3,4,5,20,21,22}){
            const auto& axis=sk.axes[j];
            const V d=cross(axis.dir,neck.p-axis.origin);
            neck.J[0][j]=d.x;neck.J[1][j]=d.y;neck.J[2][j]=d.z;
        }
        for(int n=0;n<points;n++){
            const int side=n>7,part=(n+6)%7,k=sk.hips[side];
            // Head, then shoulder, elbow, wrist, palm, knee, ankle, toe.
            const int id=n==0?2:part<4?sk.shoulders[side]+part:k+(part==4?2:part==5?4:6);
            const Point& p=n==16?neck:sk.points[n==15?0:id];
            const Point& other=n&&part==6?sk.points[k+8]:p;
            const V desired{data[n*3],data[n*3+1],data[n*3+2]};
            V out=(p.p+other.p)*.5-sk.pose[0]-spin(desired,Y,data.back());
            const double error=out.length();
            if(error<1e-6)continue;
            out=out*(1/error);
            // The UI subtracts the hip centre. Common translation cancels.
            Row jac{};
            for(int j=3;j<N;j++)jac[j]=.5*(out.x*(p.J[0][j]+other.J[0][j])+
                out.y*(p.J[1][j]+other.J[1][j])+out.z*(p.J[2][j]+other.J[2][j]));
            auto keep=[&](Kind kind,int key,double speed,double value){
                double* record=data.data()+start+3*(n*Count+kind);
                if(speed>record[0]){
                    record[0]=speed;record[1]=key;record[2]=value;
                }
            };
            for(const auto& c:a.arms.rows)if(c.lambda>1e-8)
                keep(Self,c.pair,dot(jac,c.response)*c.lambda,c.lambda);
            for(const auto& c:a.contacts)if(c.lambda[1]>1e-8){
                double speed=0;
                for(int j=0;j<3;j++)speed+=dot(jac,c.response[j])*c.lambda[j];
                keep(Floor,tag(sk,c.index),speed,c.lambda[1]);
            }
            for(const auto& arc:a.envelope.arcs)if(arc.lambda)
                keep(Stop,arc.first,dot(jac,arc.response)*arc.lambda,-arc.lambda);
            for(int j=6;j<N;j++){
                if(limit[j]||blocked[j]||braking[j]){
                    const double response=dot(jac,inv[j]);
                    keep(Stop,j,response*limit[j],std::abs(limit[j]));
                    const double maxTorque=cap[joint(j)]*a.activation*a.strength(joint(j));
                    const bool budget=blocked[j]<0?high[j]<h*initialHigh[j]-1e-10:
                        low[j]>h*initialLow[j]+1e-10;
                    const Kind kind=budget?Power:std::abs(torque[j])/h>=maxTorque-1e-6?Torque:Rate;
                    keep(kind,j,response*blocked[j],std::abs(torque[j])/h);
                    keep(Landing,j,response*braking[j],std::abs(target[j]-beforeLanding[j]));
                }
                keep(Range,j,jac[j]*clipped[j],std::abs(clipped[j]));
                keep(Speed,j,jac[j]*slowed[j],std::abs(slowed[j]));
                const double recoil=afterBand[j]-beforeBand[j];
                keep(Band,j,jac[j]*recoil,std::abs(recoil));
            }
        }
    }
};
