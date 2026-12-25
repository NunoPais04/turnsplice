// Check a completed fit on a separate acquisition. No calls from the optimizer.
import {add} from './geometry.mjs';
import {invariant} from './grid.mjs';

export function transfer(M,scale=4,phase=0) {
  invariant(Array.isArray(M)&&M.length===3&&M.every(r=>Array.isArray(r)&&r.length===4&&r.every(Number.isFinite)),'affine 3x4 required');
  invariant(Number.isFinite(scale)&&scale>0&&Number.isFinite(phase),'bad level');
  const a=M.map((r,i)=>[...r.slice(0,3),Number(i===0),Number(i===1),Number(i===2)]);
  for(let i=0;i<3;i++){
    let p=i;
    for(let k=i+1;k<3;k++)if(Math.abs(a[k][i])>Math.abs(a[p][i]))p=k;
    [a[i],a[p]]=[a[p],a[i]];
    const d=a[i][i];
    invariant(Math.abs(d)>1e-10,'singular transform');
    for(let j=0;j<6;j++)a[i][j]/=d;
    for(let k=0;k<3;k++)if(i!==k){
      const f=a[k][i];
      for(let j=0;j<6;j++)a[k][j]-=f*a[i][j];
    }
  }
  return p=>{
    const x=p[0]-M[0][3],y=p[1]-M[1][3],z=p[2]-M[2][3];
    return a.map(t=>(t[3]*x+t[4]*y+t[5]*z-phase)/scale);
  };
}
function distribution(values){
  invariant(values.length>=1,'empty measurements');
  values.sort((a,b)=>a-b);
  const q=p=>values[Math.floor((values.length-1)*p)];
  return {n:values.length,p10:q(.1),p50:q(.5),p90:q(.9),
    mean:values.reduce((a,b)=>a+b,0)/values.length,
    weak:values.filter(a=>a<70).length/values.length};
}

export function secondScan(chart,sets,ct2,M,phase=0){
  const toScan=transfer(M,4,phase),out={};
  // Same columns, longitudinal coordinates, axis and registration for each method.
  for(const [name,depths] of Object.entries(sets)){
    const vals=Array.from({length:4},()=>[]);
    for(let j=1;j<chart.w;j+=2){
      const col=chart.stripes[j],d=depths[j];
      for(let i=1;i<chart.h;i++)for(const f of [.25,.75]){
        const left=add(col.guide[i-1],chart.axis,d[i-1]),right=add(col.guide[i],chart.axis,d[i]);
        const p=left.map((v,k)=>(1-f)*v+f*right[k]);
        let best=ct2(...toScan(p));
        for(let shift=0;shift<=3;shift++){
          if(shift)best=Math.max(best,
            ct2(...toScan(add(p,chart.axis,shift))),ct2(...toScan(add(p,chart.axis,-shift))));
          invariant(Number.isFinite(best),'secondary acquisition incomplete');
          vals[shift].push(best);
        }
      }
    }
    out[name]=vals.map(distribution);
  }
  return out;
}
