'use strict';
// Build only into the private R3 reactor. The default path stays unchanged
// unless a script submits a composition or requests an arm handoff.
module.exports={
 // Do not extrapolate a stopped clip's root into the obstacle. Only
 // project the *reference*. The body's post-contact velocity is untouched.
 exit:['else if(world->clip.started&&a.performing)release.begin(a);',`else if(world->clip.started&&a.performing){
        release.begin(a);
        const auto& c=world->contacts;
        const double norm=std::hypot(c.impact.x,c.impact.z);
        if(c.restitution>0&&norm>.001){
            const V n=c.impact*(1/norm);
            double into=(release.end[0]-a.q[0])*n.x+(release.end[2]-a.q[2])*n.z;
            if(into<0){
                release.end[0]-=into*n.x;
                release.end[2]-=into*n.z;
            }
        }
    }`],
 // Leave the legs, trunk and floating support on their normal exit.
 // Unweight both arm chains before damping and motor tuning, then let
 // Support::run use its active planner instead of the full-clip shortcut.
 release:['if(release.active&&release.update(a,steps*h,drive))a.animation=&release;',`if(release.active&&release.update(a,steps*h,drive)){
        if(a.balanceArms)for(int i:{0,1}){
            release.weight[11+7*i]=release.weight[12+7*i]=release.weight[23+i]=0;
            for(int k=0;k<5;k++)release.weight[extra(i)+k]=0;
        }
        a.animation=&release;
    }else {
        a.balanceArms=false;
        if(!a.recoil.active)a.armShift={};
    }`],
 // The active planner already measures the capture point, pressure and
 // loaded hull. Counter the overshoot with the free arms. In flight only
 // angular momentum matters: moving the arms cannot brake translation.
 counterbalance:['        double sink=plan.action==Lower?1:0;',`        if((a.balanceArms||a.recoil.active)&&!guarding&&!changing&&!a.posture.current){
            const double reach=a.s.upper+a.s.lower;
            V error;
            if(b.load>.1*a.now.mass*g){
                const double overshoot=std::max(0.,-b.margin);
                error=b.direction*std::min(1.,overshoot/std::max(.001,b.direction.length()));
            }else {
                error=cross(b.angular,Y)*(1/(a.now.mass*std::sqrt(g*std::max(.08,b.com.y))));
            }
            const V correction=error*(-1/std::max(reach,error.length()));
            a.armShift=a.armShift+(correction-a.armShift)*(-std::expm1(-h/.055));
            const double fore=a.armShift.dot(a.now.chest.z);
            const double side=a.armShift.dot(a.now.chest.x);
            for(int i:{0,1}){
                if((b.occupied&(1<<i))||b.palm[i]>8)continue;
                goal[11+7*i]+=std::atan(fore);
                goal[23+i]+=std::atan(std::max(0.,(i?-side:side)+.5*std::abs(fore)));
            }
        }
        double sink=plan.action==Lower?1:0;`],
 // Local animation can move the head and arms counter to stance
 // corrections. Allow the existing bounded roll/pitch couple to help
 // only when loaded, outside the gait cycle and heading out of balance.
 support:['        trackingClip=animation!=nullptr;',`        if(balanceArms&&animation)
            for(int i:{0,1})slide[i]=std::max(slide[i],animation->glide[i]);
        if(localDrive&&drive&&!animation&&!guard&&!changing&&!low&&!travelSpeed&&
           !posture.recovering&&load[0]+load[1]>160){
            const double risk=std::hypot(q[4]+.13*v[4],q[5]-.03+.13*v[5]);
            const double gain=.21*smooth((risk-.045)/.12);
            if(gain>assist.x)assist={gain,0,.03};
        }
        trackingClip=animation!=nullptr;`],
 fields:['    Guide guide;',`    Guide guide;
    bool localDrive=false,balanceArms=false;
    V armShift{};
    MotionServo layer{};
    Row passivePart{};`],
 damping:['        if(animation)animation->damp(v,mass,rhs);',`        if(animation)animation->damp(v,mass,rhs);
        if(localDrive){
            for(int j=6;j<N;j++){
                const double d=passivePart[j]*(joint(j)>=12?.08:.38);
                rhs[j]-=d*v[j];mass[j][j]+=h*d;
            }
        }`],
 tune:['            if(w)animation->tune(j,kp,kd);',`            if(w)animation->tune(j,kp,kd);
            if(localDrive&&layer.weight[j])layer.tune(j,kp,kd);`],
 target:['            target[j]=((std::clamp(aim,lower[j],upper[j])-q[j])*kp+speed*kd)/(kd+kp*h);',`            if(localDrive&&layer.weight[j]){
                const double part=layer.weight[j];
                aim+=part*(layer.angle[j]-aim);
                speed+=part*(layer.speed[j]-speed);
                balance+=part*(1-balance);
            }
            target[j]=((std::clamp(aim,lower[j],upper[j])-q[j])*kp+speed*kd)/(kd+kp*h);`],
 brake:['if(w)animation->brake(', 'if(w&&(!localDrive||!layer.weight[j]))animation->brake('],
 // Zero authority means zero motor impulse, even in a gravity-compensated
 // stance. The joint stops, contact impulses and inertia remain active.
 budget:['            if(s.fitted){\n                double slew=',`            if(localDrive)bound*=1-passivePart[j];
            if(s.fitted){
                double slew=`]
};
