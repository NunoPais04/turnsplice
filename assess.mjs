// A second reconstruction can veto a fit. It never supplies positions to the optimizer.
import {vicinity,geometryCheck,readConfidence} from './reference.mjs';
import {reconnect} from './reconnect.mjs';
import {readBounded,readTiff,surface,invariant} from './grid.mjs';
import {join} from 'node:path';
import {projector} from './geometry.mjs';
import {evaluate} from './fit.mjs';
import {secondScan} from './confirm.mjs';

export function loadTurns(folder,labels){
  return labels.map(n=>{
    invariant(Number.isSafeInteger(n)&&n>=0&&n<=999,'turn id');
    const base=join(folder,'t'+String(n).padStart(3,'0'));
    const xyz=['x','y','z'].map(k=>readTiff(readBounded(join(base,k+'.tif'),16_000_000)));
    const ref=surface(xyz,{format:'tifxyz',type:'seg',scale:[1/16,1/16]});
    return [n,ref,readConfidence(readBounded(join(base,'confidence.png'),2_000_000),ref.w,ref.h)];
  });
}

function strong(row,count){
  const values=Object.entries(row);
  return values.length===1&&values[0][1]*2>=count?values[0][0]:null;
}

export function evidenceGate(input,splice,columns){
  const first=strong(input.bands[0],columns),last=strong(input.bands.at(-1),columns);
  const reasons=[];
  if(first===null||last===null)reasons.push('unresolved original edge');
  else if(first===last)reasons.push('no switch across original edges');
  if(splice.certain*2<splice.total)reasons.push('little coverage by reference');
  if(last===null||!splice.counts[last]||Object.keys(splice.counts).length!==1)
    reasons.push('reference does not support one destination turn');
  const coverage=splice.bands.map(row=>last===null?0:row[last]??0);
  // A sparse longitudinal band is a warning, even if the global gate passed.
  const thin=coverage.flatMap((n,i)=>n*2<columns?[i*2]:[]);
  return {first,last,coverage,thin,columns,reasons};
}

export function assess({recipient,donor,ct,references,second,transform},rect,options={}){
  const {inspect,reverse=false}=options;
  let adjacent,extra,phaseSensitivity,identity,section;
  const {proposal,report}=reconnect(recipient,donor,ct,rect,{reverse,inspect(chart,sets){
    if(references){
      invariant(references.length>=3&&references.length<=8&&
        references.every(x=>Number.isSafeInteger(x[0])&&x[0]>=0)&&
        new Set(references.map(x=>x[0])).size===references.length,'supply distinct reference turns');
      const ref=vicinity(chart);
      for(const args of references)ref.append(...args);
      const scores={};
      adjacent={};
      for(const [name,depths] of Object.entries(sets)){
        const {bands,...stats}=scores[name]=geometryCheck(chart,depths,ref);
        adjacent[name]=stats;
      }
      identity=evidenceGate(scores.input,scores.splice,(chart.w-1)/2);
    }
    if(second){
      extra=secondScan(chart,sets,second,transform);
      phaseSensitivity=secondScan(chart,sets,second,transform,1.5);
    }
    section={chart,sets};
  }});
  const reasons=report.reasons.concat(identity?.reasons??['preview only without reference turns']);
  const ship=proposal&&reasons.length===0;
  let comparison;
  if(ship){
    const {chart,sets}=section;
    const [,reference]=references.find(([n])=>String(n)===identity.last);
    const find=projector(reference,chart.axis);
    const hits=chart.stripes.map(line=>line.guide.map(p=>find(p,chart.radius)));
    if(hits.every(line=>line.every(t=>t.length===1))){
      const depths=hits.map(line=>line.map(t=>t[0]));
      const support=evaluate(chart,depths,ct,j=>j%2===1);
      const other=second?secondScan(chart,{reference:depths},second,transform).reference:undefined;
      const phase=second?secondScan(chart,{reference:depths},second,transform,1.5).reference:undefined;
      comparison={turn:identity.last,support,other,phase};
      section.sets={...sets,reference:depths};
    }
  }
  if(inspect)inspect(section.chart,section.sets);
  return {proposal:ship?proposal:null,report:{...report,comparison,ctDecision:report.decision,
    ctReasons:report.reasons,reasons,decision:ship?'review':'abstain',identity,adjacent,extra,phaseSensitivity}};
}
