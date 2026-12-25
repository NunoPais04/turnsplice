// Certify the projection after float32 quantization, before writing files.
// Every corner must be oriented and the perimeter must be a simple polygon.
import {unit,cross,dot} from './geometry.mjs';
import {invariant,readSurface,writeSurface} from './grid.mjs';
import {createHash} from 'node:crypto';

export function checkProjection({w,h,points},normal) {
  invariant(w*h===points.length&&h>=2&&w>=2&&w<=850&&h<=850,'patch shape');
  const axis=unit(normal),u=unit(cross(axis,Math.abs(axis[2])<.9?[0,0,1]:[0,1,0])),v=cross(axis,u);
  const pts=points.map(p=>{
    invariant(Array.isArray(p)&&p.length===3&&p.every(Number.isFinite),'missing patch vertex');
    const q=p.map(Math.fround);
    return [dot(q,u),dot(q,v)];
  });
  const sign=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
  let min=Infinity;
  for(let i=0;i<h-1;i++)for(let j=0;j<w-1;j++){
    const a=pts[i*w+j],b=pts[i*w+j+1],c=pts[(i+1)*w+j+1],d=pts[(i+1)*w+j];
    min=Math.min(min,sign(a,b,c),sign(b,c,d),sign(c,d,a),sign(d,a,b));
  }
  invariant(min>1e-6,'projected fold or collapsed patch');
  const rim=[];
  for(let j=0;j<w;j++)rim.push(pts[j]);
  for(let i=1;i<h;i++)rim.push(pts[i*w+w-1]);
  for(let j=w-2;j>=0;j--)rim.push(pts[(h-1)*w+j]);
  for(let i=h-2;i>0;i--)rim.push(pts[i*w]);
  const separated=(a,b,c,d,k)=>Math.max(a[k],b[k])<Math.min(c[k],d[k])-1e-7||
    Math.max(c[k],d[k])<Math.min(a[k],b[k])-1e-7;
  const aside=(a,b,c,d)=>{
    const x=sign(a,b,c),y=sign(a,b,d);
    return (x>1e-7&&y>1e-7)||(x< -1e-7&&y< -1e-7);
  };
  const n=rim.length;
  for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){
    if(i===0&&j===n-1)continue;
    const a=rim[i],b=rim[(i+1)%n],c=rim[j],d=rim[(j+1)%n];
    invariant(separated(a,b,c,d,0)||separated(a,b,c,d,1)||aside(a,b,c,d)||aside(c,d,a,b),
      'boundary overlaps in projection');
  }
  return {minProjectedArea:min,perimeterEdges:n};
}

export function exportPatch(dir,proposal,axis){
  const checks=checkProjection(proposal,axis);
  const label='turnsplice-'+createHash('sha256').update(JSON.stringify(proposal)).digest('hex').slice(0,24);
  writeSurface(dir,proposal,label);
  const loaded=readSurface(dir);
  invariant(loaded.w===proposal.w&&loaded.h===proposal.h&&loaded.scale.every((v,k)=>v===proposal.scale[k]),'size changed');
  let error=0;
  for(let i=0;i<proposal.points.length;i++){
    const p=proposal.points[i],q=loaded.point(Math.floor(i/loaded.w),i%loaded.w);
    invariant(p&&q&&q.every((x,j)=>Math.fround(p[j])===x),'changed point');
    error=Math.max(error,Math.hypot(...q.map((v,k)=>v-p[k])));
  }
  return {vertices:proposal.points.length,maxRoundTripError:error,...checks,label};
}
