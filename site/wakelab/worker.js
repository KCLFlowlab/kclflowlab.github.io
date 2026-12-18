// WakeLab tank kernel for the homepage (module worker, CPU · WebAssembly SIMD).
// Adapted from WakeLab/pilot/worker.js: same kernels and stepper loop (cpu.js), without WebGPU, export or
// audit paths. Kinematics come from free-motion.js (free-swimming variant of motion.js: wider pose range,
// unbounded yaw and a turning bend); the original motion.js and cpu.js are kept unchanged beside it.
// Every message advances one frame of 0.02 L/U and returns pose, body wave, tracers, a vorticity cut
// through the fish and, when asked, vortex iso-surfaces.
import {kinematics} from './free-motion.js';
import {shape,config} from './grid.js';
let w=null,tick=null,frame=0,dims=null,coords=null;
const view=(ptr,n,T=Float32Array)=>new T(w.memory.buffer,ptr,n);
// As cpu.js createStepper, with the free-swimming kinematics and range.
function createStepper(w,h,range){
 const c=config(shape(h)),m=kinematics(c,range),block=new Float32Array(w.memory.buffer,w.packed(),832*c.NS);
 return cmd=>{
  block.set(m.next(cmd));const p=w.advanceFrame();
  const hydro=m.finish(new Float32Array(w.memory.buffer,p,7),w.bulkSpeed(),w.exitSpeed());
  return {s:m.s.slice(),body:m.body.slice(),hydro}
 }
}
// Vertical vorticity ωz on the horizontal plane through the fish. visual(0) fills the derived fields;
// field(2) is ωz on the graded grid (x fastest). Sample it bilinearly in x, y and linearly in z.
function bracket(a,v){let i=0;while(i<a.length-2&&a[i+1]<v)i++;const t=Math.max(0,Math.min(1,(v-a[i])/(a[i+1]-a[i])));return [i,t]}
function horizontal(p,z){
 const {X,Y,Z,N}=dims;
 if(!coords)coords={x:view(w.xs(),X).slice(),y:view(w.ys(),Y).slice(),z:view(w.zs(),Z).slice()};
 const wz=view(w.field(2),N),out=new Float32Array(p.width*p.height);
 const [k,tz]=bracket(coords.z,z),cols=[],rows=[];
 for(let i=0;i<p.width;i++)cols.push(bracket(coords.x,p.x0+(i+.5)/p.width*(p.x1-p.x0)));
 for(let j=0;j<p.height;j++)rows.push(bracket(coords.y,p.y0+(j+.5)/p.height*(p.y1-p.y0)));
 for(let j=0;j<p.height;j++){
  const [jy,ty]=rows[j];
  for(let i=0;i<p.width;i++){
   const [ix,tx]=cols[i];let v=0;
   for(const [kk,wk] of [[k,1-tz],[k+1,tz]])for(const [jj,wj] of [[jy,1-ty],[jy+1,ty]]){
    const o=(kk*Y+jj)*X+ix;v+=wk*wj*((1-tx)*wz[o]+tx*wz[o+1])
   }
   out[j*p.width+i]=v
  }
 }
 return out
}
self.onmessage=async e=>{
 const m=e.data;
 try{
  if(m.init){
   const url=new URL('../assets/wakelab/pilot'+m.h+'.wasm',import.meta.url);
   const bytes=await (await fetch(url)).arrayBuffer();
   const {instance}=await WebAssembly.instantiate(bytes,{env:{sin:Math.sin,cos:Math.cos}});
   w=instance.exports;frame=0;w.reset();tick=createStepper(w,m.h,m.range);
   dims=config(shape(m.h));coords=null;
   self.postMessage({ready:true,h:m.h,dims:shape(m.h),NS:config(shape(m.h)).NS});return;
  }
  if(!tick)return;
  const t0=performance.now();
  const {s,body,hydro}=tick(m.command);frame++;
  w.visual(0);
  const particles=view(w.points(),2100*4).slice();
  let slice=null,iso=null;
  if(m.plane)slice=horizontal(m.plane,s[2]);
  if(m.iso){w.extract(m.iso.level,m.iso.kind);const n=w.vcount(),k=w.icount();iso={verts:view(w.vertex(),7*n).slice(),ids:view(w.indexptr(),k,Uint32Array).slice()}}
  if(frame%16===0){const d=view(w.diagnostics(),4);if(!(d[0]<.005&&d[1]<8))throw Error('unstable')}
  const out={frame,s,body,particles,slice,region:m.plane,iso,freq:hydro.freq,cycles:hydro.cycles,fx:hydro.load[0],ms:performance.now()-t0};
  self.postMessage(out,[s.buffer,body.buffer,particles.buffer,...(slice?[slice.buffer]:[]),...(iso?[iso.verts.buffer,iso.ids.buffer]:[])]);
 }catch(error){self.postMessage({error:String(error&&error.message||error)})}
};
