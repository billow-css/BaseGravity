'use strict';
// Assemble the controlled or circuit variant in the build directory.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const lab=path.resolve(__dirname,'../../physics/world');
const circuit=process.argv[2]==='--circuit';
const mix=require('./composition.cjs');
const impact=require('./impact.cjs');
const output=path.resolve(__dirname,'../../../dist/nerve');
const dest=path.join(output,circuit?'circuit':'r3');
fs.mkdirSync(dest,{recursive:true});
const file=name=>path.join(dest,name);
function alter(name,changes){
 let s=fs.readFileSync(path.join(lab,name),'utf8');
 for(const [before,after] of changes){
  if(s.split(before).length!==2)throw Error('Ambiguous upstream boundary '+before);
  s=s.replace(before,()=>after)
 }
 fs.writeFileSync(file(name),s)
}
for(const name of fs.readdirSync(lab))if(name.endsWith('.h'))fs.copyFileSync(path.join(lab,name),file(name));
fs.copyFileSync(path.join(__dirname,'contacts.h'),file('world-contact.h'));
fs.copyFileSync(path.join(__dirname,'api.h'),file('r3-api.h'));
fs.copyFileSync(path.join(__dirname,'guide.h'),file('guide.h'));
fs.copyFileSync(path.join(__dirname,'composition.h'),file('composition.h'));
alter('world.cpp',[
 mix.exit,mix.release,
 ['    world->run(steps,id,', '    world->contacts.impact={};\n    world->run(steps,id,'],
 ['    return world->emit();\n}', '    a.localDrive=false;\n    a.forwardLean=0;\n    a.guide.reset(false);\n    return world->emit();\n}'],
 ['pose>2)return 0;', 'pose>4)return 0;'],
 ['pose==1?"sit"', '(pose==1||pose==4)?"sit"'],
 ['        a.q[0]=x;',`        if(pose==4){
            // Level thighs, knees just below right angles. The feet bear
            // their own weight and the seat supplies a unilateral reaction.
            a.seatTop=a.s.shin+a.s.ankle-.119;
            a.q[1]=a.seatTop+.105;
            for(int i:{0,1}){
                const int j=6+7*i;
                a.q[j+1]=a.base[j+1]=pi/2+a.q[5]+.014/a.s.thigh;
                a.q[j+2]=a.base[j+2]=pi/2+.014/a.s.thigh-.08;
                a.q[j+3]=a.base[j+3]=.08;
                a.q[j+5]=a.base[j+5]=.1;
                a.q[j+6]=a.base[j+6]=1.98;
                a.q[23+i]=a.base[23+i]=.33;
            }
        }
        a.q[0]=x;`],
 ['        if(rd.at<rd.count)importWorldPose(a,tail,rd);',`        if(rd.at<rd.count)importWorldPose(a,tail,rd);
        else if(pose==3){
            // Raised arms only at initial creation of the suspension fixture.
            for(int i:{0,1}){
                a.q[23+i]=-.09;a.q[11+7*i]=2.83;a.q[12+7*i]=.14;
            }
            a.now.build(a.s,a.q);
        }`],
 ['            a.run(tick++*h,',`            if(a.forwardLean&&drive&&!a.guide.count&&!contacts.attached()){
                // Let gravity carry the centre past the toes. Extend the arms
                // according to observed forward rotation, never elapsed time.
                Row goal=a.base;
                const double reach=std::clamp((a.q[5]+.14*a.v[5]-.06)/.48,0.,1.);
                goal[20]=.21;
                for(int side:{0,1}){
                    const int j=6+7*side;
                    goal[j+3]=-.42;
                    goal[j+5]=.15+1.25*reach;
                    goal[j+6]=.24;
                    goal[23+side]=.22;
                    if(a.forwardLean==5){
                        for(int k=0;k<3;k++)goal[j+1+k]=a.catchPose[3*side+k];
                        goal[20]=a.catchPose[6];goal[j+5]=a.catchPose[7]+(side?1:-1)*a.catchPose[10];
                        goal[6]=a.catchPose[8];goal[22]=a.catchPose[9];
                        if(a.catchPose[13]==-2)goal[13]=a.catchPose[14];
                        goal[j+4]=a.catchPose[11+side];
                    }else if(a.forwardLean==6){
                        goal[j+5]=-.28;
                        goal[20]=.10;
                    }else if(a.forwardLean==2){
                        const double flex=std::min(1.22,a.q[j+2]+.20);
                        goal[j+1]=.70*flex;goal[j+2]=flex;goal[j+3]=-.48*flex;
                        goal[j+5]=-.64+1.7*std::clamp((a.q[5]-.41)/.2,0.,1.);goal[j+6]=.36;
                    }else if(a.forwardLean==3){
                        goal[j+1]=-.14;goal[j+2]=0;goal[j+3]=.49;
                        goal[j+5]=1.76;goal[j+6]=.28;
                    }else if(a.forwardLean==4){
                        goal[j+1]=-.28;goal[j+2]=1.15;goal[j+3]=.12;
                        goal[j+5]=.55;goal[20]=.41;
                    }
                }
                const double stance=a.stance,sprint=a.sprint,tone=a.tone;
                if(a.forwardLean==6||(a.forwardLean==5&&a.catchPose[13]==-2)){
                    a.tone=1;
                    for(int side:{0,1}){
                        const int j=6+7*side;
                        goal[j+6]=std::clamp(1.47+.28*goal[j+5],1.08,1.82);
                        goal[23+side]=.18;
                    }
                }
                if(a.forwardLean==4)a.tone=1;
                if(a.forwardLean==3||a.forwardLean==5)a.stance=a.sprint=1;
                a.assist={};a.step(goal,force,drive,.8);
                a.stance=stance;a.sprint=sprint;a.tone=tone;tick++;continue;
            }
            if(a.guide.flight&&drive){
                if(!a.guide.previous){
                    const int steps=a.motion.steps;
                    a.motion={};a.motion.steps=steps;a.compliance={};a.stance=0;
                    a.yield={};a.unload={};a.slide={};a.assist={};
                    a.planner.following=false;
                }
                a.guide.previous=true;
                a.envelope.deep=std::min(1.,a.envelope.deep+4*h);
                a.step(a.base,force,drive,.8);tick++;continue;
            }
            a.guide.previous=false;
            if(contacts.attached()){
                // No floor balance or pelvis assist while the bar carries
                // the actor. Muscles still obey the same joint budgets.
                Row goal=a.base;
                for(int i:{0,1})if(contacts.hands[i].held){
                    goal[23+i]=-.09;goal[11+7*i]=2.83;goal[12+7*i]=.14;
                }
                a.assist={};a.step(goal,force,.32*drive,.8);
                tick++;continue;
            }
            a.run(tick++*h,`],
 ['contacts.planes.push_back({first,second,t,normal,gap});',
  'contacts.planes.push_back({first,second,t<0?-1-t:t,normal,gap,t<0});'],
 ['    // Both samples',`    if(!samples){world->contacts.planes.clear();world->contacts.kick={};}
    if(world->contacts.attached())a.scene=&world->contacts;
    a.guide.both=0;
    a.guide.force=a.guide.moment=a.guide.palmForce=0;
    a.guide.load[0]=a.guide.load[1]=0;
    a.driveNm=a.drivePower=a.auxNm=a.auxPower=0;
    a.slipMomentum=a.footImpulse=0;
    // Both samples`]
]);
fs.appendFileSync(file('world.cpp'),'\n#include "r3-api.h"\n#include "composition.h"\n');
// Use the same contact-paced stride as the legs. A short lead compensates
// for shoulder inertia. The normal joint servos still own torque and power.
alter('stance-plan.h',[
 ...impact.stance,
 ['                if(a.load[i]>105){',`                // Match the 80% support rule used to select the next swing.
                // A light toe tap must not complete this step while the old
                // support still carries nearly everything.
                const bool transfer=(a.recoil.active||a.runRequested||a.runMix>0)&&following&&stepping&&
                    m.recoveryFoot<0&&!recovery&&m.airborne;
                const bool running=transfer&&a.runMix>.5;
                const bool planted=a.load[i]>=load*(running?.45:a.recoil.active?.32:.20);
                // During takeoff the incoming foot can brush the floor before
                // flight. Keep the same swing through that transient contact.
                const bool departing=running&&a.v[1]>.08&&m.phase<1;
                if(a.load[i]>105&&(!transfer||(planted&&!departing))){`],
 ['                q[22]+=.43*steer;',`                q[22]+=.43*steer;
                if(a.hipTwist>0&&a.runMix>0&&a.travelSpeed&&!recovery&&m.recoveryFoot<0){
                    // A wider pelvis sweeps a larger arc at the same yaw.
                    const double scale=std::clamp(.16*L/w,.85,1.);
                    const double drive=scale*a.hipTwist*a.runMix*(1-Gait::ease((std::abs(steer)-.20)/.35));
                    // Preload the stance hip ahead of touchdown. Swap signs on
                    // contact, keeping the target continuous even after flight.
                    const double phase=m.phase+.49;
                    const double lead=-side*std::cos(3.14159265*phase)*drive;
                    q[swivel(1-i)]+=.015*lead;
                    q[swivel(i)]+=.01125*lead;
                    // Counter the measured pelvis rotation without turning the
                    // course reference or adding external yaw torque.
                    const double counter=std::clamp(steer-.055*a.v[3],-.22,.22);
                    q[22]+=.025*lead+1.3*drive*counter;
                }`],
 ['(.5+.02*run)*m.duration*command+', '(.5+.02*run)*m.duration*command*a.strideScale+'],
 ['                    m.duration=.36-.13*urgency;',
  '                    m.duration=std::max(minSwing,(.36-.13*urgency)*a.durationScale);'],
 ['            if(track>0||coast>0){',`            if(i==m.swing&&following&&stepping&&!recovery&&m.recoveryFoot<0){
                flex+=.4*(a.liftScale-1)*lift;
                // A landing can change sides between the two native substeps.
                // Never replay the previous side's key on the new support leg.
                if(i==a.frameLeg){
                    flex+=a.frameKnee;
                    q[12+7*(1-i)]+=a.frameElbow;
                    q[22]+=side*a.frameTwist;
                }
            }
            if(track>0||coast>0){`],
 ['    double landing=0;',`    double landing=0;
    double armAim[2]{},supportSide=0,rotation=0;`],
 ['        double lift=0;',`        double lift=0;
        double swingZ=position.z;`],
 ['            if(m.wait==0)position=begin+(goal-begin)*u;',`            if(m.wait==0){
                position=begin+(goal-begin)*u;
                const double ahead=Gait::ease((m.phase+.095/m.duration)/(brace?.80:.83));
                swingZ=begin.z+(goal.z-begin.z)*ahead;
            }`],
 ['            q[j+1]+=pitch+.5*flex;',`            if(a.travelSpeed&&following&&stepping&&m.swing>=0&&!recovery&&m.recoveryFoot<0){
                const double mix=a.runMix;
                const double bend=std::sin(3.14159265*std::min(1.,m.phase/.64));
                if(i!=m.swing)q[j+3]+=weight*(1-mix)*std::clamp(.08*(cv.z-a.travelSpeed+.10),-.024,.022);
                // If both knees are already folding under load, release the
                // added flexion on the supporting side before asking it to lift.
                const double sinking=Gait::ease((std::min(a.q[8],a.q[15])-.85)/.25);
                const double braceLeg=i==m.swing?0.:mix*sinking*weight;
                flex+=(1-braceLeg)*(.105+.37*mix)*bend*bend;
                if(i==m.swing){
                    flex+=mix*.29*lift;
                    // A wider pelvis adds fore-aft travel during yaw. Lead
                    // the thigh, then retract before impact while the knee
                    // keeps the toes clear. Leave the stance foot to contact.
                    const double sweep=mix*Gait::ease((w/L-.15)/.05);
                    const double retract=Gait::ease((m.phase-.58)/.38);
                    pitch+=sweep*(.055*lift-.015*retract);
                    flex+=sweep*.055*retract;
                }
                else {
                    const double push=std::clamp((m.phase-.35)/.45,0.,1.);
                    q[j+3]+=mix*.22*std::sin(3.14159265*push);
                    flex+=(1-braceLeg)*mix*.31*Gait::ease((m.phase-.76)/.22);
                    // Shift pressure towards the heel during acceleration. Once the
                    // measured COM speed catches up, leave the ankle free to brake.
                    const double error=std::clamp(1.08-cv.z,-.45,.35);
                    q[j+3]-=mix*(.028+.075*error+.035*Gait::ease((.14-s.ankle/L)/.065))*weight;
                    pitch-=mix*.015*lift;
                }
            }
            q[j+1]+=pitch+.5*flex;`],
 ['        const bool freeBrake=!leading&&!brace;',`        const bool freeBrake=!leading&&!brace;
        if(a.travelSpeed&&following&&!recovery&&m.recoveryFoot<0){
            // Load transfer controls trunk roll. The chest rotates against the advancing hip.
            const double support=(a.load[0]-a.load[1])/std::max(load,240.);
            supportSide+=(support-supportSide)*(-std::expm1(-h/.085));
            const double yaw=std::clamp(swingZ/L,-.16,.16);
            rotation+=(yaw-rotation)*(-std::expm1(-h/.07));
            q[21]-=.017*supportSide;
            q[22]+=.14*rotation;
            q[20]+=.006*lift+.045*a.runMix;
        }`],
 ['            q[j+1]-=buckle*weight*.17;',`            q[j+1]-=buckle*weight*.17;
            if(a.armSwing[i]>0&&stable&&following&&!recovery&&m.recoveryFoot<0){
                const double mix=a.runMix;
                double angle=-side*std::clamp(3.2*swingZ/L,-.42,.42)*a.armSwing[i];
                if(a.travelSpeed){
                    // Keep the wrist outside the moving hip, including a palm-radius margin.
                    const double gap=w+.105+s.handRadius+.036-s.shoulder;
                    const double spread=std::atan2(gap,s.upper+s.lower);
                    q[23+i]=std::clamp(1.39*spread+.12+.12*mix,.23,.72);
                    armAim[i]+=(angle-armAim[i])*(-std::expm1(-h/.022));
                    angle=armAim[i];
                    q[j+5]-=.37*mix;
                    q[j+6]+=.87*mix;
                }
                q[j+5]+=angle;
                q[j+6]+=.26*std::max(0.,angle);
            }`]
]);
alter('motion.h',[impact.recover]);
alter('support-planner.h',impact.planner);
alter('support-coordinator.h',[mix.counterbalance]);
alter('support-control.h',[
 mix.support,
 impact.assist,
 ['if(animation&&animation->support>0&&drive', 'if(!balanceArms&&animation&&animation->support>0&&drive'],
 ['if(track&&track->full)animation=nullptr;', 'if(track&&track->full&&!balanceArms)animation=nullptr;'],
 ['    bool sitting,kneeling;',`    bool sitting,kneeling;
    double seatLean=0,seatNod=0,seatTurn=0,seatRoll=0,seatYaw=0;
    double stridePitch=0,strideRoll=0;
    bool afterWalk=false;`],
 ['        trackingClip=animation!=nullptr;',`        trackingClip=animation!=nullptr;
        if(sitting&&drive&&!guard&&!changing&&!posture.recovering){
            goal[20]+=seatLean;goal[21]+=seatRoll;goal[22]+=seatYaw;
            goal[25]+=seatNod;goal[27]+=seatTurn;
        }
        if(!trackingClip&&drive&&!guard&&!changing&&!low&&!posture.recovering&&motion.recoveryFoot<0){
            // Avoid relaxing past the heels when the feet finish staggered.
            // Use the current mass distribution as long as the stance is quiet.
            if(travelSpeed)afterWalk=true;
            else if(grabbed&&external.dot(external)>.01)afterWalk=false;
            if(afterWalk&&!grabbed&&motion.swing<0&&load[0]+load[1]>240){
                const V forward=spin(Z,Y,q[3]);
                const V mid=(now.pose[6]+now.pose[14])*.5;
                const double offset=(now.center-mid).dot(forward);
                goal[20]+=attention.settled*std::clamp(.11-1.1*offset,0.,.14);
            }
            goal[20]+=stridePitch;
            goal[21]+=strideRoll;
        }else afterWalk=false;`]
]);
// Use the same surface for the load sensor as the contact solve. Otherwise
// unloading the feet for 150 ms can report free fall while still seated.
alter('support-sense.h',[
 ['b.p.y>b.radius+.008','b.p.y>b.radius+.008+a.supportTop(b)']
]);
alter('motor-gains.h',[
 mix.budget,
 ['if(animation&&scale<1)', 'if((animation||forwardLean==5)&&scale<1)'],
 ['if(animation->weight[j]){','if(forwardLean==5||animation->weight[j]){'],
 ['double bound=cap[joint(j)]','double bound=(forwardLean==5&&joint(j)<=4?2.5:forwardLean==5&&j==20?3.:forwardLean==5&&catchPose[13]==-2&&(joint(j)==5||joint(j)==6)?2.:1.)*cap[joint(j)]'],
 ['if(s.fitted&&group<2)','if(forwardLean==5&&group<2)return std::max(mu,1.1); if(s.fitted&&group<2)'],
 ['double slew=h*','double slew=h*(forwardLean==5&&(joint(j)<5||j==20||catchPose[13]==-2)?14.:1.)*'],
 ['const bool track=animation&&animation->weight[j]>0;', 'const bool track=forwardLean==5||(animation&&animation->weight[j]>0);']
]);
alter('articulated.h',[
 // Converge the two loaded feet more tightly after impact has settled.
 ['for(int it=0;it<48;it++){',`const int iterations=forwardLean==5&&catchPose[13]>0?144:48;
        for(int it=0;it<iterations;it++){`],
 ['            gains(i,kp,kd);',`            gains(i,kp,kd);
            if(forwardLean==5&&i<=4){kp*=2.;kd*=1.25;}
            if(forwardLean==5&&j==20){kp=4200;kd=170;}
            if(forwardLean==5&&catchPose[13]==-2&&(i==5||i==6)){kp=560;kd=35;}`],
 ['#include "world-contact.h"', '#include "world-contact.h"\n#include "guide.h"'],
 ['struct Dynamics {','struct Dynamics {\n    int forwardLean=0; Row catchPose{};\n    Guide guide;'],
 mix.fields,impact.fields,mix.damping,mix.tune,
 ['        activation+=', '        if(guide.count)guide.prepare(now,inv,q);\n        activation+='],
 ['            double aim=goal[j],balance=unload[j],speed=0;',`            double aim=goal[j],balance=unload[j],speed=0;
            if(guide.count&&guide.row[j].weight){
                auto& r=guide.row[j];
                aim+=r.weight*(r.aim-aim);speed=r.weight*r.speed;
            }`],
 mix.target,mix.brake,
 ['            if(staged)stage.solve(inv,v);','            if(guide.count)guide.solve(v);\n            if(staged)stage.solve(inv,v);'],
 ['const Matrix& m,int id):index(id)', 'const Matrix& m,int id,double top=0):index(id)'],
 ['double gap=b.p.y-b.radius;', 'double gap=b.p.y-b.radius-top;'],
 ['        for(auto& b:now.points)if(b.p.y-b.radius<.035)contacts.emplace_back(b,inv,int(&b-now.points.data()));',`        for(auto& b:now.points){
            const double top=supportTop(b);
            if(b.p.y-b.radius-top<.035)contacts.emplace_back(b,inv,int(&b-now.points.data()),top);
        }`],
 ['    WorldContacts* scene=nullptr;',`    WorldContacts* scene=nullptr;
    double armSwing[2]{},durationScale=1,liftScale=1,strideScale=1;
    double seatTop=0;
    template<class Pad> double supportTop(const Pad& b)const{
        // Backless seat, finite footprint. Only the hip and thigh pads
        // bear on it, so a folded leg can still reach the ground.
        const bool over=seatTop>0&&std::abs(b.p.x)<.32&&b.p.z>-.17&&b.p.z<.235;
        return over&&(b.group==6||b.group==2||b.group==3)&&b.p.y>seatTop-.015?seatTop:0;
    }
    double runMix=0,travelSpeed=0;
    bool runRequested=false;
    double hipTwist=0;
    double slipMomentum=0,footImpulse=0;
    int frameLeg=-1;
    double frameKnee=0,frameElbow=0,frameTwist=0;
    double assistNm=600,assistW=10000,motorW=1380;
    double driveNm=0,drivePower=0,driveJ=0,auxNm=0,auxPower=0,auxJ=0;`],
 ['return 480.+std::min(900.*sprint,reserve/.28);','if(forwardLean==5&&catchPose[13]==-2&&assistNm==0&&assistW==0)return motorW;if(forwardLean==5)return std::min(motorW,480.+reserve/.12);return std::min(motorW,480.+std::min(900.*sprint,reserve/.28));'],
 ['        double brace[2]{};',`        double brace[3]{};
        const Row startSpeed=v;`],
 ['            else if(assist.x)for(int j:{4,5}){',`            else if(assist.x&&assistNm>0&&!(scene&&scene->attached())){
              for(int j:{4,5}){`],
 ['            for(int j=6;j<N;j++){\n                double candidate=',`              // Bound both roll and pitch together, including positive work
              // at the free velocity. Never subsidise motors from this budget.
              // Off-centre wall contacts can spin a free torso faster than
              // a foot can turn. Dampen yaw, without a heading target.
              if(recoil.active){
                  const double cap=h*assist.x*210;
                  const double softYaw=1/(h*95.);
                  const double yaw=std::clamp(brace[2]-(v[3]+softYaw*brace[2])/(inv[3][3]+softYaw),-cap,cap);
                  add(v,inv[3],yaw-brace[2]);brace[2]=yaw;
              }
              const double power=std::max(0.,brace[0]*startSpeed[4])+std::max(0.,brace[1]*startSpeed[5])+std::max(0.,brace[2]*startSpeed[3]);
              const double norm=recoil.active?std::hypot(brace[0],brace[1],brace[2]):std::hypot(brace[0],brace[1]);
              const double scale=std::min({1.,h*assistNm/std::max(1e-15,norm),
                                             h*assistW/std::max(1e-15,power)});
              if(scale<1)for(int j:{4,5,3}){
                  const int k=j==3?2:j-4;
                  add(v,inv[j],brace[k]*(scale-1));brace[k]*=scale;
              }
            }
            for(int j=6;j<N;j++){
                double candidate=`],
 ['        if(scene)scene->finish(v);',`        // Read out actual impulses, not requested gains. The work integral
        // uses midpoint angular velocity; budget and measured power differ.
        auxNm=std::max(auxNm,(recoil.active?std::hypot(brace[0],brace[1],brace[2]):std::hypot(brace[0],brace[1]))/h);
        double aux=0,drive=0;
        for(int j=recoil.active?3:4;j<N;j++){
            const double impulse=j==3?brace[2]:j<6?brace[j-4]:torque[j];
            const double work=std::max(0.,impulse*(startSpeed[j]+v[j])*.5);
            if(j<6)aux+=work;
            else{drive+=work;driveNm=std::max(driveNm,std::abs(impulse)/h);}
        }
        auxJ+=aux;driveJ+=drive;
        // Use the loaded sole pads, not the ankle, which moves during roll-off.
        for(const auto& c:contacts)if(c.p->group<2&&c.lambda[1]>0){
            const V speed=c.p->velocity(v);
            slipMomentum+=c.lambda[1]*std::hypot(speed.x,speed.z);
            footImpulse+=c.lambda[1];
        }
        auxPower=std::max(auxPower,aux/h);drivePower=std::max(drivePower,drive/h);
        if(scene)scene->finish(v);\n        if(guide.count)guide.finish(now,scene);`]
]);
// The rigid body may rotate through +/- pi during a full-body take.
// Keep the tracking limits for upper-body gestures and non-motion drives.
{
 alter('vmd-motion.h',[
  ['t[5]=std::atan2(body.y.dot(hips.z),body.y.dot(hips.y));',
   't[5]=std::atan2(body.y.dot(hips.z),body.y.dot(hips.y)); if(full)t[5]=angle[5]+wrap(t[5]-angle[5]);'],
  ['j<3?2.8:j<6?4.8:arm?8.:9.;','full?(j<3?6.8:j<6?17.:arm?13.:15.):(j<3?2.8:j<6?4.8:arm?8.:9.);']
 ]);
 alter('vmd-servo.h',[
  ['j==3?185:420','j==3?320:950'],['mass*350','mass*520'],['mass*46','mass*54']
 ])
}
if(circuit)require('./circuit.cjs')(file);
const zig=process.env.ZIG||'zig';
execFileSync(zig,['c++','-target','wasm32-wasi','-mexec-model=reactor','-std=c++17','-msimd128','-O3',
 '-ffp-contract=off','-DNDEBUG','-Wl,-z,stack-size=1048576','-fno-exceptions','-Wl,--strip-all','world.cpp','-o','world.wasm'],
 {cwd:dest,env:{...process.env,ZIG_GLOBAL_CACHE_DIR:process.env.ZIG_GLOBAL_CACHE_DIR||path.join(output,'cache')},stdio:'inherit'});
const bytes=fs.readFileSync(file('world.wasm')),mod=new WebAssembly.Module(bytes);
for(const {module,name} of WebAssembly.Module.imports(mod)){
 if(module!=='wasi_snapshot_preview1'||!['fd_close','fd_write','fd_seek'].includes(name))throw Error(name)
}
for(const name of ['create','advance','r3Read','r3Limits','r3Bar','r3Phase','r3Stride','r3Seat','r4Begin','r4Key','r4State','r5Lean','r5Catch','r6Mix','r6Project','r6Motor','r6BalanceArms','r6ExitWeight','r6Recoil','r6Support']){
 if(!WebAssembly.Module.exports(mod).some(e=>e.name===name))throw Error(name)
}
if(circuit){console.log('Circuit',bytes.length);return}
fs.writeFileSync(path.join(output,'reactor.mjs'),
 '/* Generated by engine/nerve/reactor/build.cjs */\nexport const reactor=new WebAssembly.Module(Uint8Array.from(atob("'+
 bytes.toString('base64')+'"),c=>c.charCodeAt(0)));\n');
console.log('R3',bytes.length);
