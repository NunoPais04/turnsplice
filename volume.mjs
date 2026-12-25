// An explicit crop, populated from uncompressed, C-order Zarr v2 arrays.
// Coordinates in all geometry APIs are XYZ, integer centre = native voxel centre.
// Chunk paths and memory order are ZYX. Missing chunks stay unknown.
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {readBounded, invariant} from './grid.mjs';

export function blockVolume(shape,side,load) {
  invariant(Array.isArray(shape)&&shape.length===3&&shape.every(t=>Number.isSafeInteger(t)&&t>=2&&t<=1e7),'volume shape');
  invariant(Number.isSafeInteger(side)&&side>=2&&side<=256,'unsupported block size');
  const [nz,ny,nx]=shape,sy=Math.ceil(ny/side),sx=Math.ceil(nx/side);
  invariant(Number.isSafeInteger(Math.ceil(nz/side)*sx*sy),'unsafe key');
  const cache=new Map();
  let last=-1, data;
  function sample(x,y,z){
    const ix=Math.floor(x/side),iy=Math.floor(y/side),iz=Math.floor(z/side);
    const t=(iz*sy+iy)*sx+ix;
    if(last!==t){
      if(!cache.has(t)){
        invariant(cache.size<Math.min(4096,Math.floor(512*1024**2/side**3)),'region too large');
        const b=load(iz,iy,ix);
        invariant(b===null||(b instanceof Uint8Array&&b.byteLength===side**3),'truncated chunk');
        cache.set(t,b);
      }
      data=cache.get(t);last=t;
    }
    return data===null?NaN:data[((z%side)*side+(y%side))*side+(x%side)];
  }
  return (x,y,z)=>{
    if(!(x>=0&&y>=0&&z>=0&&x<=nx-1&&y<=ny-1&&z<=nz-1))return NaN;
    const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);
    const fx=x-i,fy=y-j,fz=z-k;
    // Do not require a neighbour in an unloaded chunk for an exact centre.
    const u=i+Number(fx>0),v=j+Number(fy>0),w=k+Number(fz>0);
    const a=sample(i,j,k)*(1-fx)+sample(u,j,k)*fx;
    const b=sample(i,v,k)*(1-fx)+sample(u,v,k)*fx;
    const c=sample(i,j,w)*(1-fx)+sample(u,j,w)*fx;
    const d=sample(i,v,w)*(1-fx)+sample(u,v,w)*fx;
    return (a*(1-fy)+b*fy)*(1-fz)+(c*(1-fy)+d*fy)*fz;
  };
}

export function readLevel(dir){
  const m=JSON.parse(readBounded(join(dir,'.zarray'),65536).toString('utf8'));
  invariant(m.zarr_format===2 && m.dtype==='|u1' && m.compressor===null && m.order==='C' &&
    (m.filters===null||m.filters===undefined) && Array.isArray(m.chunks) && m.chunks.length===3 &&
    m.chunks.every(n=>n===m.chunks[0]),'require uncompressed C-order uint8 cubes');
  const sep=m.dimension_separator??'.';
  invariant(sep==='.'||sep==='/','unknown separator');
  return blockVolume(m.shape,m.chunks[0],(z,y,x)=>{
    const p=join(dir,[z,y,x].join(sep));
    return existsSync(p)?readBounded(p,m.chunks[0]**3):null;
  });
}
