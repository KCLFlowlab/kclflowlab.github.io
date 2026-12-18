// Nominal length and velocity remain fixed. The grid factor H is applied
// once when packing the flux coefficient into the CPU/GPU substep data.
export const minNu = 2e-7, maxNu = 4e-3;
export const minRe = 500, maxRe = 50000;
export const limit = (x,lo,hi)=>Math.max(lo,Math.min(hi,x));
export const reFor = (speed,nu)=>Math.abs(speed)/nu;
export const viscosityFor = (speed,re,previous)=>speed>0?limit(speed/re,minNu,maxNu):previous;
