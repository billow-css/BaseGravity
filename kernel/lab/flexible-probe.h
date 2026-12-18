#pragma once
#include "flexible.h"

struct FlexStats {
    double error=0,overlap=0,late=0;
    void step(Flex& f,int i,int iterations=48,int hz=rate){
        double dp=f.advance(iterations);
        check(dp<1e-9,"flex momentum",i);
        error=std::max(error,dp);
        for(auto& r:f.rows)if(r.mu>=0){
            double gap=r.gap+f.dt*(f.speed(r.a).y-f.speed(r.b).y);
            check(gap>-.0002 && r.j>=0 && std::abs(r.t)<=r.mu*r.j+1e-12,"flex contact",i);
            overlap=std::max(overlap,-gap);
        }
        if(i>=hz*15/4)for(auto& b:f.bodies)
            late=std::max(late,std::hypot(b.v.x,b.v.y));
    }
};

static void chainProbe(FlexStats& stats,bool ear,bool ramp=false,bool substep=false){
    const int hz=substep?240:rate;
    const int hold=hz/rate;
    Flex f(1./hz);
    Vec base{0,ear?.25:.025},stride=ear?Vec{0,.04}:Vec{.04,0};
    int root=f.add(2,base);
    for(int j=1;j<=5;++j)f.add(.04,base+stride*j);
    int hand=ear?-1:f.add(.12,{.16,.125});
    double reaction=0,tip=0,press=0,ground=0,move=0;
    for(int i=0;i<4*hz;++i){
        int frame=i/hold;
        bool active=frame>=rate && frame<2*rate;
        f.start();
        f.load(root,{0,19.6});
        f.link({root},{-1,base},{},500,60);
        int first=int(f.rows.size());
        for(int j=1;j<=5;++j)f.link({j},{j-1},stride,400,6);
        int palm=-1,floor=-1;
        if(ear){
            if(active)f.load(5,{2,0});
        }else{
            f.load(hand,{0,1.176});
            double t=active?std::min(1.,(frame-rate)*4./rate):0;
            double s=ramp?t*t*(3-2*t):double(active);
            f.link({hand},{-1,{.16+.02*s,.125-.08*s}},{},200,10);
            palm=f.contact(hand,4,.05,.5);
            floor=int(f.rows.size());
            for(int j=1;j<=5;++j)f.contact(j,-1,.025,.04);
        }
        stats.step(f,i,128,hz);
        if(i==hz*2-1){
            reaction=std::abs(f.rows[first].j)*hz;
            tip=f.bodies[ear?5:4].p.x-(ear?0:.16);
            move=f.bodies[root].p.x;
            if(!ear){
                press=f.rows[palm].j*hz;
                for(int j=0;j<5;++j)ground+=f.rows[floor+j].j*hz;
                near(ground,press+1.96,.01,"tail floor load");
            }
        }
    }
    check(move>.0001 && tip>move && reaction>.1,"chain feedback");
    if(ear){
        near(reaction,2,.01,"ear root load");
        near(f.bodies[5].p.x,0,.0001,"ear recovery");
        std::cout<<"\"ear_N\":"<<reaction<<",\"ear_mm\":"<<tip*1000;
    }else{
        near(press,6,.01,"hand load");
        check(f.bodies[hand].p.y-f.bodies[4].p.y>.09,"hand clear");
        if(substep){
            near(reaction,.34,.04,"fixed substep reaction");
            std::cout<<",\"fixed_root_N\":"<<reaction;
            return;
        }
        if(ramp){
            std::cout<<",\"ramp_root_N\":"<<reaction;
            return;
        }
        std::cout<<",\"hand_N\":"<<press<<",\"floor_N\":"<<ground
                 <<",\"tail_root_N\":"<<reaction<<",\"tail_mm\":"<<tip*1000;
    }
}

// Three unit-width strips, supported at the skin. Compression and shear
// reach the next strip only through the corresponding unilateral contacts.
static void stripProbe(FlexStats& stats,int n,double mu,bool report){
    Flex f(1./rate);
    int width=n+1;
    auto index=[&](int layer,int j){return layer*width+j;};
    auto area=[&](int j){return (j==0||j==n?.5:1.)/n;};
    double mass=0;
    for(int layer=0;layer<3;++layer)for(int j=0;j<=n;++j){
        double m=area(j)*(layer==0?1.:layer==1?.3:.2);
        mass+=m;
        f.add(m,{double(j)/n,.1+.01*layer});
    }
    near(mass,1.5,1e-12,"strip mass");
    double slip=0,inner=0,skin=0,support=0,normal=0,shear=0;
    for(int i=0;i<4*rate;++i){
        bool active=i>=rate && i<rate*2;
        f.start();
        for(int j=0;j<=n;++j){
            double a=area(j);
            f.link({j},{-1,{double(j)/n,.1}},{},1200*a,70*a);
            if(active)f.load(index(2,j),{1.5*a,-3*a});
            for(int l=1;l<=2;++l){
                int id=index(l,j);
                // Horizontal return spring only, no vertical suspension.
                f.link({id},{-1,{double(j)/n,0}},{},40*a,6*a);
                f.rows.pop_back();
            }
        }
        for(int j=1;j<=n;++j)for(int l=0;l<=2;++l){
            int id=index(l,j);
            f.link({id},{id-1},{1./n,0},20*n,.15*n);
        }
        int start=int(f.rows.size());
        for(int j=0;j<=n;++j){
            f.contact(index(2,j),index(1,j),.01,mu);
            f.contact(index(1,j),j,.01,.6);
        }
        stats.step(f,i);
        if(i==2*rate-1){
            inner=f.bodies[index(1,n/2)].p.x-.5;
            slip=f.bodies[index(2,n/2)].p.x-.5-inner;
            skin=f.bodies[n/2].p.x-.5;
            for(int j=0;j<=n;++j){
                normal+=f.rows[start+2*j].j*rate;
                shear-=f.rows[start+2*j].t*rate;
            }
        }
        if(i==4*rate-1)for(int j=0;j<=n;++j)support+=f.rows[4*j+1].j*rate;
    }
    near(support,14.7,.005,"strip weight");
    near(normal,4.96,.005,"lining pressure");
    if(mu==0){
        near(inner,0,1e-9,"isolated lining");
        near(shear,0,1e-9,"frictionless lining");
    }else{
        check(inner>.0002 && skin>.0002 && slip>.005 && slip<.04,"layer transfer");
        near(shear,mu*normal,.005,"sliding friction");
    }
    if(report)std::cout<<",\"mass_kg\":"<<mass<<",\"weight_N\":"<<support
        <<",\"lining_N\":"<<normal<<",\"shear_N\":"<<shear<<",\"slip_mm\":"<<1000*slip
        <<",\"skin_mm\":"<<1000*skin;
}

static void flexible(){
    FlexStats stats;
    std::cout<<",\"K5\":{";
    chainProbe(stats,true);
    chainProbe(stats,false);
    chainProbe(stats,false,true);
    chainProbe(stats,false,true,true);
    stripProbe(stats,8,0,false);
    for(int n:{4,8,16})stripProbe(stats,n,.15,n==8);
    check(stats.late<.001,"flex settling");
    std::cout<<",\"late_mm_s\":"<<stats.late*1000<<",\"overlap_mm\":"<<stats.overlap*1000
             <<",\"momentum_error_Ns\":"<<stats.error<<"}";
}
