// Pilot criteria. A recommendation is permission to inspect a patch, never
// permission to replace a published surface. The two labels need human review.
import {profiles,fit,evaluate,median,patch} from './fit.mjs';
import {anchor,cutChart} from './routes.mjs';
import {invariant} from './grid.mjs';

export const config=Object.freeze({subdiv:12,radius:42,stride:2,tension:.12,sweeps:9,refitWeight:.002});
export function screen(s,withDonor,same) {
  const reasons=[];
  const fail=(v,why)=>{if(!v)reasons.push(why)};
  fail(s.votes>=.75,'disagreement across profiles');
  fail(s.medianGap>=1,'competing paths too close');
  fail(withDonor.weak<=.75*same.weak && withDonor.weak<same.weak,'little gain over re-tracing original');
  fail(withDonor.weak<.08,'weak CT support');
  fail(withDonor.maxLateral<=4,'abrupt transverse change');
  fail(withDonor.maxRun<=24,'long weak run');
  return reasons;
}

export function reconnect(recipient,donor,ct,rect,{reverse=false,inspect=null}={}) {
  invariant(typeof ct==='function','CT sampler required');
  const chart=cutChart(recipient,donor,rect,config.subdiv,config.radius);
  if(reverse)for(const l of chart.stripes){l.guide.reverse();l.donor.reverse()}
  for(const l of chart.stripes){
    const hits=l.donor[0];
    invariant(hits.length===1,'donor has zero or multiple intersections at the boundary');
    invariant(Math.abs(hits[0])>=4&&Math.abs(hits[0])<=config.radius-3,'source edges coincide or reach search boundary');
  }
  const bank=profiles(chart,ct,config.stride);
  const same=fit(chart,bank,0,0,config);
  const splice=fit(chart,bank,1,0,config);
  const shifts=splice.scores.map((t,i)=>same.scores[i]-t);
  const support={
    profiles:shifts.length, votes:shifts.filter(x=>x>0).length/shifts.length,
    medianGap:median(shifts)
  };
  // Identity screening and actual surface estimation are separate steps.
  // Leave the pilot scores intact. For the surface itself, keep the guide
  // near its interpolated boundary offset to resist a second outgoing jump.
  const matched={...config,tether:config.refitWeight};
  const guardedSame=fit(chart,bank,0,0,matched);
  const guarded=fit(chart,bank,1,0,matched);
  const sets={
    input:chart.stripes.map(()=>new Float64Array(chart.h)),
    linear:chart.stripes.map(l=>Float64Array.from(l.guide,(_,r)=>anchor(l,0,true)*(1-r/(chart.h-1)))),
    same:same.depths,
    solo:fit(chart,bank,1,0,{sweeps:0}).depths,
    pilot:splice.depths,
    guardedSame:guardedSame.depths,
    splice:guarded.depths
  };
  const score={};
  for(const [name,ds] of Object.entries(sets))score[name]=evaluate(chart,ds,ct,j=>j%config.stride!==0);
  const reasons=screen(support,score.pilot,score.same);
  const refit=screen(support,score.splice,score.guardedSame);
  for(const reason of refit)if(!reasons.includes(reason))reasons.push('refit: '+reason);
  if(score.splice.weak>=score.input.weak)reasons.push('no improvement over original');
  if([splice,guarded].some(result=>result.depths.some(d=>d.some(x=>Math.abs(x)>=config.radius-1))))reasons.push('search saturated');
  // inspect is an in-process reporting hook. It cannot change the decision.
  const proposal=reasons.length===0?patch(chart,guarded.depths):null;
  if(reverse&&proposal){
    const p=proposal.points.slice(),w=proposal.w;
    for(let i=0;i<proposal.h;i++)for(let j=0;j<w;j++)proposal.points[i*w+j]=p[(proposal.h-1-i)*w+j];
  }
  const report={rect:rect.slice(),reverse,config,axis:chart.axis.slice(),margin:chart.margin,
    support,score,reasons,decision:proposal?'review':'abstain'};
  if(inspect)inspect(chart,sets);
  return {report,proposal};
}
