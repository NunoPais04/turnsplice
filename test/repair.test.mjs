import test from 'node:test';
import assert from 'node:assert/strict';
import {surface} from '../grid.mjs';
import {bilinear,chartAxis,projector,unit} from '../geometry.mjs';
import {cutChart,route,diagnostics} from '../routes.mjs';
import {median,profiles} from '../fit.mjs';
import {vicinity,triangle2,geometryCheck} from '../reference.mjs';
import {evidenceGate,assess} from '../assess.mjs';
import {checkProjection} from '../export.mjs';
import {transfer,secondScan} from '../confirm.mjs';
import {transpose,nearby,experiments} from '../study.mjs';
import {screen,reconnect} from '../reconnect.mjs';
import {makeReview} from '../view.mjs';
import {table} from '../reproduce.mjs';

function make(depth,{w=5,h=11}={}){
  return surface([0,1,2].map(k=>({w,h,data:Float32Array.from({length:w*h},(_,i)=>{
    const r=Math.floor(i/w),c=i%w;
    return [90+c*15,90+r*15,depth(r,c)][k];
  })})),{format:'tifxyz',type:'seg',scale:[1/15,1/15]});
}
const recipient=make(i=>100+20*Math.max(0,Math.min(1,(i-3)/4)));
const donor=make(()=>120);
const ct=(x,y,z)=>Math.min(Math.abs(z-100),Math.abs(z-120))<=3?140:32;
const rect=[1,9,1,3];
const references=[80,100,120].map((z,i)=>[i,make(()=>z),new Uint8Array(55).fill(90)]);
const regular={recipient,donor,ct,references};
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const identity=[[1,0,0,0],[0,1,0,0],[0,0,1,0]];

test('bilinear uses fractional rows, columns and all four outer edges',()=>{
  const g=make((i,j)=>2+3*i+j*i);
  assert.deepEqual(bilinear(g,1.5,2.5),[127.5,112.5,10.25]);
  assert.deepEqual(bilinear(g,10,4),g.point(10,4));
  assert.throws(()=>bilinear(g,-1,0));
  g.valid[0]=0;assert.equal(bilinear(g,.25,.25),null);
});
test('constant-axis chart and transposition preserve points',()=>{
  const {axis,margin}=chartAxis(donor,...rect);
  assert.deepEqual(axis,[0,0,1]);close(margin,1);
  assert.deepEqual(transpose(donor).point(3,8),donor.point(8,3));
  assert.throws(()=>unit([0,0,0]),/degenerate/);
});
test('two coincident triangle hits count once and double sheets stay ambiguous',()=>{
  const one=projector(donor,[0,0,1]);
  assert.deepEqual(one([120,120,100],42),[20]);
  assert.deepEqual(one([120,120,100],19),[]);
  assert.deepEqual(one([0,0,100],42),[]);
  const folded={h:3,w:2,point:(i,j)=>[j,i===1?10:0,100+10*i]};
  const both=projector(folded,[0,0,1]);
  assert.deepEqual(both([.4,5,100],32),[5,15]);
});
test('single projections reject missing data and guide reversals',()=>{
  const bad=make(()=>110);bad.valid[2*bad.w+1]=0;
  assert.throws(()=>cutChart(bad,donor,rect),/missing/);
  const folded={...recipient,point:(r,c)=>[c,Math.abs(5-r),12]};
  assert.throws(()=>cutChart(folded,donor,rect),/fold|degenerate/);
  assert.throws(()=>cutChart(donor,donor,[1,9,0,6]),/bounds/);
  assert.throws(()=>cutChart(donor,donor,[1,9,0,1.2]));
  assert.throws(()=>cutChart(donor,donor,rect,10000));
});
test('projection certificate rejects reversed orientation and float32 collapse',()=>{
  const points=[[1,1,10],[2,1,10],[1,2,10],[2,2,10]];
  const p={w:2,h:2,points};
  assert.deepEqual(checkProjection(p,[0,0,1]),{minProjectedArea:1,perimeterEdges:4});
  assert.throws(()=>checkProjection(p,[0,0,-1]));
  assert.throws(()=>checkProjection({...p,points:[...points.slice(0,3),[1+1e-10,2,10]]},[0,0,1]));
});
test('positive local orientation alone cannot certify a coiled boundary',()=>{
  const points=[];
  for(let i=0;i<2;i++)for(let j=0;j<=10;j++){
    const t=-Math.PI*j/4,r=2+i;
    points.push([r*Math.cos(t),r*Math.sin(t),10+j]);
  }
  assert.throws(()=>checkProjection({points,w:11,h:2},[0,0,1]),/boundary overlaps/);
});
test('exact triangle distances handle interior, exterior and collapsed edges',()=>{
  const a=[0,0,0],b=[1,0,0],c=[0,1,0];
  close(triangle2([.2,.3,2],a,b,c),4);
  close(triangle2([1,1,0],a,b,c),.5);
  close(triangle2([.5,1,0],a,b,b),1);
  close(triangle2([2,0,0],a,a,a),4);
});
test('Viterbi cost matches exhaustive search of all small legal paths',()=>{
  const e={radius:2,h:5,N:5,costs:Float32Array.from({length:25},(_,i)=>(i*31%13)*.11)};
  let best=Infinity;
  function step(i,d,s,c){
    if(i===5){if(d===1)best=Math.min(best,c);return}
    for(const v of [-1,0,1]){
      const x=d+v;
      if(Math.abs(x)>2)continue;
      step(i+1,x,v,c+e.costs[i*5+x+2]+.08*(v-s)**2+.026*v*v+.004*(x-i/4)**2);
    }
  }
  step(1,0,0,e.costs[2]);
  const fit=route(e,0,1,{slope:1,reach:0,prior:0,tether:.004});
  close(fit.total,best);assert.equal(fit.depth[0],0);assert.equal(fit.depth.at(-1),1);
  assert.equal(route(e,0,3),null);
  e.costs.fill(Infinity,10,15);assert.equal(route(e,0,1),null);
});
test('diagnostic probes and median are independent of array order',()=>{
  const line={guide:[[0,0,0],[4,0,0],[8,0,0]],axis:[0,0,1]};
  const r=diagnostics(line,[0,0,0],x=>x<6?54:95);
  assert.equal(r.dark,.75);assert.equal(r.longest,6);
  assert.equal(diagnostics(line,[0,0,0],()=>NaN),null);
  assert.equal(median([3,-1,1,8]),2);assert.throws(()=>median([]));
});
test('held-out columns do not enter the optimization bank',()=>{
  const chart=cutChart(recipient,donor,rect,4,36);
  const list=profiles(chart,ct,2);
  assert.deepEqual(list.map(t=>t.j),[0,2,4,6,8]);
  assert.throws(()=>profiles(chart,ct,3),/stride/);
});
test('the screening inequalities reject ties, long gaps, lateral tears and weak majorities',()=>{
  const supports={votes:.75,medianGap:1},metrics={weak:.06,maxRun:24,maxLateral:4};
  assert.deepEqual(screen(supports,metrics,{weak:.08}),[]);
  for(const [a,b] of [[{votes:.749},{}],[{medianGap:.999},{}],[{},{maxRun:25}],
    [{},{maxLateral:5}],[{},{weak:.061}]])assert.ok(screen({...supports,...a},{...metrics,...b},{weak:.08}).length);
  assert.ok(screen(supports,{...metrics,weak:0},{weak:0}).length);
});
test('ambiguity, low coverage and contradictory turns veto automatic export',()=>{
  const input={bands:[{1:12},{2:12}]};
  const splice={total:100,certain:70,counts:{2:70},bands:[{2:2},{2:8}]};
  assert.deepEqual(evidenceGate(input,splice,12).thin,[0]);
  assert.deepEqual(evidenceGate(input,splice,12).reasons,[]);
  for(const x of [{counts:{2:69,3:1}},{certain:49},{counts:{1:70}}])
    assert.ok(evidenceGate(input,{...splice,...x},12).reasons.length);
  for(const bands of [[{2:12},{2:12}],[{1:9,2:3},{2:12}],[{1:12},{}]])
    assert.ok(evidenceGate({bands},splice,12).reasons.length);
});
test('reference uncertainty and close competing turns reduce coverage',()=>{
  const chart=cutChart(donor,recipient,rect,4,32),ds=chart.stripes.map(()=>new Float64Array(chart.h));
  const near=vicinity(chart);
  near.append(2,donor,new Uint8Array(55).fill(255));
  let g=geometryCheck(chart,ds,near);assert.equal(g.doubt,g.total);
  const overlap=vicinity(chart);
  for(const k of [0,1])overlap.append(k,make(()=>120+k),new Uint8Array(55).fill(90));
  g=geometryCheck(chart,ds,overlap);assert.equal(g.ambiguous,g.total);
});
test('affine transfer inverts scale, permutation, translation and phase',()=>{
  const M=[[0,2,0,10],[3,0,0,-6],[0,0,.5,2]];
  assert.deepEqual(transfer(M,2,1)([20,3,6]),[1,2,3.5]);
  assert.deepEqual(transfer(identity,1)([2,3,4]),[2,3,4]);
  assert.throws(()=>transfer([M[0],M[1],M[0]]),/singular/);
  assert.throws(()=>transfer(M,0));
});
test('secondary scan uses the same queries and fails on missing coverage',()=>{
  const chart=cutChart(donor,recipient,rect,4,32),ds=chart.stripes.map(()=>new Float64Array(chart.h));
  const actual=secondScan(chart,{test:ds},(x,y,z)=>z*4-51,identity);
  assert.equal(actual.test[0].n,256);
  assert.equal(actual.test[0].weak,1);assert.equal(actual.test[1].weak,0);
  assert.throws(()=>secondScan(chart,{test:ds},()=>NaN,identity),/incomplete/);
});
test('synthetic switch reconnects the right layer and keeps both boundary constraints',()=>{
  let section;
  const {report,proposal}=assess(regular,rect,{inspect(chart,sets){section={chart,sets}}});
  assert.equal(report.decision,'review');
  assert.equal(report.score.splice.weak,0);
  assert.equal(report.identity.last,'2');assert.equal(report.comparison.turn,'2');assert.equal(report.comparison.support.weak,0);assert.equal(report.identity.first,'1');
  assert.equal(proposal.points.length,97*25);
  for(let j=0;j<25;j++){
    close(proposal.points[j][2],120);
    assert.deepEqual(proposal.points.at(j-25),section.chart.stripes[j].guide.at(-1));
  }
  assert.ok(proposal.points.every(p=>Math.abs(p[2]-120)<=3.01));
  assert.ok(checkProjection(proposal,report.axis).minProjectedArea>0);
  const html=makeReview(section,ct,{...report,opaque:'</script><img src=x>'});
  assert.ok(!html.includes('</script><img src=x>')&&!html.includes('<!-- NUMERIC_DATA -->'));
  assert.ok(html.includes('"slices":[')&&html.includes('"reference":['));
  assert.ok(html.includes("default-src 'none'")&&html.includes('Local file with scan data'));
});
test('the reversed end restores row order in the exported grid',()=>{
  const reverse=make(i=>120-20*Math.max(0,Math.min(1,(i-3)/4)));
  const {report,proposal}=assess({...regular,recipient:reverse},rect,{reverse:true});
  assert.equal(report.decision,'review');
  assert.deepEqual(proposal.points[0],reverse.point(1,1));
  assert.ok(proposal.points.at(-1)[1]>proposal.points[0][1]);
  close(proposal.points.at(-1)[2],120);
  assert.ok(checkProjection(proposal,report.axis).minProjectedArea>0);
});
test('without an external reference even a strong CT change remains a preview',()=>{
  const {report,proposal}=assess({recipient,donor,ct},rect);
  assert.equal(report.ctDecision,'review');assert.equal(report.decision,'abstain');assert.equal(proposal,null);
});
test('no change on an intact sheet, no path through a missing acquisition',()=>{
  const out=assess({...regular,recipient:make(()=>100)},rect);
  assert.equal(out.proposal,null);
  assert.throws(()=>reconnect(recipient,donor,()=>NaN,rect),/volume/);
  assert.throws(()=>reconnect(donor,donor,ct,rect),/coincide/);
});
test('transfer centres use valid nearest vertices and output unique site IDs',()=>{
  const g=make(()=>120,{w:400,h:80});
  assert.deepEqual(nearby(g,g.point(20,33)),[15,25,31,35]);
  const sites=experiments(()=>g);
  assert.equal(sites.length,40);assert.equal(new Set(sites.map(x=>x.id)).size,40);
  assert.deepEqual(sites[0].rect,[46,56,98,102]);
  const txt=table([{site:sites[0],error:'bad'}]).trim().split('\n');
  assert.equal(txt[0].split(',').length,txt[1].split(',').length);
});
test('shadowed layers and missing labels never gain an export from stronger CT alone',()=>{
  const uncertain=references.map(([i,g])=>[i,g,new Uint8Array(g.w*g.h).fill(255)]);
  const {proposal,report}=assess({...regular,references:uncertain},rect);
  assert.equal(report.ctDecision,'review');assert.equal(report.decision,'abstain');
  assert.equal(proposal,null);assert.ok(report.identity.reasons.length>0);
});
test('second acquisition only changes post-fit evidence',()=>{
  const score=s=>assess({...regular,second:()=>s,transform:identity},rect);
  const a=score(25),b=score(200);
  assert.equal(a.report.extra.splice[0].weak,1);assert.equal(b.report.extra.splice[0].weak,0);
  assert.deepEqual(a.proposal,b.proposal);
  assert.equal(a.report.comparison.other[0].weak,1);
});
