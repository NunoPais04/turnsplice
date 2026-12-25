// An intentionally small TIFF subset for coordinate grids. Never guess a codec.
import {readFileSync, lstatSync, writeFileSync, mkdirSync, existsSync} from 'node:fs';
import {inflateSync} from 'node:zlib';
import {join} from 'node:path';

export function invariant(ok, why) { if (!ok) throw new Error(why); }

export function readBounded(path, max) {
  const stat = lstatSync(path);
  invariant(stat.isFile() && stat.size > 0 && stat.size <= max, 'expected a bounded regular file');
  const bytes = readFileSync(path);
  invariant(bytes.length === stat.size, 'file changed during read');
  return bytes;
}

const maxPixels = 16_000_000;
function size(w,h) {
  invariant(Number.isSafeInteger(w) && Number.isSafeInteger(h) && w >= 2 && h >= 2 &&
    w*h <= maxPixels && w <= 64000 && h <= 64000, 'bad grid dimensions');
  return w*h;
}

// Single-page, little-endian, plain or Deflate grey strips. Only the public XYZ and mask formats.
export function readTiff(b, mask=false) {
  invariant(Buffer.isBuffer(b) && b.length >= 26 && b.length <= maxPixels*4+2_000_000 &&
    b.readUInt32LE(0) === 0x002a4949, 'expected a little-endian TIFF');
  const start = b.readUInt32LE(4);
  invariant(start>=8 && start+2<=b.length, 'IFD offset');
  const count = b.readUInt16LE(start);
  invariant(count >= 5 && count<=96 && start+6+count*12<=b.length, 'IFD bounds');
  invariant(b.readUInt32LE(start+2+count*12)===0, 'multiple pages');
  const fields = new Map(), need = new Set([256,257,258,259,262,273,274,277,278,279,284,317,322,323,324,325,339]);
  for(let i=0;i<count;i++){
    const p=start+2+12*i, tag=b.readUInt16LE(p);
    if(!need.has(tag))continue;
    const type=b.readUInt16LE(p+2), num=b.readUInt32LE(p+4);
    invariant(!fields.has(tag) && [3,4].includes(type) && num>=1 && num<=64000, 'unsupported field');
    const unit=type===3?2:4, off=num*unit<=4 ? p+8:b.readUInt32LE(p+8);
    invariant(off>=8 && off+num*unit<=b.length, 'truncated tag');
    fields.set(tag,Array.from({length:num},(_,j)=>b.readUIntLE(off+j*unit,unit)));
  }
  function field(key, fallback) {
    if(!fields.has(key))return fallback;
    invariant(fields.get(key).length===1, 'expected scalar tag');
    return fields.get(key)[0];
  }
  const w=field(256),h=field(257),n=size(w,h);
  invariant(field(258)===(mask?8:32) && field(339,1)===(mask?1:3) && [1,8,32946].includes(field(259,1)) &&
    field(262)===1 && field(277,1)===1 && field(274,1)===1 && field(284,1)===1 &&
    field(317,1)===1 && ![322,323,324,325].some(t=>fields.has(t)), 'unexpected TIFF layout');
  const rows=field(278,h), lengths=fields.get(279), offsets=fields.get(273);
  invariant(rows>=1 && offsets?.length===Math.ceil(h/rows) && offsets.length===lengths?.length,'strip count');
  const out=mask?new Uint8Array(n):new Float32Array(n);
  let prev=8,pos=0;
  for(let i=0;i<offsets.length;i++){
    const off=offsets[i], len=lengths[i], pixels=w*Math.min(rows,h-rows*i);
    const expected=pixels*(mask?1:4);
    invariant(len>0 && off>=prev && off+len<=b.length &&
      (off+len<=start || off>=start+6+12*count), 'strip bounds');
    const src=b.subarray(off,off+len);
    const raw=field(259,1)===1?src:inflateSync(src,{maxOutputLength:expected});
    invariant(raw.length===expected,'wrong strip size');
    for(let k=0;k<pixels;k++){
      const v=mask?raw[k]:raw.readFloatLE(4*k);
      invariant(Number.isFinite(v) && Math.abs(v)<=1e7, 'invalid coordinate');
      out[pos++]=v;
    }
    prev=off+len;
  }
  return {w,h,data:out};
}

export function encodeTiff({w,h,data},mask=false){
  const n=size(w,h), step=mask?1:4;
  invariant(data?.length===n,'length');
  const payload=144;
  const tags=[[256,4,w],[257,4,h],[258,3,step*8],[259,3,1],[262,3,1],[273,4,payload],
    [277,3,1],[278,4,h],[279,4,step*n],[339,3,mask?1:3]];
  const b=Buffer.alloc(payload+n*step);
  b.writeUInt32LE(0x002a4949,0);
  b.writeUInt32LE(8,4);
  b.writeUInt16LE(tags.length,8);
  tags.forEach(([tag,type,v],i)=>{
    const p=10+12*i;
    b.writeUInt16LE(tag,p); b.writeUInt16LE(type,p+2); b.writeUInt32LE(1,p+4); b.writeUInt32LE(v,p+8);
  });
  for(let i=0;i<n;i++){
    const v=data[i];
    invariant(Number.isFinite(v) && Math.abs(v)<=1e7,'invalid output coordinate');
    if(mask){ invariant(Number.isInteger(v)&&v>=0&&v<=255,'mask value'); b[payload+i]=v; }
    else b.writeFloatLE(v,payload+4*i);
  }
  return b;
}

export function surface(xyz,meta,mask=null){
  invariant(Array.isArray(xyz)&&xyz.length===3,'xyz required');
  const {w,h}=xyz[0],n=size(w,h);
  invariant([...xyz,...(mask?[mask]:[])].every(t=>t.w===w&&t.h===h&&t.data.length===n),'grid size mismatch');
  invariant(meta.format==='tifxyz' && meta.type==='seg' && Array.isArray(meta.scale) && meta.scale.length===2 &&
    meta.scale.every(v=>Number.isFinite(v)&&v>0&&v<1000),'unsupported meta');
  const [x,y,z]=xyz.map(t=>t.data);
  const valid=new Uint8Array(n);
  for(let i=0;i<n;i++)valid[i]=Number((!mask||mask.data[i]===255)&&x[i]>=0&&y[i]>=0&&z[i]>0);
  return {w,h,x,y,z,valid,scale:meta.scale.slice(),point(r,c){
    if(!Number.isInteger(r)||!Number.isInteger(c)||r<0||c<0||r>=h||c>=w)return null;
    const i=r*w+c;
    return valid[i]?[x[i],y[i],z[i]]:null;
  }};
}

export function readSurface(folder){
  const meta=JSON.parse(readBounded(join(folder,'meta.json'),128000).toString('utf8'));
  const load=(f,mask=false)=>readTiff(readBounded(join(folder,f+'.tif'),maxPixels*4+2_000_000),mask);
  return surface(['x','y','z'].map(k=>load(k)),meta,existsSync(join(folder,'mask.tif'))?load('mask',true):null);
}

// Only create new directories. Valid points are re-boxed after quantization to float32.
export function writeSurface(dir,{w,h,scale,points},id){
  const n=size(w,h);
  invariant(/^[A-Za-z0-9_-]{1,90}$/.test(id)&&points.length===n,'output id or point count');
  invariant(Array.isArray(scale)&&scale.length===2&&scale.every(v=>Number.isFinite(v)&&v>0&&v<1000),'output scale');
  const box=[[Infinity,Infinity,Infinity],[-Infinity,-Infinity,-Infinity]],bufs=[];
  let valid=0;
  for(const [k,axis] of ['x','y','z'].entries()){
    const data=new Float32Array(n).fill(-1);
    for(let i=0;i<n;i++){
      const p=points[i];
      if(p===null)continue;
      invariant(p?.length===3 && p[0]>=0 && p[1]>=0 && p[2]>0,'invalid point');
      if(!k)valid++;
      data[i]=p[k];
      box[0][k]=Math.min(box[0][k],data[i]);box[1][k]=Math.max(box[1][k],data[i]);
    }
    bufs.push([axis+'.tif',encodeTiff({w,h,data})]);
  }
  invariant(valid>=4,'empty output');
  const meta={bbox:box,format:'tifxyz',scale,type:'seg',uuid:id};
  mkdirSync(dir);
  for(const [name,b] of bufs)writeFileSync(join(dir,name),b,{flag:'wx'});
  writeFileSync(join(dir,'meta.json'),JSON.stringify(meta,null,2)+'\n',{flag:'wx'});
}
