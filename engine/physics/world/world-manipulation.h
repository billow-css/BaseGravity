#pragma once
// Included after Skeleton. Each constraint shares the inverse mass, motor
// limits, contact iterations and velocity state of the articulated body.
namespace active {
struct Manipulation {
    struct Constraint {
        Row jac{},response{};
        double speed,soft,bound,rate,lambda=0;
        Constraint(const Row& j,const Matrix& inv,double target,double loss,double limit):
            jac(j),speed(target),soft(loss),bound(limit){
            for(int k=0;k<N;k++)response[k]=dot(inv[k],j);
            rate=1/(dot(j,response)+soft);
        }
        void solve(Row& v){
            double step=(speed-dot(jac,v)-soft*lambda)*rate;
            double next=std::clamp(lambda+step,-bound,bound);
            add(v,response,next-lambda);lambda=next;
        }
    };
    struct Marker {
        int index;
        V target,offset;
        template<class Reader>void read(Reader& rd){
            rd>>index>>target;
            if(index<0||index>22)invalidState("body marker");
            if(index<2)rd>>offset;
        }
        // Output indices 0 and 1 are represented by the authored pelvis
        // and chest markers. 21 and 22 are the wrists, not palm centres.
        Point point(const Skeleton& s)const{
            const int k=index;
            if(k==3)return s.points[2];
            if(k==20)return s.points[0];
            if(k>=21)return s.points[s.wrists[k-21]];
            Point p{};
            if(k<3){
                p=s.points[k?1:0];
                p.p=k==2?s.pose[2]:k?s.pose[20]+s.chest.map(offset):s.pose[0]+s.body.map(offset);
            }else{
                int i=(k-4)/8,l=(k-4)%8;
                if(l<3)return s.points[s.hips[i]+2*l];
                if(l>=4)return s.points[l==6?s.wrists[i]+1:s.shoulders[i]+l-4];
                p.p=s.pose[k];
                p.J[0][0]=p.J[1][1]=p.J[2][2]=1;
            }
            // Virtual markers have no mass. Differentiate their rigid
            // offsets without inventing additional collision particles.
            auto set=[&](int j){
                auto& axis=s.axes[j];
                V d=cross(axis.dir,p.p-axis.origin);
                p.J[0][j]=d.x;p.J[1][j]=d.y;p.J[2][j]=d.z;
            };
            for(int j:{3,4,5})set(j);
            if(k==1||k==2)for(int j:{20,21,22})set(j);
            if(k>=4){
                int i=(k-4)/8;
                set(swivel(i));
                for(int j=6+7*i;j<=10+7*i;j++)set(j);
            }
            return p;
        }
        // Only ancestor angular velocities contribute to the selected
        // segment. Clavicle motion translates the socket without turning it.
        Axes orientation(const Skeleton& s,std::array<Row,3>* jac=nullptr)const{
            auto use=[&](int j){
                if(!jac)return;
                V axis=s.axes[j].dir;
                (*jac)[0][j]=axis.x;(*jac)[1][j]=axis.y;(*jac)[2][j]=axis.z;
            };
            for(int j:{3,4,5})use(j);
            if(index==0||index==20)return s.body;
            int i=index>=21?index-21:(index-4)/8,l=index>=21?6:(index-4)%8;
            if(index>=4&&l<4){
                int start=6+7*i;
                use(swivel(i));use(start);use(start+1);
                if(!l)return s.thighFrame[i];
                use(start+2);
                if(l==1)return s.shinFrame[i];
                use(start+3);use(start+4);return s.footFrame[i];
            }
            for(int j:{20,21,22})use(j);
            if(index<=2)return s.chest;
            if(index==3){
                for(int j:{25,26,27})use(j);
                return s.head;
            }
            use(23+i);use(11+7*i);use(extra(i)+2);
            if(l==4)return s.humerus[i];
            use(12+7*i);
            if(l==5)return s.forearm[i];
            use(extra(i)+3);use(extra(i)+4);return s.palmFrame[i];
        }
    };
    std::vector<Marker> pins;
    std::vector<Constraint> rows;
    bool turning=false;
    int frozen=0;
    Marker pivot{};
    Axes initial{},goal{};
    void clear(){pins.clear();rows.clear();turning=false;frozen=0;}
    template<class Reader>void read(Reader& rd,const Skeleton& s){
        int count;bool turn;
        rd>>count>>turn>>frozen;
        if(frozen<0||frozen>255)invalidState("frozen groups");
        if(count<0||count>23)invalidState("pin count");
        pins.resize(count);
        for(auto& pin:pins)pin.read(rd);
        if(turn){
            int old=pivot.index;
            pivot.read(rd);
            bool begin;Axes delta;
            rd>>begin>>delta.x>>delta.y;delta.z=cross(delta.x,delta.y);
            if(std::abs(delta.x.length()-1)>.001||std::abs(delta.y.length()-1)>.001||
               std::abs(delta.x.dot(delta.y))>.001)invalidState("turn axes");
            if(begin||!turning||pivot.index!=old)initial=pivot.orientation(s);
            goal={delta.map(initial.x),delta.map(initial.y),delta.map(initial.z)};
        }
        turning=turn;
    }
    // Hard stops can truncate the last angular increment. Remove only
    // the common translation error of suspended anchors, without adding
    // a release velocity, changing any joint angle or crossing the floor.
    bool stabilize(const Skeleton& s,Row& q)const{
        if(pins.empty())return false;
        V shift{};
        for(const auto& m:pins)shift=shift+(m.target-m.point(s).p);
        shift=shift*(1./pins.size());
        const double distance=shift.length();
        if(distance<1e-6)return false;
        shift=shift*std::min(1.,.006/distance);
        for(auto& b:s.points){
            const double clearance=b.p.y-b.radius;
            if(clearance<.001)return false;
            shift.y=std::max(shift.y,-clearance);
        }
        q[0]+=shift.x;q[1]+=shift.y;q[2]+=shift.z;
        return true;
    }
    static V error(Axes a,Axes b){
        V v=cross(a.x,b.x)+cross(a.y,b.y)+cross(a.z,b.z);
        double sine=v.length(),cosine=a.x.dot(b.x)+a.y.dot(b.y)+a.z.dot(b.z)-1;
        if(sine<1e-7&&cosine<0){
            // At pi the skew part vanishes. Recover the axis from I + R.
            for(V d:{a.x+b.x,a.y+b.y,a.z+b.z})if(d.dot(d)>v.dot(v))v=d;
            return v*(3.141592653589793/v.length());
        }
        return v*(std::atan2(sine,cosine)/std::max(1e-12,sine));
    }
    void prepare(const Skeleton& s,const Matrix& inv){
        rows.clear();
        auto block=[&](const std::array<Row,3>& J,V gap,double gain,double speed,double soft,double cap){
            V v=gap*std::min(gain,speed/std::max(gap.length(),1e-10));
            rows.emplace_back(J[0],inv,v.x,soft,cap*h);
            rows.emplace_back(J[1],inv,v.y,soft,cap*h);
            rows.emplace_back(J[2],inv,v.z,soft,cap*h);
        };
        if(turning){
            Point p=pivot.point(s);
            block(p.J,pivot.target-p.p,22,3,.0008,s.mass*30);
            std::array<Row,3> jac{};
            Axes actual=pivot.orientation(s,&jac);
            block(jac,error(actual,goal),18,8,.035,180);
        }
        for(const auto& m:pins){
            Point p=m.point(s);
            block(p.J,m.target-p.p,.22/h,2.5,.00004,s.mass*130);
        }
    }
};
}
