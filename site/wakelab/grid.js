// Lengths are in body lengths. H is the number of streamwise cells per L.
export const levels=[8,10,12,14,16,18,20,24,28,32,36,40,44,48,52];
export const shape=h=>[12*h,2*h+8,4*Math.ceil(.45*h)+8];
export function config(dims){
 const [X,Y,Z]=dims,H=X/12,N=X*Y*Z;
 if(!dims.every(n=>Number.isInteger(n)&&n%4===0)||X<96||X>960||Y<24||Y>192||Z<24||Z>160||N>8388608)
  throw Error('各轴须为 4 的倍数。X 96–960，Y 24–192，Z 24–160，总数不超过 8,388,608。');
 const HY=(Y-8)/2,HZ=4*Math.ceil(H*.45)+8===Z?H:(Z-8)/1.8;
 const NS=Math.max(2,Math.ceil(Math.max(H,HY,HZ)/10));
 return {X,Y,Z,N,H,HY,HZ,NS,dt:.02/NS};
}
// Orthogonal diagonalization of the symmetric half-domain mass-scaled operator.
function jacobi(A,m){
 const V=new Float64Array(m*m);
 for(let i=0;i<m;i++)V[i*m+i]=1;
 for(let sweep=0;sweep<65;sweep++){
  let off=0;
  for(let i=0;i<m;i++)for(let j=i+1;j<m;j++){
   const a=A[i*m+i],d=A[j*m+j],b=A[i*m+j];
   if(Math.abs(b)<2e-15)continue;
   off++;const t0=(d-a)/(2*b),t=(t0<0?-1:1)/(Math.abs(t0)+Math.hypot(t0,1)),c=1/Math.sqrt(1+t*t),s=t*c;
   A[i*m+i]=a-b*t;A[j*m+j]=d+b*t;A[i*m+j]=A[j*m+i]=0;
   for(let k=0;k<m;k++){
    if(k!==i&&k!==j){
     let p=A[k*m+i],q=A[k*m+j];A[i*m+k]=A[k*m+i]=c*p-s*q;A[j*m+k]=A[k*m+j]=s*p+c*q;
    }
    let p=V[k*m+i],q=V[k*m+j];V[k*m+i]=c*p-s*q;V[k*m+j]=s*p+c*q;
   }
  }
  if(!off)break;
  if(sweep===64)throw Error('网格分解未收敛');
 }
 const order=Array.from({length:m},(_,i)=>i).sort((i,j)=>A[i*m+i]-A[j*m+j]);
 return {lambda:order.map(i=>A[i*m+i]),get:(i,j)=>V[i*m+order[j]]};
}
export function axis(n,len,h,core,H){
 const m=n/2,p=Math.min(m-1,Math.floor(h*core));
 let lo=1,hi=10;
 for(let t=0;t<64;t++){
  let r=(hi+lo)/2,sum=p;
  for(let j=1;j<=m-p;j++)sum+=r**j;
  if(sum>len*h/2)hi=r;else lo=r;
 }
 const w=Float64Array.from({length:n},(_,i)=>H/h*lo**Math.max(0,Math.abs(i+.5-m)+.5-p));
 const x=new Float32Array(n);
 let pos=-len/2;
 for(let i=0;i<n;i++){x[i]=pos+w[i]/H*.5;pos+=w[i]/H}
 if(Math.abs(pos-len/2)>1.e-7)throw Error('网格长度检查失败');
 const f=new Float32Array(m*m*2),b=new Float32Array(m*m*2),eig=[];
 for(let k=0;k<2;k++){
  const A=new Float64Array(m*m);
  for(let i=0;i<m;i++){
   for(let d of [-1,1]){
    let j=i+d,wall=j<0||j>=m;if(wall)j=i;
    let coef=2/(w[i]+w[j]);
    A[i*m+i]+=coef/w[i];
    A[i*m+j]-=(wall&&k===1&&i===m-1?-1:1)*coef/Math.sqrt(w[i]*w[j]);
   }
  }
  const e=jacobi(A,m);eig.push(...e.lambda);
  for(let i=0;i<m;i++)for(let j=0;j<m;j++){
   let v=e.get(i,j)/Math.sqrt(2*w[i]);
   f[2*(j*m+i)+k]=w[i]*v;b[2*(i*m+j)+k]=v;
  }
 }
 eig[0]=0;return {x,w,f,b,eig}
}
export function makeGrid(c){
 const {X,Y,Z,H,HY,HZ}=c;
 const y=axis(Y,6,HY,c.cy??.54,H),z=axis(Z,6,HZ,c.cz??.46,H);
 const x=Float32Array.from({length:X},(_,i)=>(i+.5)/H-3);
 // Reflect the pressure evenly about both end faces. On this doubled line,
 // (I-a(P+P^-1))(I+a(P+P^-1))=(1-2a²)I-a²(P²+P^-2).
 // Normalize each averaging stage to preserve constants. Restore 1/lambda last.
 const coeff=new Float32Array(Y*Z*16);
 for(let k=0;k<Z;k++)for(let j=0;j<Y;j++){
  let lam=y.eig[j]+z.eig[k],row=(k*Y+j)*16;
  if(!row)continue;
  let a=1/(2+lam),d=1,n=0;
  while(a>1e-10&&d%(2*X)!==0){
   if(n>=14)throw Error('超出压力分解层数');
   coeff[row+2+n++]=a/(1+2*a);a=a*a/(1-2*a*a);d*=2;
  }
  coeff[row]=1/lam;coeff[row+1]=n;
 }
 return {x,y,z,coeff,ax:new Float32Array([...y.w,...z.w,...y.x,...z.x])}
}

export function gridEdges(dims){
 const c=config(dims),g=makeGrid(c);
 return [g.x,g.y.x,g.z.x].map((coords,k)=>{
  let p=[-3,-3,-3][k],out=[p];
  for(let v of coords){p=2*v-p;out.push(p)}
  return out.slice(1,-1)
 })
}
