#!/usr/bin/env node
// A single local fit. No network, command execution or existing output directories.
import {mkdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {invariant,readSurface} from './grid.mjs';
import {readLevel} from './volume.mjs';
import {loadTurns,assess} from './assess.mjs';
import {exportPatch} from './export.mjs';
import {makeReview} from './view.mjs';

export const usage=`Turnsplice   /   inspect a possible sheet change   /   Node 24.2+

node cli.mjs join GRID DONOR LEVEL R0 R1 C0 C1 NEW_DIR [--reverse] [--turns REFS FIRST]

GRID and DONOR are tifxyz directories in the coordinates of the same LEVEL.
LEVEL contains uncompressed C-order uint8 Zarr v2 data. Bounds are zero-based,
inclusive grid rows and columns. By default the first row uses the donor.
--reverse starts at the last row. REFS holds three reference turns starting
at FIRST (integer), e.g. --turns data/check 44 loads t044, t045 and t046.

Without references this is preview only. A successful command writes report.json
and a private review.html. Only a passing two-stage check writes candidate.tifxyz.
A local patch always needs human review. Keep derived scan materials local.`;

export function argumentsFor(argv){
  const [verb,grid,donor,level,...tail]=argv;
  invariant(verb==='join'&&[grid,donor,level].every(x=>x&&!x.startsWith('-'))&&tail.length>=5,'expected join and eight arguments');
  const indices=tail.splice(0,4);
  invariant(indices.every(v=>/^(?:0|[1-9]\d{0,4})$/.test(v)),'expected integer UV bounds');
  const out=tail.shift();
  invariant(out&&!out.startsWith('-'),'new output directory required');
  let reverse=false,refs,first;
  while(tail.length){
    const option=tail.shift();
    if(option==='--reverse'&&!reverse)reverse=true;
    else if(option==='--turns'&&!refs){
      refs=tail.shift();
      const f=tail.shift();
      invariant(refs&&!refs.startsWith('-')&&/^\d{1,3}$/.test(f)&&Number(f)<=997,'expected reference folder and first index');
      first=Number(f);
    }else throw Error('unrecognized or repeated option');
  }
  return {grid,donor,level,rect:indices.map(Number),out,reverse,refs,first};
}

export function saveLocal(dir,fit,section,ct){
  const {proposal,report}=fit;
  const html=makeReview(section,ct,report);
  mkdirSync(dir);
  if(proposal)report.roundTrip=exportPatch(join(dir,'candidate.tifxyz'),proposal,report.axis);
  writeFileSync(join(dir,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});
  writeFileSync(join(dir,'review.html'),html,{flag:'wx'});
  return report;
}

export function run(argv){
  const {grid,donor,level,rect,out,reverse,refs,first}=argumentsFor(argv);
  const recipient=readSurface(grid),other=readSurface(donor),ct=readLevel(level);
  const references=refs?loadTurns(refs,[first,first+1,first+2]):null;
  let section;
  const fit=assess({recipient,donor:other,ct,references},rect,
    {reverse,inspect(chart,sets){section={chart,sets}}});
  return saveLocal(resolve(out),fit,section,ct);
}

if(import.meta.main){
  const args=process.argv.slice(2);
  if(!args.length||(args.length===1&&['--help','-h'].includes(args[0])))console.log(usage);
  else try{
    const r=run(args);
    console.log(JSON.stringify({decision:r.decision,why:r.reasons,votes:r.support.votes,
      weakInput:r.score.input.weak,weakFit:r.score.splice.weak,vertices:r.roundTrip?.vertices??0}));
  }catch(e){console.error('No result. '+e.message);process.exitCode=1}
}
