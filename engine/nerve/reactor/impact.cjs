'use strict';
module.exports={
 fields:['    V armShift{};',`    V armShift{};
    struct Recoil {
        bool active=false;
        double heading=0,speed=0;
        V normal{};
    } recoil;`],
 recover:['        if(pull&&(leading||balance.engaged||blend>0||recoveryFoot>=0)){',`        if(a.recoil.active&&stable&&!leading&&pull){
            auto& r=a.recoil;
            V com{};
            for(const auto& p:sk.points)com=com+p.velocity(a.v)*(p.mass/sk.mass);
            const double out=com.dot(r.normal);
            const double load=a.load[0]+a.load[1];
            // Only loaded feet can brake. A faster measured rebound
            // consumes less of the remaining foot placement demand.
            const double support=std::clamp(load/(sk.mass*g),0.,1.);
            r.speed=std::max(0.,r.speed-h*support*(.80+.35*std::max(0.,r.speed-out)));
            velocity=r.normal*r.speed;
            const bool retreat=r.speed>.24||(swing>=0&&balance.stepping);
            balance.bearing=r.heading;balance.oriented=true;
            balance.update(a,goal,*this,stable,retreat?SupportSense::Lead::Body:SupportSense::Lead::None,
                velocity*.24,{},point,true,target,velocity,speed,retreat);
            return;
        }
        if(pull&&(leading||balance.engaged||blend>0||recoveryFoot>=0)){`],
 stance:[
  // Lower the swinging sole if the stance knee straightens too early.
  ['if(!brace&&!reaching&&m.swing>=0&&m.phase>.7)', 'if((!brace||a.recoil.active)&&!reaching&&m.swing>=0&&m.phase>.7)'],
  ['q[20]+=std::clamp(brake.z,-.32,.45);','q[20]+=a.recoil.active?std::clamp(brake.z,-.22,.12):std::clamp(brake.z,-.32,.45);']
 ],
 // A running take can be cut at the apex of a stride. Allow the remaining
 // flight while upright. The original tilt, low-height and contact guards stay live.
 planner:[
  ['const double hazard=std::max({b.tilt/.42,b.air/.15,',`const double flight=a.recoil.active&&b.tilt<.24&&a.q[1]>.82*L?.32:.15;
        const double hazard=std::max({b.tilt/.42,b.air/flight,`],
  ['const bool lost=down||b.air>.15','const bool lost=down||b.air>flight']
 ],
 assist:['        if(!braceEnabled&&!changing&&!low)assist={};',`        if(recoil.active&&!guard&&drive&&!changing&&!low){
            const double risk=std::hypot(q[4]+.12*v[4],q[5]-.03+.12*v[5]);
            assist={std::max(assist.x,.28+.62*smooth(risk/.20)),0,.03};
        }
        if(!braceEnabled&&!changing&&!low)assist={};`]
};
