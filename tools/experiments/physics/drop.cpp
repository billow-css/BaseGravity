// K6.3: position projections, moving anatomical frames, no world pose targets.
#include "../../../engine/physics/world/vector3.h"
#include <algorithm>
#include <iomanip>
#include <iostream>
#include <vector>

constexpr double dt=1./240,rad=3.141592653589793/180;
V cross(V a,V b){return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
V unit(V v){return v*(1/std::max(1e-12,v.length()));}
V reject(V v,V axis){return v-axis*v.dot(axis);}
V swing(V a,V b,V v){
    V k=cross(a,b);
    double c=a.dot(b);
    if(c<-.99999){
        V n=unit(cross(a,std::abs(a.x)<.8?V{1,0,0}:V{0,1,0}));
        return n*(2*n.dot(v))-v;
    }
    return v+cross(k,v)+cross(k,cross(k,v))*(1/(1+c));
}
struct Node {
    V rest,p,last,v,friction;
    double w,r,normal;
};
struct Link {int a,b;double length,damping=0;};
struct Limb {int a,b,c,d;bool leg;};
struct Frame {
    V x,y,z;
    Frame(V side,V up){
        x=unit(side);z=unit(cross(x,up));y=cross(z,x);
    }
    V map(const Frame& old,V v)const{return x*old.x.dot(v)+y*old.y.dot(v)+z*old.z.dot(v);}
};
struct Rig {
    std::vector<Node> q;
    std::vector<Link> bones;
    std::vector<Limb> limbs;
    int waist,neck,head,pelvis,chest,tail;
    double hingeError=0,coneError=0;
    bool measure=false;
    Frame basis(bool leg,bool rest){
        auto at=[&](int i){return rest?q[i].rest:q[i].p;};
        V a=at(limbs[leg?2:0].a),b=at(limbs[leg?3:1].a);
        V side=a-b,mid=(a+b)*.5,up=leg?at(waist)-mid:mid-at(waist);
        if(cross(side,up).length()<1e-7)
            side=cross(up,leg?mid-at(pelvis):at(chest)-at(waist));
        return Frame(side,up);
    }
    void distance(Link l){
        auto& a=q[l.a];auto& b=q[l.b];
        V d=a.p-b.p;
        double len=d.length();
        if(len<1e-10)return;
        V j=d*((l.length-len)/(len*(a.w+b.w)));
        a.p=a.p+j*a.w;b.p=b.p-j*b.w;
    }
    void chord(int a,int b,double low,double high){
        double d=(q[a].p-q[b].p).length();
        if(d<low||d>high)distance({a,b,std::clamp(d,low,high)});
    }
    void cone(int a,int b,V axis,double limit){
        auto& u=q[a];auto& v=q[b];
        V d=v.p-u.p,t=unit(d);
        double c=t.dot(axis);
        if(c>=std::cos(limit))return;
        if(measure){
            double excess=std::acos(std::clamp(c,-1.,1.))-limit;
            coneError=std::max(coneError,excess);
            return;
        }
        V tangent=reject(t,axis);
        if(tangent.length()<1e-8)tangent=cross(axis,std::abs(axis.x)<.8?V{1,0,0}:V{0,1,0});
        V goal=axis*std::cos(limit)+unit(tangent)*std::sin(limit);
        V j=(goal*d.length()-d)*(.20/(u.w+v.w));
        u.p=u.p-j*u.w;v.p=v.p+j*v.w;
    }
    // Angular gradient uses both segments. Moving only the distal end
    // can make a contact rotate the reference segment in the same direction.
    void bendRow(int ia,int ib,int ic,V u,V v,V target){
        auto& a=q[ia];auto& b=q[ib];auto& c=q[ic];
        V axis=unit(cross(v,target));
        V g1=cross(axis,u)*(1/std::max(.001,(b.p-a.p).length()));
        V g2=cross(axis,v)*(1/std::max(.001,(c.p-b.p).length()));
        V mid=g1+g2;
        double w=a.w*g1.dot(g1)+b.w*mid.dot(mid)+c.w*g2.dot(g2);
        double angle=std::acos(std::clamp(v.dot(target),-1.,1.));
        double j=.65*std::min(.15,angle)/std::max(w,1e-8);
        a.p=a.p+g1*(a.w*j);b.p=b.p-mid*(b.w*j);c.p=c.p+g2*(c.w*j);
    }
    void limb(Limb l,const Frame& f,const Frame& rest){
        auto& a=q[l.a];auto& b=q[l.b];auto& c=q[l.c];auto& d=q[l.d];
        V base=f.map(rest,unit(b.rest-a.rest));
        cone(l.a,l.b,base,(l.leg?120:140)*rad);
        V u=unit(b.p-a.p),v=unit(c.p-b.p);
        V dir=f.map(rest,V{0,0,l.leg?-1.:1.});
        V bend=unit(swing(base,u,unit(reject(dir,base))));
        double angle=std::atan2(v.dot(bend),v.dot(u));
        double allowed=std::clamp(angle,-4*rad,(l.leg?150:145)*rad);
        V target=u*std::cos(allowed)+bend*std::sin(allowed);
        // Allow five degrees off the hinge target before projecting.
        double diff=std::acos(std::clamp(v.dot(target),-1.,1.));
        if(measure)hingeError=std::max(hingeError,diff-5*rad);
        else if(diff>5*rad){
            V goal=target*std::cos(5*rad)+unit(reject(v,target))*std::sin(5*rad);
            bendRow(l.a,l.b,l.c,u,v,goal);
        }
        V shin=unit(c.p-b.p),tip=unit(d.p-c.p);
        double neutral=std::acos(std::clamp(unit(c.rest-b.rest).dot(unit(d.rest-c.rest)),-1.,1.));
        double current=std::acos(std::clamp(shin.dot(tip),-1.,1.));
        double range=(l.leg?36:55)*rad;
        double limit=std::clamp(current,neutral-range,neutral+range);
        if(measure)coneError=std::max(coneError,std::abs(current-limit));
        else if(limit!=current){
            V goal=shin*std::cos(limit)+unit(reject(tip,shin))*std::sin(limit);
            bendRow(l.b,l.c,l.d,shin,tip,goal);
        }
    }
    void joints(){
        Frame hi=basis(false,false),lo=basis(true,false),hi0=basis(false,true),lo0=basis(true,true);
        for(auto l:limbs)limb(l,l.leg?lo:hi,l.leg?lo0:hi0);
        cone(neck,head,hi.map(hi0,unit(q[head].rest-q[neck].rest)),52*rad);
        // Waist flexion uses the hip midpoint as a virtual proximal
        // endpoint. Split its gradient equally over both hips.
        auto& l=q[limbs[2].a];auto& r=q[limbs[3].a];
        auto& w=q[waist];auto& n=q[neck];
        V base=w.p-(l.p+r.p)*.5,spine=n.p-w.p;
        V u=unit(base),v=unit(spine);
        double excess=std::acos(std::clamp(u.dot(v),-1.,1.))-55*rad;
        if(measure)coneError=std::max(coneError,excess);
        else if(excess>0){
            V axis=unit(cross(v,u));
            V g=cross(axis,u)*(1/std::max(.001,base.length()));
            V h=cross(axis,v)*(1/std::max(.001,spine.length()));
            V mid=g+h;
            double inv=.25*(l.w+r.w)*g.dot(g)+w.w*mid.dot(mid)+n.w*h.dot(h);
            double j=.7*excess/std::max(1e-8,inv);
            l.p=l.p+g*(.5*l.w*j);r.p=r.p+g*(.5*r.w*j);
            w.p=w.p-mid*(w.w*j);n.p=n.p+h*(n.w*j);
        }
        for(int i=0;i<2;i++){
            int a=limbs[i].a;
            cone(waist,a,lo.map(lo0,unit(q[a].rest-q[waist].rest)),58*rad);
        }
        if(tail>=0){
            if(!measure)for(int i=tail+2;i<int(q.size());i++){
                double span=(q[i].rest-q[i-2].rest).length();
                chord(i-2,i,span*.87,span*1.15);
            }
        }
    }
    void dampBend(int ia,int ib,int ic){
        auto& a=q[ia];auto& b=q[ib];auto& c=q[ic];
        V u=b.p-a.p,v=c.p-b.p;
        V axis=unit(cross(u,v));
        V ga=cross(axis,u)*(1/std::max(1e-8,u.dot(u)));
        V gc=cross(axis,v)*(1/std::max(1e-8,v.dot(v)));
        V gb=(ga+gc)*(-1);
        double speed=ga.dot(a.v)+gb.dot(b.v)+gc.dot(c.v);
        double inv=a.w*ga.dot(ga)+b.w*gb.dot(gb)+c.w*gc.dot(gc);
        double j=-.12*speed/std::max(inv,1e-8);
        a.v=a.v+ga*(a.w*j);b.v=b.v+gb*(b.w*j);c.v=c.v+gc*(c.w*j);
    }
    void ground(Node& n,double mu){
        // Project cumulative normal and tangent impulses, including unloading.
        double next=std::max(0.,n.normal+(n.r-n.p.y)/n.w);
        n.p.y+=(next-n.normal)*n.w;
        n.normal=next;
        V t=n.friction+(n.last-n.p)*(1/n.w);t.y=0;
        double mag=t.length();
        if(mag>mu*next)t=t*(mu*next/mag);
        n.p=n.p+(t-n.friction)*n.w;
        n.friction=t;
    }
};
int main(){
    Rig s;
    int n,m;
    double mu;
    if(!(std::cin>>n>>m>>mu>>s.waist>>s.neck>>s.head>>s.pelvis>>s.chest>>s.tail)
       ||n<21||n>512||m<1||m>4096||mu<0)return 1;
    auto valid=[&](int i){return i>=0&&i<n;};
    for(int i:{s.waist,s.neck,s.head,s.pelvis,s.chest})if(!valid(i))return 1;
    if(s.tail>=0&&!valid(s.tail))return 1;
    s.q.resize(n);
    double mass=0;
    for(auto& a:s.q){
        double kg;
        if(!(std::cin>>a.rest>>a.p>>a.v>>kg>>a.r)||kg<=0||a.r<=0)return 2;
        a.w=1/kg;mass+=kg;
    }
    for(int i=0;i<m;i++){
        int a,b;double damping;
        if(!(std::cin>>a>>b>>damping)||!valid(a)||!valid(b)||a==b||damping<0||damping>1)return 3;
        s.bones.push_back({a,b,(s.q[a].rest-s.q[b].rest).length(),damping});
    }
    s.limbs.resize(4);
    for(auto& l:s.limbs)
        if(!(std::cin>>l.a>>l.b>>l.c>>l.d>>l.leg)||!valid(l.a)||!valid(l.b)||!valid(l.c)||!valid(l.d))return 4;
    std::cout<<std::setprecision(12);
    double stretch=0,penetration=0,late=0,support=0,first=-1,slide=0,fallError=0;
    V start{},vel{},anchor{},earlyAnchor{};
    double earlySlide=0,earlySpeed=0;
    for(auto& a:s.q){start=start+a.p*(1/a.w/mass);vel=vel+a.v*(1/a.w/mass);}
    for(int i=0;i<3600;i++){
        for(auto& a:s.q){
            a.last=a.p;a.v.y-=9.81*dt;a.p=a.p+a.v*dt;
            a.normal=0;a.friction={};
        }
        s.measure=false;
        for(int k=0;k<160;k++){
            s.joints();
            for(auto l:s.bones)s.distance(l);
            for(auto& a:s.q)s.ground(a,mu);
            if(k==79){
                double residual=0;
                for(auto l:s.bones)
                    residual=std::max(residual,std::abs((s.q[l.a].p-s.q[l.b].p).length()-l.length));
                if(residual<.0008)break;
            }
        }
        s.measure=true;s.joints();
        for(auto l:s.bones){
            double e=std::abs((s.q[l.a].p-s.q[l.b].p).length()-l.length);
            stretch=std::max(stretch,e);
        }
        V center{};
        double reaction=0;
        for(auto& a:s.q){
            a.v=(a.p-a.last)*(1/dt);
            center=center+a.p*(1/a.w/mass);
            reaction+=a.normal/(dt*dt);
            if(!std::isfinite(a.v.length()))return 5;
            penetration=std::max(penetration,a.r-a.p.y);
            if(i>=2280&&i<2400)earlySpeed=std::max(earlySpeed,a.v.length());
            if(i>=3480)late=std::max(late,a.v.length());
            if(i%16==15)std::cout<<a.p.x<<" "<<a.p.y<<" "<<a.p.z<<" ";
        }
        // Viscous pair damping vanishes for uniform translation.
        for(auto l:s.bones){
            auto& a=s.q[l.a];auto& b=s.q[l.b];
            V j=(a.v-b.v)*(l.damping/(a.w+b.w));
            a.v=a.v-j*a.w;b.v=b.v+j*b.w;
        }
        for(auto l:s.limbs)s.dampBend(l.a,l.b,l.c);
        // Damp long-wavelength tail motion relative to its dynamic base.
        if(s.tail>=0)for(int j=s.tail+1;j<n;++j){
            auto& a=s.q[j];auto& b=s.q[s.pelvis];
            V impulse=(a.v-b.v)*((1-std::exp(-6*dt))/(a.w+b.w));
            a.v=a.v-impulse*a.w;b.v=b.v+impulse*b.w;
        }
        if(i%16==15)std::cout<<"\n";
        if(first<0&&reaction>1e-6)first=(i+1)*dt;
        if(first<0)fallError=std::max(fallError,std::abs(center.y-start.y-vel.y*(i+1)*dt+4.905*dt*dt*(i+1)*(i+2)));
        if(i==2280)earlyAnchor=center;
        if(i>=2280&&i<2400)earlySlide=std::max(earlySlide,std::hypot(center.x-earlyAnchor.x,center.z-earlyAnchor.z));
        if(i==3480)anchor=center;
        if(i>=3480){
            slide=std::max(slide,std::hypot(center.x-anchor.x,center.z-anchor.z));
            support+=reaction/(120*mass*9.81);
        }
    }
    std::cout<<first<<" "<<fallError<<" "<<stretch<<" "<<penetration<<" "<<s.hingeError/rad<<" "
             <<s.coneError/rad<<" "<<late<<" "<<slide<<" "<<support<<" "<<earlySlide<<" "<<earlySpeed<<"\n";
}
