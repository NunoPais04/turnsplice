// The only optional network command. Numerical files only. A fixed immutable
// manifest defines both the locations and the SHA-256 digest of every byte set.
import {get} from 'node:https';
import {createHash} from 'node:crypto';
import {mkdirSync,writeFileSync,lstatSync,existsSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {readBounded,invariant} from './grid.mjs';

const manifest='6572e63e38e3063bafb5475ddb01481105d08a8f9e311f25877a572bf1259778';
const prefixes=[
  'https://vesuvius-challenge-open-data.s3.us-east-1.amazonaws.com/PHerc0139/',
  'https://raw.githubusercontent.com/AndreasHad04/pherc139-unrolled/4474a2ef239bfb6dd4ae689ea37e5498a93306d0/'
];
const hash=b=>createHash('sha256').update(b).digest('hex');
export function checkEntry(entry){
  const {url,file,bytes,sha256,sample}=entry;
  invariant(typeof url==='string'&&prefixes.some(x=>url.startsWith(x))&&
    /^[A-Za-z0-9._/-]+$/.test(new URL(url).pathname)&&new URL(url).href===url,'unknown public source');
  invariant(typeof file==='string'&&file.split('/').every(s=>/^[a-zA-Z0-9._-]+$/.test(s)&&s!=='.'&&!s.includes('..'))&&
    /(?:\.json|\.tif|\.png|\.zarray|\/\d+)$/.test(file),'invalid manifest path');
  invariant(Number.isSafeInteger(bytes)&&bytes>0&&bytes<=128**3&&/^[a-f0-9]{64}$/.test(sha256)&&
    typeof sample==='boolean','invalid asset specification');
}
export function entries(isSmall){
  const assets=JSON.parse(readBounded(new URL('inputs.json',import.meta.url),128000).toString('utf8'));
  invariant(Array.isArray(assets)&&hash(JSON.stringify(assets))===manifest,'manifest changed');
  const seen=new Set();
  for(const entry of assets){
    checkEntry(entry);
    invariant(!seen.has(entry.file.toLowerCase()),'duplicate path');
    seen.add(entry.file.toLowerCase());
  }
  return assets.filter(e=>!isSmall||e.sample);
}
export function checkBytes(b,e){
  invariant(Buffer.isBuffer(b)&&b.length===e.bytes&&hash(b)===e.sha256,'length or checksum mismatch for '+e.file);
}

function pull(entry){
  return new Promise((ok,fail)=>{
    const req=get(entry.url,{headers:{'Accept-Encoding':'identity'},signal:AbortSignal.timeout(45000)},res=>{
      if(res.statusCode!==200||Number(res.headers['content-length']??entry.bytes)!==entry.bytes){
        res.destroy();
        fail(Error('HTTP status or length for '+entry.file));return;
      }
      const parts=[];
      let n=0;
      res.on('error',fail);
      res.on('data',b=>{
        n+=b.length;
        if(n>entry.bytes){res.destroy(Error('response too large'));return}
        parts.push(b);
      });
      res.on('end',()=>ok(Buffer.concat(parts)));
    });
    req.on('error',fail);
  });
}

function folder(root,create){
  if(!existsSync(root)&&create)mkdirSync(root);
  invariant(lstatSync(root).isDirectory(),'expected real directory');
}

export async function provision(dir,isSmall,fetch=false){
  const root=resolve(dir),assets=entries(isSmall);
  folder(root,fetch);
  let bytes=0,added=0;
  for(const entry of assets){
    const path=join(root,entry.file);
    let at=root;
    for(const segment of entry.file.split('/').slice(0,-1)){
      at=join(at,segment);folder(at,fetch);
    }
    const missing=!existsSync(path);
    invariant(fetch||!missing,'missing '+entry.file);
    const b=missing?await pull(entry):readBounded(path,entry.bytes);
    checkBytes(b,entry);
    if(missing){
      invariant(dirname(path)===at,'directory mismatch');
      writeFileSync(path,b,{flag:'wx'});
      added++;
    }
    bytes+=entry.bytes;
  }
  return {checked:assets.length,added,bytes};
}
if(import.meta.main){
  const [mode,size,dir,...rest]=process.argv.slice(2);
  if(!['fetch','verify'].includes(mode)||!['sample','study'].includes(size)||!dir||rest.length){
    console.log('node source.mjs fetch|verify sample|study DIRECTORY\nRead the data terms in README.md first. Only fetch requests public numerical data.');
    if(mode!=='--help')process.exitCode=1;
  }else try{console.log(await provision(dir,size==='sample',mode==='fetch'))}
  catch(e){console.error(e.message);process.exitCode=1}
}
