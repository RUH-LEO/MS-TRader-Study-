import type { LiveCandle, LiveTimeframe, TimeframeStructureResult } from '../types/liveMarking';
import { areContiguousStudyEvidenceBars, isCompleteStudyEvidenceBar } from './timeframeAggregator';

type Input<T> = Partial<Record<LiveTimeframe,T>>;
type Source = '1d'|'1w';
type Range = {bottom:number; top:number};
const utc=(n:number)=>new Date(n).toISOString().slice(0,16).replace('T',' ')+' UTC';
const price=(v:number)=>v.toLocaleString('en-US',{maximumSignificantDigits:10});
const bounds=(b:Range)=>price(b.bottom)+'–'+price(b.top);
const overlaps=(c:LiveCandle,b:Range)=>c.low<=b.top && c.high>=b.bottom;
const hour=3_600_000;

export interface BlockWatch {
  tf:Source;
  id:string;
  source:number;
  known:number;
  direction:'bullish'|'bearish';
  block:Range;
  gap:Range;
  contact?:number;
  gapTest?:number;
  shift?:number;
  beyond?:number;
  change?:number;
  opposing?:string;
  explanation:string;
}

// L12 is context only. Use a conservative, inspectable candidate: the last
// opposite candle directly before the displacement that made this same gap.
// Never infer that a tap on the gap is a touch of the order block.
export function model6Evidence(structures:Input<TimeframeStructureResult>,
  series:Input<readonly LiveCandle[]>, cutoff:number, chochEnabled=false) {
  const sources:Source[]=['1d','1w'];
  const watches:BlockWatch[]=[];
  const notes:string[]=[];
  const h1=structures['1h'];
  const hours=(series['1h']??[]).filter(c=>c.closeTime<cutoff && isCompleteStudyEvidenceBar(c));
  const hourlyCurrent=!!h1 && !h1.history?.limited && !!hours.length &&
    hours.at(-1)!.closeTime+1===Math.floor(cutoff/hour)*hour &&
    h1.lastClosedTime===hours.at(-1)!.closeTime+1;
  for (const tf of sources) {
    const owner=structures[tf], bars=series[tf];
    if (!bars || !owner || owner.history?.limited || owner.lastClosedTime==null || owner.lastClosedTime>cutoff ||
        cutoff-owner.lastClosedTime>=(tf==='1d'?24:168)*hour ||
        bars.at(-1)?.closeTime!==owner.lastClosedTime-1) {
      notes.push(tf+' · complete source history unavailable at cutoff');
      continue;
    }
    const candidates:BlockWatch[]=[];
    let earlierReturn=false;
    for(const f of owner.fvgs??[]) {
      if(f.sourceTf!==tf || f.revealTime>cutoff || f.revealIdx<2)continue;
      const [left,middle,right]=bars.slice(f.revealIdx-2,f.revealIdx+1);
      const up=f.direction==='bullish';
      if(!right || left.openTime!==f.leftCandleTime || right.closeTime+1!==f.revealTime ||
        !areContiguousStudyEvidenceBars(left,middle) || !areContiguousStudyEvidenceBars(middle,right) ||
        (up ? left.close>=left.open || right.close<=left.open : left.close<=left.open || right.close>=left.open))continue;
      const block={bottom:left.low,top:left.high};
      const gap={bottom:f.bottom,top:f.top};
      const later=hours.filter(c=>c.openTime>=f.revealTime);
      const first=later[0]?.openTime ?? cutoff;
      // Coarser closes can verify untouched history before the hourly page.
      // They cannot reconstruct an hourly contact or the order of its events.
      const prior=bars.slice(f.revealIdx+1).filter(c=>c.openTime<first);
      if(prior.some((c,i)=>!areContiguousStudyEvidenceBars(i?prior[i-1]:right,c)||overlaps(c,block)||overlaps(c,gap)||
        (up?c.close<block.bottom:c.close>block.top))) {
        earlierReturn=true;
        continue;
      }
      const start=prior.length?prior.at(-1)!.closeTime+1:f.revealTime;
      const connected=hourlyCurrent && first<=start &&
        later.every((c,i)=>!i||areContiguousStudyEvidenceBars(later[i-1],c));
      const watch:BlockWatch={id:f.id,tf,known:f.revealTime,source:left.openTime,
        direction:f.direction,block,gap,explanation:'H1 coverage incomplete · first contact unverified'};
      if(!connected || !h1 || owner.instrument!==h1.instrument || owner.feed!==h1.feed) {
        if(f.status==='active') candidates.push(watch);
        else earlierReturn=true;
        continue;
      }
      const touch=later.find(c=>overlaps(c,block));
      if(later.some(c=>c.openTime<(touch?.openTime??Infinity) &&
          (up?c.close<block.bottom:c.close>block.top)))continue;
      const gapTouch=later.find(c=>overlaps(c,gap));
      if(gapTouch)watch.gapTest=gapTouch.closeTime+1;
      if(!touch) {
        watch.explanation=gapTouch?'Gap tested · block untouched':'Block and gap untested';
      } else {
        const contact=touch.closeTime+1;
        watch.contact=contact;
        const aligned=h1.events.filter(e=>e.sourceTf==='1h' && e.scope==='parent' &&
          e.direction===f.direction && e.confirmationTime!=null && e.confirmationTime>contact &&
          e.confirmationTime<=cutoff);
        watch.shift=aligned.find(e=>e.kind==='MSS')?.confirmationTime;
        watch.change=aligned.find(e=>e.kind==='CHoCH')?.confirmationTime;
        // Count observations, without assuming the disputed consecutive rule.
        const end=Math.min(watch.change??Infinity,watch.shift??Infinity);
        watch.beyond=later.filter(c=>c.openTime>=touch.openTime && c.closeTime+1<end &&
          (up?c.close<block.bottom:c.close>block.top)).length;
        watch.explanation=(watch.shift?'H1 shift '+utc(watch.shift):'Waiting for a later H1 shift')+
          ' · '+watch.beyond+' H1 closes beyond block'+
          (watch.change?' · H1 CHoCH '+utc(watch.change):chochEnabled?' · no confirmed H1 CHoCH':' · CHoCH detector off');
        if(watch.beyond>=4)watch.explanation+=' · review four-close condition, consecutiveness unresolved';
      }
      const ref=hours.at(-1)!.close;
      const opposing=(['4h','1d'] as const).flatMap(t=>{
        const s=structures[t];
        if(!s || s.instrument!==owner.instrument || s.feed!==owner.feed || s.history?.limited || s.lastClosedTime==null ||
          s.lastClosedTime>cutoff || cutoff-s.lastClosedTime>=(t==='4h'?4:24)*hour)return [];
        return s.boxes.filter(b=>b.sourceTf===t && b.scope==='parent' && b.direction!==f.direction && b.revealTime<=cutoff &&
          b.status!=='historical' && (b.invalidatedAt==null || b.invalidatedAt>cutoff) && (up?b.bottom>ref:b.top<ref));
      }).sort((a,b)=>up?a.bottom-b.bottom:b.top-a.top)[0];
      if(opposing)watch.opposing=opposing.sourceTf+' '+opposing.kind+' '+bounds(opposing);
      candidates.push(watch);
    }
    // Show one latest example per state so an older touch can't hide fresh evidence.
    for(const group of [candidates.filter(w=>w.contact),candidates.filter(w=>!w.contact && w.gapTest),
      candidates.filter(w=>!w.contact && !w.gapTest)]) {
      const latest=group.sort((a,b)=>(b.contact??b.gapTest??b.known)-(a.contact??a.gapTest??a.known))[0];
      if(latest)watches.push(latest);
    }
    if(earlierReturn)notes.push(tf+' · earlier returns omitted where H1 coverage cannot verify the first test');
    else if(!candidates.length)notes.push(tf+' · no qualifying block and gap in covered history');
  }
  return {watches,notes};
}

export function describeBlock(w:BlockWatch) {
  return w.tf+' '+w.direction+' block '+bounds(w.block)+' · gap '+bounds(w.gap)+' · known '+utc(w.known)+
    (w.gapTest?' · gap tested '+utc(w.gapTest):'')+(w.contact?' · block tested '+utc(w.contact):'')+
    ' · '+w.explanation+(w.opposing?' · opposing reference '+w.opposing:'');
}
