// Replay all predeclared windows. Only files passing the reference veto can be exported.
import {join} from 'node:path';
import {writeFileSync,mkdirSync} from 'node:fs';
import {loadTurns} from './assess.mjs';
import {saveLocal} from './cli.mjs';
import {readSurface,readBounded,invariant} from './grid.mjs';
import {readLevel} from './volume.mjs';
import {experiments,checkRegion} from './study.mjs';
import {provision} from './source.mjs';

export function loadStudy(root){
  const grids=new Map([46,47,48,49].map(n=>[n,readSurface(join(root,'w0'+n+'.tifxyz'))]));
  const references=loadTurns(join(root,'check'),[43,44,45,46,47]);
  const {transformation_matrix:transform}=JSON.parse(readBounded(join(root,'transform.json'),64000));
  return {mesh:n=>grids.get(n),turns:n=>references.filter(([t])=>t>=n-3&&t<n),
    ct:readLevel(join(root,'primary')),second:readLevel(join(root,'second')),transform};
}

// Aggregates only. CSV does not contain scanner pixels or mesh point coordinates.
export function table(reports){
  const fields=['id','cohort','decision','ct_alone','method','votes','gap','weak','mean','run','max_lateral',
    'weak_other','weak_other_r2','weak_phase','matched','ambiguous','doubtful','far','t43','t44','t45','t46','t47'];
  const rows=[fields];
  for(const rep of reports){
    const {id,cohort}=rep.site;
    if(rep.error){
      rows.push([id,cohort,'not_fitted','not_fitted',...Array(fields.length-4).fill('')]);continue;
    }
    for(const [method,s] of Object.entries(rep.score)){
      const g=rep.adjacent[method],b=rep.extra[method];
      rows.push([id,cohort,rep.decision,rep.ctDecision,method,
        rep.support.votes,rep.support.medianGap,s.weak,s.meanSignal,s.maxRun,s.maxLateral,
        b[0].weak,b[2].weak,rep.phaseSensitivity[method][0].weak,
        g.certain,g.ambiguous,g.doubt,g.far,...[43,44,45,46,47].map(n=>g.counts[n]??0)]);
    }
  }
  return rows.map(row=>{
    invariant(row.length===fields.length&&row.every(v=>typeof v==='number'?Number.isFinite(v):/^[a-zA-Z0-9_-]*$/.test(v)),'aggregate format');
    return row.map(x=>typeof x==='number'?Number(x.toFixed(7)):x).join(',');
  }).join('\n')+'\n';
}

export async function replay(root,out){
  await provision(root,false);
  const data=loadStudy(root),sites=experiments(data.mesh),reports=[];
  mkdirSync(out);
  for(const site of sites){
    let fit,section;
    try{
      fit=checkRegion(data,site,(chart,sets)=>{section={chart,sets}});
    }catch(e){
      if(e.message!=='source edges coincide or reach search boundary')throw e;
      reports.push({site,rect:site.rect,error:e.message});
      console.log(site.id,'not fitted',e.message);
      continue;
    }
    const {report,proposal}=fit;
    report.site=site;
    if(proposal)saveLocal(join(out,site.id),fit,section,data.ct);
    reports.push(report);
    console.log(site.id,report.decision,report.reasons.join(', '));
  }
  writeFileSync(join(out,'reports.json'),JSON.stringify(reports,null,2)+'\n',{flag:'wx'});
  writeFileSync(join(out,'metrics.csv'),table(reports),{flag:'wx'});
  return reports;
}

if(import.meta.main){
  const [dir,out,...rest]=process.argv.slice(2);
  if(!dir||!out||rest.length){
    console.log('node reproduce.mjs VERIFIED_INPUTS NEW_OUTPUT');
    if(dir!=='--help')process.exitCode=1;
  }else try{
    const rows=await replay(dir,out);
    console.log('Windows:',rows.length,'not fitted:',rows.filter(r=>r.error).length,
      'for review:',rows.filter(r=>r.roundTrip).length);
  }catch(e){console.error(e.message);process.exitCode=1}
}
