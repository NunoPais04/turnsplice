import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,mkdirSync,rmSync,readFileSync} from 'node:fs';
import {join,resolve,dirname,basename} from 'node:path';
import {crc32,deflateSync} from 'node:zlib';
import {readSurface,readTiff,writeSurface,encodeTiff,surface,readBounded} from '../grid.mjs';
import {readConfidence} from '../reference.mjs';
import {blockVolume,readLevel} from '../volume.mjs';
import {entries,checkEntry,checkBytes} from '../source.mjs';
import {argumentsFor} from '../cli.mjs';

function workspace(t){
  const root=resolve(process.cwd());
  const dir=mkdtempSync(join(root,'turnsplice-test-'));
  t.after(()=>{
    assert.equal(dirname(dir),root);
    assert.ok(/^turnsplice-test-[a-zA-Z0-9]{6}$/.test(basename(dir)));
    rmSync(dir,{recursive:true});
  });
  return dir;
}
const img={w:3,h:2,data:[1,-1,.125,3.8,6666,1/3]};
const blank=()=>encodeTiff(img);
const meta={format:'tifxyz',type:'seg',scale:[.1,.2]};
const rgba={w:3,h:2,data:[255,255,255,0,254,255]};

test('TIFXYZ single strip keeps float32 coordinates',()=>{
  const result=readTiff(blank());
  assert.equal(result.h,2);
  assert.deepEqual([...result.data],img.data.map(Math.fround));
});
test('unsigned mask uses exactly 255',()=>{
  const mask=readTiff(encodeTiff(rgba,true),true);
  const a=surface([img,img,img],meta,mask);
  assert.deepEqual([...a.valid],[1,0,1,0,0,1]);
  assert.equal(a.point(1,1),null);
  assert.equal(a.point(0,.1),null);
  assert.equal(a.point(100,0),null);
  assert.throws(()=>encodeTiff(img,true));
  assert.throws(()=>readTiff(encodeTiff(rgba,true)));
});
test('malformed field counts, IFD offsets, byte order and trailers reject',()=>{
  for(const [off,n] of [[0,0],[4,400],[6,77],[8,99],[130,1],[14,2],[10,100]]){
    const t=blank();t.writeUInt16LE(n,off);
    assert.throws(()=>readTiff(t));
  }
  assert.throws(()=>readTiff(blank().subarray(0,-1)),/strip bounds/);
  assert.throws(()=>readTiff(Buffer.alloc(22)));
});
test('raw and encoded nonfinite coordinates reject',()=>{
  for(const x of [NaN,Infinity,-Infinity,1e8]){
    const b=blank();b.writeFloatLE(x,144);assert.throws(()=>readTiff(b),/invalid coordinate/);
    assert.throws(()=>encodeTiff({...img,data:[x,0,0,0,0,0]}));
  }
});
test('Deflate strips have an exact expansion limit',()=>{
  const deflate=data=>{
    const z=deflateSync(data),b=Buffer.concat([blank().subarray(0,144),z]);
    b.writeUInt16LE(8,10+3*12+8);b.writeUInt32LE(z.length,10+8*12+8);return b;
  };
  assert.deepEqual(readTiff(deflate(blank().subarray(144))),readTiff(blank()));
  assert.throws(()=>readTiff(deflate(Buffer.alloc(25))));
  assert.throws(()=>readTiff(deflate(Buffer.alloc(16))),/strip size/);
});
test('mixed grid sizes, negative scale and unknown metadata reject',()=>{
  assert.throws(()=>surface([img,img,{...img,w:2}],meta));
  for(const patch of [{scale:[1,0]},{scale:[NaN,0]},{scale:[1,2,3]},{type:'map'},{format:'ply'}])
    assert.throws(()=>surface([img,img,img],{...meta,...patch}));
});
test('new tifxyz directory has a quantized bbox, nulls and no clobber',t=>{
  const dir=join(workspace(t),'patch');
  const obj={w:3,h:2,scale:[.1,.2],points:[[0,1,2],[3,4,5.3],null,[4,2,3],[2,1,1],null]};
  writeSurface(dir,obj,'demo');
  const xyz=readSurface(dir);
  assert.equal(xyz.point(0,2),null);assert.deepEqual(xyz.point(1,0),[4,2,3]);
  const m=JSON.parse(readFileSync(join(dir,'meta.json')));
  assert.deepEqual(m.bbox,[[0,1,1],[4,4,Math.fround(5.3)]]);
  assert.throws(()=>writeSurface(dir,obj,'overwrite'),/EEXIST/);
  assert.throws(()=>writeSurface(dir,obj,'../tmp'));
  assert.throws(()=>readBounded(join(dir,'x.tif'),10));
  assert.throws(()=>readBounded(dir,100000));
  assert.equal(JSON.parse(readFileSync(join(dir,'meta.json'))).uuid,'demo');
});

function chunk(tag,data){
  const b=Buffer.alloc(12+data.length);
  b.writeUInt32BE(data.length);b.write(tag,4,'ascii');data.copy(b,8);
  b.writeUInt32BE(crc32(b.subarray(4,b.length-4)),b.length-4);return b;
}
function png(lines,flags=8){
  const head=Buffer.alloc(13);head.writeUInt32BE(3);head.writeUInt32BE(lines.length,4);head[8]=flags;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',head),
    chunk('IDAT',deflateSync(Buffer.from(lines.flat()))),chunk('IEND',Buffer.alloc(0))]);
}
test('reference confidence masks handle all five PNG filters',()=>{
  const b=png([[0,0,90,255],[1,0,90,165],[2,0,0,0],[3,0,45,83],[4,0,0,0]]);
  assert.deepEqual([...readConfidence(b,3,5)],[0,90,255,0,90,255,0,90,255,0,90,255,0,90,255]);
});
test('confidence mask rejects wrong size, CRC, filter and vocabulary',()=>{
  const b=png([[0,0,90,255],[0,0,90,255]]);
  assert.throws(()=>readConfidence(b,3,3));
  b[b.length-2]^=1;assert.throws(()=>readConfidence(b,3,2),/chunk/);
  for(const line of [[0,0,89,255],[5,0,0,0],[0,1]])
    assert.throws(()=>readConfidence(png([[0,0,0,0],line]),3,2));
});
test('trilinear XYZ sampling uses ZYX loading and exact border centres',()=>{
  const ct=blockVolume([4,4,4],2,(z,y,x)=>Uint8Array.from({length:8},(_,k)=>
    (z*2+(k>>2))*50+(y*2+((k>>1)&1))*10+(x*2+(k&1))));
  assert.equal(ct(1.5,1.5,1.5),91.5);
  assert.equal(ct(2.5,1,0),12.5);
  assert.equal(ct(3,3,3),183);
  for(const x of [-.01,3.00001,Infinity,NaN])assert.ok(Number.isNaN(ct(x,0,0)));
});
test('missing chunks are unknown, never zeros or clamped lookups',()=>{
  const ct=blockVolume([2,2,4],2,(z,y,x)=>x?null:new Uint8Array(8).fill(93));
  assert.equal(ct(1,0,0),93);assert.ok(Number.isNaN(ct(1.001,0,0)));
  assert.throws(()=>blockVolume([2,2,2],2,()=>new Uint8Array(7))(0,0,0),/truncated/);
  assert.throws(()=>blockVolume([2,2,2],0,()=>null));
});
test('Zarr v2 reads both separators and rejects unsupported compression',t=>{
  const root=workspace(t);
  for(const [name,sep,compressor] of [['a','/',null],['b','.',null],['c','.',{}],['d','|',null]]){
    const dir=join(root,name);mkdirSync(dir);
    writeFileSync(join(dir,'.zarray'),JSON.stringify({dtype:'|u1',shape:[2,2,2],chunks:[2,2,2],
      dimension_separator:sep,compressor,order:'C',zarr_format:2}));
    if(compressor||sep==='|'){assert.throws(()=>readLevel(dir));continue}
    const path=join(dir,['0','0','0'].join(sep));
    mkdirSync(dirname(path),{recursive:true});writeFileSync(path,Buffer.alloc(8,70));
    assert.equal(readLevel(dir)(.5,.25,1),70);
  }
});
test('fixed source list is bounded, pinned and sample is a subset',()=>{
  const sample=entries(true),all=entries(false);
  assert.equal(sample.length,37);assert.equal(all.length,168);
  assert.equal(sample.reduce((s,x)=>s+x.bytes,0),48521635);
  assert.equal(all.reduce((s,x)=>s+x.bytes,0),296462089);
  for(const f of sample)assert.ok(all.some(x=>x.sha256===f.sha256&&x.file===f.file));
  for(const patch of [{url:'http://localhost:80/'},{file:'../x.tif'},{file:'/abs/path.tif'},{file:'a.exe'},{bytes:1e10}])
    assert.throws(()=>checkEntry({...sample[0],...patch}));
  assert.throws(()=>checkBytes(Buffer.alloc(sample[0].bytes),sample[0]),/checksum/);
});
test('strict integer CLI syntax, duplicate options and malformed references',()=>{
  const p='join a b c 46 56 98 102 output'.split(' ');
  const q=argumentsFor([...p,'--reverse','--turns','refs','44']);
  assert.deepEqual(q.rect,[46,56,98,102]);assert.equal(q.reverse,true);assert.equal(q.first,44);
  for(const tail of [['--turns','a','999'],['--turns'],['--reverse','--reverse'],['--bad']])
    assert.throws(()=>argumentsFor([...p,...tail]));
  assert.throws(()=>argumentsFor(p.map(x=>x==='46'?'46.1':x)));
});
