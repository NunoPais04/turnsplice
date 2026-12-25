// Fit a surface strip under either continuation. Every other column can be
// excluded from optimization to measure interpolation on unseen profile lines.
import {invariant} from './grid.mjs';
import {add} from './geometry.mjs';
import {anchor,diagnostics,evidence,route} from './routes.mjs';
export const median=arr=>{
  invariant(arr.length>0&&arr.every(Number.isFinite),'no finite median');
  const a=arr.slice().sort((x,y)=>x-y),k=Math.floor(a.length/2);
  return a.length%2?a[k]:(a[k-1]+a[k])*.5;
};

export function profiles(chart,ct,stride=2){
  const {w,stripes,radius}=chart;
  invariant(Number.isSafeInteger(stride)&&stride>0&&stride<=4&&(w-1)%stride===0,'invalid stride');
  return stripes.map((line,j)=>j%stride?null:{j,data:evidence(line,ct,radius)}).filter(Boolean);
}

function pin(path,start,end) {
  const d=path.depth,h=d.length;
  const left=start-d[0],right=end-d[h-1];
  d[0]=start;d[1]+=left*.5;d[h-1]=end;d[h-2]+=right*.5;
  return path;
}

export function fit(chart,bank,from,to,options={}) {
  const h=chart.h;
  const tether=options.tether??0;
  invariant(Number.isFinite(tether)&&tether>=0&&tether<=1,'tether');
  const limit=options.limit??Infinity;
  invariant(limit===Infinity||(Number.isFinite(limit)&&limit>=1),'corridor');
  const initial=bank.map(({j,data})=>{
    const line=chart.stripes[j];
    const start=anchor(line,0,from),end=anchor(line,h-1,to);
    invariant(Number.isFinite(start)&&Number.isFinite(end),'donor boundary missing or ambiguous');
    const p=route(data,start,end,{reach:.501,anchor:0,tether,limit});
    invariant(p,'not enough volume for a complete path');
    return {...pin(p,start,end),start,end};
  });
  const d=initial.map(p=>p.depth),scores=initial.map(p=>p.total);
  const {sweeps=6,tension=.038}=options;
  invariant(Number.isSafeInteger(sweeps)&&sweeps>=0&&sweeps<=12&&tension>=0&&tension<=.25,'fit settings');
  for(let n=0;n<sweeps;n++){
    for(let i=0;i<bank.length;i++){
      const k=n%2?bank.length-1-i:i,near=[];
      if(k>0)near.push(d[k-1]);
      if(k+1<bank.length)near.push(d[k+1]);
      const {start,end}=initial[k];
      const p=route(bank[k].data,start,end,{reach:.501,anchor:0,tether,limit,lateral:near,tension});
      invariant(p,'lost path');
      d[k]=pin(p,start,end).depth;
    }
  }
  const stride=bank[1].j;
  const depths=chart.stripes.map((line,j)=>{
    const l=Math.floor(j/stride),q=j/stride-l;
    if(!q)return d[l];
    const a=Float64Array.from(d[l],(x,i)=>x*(1-q)+q*d[l+1][i]);
    const start=anchor(line,0,from),end=anchor(line,h-1,to);
    invariant(Number.isFinite(start)&&Number.isFinite(end),'unobserved boundary missing');
    return pin({depth:a},start,end).depth;
  });
  return {depths,scores};
}

export function evaluate(chart,depths,ct,select=()=>true) {
  const paths=depths.map((d,j)=>select(j)?diagnostics(chart.stripes[j],d,ct):null).filter(Boolean);
  invariant(paths.length===depths.filter((_,j)=>select(j)).length&&paths.length>0,'unobserved samples or empty set');
  const change=[],rough=[];
  for(let j=1;j<depths.length;j++)for(let i=0;i<depths[j].length;i++){
    change.push(Math.abs(depths[j][i]-depths[j-1][i]));
    if(j>=2)rough.push(Math.abs(depths[j][i]+depths[j-2][i]-2*depths[j-1][i]));
  }
  const q=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.floor((a.length-1)*p)];
  const mean=a=>a.reduce((s,t)=>s+t,0)/a.length;
  return {lines:paths.length,weak:mean(paths.map(t=>t.dark)),medianRun:median(paths.map(t=>t.longest)),
    maxRun:Math.max(...paths.map(t=>t.longest)),meanSignal:mean(paths.map(t=>t.mean)),
    lateral95:q(change,.95),maxLateral:change.reduce((a,b)=>Math.max(a,b),0),rough95:q(rough,.95)};
}

export function patch(chart,depths) {
  const {w,h,stripes,scale}=chart,points=[];
  for(let i=0;i<h;i++)for(let j=0;j<w;j++)points.push(add(stripes[j].guide[i],chart.axis,depths[j][i]));
  return {w,h,scale,points};
}
