// Dimensionless stylised sections. The displayed surface and the swept mask use
// the same semi-axes and the same travelling wave. u runs from nose to tail.
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x)};
const bump=(u,center,width)=>Math.exp(-(((u-center)/width)**2));
export const types=[
 {id:'mackerel',name:'鲭鱼',gait:'后体摆动',en:'Carangiform',waves:1,color:'#6de4db',tone:'蓝绿',
  note:'前段相对稳定，振幅沿后半身逐渐增加。适合作为基准工况。',
  profile(u){
   const t=smooth((u-.79)/.21),a=Math.sqrt(u*(1-u))*(1-u);
   return [.246*a+.022*Math.sqrt(u)+.004*t,.36*a+.035*Math.sqrt(u)+.135*t,.125*u*(.12+.88*u)]
  }},
 {id:'eel',name:'鳗鱼',gait:'全身波动',en:'Anguilliform',waves:1.55,color:'#d5de75',tone:'橄榄',
  note:'体形细长，较短的行波从头后方延伸到尾端。切换到俯视可观察多个波峰。',
  profile(u){
   const n=Math.sqrt(1-Math.exp(-38*u)),t=smooth((u-.70)/.30);
   return [n*(.056-.018*u-.026*t),n*(.065+.012*Math.sin(u*3)-.038*t),.112*(.24+.76*u)]
  }},
 {id:'tuna',name:'金枪鱼',gait:'尾柄驱动',en:'Thunniform',waves:.72,color:'#91b9ff',tone:'银蓝',
  note:'梭形躯干、细尾柄和高尾鳍，摆动集中在尾端。侧视更容易看出尾鳍高度。',
  profile(u){
   const n=Math.sqrt(1-Math.exp(-17*u)),a=n*bump(u,.33,.30),t=smooth((u-.84)/.16);
   return [.105*a+.013*n+.008*t,.151*a+.021*n+.19*t,.100*u**3.9]
  }},
 {id:'box',name:'箱鲀',gait:'短尾摆动',en:'Ostraciiform',waves:.4,color:'#ffbc70',tone:'琥珀',
  note:'躯干较厚，主动弯曲集中在短尾。模型保留椭圆横截面，不解析独立胸鳍。',
  profile(u){
   const n=Math.sqrt(1-Math.exp(-44*u)),v=n*(1-smooth((u-.40)/.39)),t=smooth((u-.84)/.16);
   return [.112*v+.018*n+.009*t,.147*v+.022*n+.085*t,.113*smooth((u-.64)/.36)]
  }}
];
export const modes=['指定运动','双向 · 柔尾','双向 · 柔尾与鱼体','固定直鱼'];
export const baseFreq=1/.64;
export const modeShape=u=>Math.max(0,(u-.4)/.6)**2;
export function model(id){
 const type=types[id]||types[0],samples=[];
 let vol=0,iy=0,iz=0,mq=0;
 for(let i=0;i<=192;i++){
  const u=i/192,[w,h,A]=type.profile(u),phi=modeShape(u);
  samples.push({w,h,A,phi,phase:2*Math.PI*u*type.waves});
  const dv=Math.PI*w*h*(i===0||i===192?.5:1)/192;
  vol+=dv;iy+=dv*((u-.5)**2+h*h/4);iz+=dv*((u-.5)**2+w*w/4);mq+=dv*phi**2
 }
 return {type,samples,vol,iy,iz,mq}
}
