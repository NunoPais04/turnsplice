// Fixed comparisons on PHerc. 139. No region selection by fitted performance.
import {assess} from './assess.mjs';
import {distance} from './geometry.mjs';
import {invariant} from './grid.mjs';

export const windows=Object.freeze([
  [46,56,98,102],[45,55,78,82],[40,50,50,54],[48,58,146,150],[48,58,150,154],[33,43,358,362],
  ...[88,92,96,104,108,112].map(c=>[46,56,c-2,c+2])
]);
// Rotate the patch coordinates, not the volume. These transverse cuts are
// controls on the two flanks of the reported seam.
export function transpose(g){
  return {w:g.h,h:g.w,scale:[g.scale[1],g.scale[0]],point:(r,c)=>g.point(c,r)};
}
export const controls=Object.freeze([88,92,96,100,104,108,112].flatMap(c=>
  [47,55].map(r=>[c-5,c+5,r-2,r+2])));

// Transfer the seven seam centres to the nearest complete-size grid window.
// Missing interior vertices remain errors, never reasons to try a different window.
export function nearby(g,p){
  let r0,c0,best=Infinity;
  for(let r=5;r<g.h-5;r++)for(let c=2;c<g.w-2;c++){
    const q=g.point(r,c);
    if(!q)continue;
    const d=distance(q,p);
    if(d<best){r0=r;c0=c;best=d}
  }
  invariant(Number.isFinite(best),'no transfer point');
  return [r0-5,r0+5,c0-2,c0+2];
}

export function experiments(mesh){
  const main=mesh(47);
  const sites=windows.map((rect,i)=>({n:47,id:'w047-c'+(rect[2]+2),rect,
    cohort:i<5?'development':i===5?'distant':'neighbours'}));
  for(const rect of controls){
    const c=rect[0]+5,r=rect[2]+2;
    sites.push({n:47,id:'side-'+r+'-'+c,rect,flank:true,cohort:'transverse'});
  }
  for(const n of [46,48]){
    const recipient=mesh(n);
    for(const c of [88,92,96,100,104,108,112]){
      const rect=nearby(recipient,main.point(51,c));
      sites.push({n,id:'w0'+n+'-near-'+c,rect,cohort:'transfer'});
    }
  }
  return sites;
}

export function checkRegion({mesh,turns,ct,second,transform},site,inspect){
  const {n,rect,flank}=site;
  const recipient=flank?transpose(mesh(n)):mesh(n);
  return assess({recipient,donor:mesh(n+1),ct,second,transform,references:turns(n)},rect,{inspect});
}
