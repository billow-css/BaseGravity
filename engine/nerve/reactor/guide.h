// Transient velocity constraints. All impulses go through the articulated
// inverse mass and the same iterations as contacts and joint stops.
namespace active {
struct Guide {
    struct Channel {
        double aim=0,speed=0,bound=0,soft=0,weight=0,lambda=0,rate=0,bias=0;
        Row response{};
        const Row* jac=nullptr;
    };
    Channel row[N+6];
    int active[N+6]{},count=0;
    bool flight=false,previous=false;
    int both=0;
    double force=0,moment=0,palmForce=0,load[2]{};
    void reset(bool take){
        for(int i=0;i<count;i++)row[active[i]]={};
        count=0;flight=take;
    }
    void prepare(const Skeleton& s,const Matrix& inv,const Row& q){
        for(int i=0;i<count;i++){
            const int j=active[i];
            auto& r=row[j];
            r.lambda=0;
            double x,den;
            if(j<N){
                x=q[j];r.response=inv[j];den=inv[j][j];
            }else{
                const auto& p=s.points[s.wrists[(j-N)/3]+1];
                int k=(j-N)%3;
                x=k==0?p.p.x:k==1?p.p.y:p.p.z;
                r.jac=&p.J[k];
                for(int a=0;a<N;a++)r.response[a]=dot(inv[a],*r.jac);
                den=dot(*r.jac,r.response);
            }
            r.rate=1/(den+r.soft);
            const double vmax=j<3||j>=N?6:14;
            r.bias=std::clamp(r.speed+32*(r.aim-x),-vmax,vmax);
            r.aim+=r.speed*h;
        }
    }
    void solve(Row& v){
        for(int i=0;i<count;i++){
            int j=active[i];
            auto& r=row[j];
            if(!r.bound)continue;
            const double speed=j<N?v[j]:dot(*r.jac,v);
            const double trial=r.lambda+r.rate*(r.bias-speed-r.soft*r.lambda);
            const double next=std::clamp(trial,-r.bound,r.bound);
            add(v,r.response,next-r.lambda);
            r.lambda=next;
        }
    }
    void finish(const Skeleton& sk,const WorldContacts* scene){
        double f=0,m=0,p=0;
        for(int i=0;i<count;i++){
            int j=active[i];
            double t=row[j].lambda/h;
            (j<3?f:j<N?m:p)+=t*t;
        }
        force=std::max(force,std::sqrt(f));moment=std::max(moment,std::sqrt(m));
        palmForce=std::max(palmForce,std::sqrt(p));
        if(!scene)return;
        bool pair=true;
        for(int i:{0,1}){
            double support=0;
            const int id=sk.wrists[i]+1;
            for(const auto& c:scene->planes)if(c.fixed&&c.normal.y>.7){
                // Attribute only the share applied to the palm endpoint.
                const double share=(c.first==id?1-c.t:0)+(c.second==id?c.t:0);
                support+=c.n.lambda*c.normal.y*share/h;
            }
            pair=pair&&support>15;
            load[i]=std::max(load[i],support);
        }
        if(pair)both++;
    }
};
}
