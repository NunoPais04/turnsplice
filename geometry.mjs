// An orientable chart through two possibly mislabelled windings.
import {invariant} from './grid.mjs';
export const add=(a,b,t=1)=>[a[0]+t*b[0],a[1]+t*b[1],a[2]+t*b[2]];
export const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const unit=a=>{
  const d=Math.sqrt(dot(a,a));
  invariant(d>1e-10 && Number.isFinite(d),'degenerate direction');
  return [a[0]/d,a[1]/d,a[2]/d];
};
export const distance=(a,b)=>Math.sqrt(dot(sub(a,b),sub(a,b)));
export const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const lerp=(a,b,f)=>add(a,sub(b,a),f);
export function bilinear(g,r,c) {
  invariant(r>=0&&c>=0&&r<=g.h-1&&c<=g.w-1,'outside grid');
  const i=Math.min(g.h-2,Math.floor(r)),j=Math.min(g.w-2,Math.floor(c));
  const x=c-j,y=r-i;
  const a=g.point(i,j),b=g.point(i,j+1),d=g.point(i+1,j),e=g.point(i+1,j+1);
  if(!a||!b||!d||!e) return null;
  return lerp(lerp(a,b,x),lerp(d,e,x),y);
}

// Find one ray direction giving positive projected area for every corner of
// each guide quad. A depth change along this direction cannot flip the chart.
export function chartAxis(g,r0,r1,c0,c1){
  const normals=[];
  for(let r=r0;r<r1;r++)for(let c=c0;c<c1;c++){
    const a=g.point(r,c),b=g.point(r,c+1),d=g.point(r+1,c),e=g.point(r+1,c+1);
    invariant(a&&b&&d&&e,'missing guide quad');
    for(const u of [sub(b,a),sub(e,d)])for(const v of [sub(d,a),sub(e,b)])normals.push(unit(cross(u,v)));
  }
  invariant(normals.length>0,'empty patch');
  let axis=unit(normals.reduce((x,y)=>add(x,y)));
  let best=axis,margin=-Infinity;
  for(let t=0;t<240;t++){
    let worst=normals[0],m=dot(axis,worst);
    for(const v of normals){const score=dot(v,axis);if(score<m){m=score;worst=v}}
    if(m>margin){margin=m;best=axis}
    if(m>0.94)break;
    axis=unit(add(axis,worst,0.3/(1+t*.13)));
  }
  return {axis:best,margin};
}

// Intersect the whole line with a donor surface, without requiring identical UV grids.
// One record per crossing. Coincident hits at triangulation edges count once.
export function projector(g,axis){
  const h=unit(cross(axis,Math.abs(axis[2])<.9?[0,0,1]:[0,1,0])),v=cross(axis,h);
  const bins=new Map(),scale=32;
  const key=(i,j)=>i+','+j;
  const u=p=>dot(p,h),w=p=>dot(p,v);
  let entries=0;
  function insert(a,b,c){
    if(!a||!b||!c)return;
    const ax=u(a),ay=w(a),bx=u(b),by=w(b),cx=u(c),cy=w(c);
    const x0=Math.floor((Math.min(ax,bx,cx)-1e-5)/scale),y0=Math.floor((Math.min(ay,by,cy)-1e-5)/scale);
    const x1=Math.floor((Math.max(ax,bx,cx)+1e-5)/scale),y1=Math.floor((Math.max(ay,by,cy)+1e-5)/scale);
    const det=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay);
    if(Math.abs(det)<1e-8)return;
    invariant((x1-x0+1)*(y1-y0+1)<=256,'oversized donor quad');
    const t=[ax,ay,(cy-ay)/det,(ax-cx)/det,(ay-by)/det,(bx-ax)/det,dot(a,axis),dot(sub(b,a),axis),dot(sub(c,a),axis)];
    for(let i=x0;i<=x1;i++)for(let j=y0;j<=y1;j++){
      invariant(++entries<4_000_000,'crop donor first');
      const k=key(i,j);
      if(!bins.has(k))bins.set(k,[]);
      bins.get(k).push(t);
    }
  }
  for(let r=1;r<g.h;r++)for(let c=1;c<g.w;c++){
    const a=g.point(r-1,c-1),b=g.point(r-1,c),d=g.point(r,c-1),e=g.point(r,c);
    insert(a,b,e);insert(a,e,d);
  }
  return function depths(p,radius){
    const x=u(p),y=w(p),z=dot(p,axis),hits=[];
    for(const t of bins.get(key(Math.floor(x/scale),Math.floor(y/scale)))??[]){
      const s=(x-t[0])*t[2]+(y-t[1])*t[3],q=(x-t[0])*t[4]+(y-t[1])*t[5];
      if(s< -1e-7||q< -1e-7||s+q>1+1e-7)continue;
      const d=t[6]+t[7]*s+t[8]*q-z;
      if(Math.abs(d)<=radius&&!hits.some(e=>Math.abs(e-d)<1e-4))hits.push(d);
    }
    return hits.sort((a,b)=>a-b);
  };
}
