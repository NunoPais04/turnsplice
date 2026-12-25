// Optional external comparison. A second unrolling is a reference, never ground truth.
import {inflateSync,crc32} from 'node:zlib';
import {invariant} from './grid.mjs';
import {dot,sub,add} from './geometry.mjs';

function paeth(a,b,c){
  const u=Math.abs(b-c),v=Math.abs(a-c),w=Math.abs(a+b-2*c);
  return u<=v&&u<=w?a:v<=w?b:c;
}
// The reference uncertainty array is stored as an 8-bit grayscale, non-interlaced PNG.
export function readConfidence(b,w,h){
  invariant(Buffer.isBuffer(b)&&b.length<2_000_000&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a','uncertainty format');
  invariant(w*h>0&&w*h<=4_000_000&&w>=2&&h>=2,'uncertainty dimensions');
  let done=false,count=0;
  const compressed=[];
  for(let off=8;off<b.length;){
    const len=b.readUInt32BE(off),tag=b.toString('latin1',off+4,off+8),p=off+8;
    invariant(!done&&p+len+4<=b.length&&crc32(b.subarray(off+4,p+len))===b.readUInt32BE(p+len),'invalid PNG chunk');
    invariant(++count<128,'too many chunks');
    if(count===1){
      invariant(tag==='IHDR'&&len===13&&b.readUInt32BE(p)===w&&b.readUInt32BE(p+4)===h&&
        b[p+8]===8&&b.readUInt32BE(p+9)===0,'not a grayscale mask');
    }else if(tag==='IDAT')compressed.push(b.subarray(p,p+len));
    else if(tag==='IEND'&&len===0)done=true;
    else invariant(false,'unexpected mask chunk');
    off=p+len+4;
  }
  invariant(done&&compressed.length,'incomplete mask');
  const bytes=inflateSync(Buffer.concat(compressed),{maxOutputLength:(w+1)*h});
  invariant(bytes.length===(w+1)*h,'mask length');
  const out=new Uint8Array(w*h);
  for(let r=0;r<h;r++){
    const k=r*(w+1),f=bytes[k];
    invariant(f<=4,'filter');
    for(let c=0;c<w;c++){
      const i=r*w+c,a=c?out[i-1]:0,b=r?out[i-w]:0,d=r&&c?out[i-w-1]:0;
      const v=f===0?0:f===1?a:f===2?b:f===3?(a+b)>>1:paeth(a,b,d);
      out[i]=bytes[k+1+c]+v;
      invariant([0,90,255].includes(out[i]),'unknown mask category');
    }
  }
  return out;
}

function segment2(p,a,b){
  const d=sub(b,a),t=Math.max(0,Math.min(1,dot(sub(p,a),d)/(dot(d,d)||1)));
  const e=sub(p,add(a,d,t));
  return dot(e,e);
}

// Orthogonal projection into the triangle plane followed by clamping to edges.
export function triangle2(p,a,b,c) {
  const x=sub(b,a),y=sub(c,a),e=sub(p,a);
  const xx=dot(x,x),yy=dot(y,y),xy=dot(x,y),ex=dot(e,x),ey=dot(e,y);
  const det=xx*yy-xy*xy;
  if(det>1e-10){
    const u=(ex*yy-ey*xy)/det,v=(ey*xx-ex*xy)/det;
    if(u>=0&&v>=0&&u+v<=1){
      const f=add(add(e,x,-u),y,-v);
      return dot(f,f);
    }
  }
  return Math.min(segment2(p,a,b),segment2(p,b,c),segment2(p,c,a));
}

const cell=32;
const key=(x,y,z)=>x+','+y+','+z;
const steps=x=>Math.floor(x/cell);
export function vicinity(chart,limit=28) {
  invariant(limit>0&&limit<=48,'comparison extent');
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(const s of chart.stripes)for(const p of s.guide)for(let k=0;k<3;k++){
    lo[k]=Math.min(lo[k],p[k]-chart.radius-limit-1);
    hi[k]=Math.max(hi[k],p[k]+chart.radius+limit+1);
  }
  const banks=[];
  function append(label,g,flags) {
    invariant(flags.length===g.w*g.h&&banks.length<8,'confidence grid mismatch');
    const bins=new Map();
    let places=0;
    function put(i,j,k){
      if(!(g.valid[i]&&g.valid[j]&&g.valid[k]))return;
      const a=[g.x[i],g.y[i],g.z[i]],b=[g.x[j],g.y[j],g.z[j]],c=[g.x[k],g.y[k],g.z[k]];
      const x0=steps(Math.min(a[0],b[0],c[0])),x1=steps(Math.max(a[0],b[0],c[0]));
      const y0=steps(Math.min(a[1],b[1],c[1])),y1=steps(Math.max(a[1],b[1],c[1]));
      const z0=steps(Math.min(a[2],b[2],c[2])),z1=steps(Math.max(a[2],b[2],c[2]));
      invariant((x1-x0+1)*(y1-y0+1)*(z1-z0+1)<=216,'unsafe reference span');
      const t={a,b,c,ok:flags[i]===90&&flags[j]===90&&flags[k]===90};
      for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)for(let z=z0;z<=z1;z++){
        invariant(++places<=200000,'comparison crop too large');
        const id=key(x,y,z);
        if(!bins.has(id))bins.set(id,[]);
        bins.get(id).push(t);
      }
    }
    const w=g.w;
    for(let i=0;i<g.h*w-w;i++){
      if(i%w===w-1)continue;
      const j=i+1,k=i+w,m=k+1;
      if(Math.min(g.x[i],g.x[j],g.x[k],g.x[m])>hi[0]||Math.max(g.x[i],g.x[j],g.x[k],g.x[m])<lo[0]||
         Math.min(g.y[i],g.y[j],g.y[k],g.y[m])>hi[1]||Math.max(g.y[i],g.y[j],g.y[k],g.y[m])<lo[1]||
         Math.min(g.z[i],g.z[j],g.z[k],g.z[m])>hi[2]||Math.max(g.z[i],g.z[j],g.z[k],g.z[m])<lo[2])continue;
      put(i,j,m);put(i,m,k);
    }
    banks.push({label,bins});
  }
  function nearest(p){
    const hits=[];
    for(const {label,bins} of banks){
      let d2=limit*limit,best=null;
      for(let x=steps(p[0]-limit);x<=steps(p[0]+limit);x++)
        for(let y=steps(p[1]-limit);y<=steps(p[1]+limit);y++)
          for(let z=steps(p[2]-limit);z<=steps(p[2]+limit);z++){
            const bag=bins.get(key(x,y,z));
            if(!bag)continue;
            for(const t of bag){
              const d=triangle2(p,t.a,t.b,t.c);
              if(d<d2){d2=d;best=t}
            }
          }
      if(best)hits.push({label,d:Math.sqrt(d2),ok:best.ok});
    }
    return hits.sort((a,b)=>a.d-b.d);
  }
  return {append,nearest,limit};
}
export function geometryCheck(chart,ds,near){
  let total=0,certain=0,ambiguous=0,doubt=0,far=0;
  const counts={},all={},bands=[], distances=[];
  for(let i=0;i<chart.h;i+=2){
    const row={};
    for(let j=1;j<chart.w;j+=2){
      total++;
      const p=add(chart.stripes[j].guide[i],chart.axis,ds[j][i]);
      const [a,b]=near.nearest(p);
      if(!a||a.d>8){far++;continue}
      all[a.label]=(all[a.label]||0)+1;
      if(!a.ok){doubt++;continue}
      if((b?.d??near.limit)-a.d<3){ambiguous++;continue}
      distances.push(a.d);
      certain++;counts[a.label]=(counts[a.label]||0)+1;
      row[a.label]=(row[a.label]||0)+1;
    }
    bands.push(row);
  }
  distances.sort((a,b)=>a-b);
  return {total,certain,ambiguous,doubt,far,counts,all,
    medianDistance:distances[Math.floor(certain/2)]??null,bands};
}
