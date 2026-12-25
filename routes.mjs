// Compare complete boundary conditions, not just the brightest nearby voxel.
import {invariant} from './grid.mjs';
import {add,bilinear,chartAxis,projector,distance} from './geometry.mjs';

export const clamp=(a,b,c)=>Math.min(c,Math.max(a,b));
export function cutChart(grid,other,rect,subdiv=10,radius=56){
  invariant(Array.isArray(rect)&&rect.length===4&&rect.every(Number.isSafeInteger),'invalid rectangle');
  const [i0,i1,j0,j1]=rect;
  invariant(Number.isInteger(subdiv)&&subdiv>=2&&subdiv<=24,'invalid sampling');
  invariant(Number.isInteger(radius)&&radius>=8&&radius<=120,'invalid radius');
  invariant(i0>=0&&i1<grid.h&&j0>=0&&j1<grid.w&&i1-i0>=2&&j1>j0,'rectangle bounds');
  const w=(j1-j0)*subdiv+1,h=(i1-i0)*subdiv+1;
  invariant(w*h*(radius*2+1)<=8_000_000&&w<=800&&h<=850,'crop a smaller patch');
  const {axis,margin}=chartAxis(grid,i0,i1,j0,j1);
  invariant(margin>=.21,'a single projection would fold here');
  const find=projector(other,axis);
  const stripes=Array.from({length:w},(_,j)=>{
    const col=j0+j/subdiv;
    const guide=Array.from({length:h},(_,i)=>bilinear(grid,i0+i/subdiv,col));
    invariant(guide.every(Boolean),'a guide vertex is missing');
    const donor=guide.map(v=>find(v,radius));
    return {col,guide,donor,axis};
  });
  return {rect,w,h,stripes,margin,axis,subdiv,radius,scale:grid.scale.map(t=>t*subdiv)};
}

export function evidence(line,ct,radius,air=58,tissue=116) {
  const N=radius*2+1,h=line.guide.length;
  const costs=new Float32Array(h*N),tone=new Float32Array(N+2);
  for(let i=0;i<h;i++){
    const p=line.guide[i],u=line.axis;
    for(let k=0;k<N+2;k++){
      const d=k-radius-1;
      tone[k]=ct(p[0]+u[0]*d,p[1]+u[1]*d,p[2]+u[2]*d);
    }
    for(let k=0;k<N;k++){
      const score=(tone[k]+2*tone[k+1]+tone[k+2])*.25;
      costs[i*N+k]=Number.isFinite(score) ? clamp(0,1,(tissue-score)/(tissue-air))**2:Infinity;
    }
  }
  return {costs,N,h,radius};
}

// Viterbi in (depth, depth increment). Keep endpoint constraints separate from
// the CT term so that alternatives use the same search space and evidence.
export function route(e,start,end,options={}) {
  const {h,N,radius:R,costs}=e;
  if(![start,end].every(d=>Number.isFinite(d)&&Math.abs(d)<=R))return null;
  const {slope=3,curve=.08,speed=.026,reach=3,anchor=.091,prior=0.000003,lateral=[],tension=0,tether=0,limit=Infinity}=options;
  invariant(Number.isSafeInteger(slope)&&slope>=1&&slope<=6,'bad slope');
  const B=2*slope+1,S=N*B;
  const back=new Int8Array(h*S);
  let prev=new Float64Array(S).fill(Infinity),curr=new Float64Array(S);
  for(let k=0;k<N;k++){
    const delta=Math.abs(k-R-start);
    if(delta<=reach)prev[k*B+slope]=costs[k]+anchor*delta*delta;
  }
  const penalty=Float64Array.from({length:B},(_,v)=>curve*v*v);
  for(let i=1;i<h;i++){
    for(let k=0;k<N;k++){
      const d=k-R,dz=Math.abs(d-end);
      // Penalize drift relative to the line joining the two boundary offsets.
      // A zero tether exactly replays the untethered pilot.
      const shift=d-(start+(end-start)*i/(h-1));
      let energy=Math.abs(shift)<=limit?costs[i*N+k]+prior*d*d+tether*shift*shift:Infinity;
      if(i===h-1)energy+=dz>reach?Infinity:anchor*dz*dz;
      for(const neighbor of lateral){
        const off=Math.abs(d-neighbor[i]);
        energy+=tension*(off<=3 ? off*off:6*off-9);
      }
      for(let j=0;j<B;j++){
        const s=k*B+j,v=j-slope,q=k-v;
        if(q<0||q>=N||energy===Infinity){curr[s]=Infinity;continue;}
        let best=Infinity,index=0;
        for(let l=0;l<B;l++){
          const value=prev[q*B+l]+penalty[Math.abs(j-l)];
          if(value<best){best=value;index=l;}
        }
        curr[s]=best+energy+speed*v*v;
        back[i*S+s]=index;
      }
    }
    const tmp=prev;prev=curr;curr=tmp;
  }
  let state=-1,total=Infinity;
  for(let s=0;s<S;s++)if(prev[s]<total){total=prev[s];state=s}
  if(state<0)return null;
  const depth=new Float64Array(h);
  for(let i=h-1;i>=0;i--){
    const k=Math.floor(state/B);
    depth[i]=k-R;
    state=(k-(state%B-slope))*B+back[i*S+state];
  }
  return {total,depth};
}

export function anchor(line,i,useDonor){
  if(!useDonor)return 0;
  return line.donor[i].length===1?line.donor[i][0]:NaN;
}

export function diagnostics(line,depth,ct,cutoff=70) {
  const h=depth.length;
  let dark=0,longest=0,streak=0,mean=0,points=0,worst=255,sharpest=0;
  for(let i=1;i<h;i++){
    const prev=add(line.guide[i-1],line.axis,depth[i-1]),curr=add(line.guide[i],line.axis,depth[i]);
    const d=distance(curr,prev);
    if(i>1)sharpest=Math.max(sharpest,Math.abs(depth[i]+depth[i-2]-2*depth[i-1]));
    // Quarter positions are outside the route's sample lattice.
    for(const f of [.25,.75]){
      const t=ct(curr[0]*f+prev[0]*(1-f),curr[1]*f+prev[1]*(1-f),curr[2]*f+prev[2]*(1-f));
      if(!Number.isFinite(t))return null;
      points++;mean+=t;worst=Math.min(t,worst);
      if(t<cutoff){dark++;streak+=d*.5;longest=Math.max(streak,longest)}
      else streak=0;
    }
  }
  return {mean:mean/points,dark:dark/points,longest,worst,sharpest};
}
