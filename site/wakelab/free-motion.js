// Free-swimming variant of WakeLab/pilot/motion.js for the homepage. Differences from the original
// (everything else is unchanged): (1) pose limits come from the caller, and yaw is unbounded so the
// fish can turn round; (2) the anchor may follow faster, because the homepage already supplies a
// smooth swimming trajectory; (3) cmd[14] is a turning curvature κ (1/L) that bends the body into
// a C along its path, and its rate is added to the wall velocity the solver imposes.
import {minNu,maxNu,reFor} from './fluid-params.js';
import {model,baseFreq} from './species.js';
const twopi=Math.PI*2,clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const speed=[2.4,2.4,1.6,5,2];
const nominal=[.5,0,0,0,0];
// A partitioned, explicit one-frame force lag. Every substep has its own
// pose and elastic deflection. No additional readback is needed on WebGPU.
export function kinematics(c,range){
 const low=range?.low??[-.12,-.55,-.42,-1e9,-.50],high=range?.high??[1.22,.55,.42,1e9,.50];
 const {NS,dt}=c,s=new Float32Array(23),body=new Float32Array(193*4);
 s[0]=.5;s[20]=1;
 const data=new Float32Array(NS*832),anchor=nominal.slice(),delta=new Float64Array(6),v=new Float64Array(6);
 let sub=0,ramp=0,cycles=0,freq=baseFreq,profile=-1,fish=null,mode=0,stiff=1,zeta=.45;
 let M,load=new Float64Array(7),used=new Float64Array(7),limits=0,tailDrive=0,requested=baseFreq,config;
 // U0 stays fixed. cmd[11] specifies the uniform velocity at the inlet face.
 // cmd[11] defaults to a half-cosine startup to unit inflow.
 let nu=1/450,previousCoefficient=0,reSet=0,kappa=0,kappaOld=0;
 let controlled=false,target=1,scheduled=0,bulk=0,trim=0,drive=0,initial=1;
 function setup(id){
  profile=id;fish=model(id);
  const mass=Math.max(.052,fish.vol*4.5);
  M=[mass,mass,mass,Math.max(.005,fish.iz*4.5),Math.max(.005,fish.iy*4.5),Math.max(.005,fish.vol*.28+fish.mq)];
  fish.samples.forEach(({w,h},i)=>{body[i*4+2]=w;body[i*4+3]=h})
 }
 function oscillator(i,force,omega,drag,maxDisp,maxSpeed){
  // Semi-implicit Euler with implicit damping and spring, for one modal DOF.
  const old=delta[i];
  const velocity=(v[i]+dt*(force/M[i]-omega**2*old))/(1+2*drag*omega*dt+(omega*dt)**2);
  let u=clamp(velocity,-maxSpeed,maxSpeed);
  let x=clamp(old+dt*u,-maxDisp,maxDisp);
  if(u!==velocity||Math.abs(x)>=maxDisp)limits|=1<<i;
  delta[i]=x;v[i]=(x-old)/dt;
 }
 function next(cmd){
  // Rigid reference case: ignore all actuator inputs for this run.
  if(cmd[8]===3)cmd=[.5,0,0,0,0,0,0,...cmd.slice(7)];
  const id=cmd[7]??0;
  if(id!==profile)setup(id);
  requested=clamp(cmd[6]??baseFreq,0,2.5);
  mode=cmd[8]??0;stiff=clamp(cmd[9]??1,.35,3);zeta=clamp(cmd[10]??.45,.2,1.2);
  if(sub===0){freq=requested;s[20]=cmd[5]}
  controlled=Number.isFinite(cmd[11]);
  target=controlled?clamp(cmd[11],0,2):1;
  // Old replay files omit cmd[12] and use the original reference viscosity.
  nu=Number.isFinite(cmd[12])?clamp(cmd[12],minNu,maxNu):1/450;
  reSet=Number.isFinite(cmd[13])?cmd[13]:0;
  const coefficient=Math.fround(c.H*nu);
  if(sub===0)initial=target;
  trim=0;
  drive=0;
  used=load.slice();limits=0;
  config=cmd.slice(0,6);
  const kappaGoal=Number.isFinite(cmd[14])?clamp(cmd[14],-2.5,2.5):0;
  for(let it=0;it<NS;it++){
   const j=it*832;
   const lastYaw=s[18];
   if(mode===2){
    for(let a=0;a<3;a++)oscillator(a,used[a],4.6,.78,a===0?.34:.22,.55);
    oscillator(3,-used[5],5.6,.78,.32,.96);
    oscillator(4,Math.sin(lastYaw)*used[3]+Math.cos(lastYaw)*used[4],5.6,.78,.24,.9);
   }
   if(mode===1||mode===2)oscillator(5,used[6],14*Math.sqrt(stiff),zeta,.09,1.3);
   for(let a=0;a<5;a++){
    const old=anchor[a];
    anchor[a]=Math.fround(old+dt*clamp(11*(clamp(cmd[a],low[a],high[a])-old),-speed[a],speed[a]));
    const k=a<3?a:a+15,oldPos=s[k],goal=anchor[a]+(mode===2?delta[a]:0);
    const value=clamp(goal,low[a],high[a]);
    if(value!==goal){
     limits|=1<<a;delta[a]=value-anchor[a];v[a]=0;
    }
    s[k]=value;
    if(a<3)s[a+3]=(s[k]-oldPos)/dt;
    else s[a+12]=(s[k]-oldPos)/dt;
   }
   const yw=s[15],pt=s[16],oldA=s[20];
   s[20]+=dt*clamp((cmd[5]-oldA)*11,-2.2,2.2);
   const ad=(s[20]-oldA)/dt;
   const cy=Math.cos(s[18]),sy=Math.sin(s[18]),cp=Math.cos(s[19]),sp=Math.sin(s[19]);
   s.set([cy*cp,-sy*cp,-sp,sy,cy,0,cy*sp,-sy*sp,cp,sy*pt,cy*pt,-yw],6);
   // Frequency is in cycles per L/U. Integrate it instead of recomputing f*t.
   const oldF=freq;freq+=clamp(requested-freq,-5*dt,5*dt);
   cycles+=.5*(oldF+freq)*dt;
   const old=ramp,t=++sub/(32*NS),phase=twopi*(cycles%1);
   ramp=t<1?.5*(1-Math.cos(Math.PI*t)):1;
   const rd=t<1?.5*Math.PI/.64*Math.sin(Math.PI*t):0;
   s[21]=phase;s[22]=ramp;
   kappaOld=kappa;kappa+=clamp(kappaGoal-kappa,-6*dt,6*dt);
   const kd=(kappa-kappaOld)/dt;
   for(let i=0;i<=192;i++){
    const q=fish.samples[i],sv=Math.sin(q.phase-phase),cv=Math.cos(q.phase-phase);
    const y=q.A*ramp*s[20]*sv,dy=q.A*((ad*ramp+rd*s[20])*sv-twopi*freq*s[20]*ramp*cv);
    // C-bend along a path of curvature κ: offset κ/2·(x²−1/12) in body lengths, zero mean over the body.
    const xb=i/192-.5,bend=.5*((xb*xb)-1/12);
    body[4*i]=y+q.phi*delta[5]+kappa*bend;body[4*i+1]=dy+q.phi*v[5]+kd*bend;
    if(i===192)tailDrive=y;
   }
   for(let m=0;m<6;m++)data.set(s.subarray(3*m,3*m+3),j+4*m);
   // The old and new inlet values define the linear pressure lift.
   const before=scheduled;
   if(!controlled)scheduled=ramp;
   else {
    // Half-cosine startup, then a bounded live adjustment. A changed
    // command during startup also takes effect immediately.
    const goal=target*ramp;
    scheduled=target===initial&&t<=1&&initial>=0 ? goal : scheduled+clamp(goal-scheduled,-2*dt,2*dt);
    if(target!==initial)initial=-1;
   }
   data[j+3]=Math.fround(before);
   drive+=scheduled-before;
   // Restart AB2 with one Euler substep after a viscosity discontinuity.
   data[j+19]=coefficient;
   data[j+7]=sub>1&&coefficient===previousCoefficient?.5:0;
   previousCoefficient=coefficient;
   data[j+11]=scheduled;data[j+15]=sub/NS;
   data.set(body,j+24)
  }
  return data
 }
 function finish(impulse,measured,outlet){
  if(controlled&&!Number.isFinite(measured))throw Error('缺少上游截面速度');
  bulk=Number.isFinite(measured)?measured:scheduled;
  const flow={target,scheduled,bulk,outlet,nu,reSet,reGoal:reFor(target,nu),re:reFor(bulk,nu),drive,trim,controlled};
  // Negative impulse of the immersed-boundary correction, divided by frame dt.
  for(let i=0;i<7;i++){load[i]=impulse[i]/.02;if(!Number.isFinite(load[i]))throw Error('水动力异常，请重置。')}
  return {flow,profile,mode,stiff,zeta,limits,requested,freq,cycles,amplitude:s[20],tailDrive,tail:body[768],tipRate:body[769],
    q:delta[5],dq:v[5],load:Array.from(load),used:Array.from(used),delta:Array.from(delta),anchor:anchor.slice(),config,mass:M.slice()}
 }
 return {s,body,next,finish}
}
