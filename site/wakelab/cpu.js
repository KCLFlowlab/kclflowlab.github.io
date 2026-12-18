import {kinematics} from './motion.js';
import {config,shape} from './grid.js';
export function createStepper(w,h){
 const c=config(shape(h)),m=kinematics(c),block=new Float32Array(w.memory.buffer,w.packed(),832*c.NS);
 return cmd=>{
  block.set(m.next(cmd));const p=w.advanceFrame();
  const hydro=m.finish(new Float32Array(w.memory.buffer,p,7),w.bulkSpeed(),w.exitSpeed());
  return {s:m.s.slice(),body:m.body.slice(),hydro}
 }
}
