#pragma once
// Included inside Dynamics.
    void gains(int i,double& kp,double& kd)const{
        kp=(i==5||i==6)?410:i==3||i==4?2700:3500;
        kd=(i==5||i==6)?32:i==3||i==4?85:135;
        if(s.fitted){
            if(i==18){
                kp=390;kd=16;
            }else if(i>=12){
                kp=i==12?8:i==13?35:i==14?20:i==15?4:5;
                kd=i==12?.85:i==13?3:i==14?2:i==15?.52:.45;
            }else if(i==11){
                kp=55;kd=6;
            }else if(i==5||i==6||i==10){
                kp=7+40*tone;kd=2.2+4*tone;
            }else if(i>=7){
                kp=i==7?560:200;kd=i==7?53:21;
            }else{
                double k=.20+.28*tone,d=.46+.26*tone;
                kp*=k+(1-k)*stance;kd*=d+(1-d)*stance;
            }
        }
    }
    void motorImpulses(Row& low,Row& high,const Row& target,const Row& rate)const{
        double scale=motorBounds(v,low,high);
        if(observer){observer->initialLow=low;observer->initialHigh=high;}
        if(animation&&scale<1){
            // Budget only positive work. A loaded joint that needs to
            // brake cannot spend its entire positive torque envelope.
            double demand=0;
            for(int j=6;j<N;j++){
                if(animation->weight[j]){
                    const double request=std::clamp((target[j]-v[j])*rate[j]/h,low[j],high[j]);
                    if(v[j]>0)high[j]=std::min(high[j],std::max(0.,request));
                    if(v[j]<0)low[j]=std::max(low[j],std::min(0.,request));
                }
                demand+=std::max({0.,low[j]*v[j],high[j]*v[j]});
            }
            scale=std::min(1.,powerBudget()/std::max(1.,demand));
        }
        // A large positive-work request from the legs can otherwise
        // starve a nearly stationary spine while it supports the head.
        // Transfer only existing budget. Braking costs no positive work.
        const auto upper=[](int j){return j==20||j==21||j==25||j==26;};
        double core=scale;
        if(animation&&animation->coordination>0&&scale<1){
            double axial=0,other=0;
            for(int j=6;j<N;j++){
                const double cost=std::max({0.,low[j]*v[j],high[j]*v[j]});
                (upper(j)?axial:other)+=cost;
            }
            const double share=std::min({(1-scale)*axial,scale*other,
                                        .25*powerBudget()*animation->coordination});
            if(share>0){core+=share/axial;scale-=share/other;}
        }
        for(int j=6;j<N;j++){
            const bool track=animation&&animation->weight[j]>0;
            const double budget=upper(j)?core:scale;
            low[j]*=h*(track&&v[j]*low[j]<=0?1.:budget);
            high[j]*=h*(track&&v[j]*high[j]<=0?1.:budget);
        }
    }
    double motorBounds(const Row& freeVelocity,Row& low,Row& high)const{
        // Fixed per-step work envelope, evaluated at the free velocity.
        double demand=0;
        for(int j=6;j<N;j++){
            double bound=cap[joint(j)]*activation*strength(joint(j));
            if(s.fitted){
                double slew=h*(joint(j)==5||joint(j)==6||joint(j)==10?180:2200);
                low[j]=std::clamp(motor[j]-slew,-bound,bound);
                high[j]=std::clamp(motor[j]+slew,-bound,bound);
            }else{low[j]=-bound;high[j]=bound;}
            demand+=std::max({0.,low[j]*freeVelocity[j],high[j]*freeVelocity[j]});
        }
        return s.fitted?std::min(1.,powerBudget()/std::max(1.,demand)):1.;
    }
    double frictionAt(int group,double mu)const{
        double friction=mu;
        if(s.fitted&&group<2)
            friction*=.12+.88*std::clamp(now.sole[group]*2.,0.,1.);
        // A deliberately repositioned low leg can slide while
        // the other side retains its full friction cone.
        if(group<4)friction*=1-.91*slide[group%2];
        return friction;
    }
