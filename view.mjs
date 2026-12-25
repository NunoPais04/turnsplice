// An offline, private review of the proposed geometry. No path, URL or user text
// is interpolated into markup. Embedded sections contain scan data: keep local.
import {readFileSync} from 'node:fs';
import {add} from './geometry.mjs';

export function makeReview({chart,sets},ct,report){
  const {h,w,rect,subdiv,axis,radius}=chart,depthCount=2*radius+1;
  const pixels=Buffer.alloc(w*h*depthCount),unknown=Buffer.alloc(w*h*depthCount);
  let index=0;
  const lines=chart.stripes.map((line,j)=>{
    for(let i=0;i<h;i++)for(let d=-radius;d<=radius;d++){
      const v=ct(...add(line.guide[i],axis,d));
      if(Number.isFinite(v))pixels[index]=Math.round(v);else unknown[index]=1;
      index++;
    }
    return {
      guide:line.guide.map(p=>p.map(t=>+t.toFixed(5))),
      donor:line.donor.map(xs=>xs.length===1?+xs[0].toFixed(3):null),
      same:[...sets.guardedSame[j]],splice:[...sets.splice[j]],linear:[...sets.linear[j]],reference:sets.reference?.[j]
    };
  });
  const doc={h,w,rect,subdiv,axis,radius,depthCount,lines,report,slices:crossSections(chart,ct),
    pixels:pixels.toString('base64'),unknown:unknown.toString('base64')};
  const json=JSON.stringify(doc).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
  const template=readFileSync(new URL('review.html',import.meta.url),'utf8');
  return template.replace('<!-- NUMERIC_DATA -->',()=>json);
}

// Small native XY slices near the middle profile. Missing material outside
// the supplied crop stays visibly hatched. No other acquisition is sampled.
export function crossSections(chart,ct){
  const grid=chart.stripes[Math.floor(chart.w/2)].guide;
  const w=168,h=104,n=15;
  return Array.from({length:n},(_,k)=>{
    const p=grid[Math.round((.07+.86*k/(n-1))*(grid.length-1))].map(Math.round);
    const x0=p[0]-w/2,y0=p[1]-h/2,z=p[2];
    const data=Buffer.alloc(w*h),gaps=Buffer.alloc(Math.ceil(w*h/8));
    for(let i=0;i<w*h;i++){
      const v=ct(x0+i%w,y0+Math.floor(i/w),z);
      if(Number.isFinite(v))data[i]=Math.round(v);else gaps[i>>3]|=1<<(i&7);
    }
    return {w,h,x0,y0,z,data:data.toString('base64'),gaps:gaps.toString('base64')};
  });
}
