// منطق تحليل Lat Pulldown و Deadlift. العتبات قواعد تدريبية عامة، وليست معايير طبية.
export const MIN_VIS = 0.6;
export const RULES = {
  stretch: 150,   // أقل زاوية كوع مقبولة في الأعلى
  squeeze: 90,    // أكبر زاوية كوع مقبولة في الأسفل
  rom: 70,        // أقل مدى حركة للكوع
  handLevel: -0.25, // ارتفاع اليد بالنسبة للكتف (كنسبة من طول الجذع، السالب يعني فوقه)
  torsoRange: 15, // أقصى تغير في ميلان الجذع
  hipMove: 0.12,  // أقصى حركة للورك كنسبة من طول الجذع
  lower: 1.5,     // أقل مدة للإرجاع بالثواني
  swing: 30,      // أقل تغير في الكوع ليُعد محاولة تكرار
  coverage: 0.7   // أقل نسبة إطارات واضحة لإعطاء تقييم
};
export const SIDES = {
  left:  {shoulder:11, elbow:13, wrist:15, hip:23, knee:25, ankle:27},
  right: {shoulder:12, elbow:14, wrist:16, hip:24, knee:26, ankle:28}
};
const seen = p => p && (p.visibility ?? 0) >= MIN_VIS;

export function angle(a, b, c){
  const x1=a.x-b.x, y1=a.y-b.y, x2=c.x-b.x, y2=c.y-b.y;
  const len = Math.hypot(x1,y1) * Math.hypot(x2,y2);
  if(!len) return null;
  return Math.acos(Math.max(-1, Math.min(1, (x1*x2+y1*y2)/len))) * 180 / Math.PI;
}

export function pickSide(frames, ex){
  const score = s => frames.reduce((n,f) => n + (f.lm ? Object.values(s).slice(0, ex === 'deadlift' ? 6 : 4).reduce((m,i)=>m+(f.lm[i].visibility??0),0) : 0), 0);
  return score(SIDES.left) >= score(SIDES.right) ? 'left' : 'right';
}

// frames: [{t, lm}] والإحداثيات lm بين 0 و1
export function measure(frames, side, W, H){
  const s = SIDES[side];
  return frames.map(f => {
    const out = {t:f.t, elbow:null, arm:null, torso:null, hand:null, hip:null, len:null, width:null, knee:null, hipAngle:null, wx:null};
    if(!f.lm) return out;
    const p = f.lm.map(q => ({x:q.x*W, y:q.y*H, visibility:q.visibility}));
    const sh=p[s.shoulder], el=p[s.elbow], wr=p[s.wrist], hip=p[s.hip];
    const knee=p[s.knee], ankle=p[s.ankle];
    if([sh,hip,knee].every(seen)) out.hipAngle = angle(sh,hip,knee);
    if([hip,knee,ankle].every(seen)) out.knee = angle(hip,knee,ankle);
    if(seen(wr)) out.wx = wr.x;
    if([sh,el,wr].every(seen)) out.elbow = angle(sh,el,wr);
    if([sh,el,hip].every(seen)) out.arm = angle(hip,sh,el);
    if([sh,hip].every(seen)){
      out.len = Math.hypot(sh.x-hip.x, sh.y-hip.y);
      out.torso = Math.atan2(sh.x-hip.x, hip.y-sh.y) * 180 / Math.PI;
      out.hip = {x:hip.x, y:hip.y};
      if(seen(wr) && out.len) out.hand = (sh.y - wr.y) / out.len * -1;
      if(seen(p[11]) && seen(p[12]) && out.len) out.width = Math.abs(p[11].x-p[12].x) / out.len;
    }
    return out;
  });
}

const median = a => { const s=[...a].sort((x,y)=>x-y); return s[Math.floor(s.length/2)]; };

// v هي الإشارة التي تُعد بها التكرارات: عالية في بداية التكرار ومنخفضة في منتصفه
export function smooth(samples, ex){
  const raw = s => ex === 'deadlift' ? (s.hipAngle == null ? null : 180 - s.hipAngle) : s.elbow;
  return samples.map((s,i) => {
    if(raw(s) == null) return {...s, v:null};
    const v = median(samples.slice(Math.max(0,i-2), i+3).map(raw).filter(x=>x!=null));
    return ex === 'deadlift' ? {...s, v} : {...s, v, elbow:v};
  });
}

// يقسم المقطع المتصل إلى تكرارات: أعلى ← أسفل ← أعلى
function segmentReps(list, settledAt){
  const reps = [];
  let top = 0, bottom = null, state = 'top', topConfirmed = false;
  for(let i=1;i<list.length;i++){
    const v = list[i].v;
    if(state === 'top'){
      if(v > list[top].v) top = i;
      else if(list[top].v - v >= RULES.swing){
        topConfirmed = list.slice(0,top).some(q => list[top].v - q.v >= 5);
        state = 'down'; bottom = i;
      }
    } else if(state === 'down'){
      if(v < list[bottom].v) bottom = i;
      else if(v - list[bottom].v >= RULES.swing){ state = 'up'; var peak = i; }
    } else {
      if(v > list[peak].v) peak = i;
      else if(list[peak].v - v >= RULES.swing){
        reps.push({start:top, bottom, end:peak, topConfirmed, complete:true});
        top = peak; topConfirmed = true; state = 'down'; bottom = i;
      }
    }
  }
  if(state === 'up'){
    // هل توقف الإرجاع قبل نهاية المقطع؟
    const settled = list[list.length-1].t - list[peak].t >= 0.3 || list[peak].v >= settledAt;
    reps.push({start:top, bottom, end:peak, topConfirmed, complete:settled});
  }
  return reps;
}

function evaluate(list, r, all){
  const part = list.slice(r.start, r.end+1);
  const start = list[r.start], low = list[r.bottom], end = list[r.end];
  const inTime = all.filter(q => q.t >= start.t && q.t <= end.t);
  const coverage = inTime.filter(q => q.elbow != null).length / (inTime.length || 1);
  const minElbow = low.elbow;
  const maxElbow = r.complete ? Math.max(start.elbow, end.elbow) : (r.topConfirmed ? start.elbow : null);
  const near = part.filter(q => q.elbow <= minElbow + 8);
  // بداية الإرجاع = آخر إطار قرب أدنى زاوية
  const leave = near.length ? near[near.length-1].t : low.t;
  const pull = low.t - start.t;
  const hold = near.length ? leave - near[0].t : 0;
  const lower = r.complete ? end.t - leave : null;
  const torsos = inTime.map(q=>q.torso).filter(v=>v!=null);
  const torsoRange = torsos.length > inTime.length*0.6 ? Math.max(...torsos)-Math.min(...torsos) : null;
  const hips = inTime.filter(q=>q.hip);
  let hipMove = null;
  if(hips.length > inTime.length*0.6){
    const len = median(hips.map(q=>q.len));
    const xs = hips.map(q=>q.hip.x), ys = hips.map(q=>q.hip.y);
    hipMove = Math.hypot(Math.max(...xs)-Math.min(...xs), Math.max(...ys)-Math.min(...ys)) / len;
  }
  const hands = near.map(q=>q.hand).filter(v=>v!=null);
  const hand = hands.length ? Math.max(...hands) : null;
  const rom = maxElbow == null ? null : maxElbow - minElbow;

  const check = (key, name, value, ok, tip, weight) =>
    ({key, name, ok: value == null ? null : ok(value), tip, weight});
  const checks = [
    check('stretch','تمدد كامل في الأعلى', maxElbow, v=>v>=RULES.stretch, 'افرد ذراعيك أكثر في الأعلى دون قفل الكوع بعنف.', 15),
    check('hand','وصول اليد لمستوى الكتف', hand, v=>v>=RULES.handLevel, 'اسحب البار حتى أعلى الصدر.', 15),
    check('rom','مدى حركة كامل', rom, v=>v>=RULES.rom, 'وسّع الحركة: من الذراع المفرودة حتى أسفل السحب. خفف الوزن إن لزم.', 20),
    check('squeeze','انقباض في الأسفل', minElbow, v=>v<=RULES.squeeze, 'أنزل المرفقين أكثر واعصر الظهر في الأسفل.', 15),
    check('torso','ثبات الجذع (دون تأرجح)', torsoRange, v=>v<=RULES.torsoRange, 'ثبّت جذعك ولا تتأرجح للخلف لسحب الوزن.', 15),
    check('hip','ثبات الورك', hipMove, v=>v<=RULES.hipMove, 'ثبّت فخذيك تحت المسند ولا ترفع الحوض.', 5),
    check('lower','إرجاع متحكم به', lower, v=>v>=RULES.lower, `أرجع البار ببطء (${RULES.lower} ثانية على الأقل).`, 15)
  ];
  const judged = checks.filter(c=>c.ok!==null);
  const total = judged.reduce((n,c)=>n+c.weight,0);
  const got = judged.filter(c=>c.ok).reduce((n,c)=>n+c.weight,0);
  const score = coverage >= RULES.coverage && total >= 60 ? Math.round(got/total*100) : null;
  return {
    start:start.t, bottom:low.t, end:end.t, pullEnd: near.length ? near[0].t : low.t, lowerStart: leave,
    duration: end.t-start.t, pull, hold, lower, minElbow, maxElbow, rom, torsoRange, coverage,
    partial: rom != null && rom < RULES.rom, checks: score == null ? [] : checks, score
  };
}

export const DL = {
  hipLock: 165, kneeLock: 160, leanBack: 10, hipsRise: 10, barDrift: 0.22,
  arms: 155, rom: 60, lower: 1.0
};
function evaluateDeadlift(list, r, all){
  const start = list[r.start], top = list[r.bottom], end = list[r.end];
  const inTime = all.filter(q => q.t >= start.t && q.t <= end.t);
  const coverage = inTime.filter(q => q.v != null).length / (inTime.length || 1);
  const near = list.slice(r.start, r.end+1).filter(q => q.v <= top.v + 8);
  const pullEnd = near.length ? near[0].t : top.t;
  const lowerStart = near.length ? near[near.length-1].t : top.t;
  const pull = pullEnd - start.t, hold = lowerStart - pullEnd;
  const lower = r.complete ? end.t - lowerStart : null;
  const values = (arr, key) => arr.map(q=>q[key]).filter(v=>v!=null);
  const max = a => a.length ? Math.max(...a) : null;
  const pulling = inTime.filter(q => q.t <= pullEnd);
  const atTop = inTime.filter(q => q.t >= pullEnd && q.t <= lowerStart);
  const hipTop = max(values(atTop,'hipAngle')), kneeTop = max(values(atTop,'knee'));
  // اتجاه وجه اللاعب: الكتف أمام الورك في وضع البداية
  const facing = start.torso == null || Math.abs(start.torso) < 10 ? null : Math.sign(start.torso);
  const topLeans = values(atTop,'torso');
  const leanBack = facing && topLeans.length ? Math.max(0, -median(topLeans)*facing) : null;
  const early = values(pulling.filter(q => q.t <= start.t + pull/3), 'torso');
  const hipsRise = facing && early.length > 1 && start.torso != null
    ? Math.max(0, ...early.map(v => (v - start.torso)*facing)) : null;
  const wrists = values(pulling,'wx'), lens = values(inTime,'len');
  const barDrift = wrists.length > pulling.length*0.7 && lens.length
    ? (Math.max(...wrists) - Math.min(...wrists)) / median(lens) : null;
  const elbows = values(pulling,'elbow');
  const arms = elbows.length > pulling.length*0.5 ? median(elbows) : null;
  const rom = hipTop == null ? null : hipTop - (180 - Math.max(start.v, r.complete ? end.v : start.v));
  const check = (name, value, ok, tip, weight) => ({name, ok: value == null ? null : ok(value), tip, weight});
  const checks = [
    check('قفل الورك في الأعلى', hipTop, v=>v>=DL.hipLock, 'ادفع وركيك للأمام حتى تقف مستقيماً.', 20),
    check('فرد الركبتين في الأعلى', kneeTop, v=>v>=DL.kneeLock, 'أكمل الوقوف بفرد الركبتين.', 10),
    check('دون ميلان للخلف في الأعلى', leanBack, v=>v<=DL.leanBack, 'قف مستقيماً ولا ترجع بظهرك للخلف.', 10),
    check('الورك لا يسبق الكتفين', hipsRise, v=>v<=DL.hipsRise, 'في بداية السحب ارفع الصدر والورك معاً.', 20),
    check('البار قريب ومساره عمودي', barDrift, v=>v<=DL.barDrift, 'أبقِ البار ملاصقاً للساقين طوال السحب.', 20),
    check('الذراعان مفرودتان', arms, v=>v>=DL.arms, 'لا تسحب بالكوعين، أبقِ ذراعيك مفرودتين.', 10),
    check('إنزال متحكم به', lower, v=>v>=DL.lower, 'أنزل البار بتحكم ولا ترمِه.', 10)
  ];
  const judged = checks.filter(c=>c.ok!==null), total = judged.reduce((n,c)=>n+c.weight,0);
  const got = judged.filter(c=>c.ok).reduce((n,c)=>n+c.weight,0);
  const score = coverage >= RULES.coverage && total >= 60 ? Math.round(got/total*100) : null;
  return {
    start:start.t, bottom:top.t, end:end.t, pullEnd, lowerStart, duration:end.t-start.t,
    pull, hold, lower, rom, hipTop, kneeTop, barDrift, coverage,
    partial: hipTop != null && (hipTop < DL.hipLock || rom < DL.rom),
    checks: score == null ? [] : checks, score
  };
}

export function analyze(samples, ex){
  const all = smooth(samples, ex);
  const judge = ex === 'deadlift' ? evaluateDeadlift : evaluate;
  const chunks = [[]];
  let lastSeen = null;
  for(const s of all){
    if(s.v == null) continue;
    if(lastSeen != null && s.t - lastSeen > 1) chunks.push([]); // انقطاع طويل
    chunks[chunks.length-1].push(s); lastSeen = s.t;
  }
  const reps = chunks.flatMap(c => c.length > 3 ? segmentReps(c, ex === 'deadlift' ? 70 : RULES.stretch).map(r => judge(c, r, all)) : []);
  const widths = all.map(s=>s.width).filter(v=>v!=null);
  return {
    samples: all, reps,
    coverage: all.filter(s=>s.v!=null).length / (all.length || 1),
    notSideView: widths.length > 0 && median(widths) > 0.6
  };
}

export function phaseAt(reps, t, ex){
  const i = reps.findIndex(r => t >= r.start && t <= r.end);
  if(i < 0) return {rep:null, phase:'—'};
  const r = reps[i];
  const dl = ex === 'deadlift';
  const phase = t < r.pullEnd ? 'السحب' : t <= r.lowerStart ? (dl ? 'القفل' : 'الأسفل') : (dl ? 'الإنزال' : 'الإرجاع');
  return {rep:i+1, phase};
}
