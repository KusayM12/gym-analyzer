// منطق تحليل التمارين. العتبات قواعد تدريبية عامة، وليست معايير طبية.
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
  const score = s => frames.reduce((n,f) => n + (f.lm ? Object.values(s).slice(...(EXERCISES[ex]?.legs ? [3, 6] : ex === 'deadlift' ? [0, 6] : [0, 4])).reduce((m,i)=>m+(f.lm[i].visibility??0),0) : 0), 0);
  return score(SIDES.left) >= score(SIDES.right) ? 'left' : 'right';
}

// frames: [{t, lm}] والإحداثيات lm بين 0 و1
export function measure(frames, side, W, H){
  const s = SIDES[side];
  return frames.map(f => {
    const out = {t:f.t, elbow:null, arm:null, torso:null, hand:null, hip:null, len:null, width:null, knee:null, hipAngle:null, wx:null,
      forearm:null, depth:null, fly:null, armDiff:null};
    if(!f.lm) return out;
    const p = f.lm.map(q => ({x:q.x*W, y:q.y*H, visibility:q.visibility}));
    const sh=p[s.shoulder], el=p[s.elbow], wr=p[s.wrist], hip=p[s.hip];
    const knee=p[s.knee], ankle=p[s.ankle];
    if([sh,hip,knee].every(seen)) out.hipAngle = angle(sh,hip,knee);
    if([hip,knee,ankle].every(seen)) out.knee = angle(hip,knee,ankle);
    if(seen(wr)) out.wx = wr.x;
    if(seen(wr) && seen(el)) out.forearm = Math.atan2(Math.abs(wr.x-el.x), Math.abs(wr.y-el.y)) * 180 / Math.PI;
    if(seen(hip) && seen(knee) && seen(sh)) out.depth = (knee.y-hip.y) / Math.hypot(sh.x-hip.x, sh.y-hip.y);
    if([11,12,15,16].every(i => seen(p[i]))){
      const shoulders = Math.hypot(p[11].x-p[12].x, p[11].y-p[12].y);
      if(shoulders) out.fly = Math.min(180, Math.hypot(p[15].x-p[16].x, p[15].y-p[16].y) / shoulders * 40);
    }
    if([11,12,13,14,23,24].every(i => seen(p[i])))
      out.armDiff = Math.abs(angle(p[23],p[11],p[13]) - angle(p[24],p[12],p[14]));
    out.back = f.back ?? null;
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

// v هي الإشارة التي تُعد بها التكرارات: عالية في وضع البداية ومنخفضة في منتصف التكرار
export function smooth(samples, ex){
  const cfg = EXERCISES[ex] || EXERCISES.pulldown;
  const values = samples.map(s => s[cfg.key]);
  const smoothed = values.map((x,i) => x == null ? null : median(values.slice(Math.max(0,i-2), i+3).filter(y=>y!=null)));
  const valid = smoothed.filter(x=>x!=null);
  let inverted = ex === 'deadlift';
  if(cfg.checks && valid.length){
    // هل يبدأ الفيديو وينتهي قرب الزاوية الصغرى أم الكبرى؟
    const rest = (median(valid.slice(0,10)) + median(valid.slice(-10))) / 2;
    const s = [...valid].sort((x,y)=>x-y);
    inverted = rest < (s[Math.floor(s.length*.05)] + s[Math.floor(s.length*.95)]) / 2;
  }
  const list = samples.map((s,i) => {
    const x = smoothed[i];
    if(x == null) return {...s, v:null};
    return {...s, [cfg.key]: x, v: inverted ? 180 - x : x};
  });
  return {list, inverted};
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

// قواعد كل تمرين. key: الإشارة التي يُعد بها، conc: اتجاه مرحلة الجهد (up = الزاوية تزيد)
const ext = (name, v, tip) => ({name, motion:true, get:m=>m.max, ok:x=>x>=v, tip, w:20});
const flex = (name, v, tip) => ({name, motion:true, get:m=>m.min, ok:x=>x<=v, tip, w:20});
const range = v => ({motion:true, name:'مدى حركة كافٍ', get:m=>m.rom, ok:x=>x>=v, tip:'وسّع الحركة، وخفف الوزن إن لزم.', w:20});
const ecc = {name:'إرجاع متحكم به', get:m=>m.ecc, ok:x=>x>=1.5, tip:'أرجع الوزن ببطء (1.5 ثانية على الأقل).', w:15};
const torso = (v, name='ثبات الجذع') => ({name, get:m=>m.torsoRange, ok:x=>x<=v, tip:'ثبّت جذعك ولا تستعن بالتأرجح.', w:15});
const hips = (name, tip) => ({name, get:m=>m.hipMove, ok:x=>x<=0.12, tip, w:10});
const forearm = {name:'الساعد عمودي في الأسفل', get:m=>m.forearmFlexed, ok:x=>x<=20, tip:'اجعل الرسغ فوق الكوع مباشرة.', w:10};
const press = (name, extra) => ({name, key:'elbow', conc:'up', view:'side',
  checks:[ext('فرد كافٍ للذراعين',150,'أكمل الدفع دون قفل الكوع بعنف.'), flex('نزول كافٍ',95,'أنزل أكثر ضمن مدى لا يؤلم كتفك.'), range(60), ecc, ...extra]});

export const EXERCISES = {
  deadlift:  {name:'Deadlift · رفعة ميتة', group:'الظهر', key:'hipAngle', view:'side', back:true},
  pulldown:  {name:'Lat Pulldown · سحب علوي', group:'الظهر', key:'elbow', view:'side'},
  machinepull: {name:'مكنة السحب العلوي (ذراعين منحنيين)', group:'الظهر', key:'elbow', conc:'down', view:'side',
    checks:[ext('تمدد كامل في الأعلى',145,'دع ذراعيك تمتدان في الأعلى.'), flex('سحب كامل في الأسفل',95,'اسحب المقبضين حتى مستوى أعلى الصدر.'), range(55), ecc, torso(15,'دون تأرجح بالجذع'), hips('ثبات الورك','ثبّت فخذيك تحت المسند.')]},
  row:       {name:'Cable Row · سحب أرضي', group:'الظهر', key:'elbow', conc:'down', view:'side', back:true,
    checks:[ext('تمدد الذراعين للأمام',150,'مدّ ذراعيك كاملاً في بداية التكرار.'), flex('سحب كامل',95,'اسحب المقبض حتى بطنك.'), range(60), ecc, torso(25,'دون تأرجح بالجذع')]},
  tbar:      {name:'T-Bar Row', group:'الظهر', key:'elbow', conc:'down', view:'side', back:true,
    checks:[ext('تمدد الذراعين',150,'أنزل الوزن حتى تمتد ذراعاك.'), flex('سحب كامل',100,'اسحب حتى أعلى البطن.'), range(55), ecc, torso(15),
      {name:'الجذع مائل للأمام', get:m=>m.torsoMean, ok:x=>x>=25, tip:'ادفع وركك للخلف وحافظ على ميلان الجذع.', w:10}]},
  bench:     press('Bench Press · بنش مستوي', [forearm, hips('الحوض ثابت على المقعد','لا ترفع حوضك عن المقعد.')]),
  incline:   press('Incline Press · بنش عالي', [forearm, hips('الحوض ثابت على المقعد','لا ترفع حوضك عن المقعد.')]),
  chest:     press('مكنة الصدر · Chest Press', [torso(10,'الظهر ثابت على المسند'), hips('الحوض ثابت','ابقَ جالساً بثبات.')]),
  fly:       {name:'Fly · تفتيح صدر', group:'الصدر', key:'fly', conc:'down', view:'front',
    checks:[ext('فتح كافٍ',90,'افتح ذراعيك أكثر دون ألم في الكتف.'), flex('إغلاق كامل',40,'قرّب يديك من بعضهما في النهاية.'), range(55), ecc,
      {name:'ثبات انثناء الكوع', get:m=>m.elbowRange, ok:x=>x<=30, tip:'ثبّت زاوية كوعك ولا تحوّلها إلى ضغط.', w:10}]},
  shoulder:  {...press('ضغط كتف (مكنة/دمبل) · Shoulder Press', [forearm, torso(12,'دون ميلان زائد للخلف')]), group:'الكتف والذراع'},
  curl:      {name:'Biceps Curl · بايسبس', group:'الكتف والذراع', key:'elbow', conc:'down', view:'side',
    checks:[ext('فرد الذراع في الأسفل',150,'أنزل حتى تمتد ذراعك.'), flex('رفع كامل',65,'ارفع أكثر واعصر العضلة.'), range(85), ecc, torso(10,'دون تأرجح'),
      {name:'المرفق ثابت بجانب الجسم', get:m=>m.armRange, ok:x=>x<=25, tip:'لا تحرك المرفق للأمام والخلف.', w:15}]},
  lateral:   {name:'Lateral Raise · رفرفة جانبية', group:'الكتف والذراع', key:'arm', conc:'up', view:'front',
    checks:[ext('رفع حتى قرب مستوى الكتف',75,'ارفع حتى يقارب العضد الأفقي.'), flex('نزول كامل',35,'أنزل ذراعيك قرب جسمك.'),
      {name:'دون رفع زائد', get:m=>m.max, ok:x=>x<=110, tip:'لا ترفع كثيراً فوق مستوى الكتف.', w:10}, ecc,
      {name:'تناظر الذراعين', get:m=>m.armDiff, ok:x=>x<=15, tip:'ارفع الذراعين بنفس المستوى.', w:15},
      {name:'ثبات انثناء الكوع', get:m=>m.elbowRange, ok:x=>x<=30, tip:'ثبّت زاوية كوعك طوال الحركة.', w:10}, torso(10,'دون تأرجح')]},
  pushdown:  {name:'Triceps Pushdown · ترايسبس كيبل', group:'الكتف والذراع', key:'elbow', conc:'up', view:'side',
    checks:[ext('فرد كامل في الأسفل',155,'افرد ذراعك كاملاً بالأسفل.'), flex('رجوع كافٍ',95,'دع الساعد يصعد حتى زاوية قائمة تقريباً.'), range(60), ecc,
      {name:'المرفق ثابت بجانب الجسم', get:m=>m.armRange, ok:x=>x<=20, tip:'ثبّت مرفقك وحرّك الساعد فقط.', w:15}, torso(10,'دون تأرجح')]},
  overhead:  {name:'Overhead Extension · ترايسبس خلف الرأس', group:'الكتف والذراع', key:'elbow', conc:'up', view:'side',
    checks:[ext('فرد كامل',150,'افرد ذراعك في الأعلى.'), flex('تمدد كافٍ',90,'أنزل الوزن أكثر خلف رأسك دون ألم.'), range(60), ecc,
      {name:'العضد ثابت', get:m=>m.armRange, ok:x=>x<=25, tip:'ثبّت عضدك وحرّك الساعد فقط.', w:15}, torso(12)]},
  squat:     {name:'Squat · سكوات', group:'الرجل', key:'knee', conc:'up', view:'side', legs:true, back:true,
    checks:[ext('وقوف كامل',160,'أكمل الوقوف.'), flex('عمق كافٍ',100,'انزل أكثر ضمن قدرتك مع ظهر مستقيم.'),
      {name:'الورك يقارب مستوى الركبة', get:m=>m.depth, ok:x=>x<=0.15, tip:'انزل حتى يصبح الفخذ شبه موازٍ للأرض.', w:15}, ecc,
      {name:'الجذع ليس مائلاً بإفراط', get:m=>m.torsoMax, ok:x=>x<=55, tip:'ارفع صدرك أثناء النزول.', w:15}]},
  legpress:  {name:'Leg Press', group:'الرجل', key:'knee', conc:'up', view:'side', legs:true,
    checks:[ext('دفع كافٍ',150,'أكمل الدفع.'), {name:'دون قفل عنيف للركبة', get:m=>m.max, ok:x=>x<=175, tip:'أبقِ انثناءً خفيفاً في الركبة بالأعلى.', w:20},
      flex('نزول كافٍ',100,'قرّب المنصة أكثر دون أن يرتفع حوضك.'), ecc, hips('الحوض ثابت على المقعد','أوقف النزول قبل أن يرتفع حوضك.')]},
  extension: {name:'Leg Extension', group:'الرجل', key:'knee', conc:'up', view:'side', legs:true,
    checks:[ext('فرد كامل',155,'ارفع حتى تقارب الرجل الاستقامة.'), flex('نزول كافٍ',105,'أنزل حتى تقارب 90 درجة.'), range(55), ecc, hips('الحوض ثابت','امسك المقابض ولا ترفع حوضك.')]},
  legcurl:   {name:'Leg Curl', group:'الرجل', key:'knee', conc:'down', view:'side', legs:true,
    checks:[ext('فرد كافٍ',150,'أرجع الرجل حتى تقارب الاستقامة.'), flex('ثني كامل',90,'اثنِ ركبتك أكثر.'), range(65), ecc, hips('الحوض ثابت','لا ترفع حوضك لمساعدة الحركة.')]}
};
for(const [id, e] of Object.entries(EXERCISES)) e.group ||= ['bench','incline','chest'].includes(id) ? 'الصدر' : 'الظهر';

const percentile = (a, p) => { const s=[...a].sort((x,y)=>x-y); return s[Math.floor((s.length-1)*p)]; };
const pick = (list, key) => list.map(q=>q[key]).filter(v=>v!=null);
const span = a => a.length ? Math.max(...a) - Math.min(...a) : null;

function evaluateGeneric(list, r, all, cfg, inverted){
  const start = list[r.start], mid = list[r.bottom], end = list[r.end];
  const inTime = all.filter(q => q.t >= start.t && q.t <= end.t);
  const coverage = inTime.filter(q => q.v != null).length / (inTime.length || 1);
  const part = list.slice(r.start, r.end+1), m = r.bottom - r.start;
  const near = part.filter(q => q.v <= mid.v + 8);
  const pullEnd = near.length ? near[0].t : mid.t, lowerStart = near.length ? near[near.length-1].t : mid.t;
  const left = part.slice(0, m).filter(q => q.v >= start.v - 8).pop() || start;
  const back = part.slice(m).find(q => q.v >= end.v - 8) || end;
  const leg1 = pullEnd - left.t, leg2 = r.complete ? back.t - lowerStart : null;
  const firstIsConc = inverted === (cfg.conc === 'up');
  const raw = pick(inTime, cfg.key);
  const torsos = pick(inTime, 'torso'), arms = pick(inTime, 'arm'), elbows = pick(inTime, 'elbow');
  const enough = a => a.length > inTime.length*0.6;
  const hp = inTime.filter(q=>q.hip);
  const flexedSide = q => inverted ? q.v >= percentile(pick(part,'v'), .8) : q.v <= mid.v + 8;
  const fa = pick(part.filter(flexedSide), 'forearm');
  const metrics = {
    max: Math.max(...raw), min: Math.min(...raw), rom: span(raw),
    ecc: firstIsConc ? leg2 : leg1,
    torsoRange: enough(torsos) ? span(torsos) : null,
    torsoMean: enough(torsos) ? Math.abs(median(torsos)) : null,
    torsoMax: enough(torsos) ? Math.max(...torsos.map(Math.abs)) : null,
    armRange: enough(arms) ? span(arms) : null,
    elbowRange: enough(elbows) ? span(elbows) : null,
    hipMove: enough(hp) ? Math.hypot(span(hp.map(q=>q.hip.x)), span(hp.map(q=>q.hip.y))) / median(hp.map(q=>q.len)) : null,
    forearmFlexed: fa.length ? median(fa) : null,
    armDiff: enough(pick(inTime,'armDiff')) ? percentile(pick(inTime,'armDiff'), .9) : null,
    depth: enough(pick(inTime,'depth')) ? Math.min(...pick(inTime,'depth')) : null
  };
  const checks = cfg.checks.map(c => { const v = c.get(metrics); return {name:c.name, motion:c.motion, tip:c.tip, weight:c.w, ok: v == null ? null : c.ok(v)}; });
  const sum = a => a.reduce((n,c)=>n+c.weight,0);
  const judged = checks.filter(c=>c.ok!==null);
  const score = coverage >= RULES.coverage && sum(judged) >= sum(checks)*0.6 ? Math.round(sum(judged.filter(c=>c.ok))/sum(judged)*100) : null;
  return {
    start:start.t, bottom:mid.t, end:end.t, pullEnd, lowerStart, duration:end.t-start.t,
    pull: firstIsConc ? leg1 : leg2, hold: lowerStart-pullEnd, lower: metrics.ecc,
    min: metrics.min, max: metrics.max, rom: metrics.rom, torsoRange: metrics.torsoRange, coverage,
    partial: checks.some(c => c.motion && c.ok === false),
    checks: score == null ? [] : checks, score
  };
}

// تقوّس الظهر: تغير بروز خط الظهر مقارنة بأكثر وضعياته استقامة في الفيديو
export const BACK_LIMIT = 0.04;
function addBack(rep, all, base){
  const v = pick(all.filter(q => q.t >= rep.start && q.t <= rep.end), 'back');
  rep.back = base == null || v.length < 5 ? null : percentile(v, .85) - base > BACK_LIMIT;
}

export function analyze(samples, ex){
  const cfg = EXERCISES[ex];
  const {list:all, inverted} = smooth(samples, ex);
  const chunks = [[]];
  let lastSeen = null;
  for(const s of all){
    if(s.v == null) continue;
    if(lastSeen != null && s.t - lastSeen > 1) chunks.push([]); // انقطاع طويل
    chunks[chunks.length-1].push(s); lastSeen = s.t;
  }
  const values = all.map(s=>s.v).filter(v=>v!=null);
  const settled = ex === 'deadlift' ? 70 : ex === 'pulldown' ? RULES.stretch
    : values.length ? [...values].sort((x,y)=>x-y)[Math.floor(values.length*.95)] - 15 : 0;
  const reps = chunks.flatMap(c => c.length > 3 ? segmentReps(c, settled).map(r =>
    ex === 'deadlift' ? evaluateDeadlift(c, r, all) : ex === 'pulldown' ? evaluate(c, r, all)
    : evaluateGeneric(c, r, all, cfg, inverted)) : []);
  const backs = all.map(s=>s.back).filter(v=>v!=null);
  const base = backs.length > 10 ? [...backs].sort((x,y)=>x-y)[Math.floor(backs.length*.15)] : null;
  if(cfg.back) reps.forEach(r => addBack(r, all, base));
  const widths = all.map(s=>s.width).filter(v=>v!=null);
  const wide = widths.length > 0 && median(widths) > 0.6;
  return {
    samples: all, reps, inverted,
    coverage: all.filter(s=>s.v!=null).length / (all.length || 1),
    wrongView: widths.length > 0 && (cfg.view === 'side' ? wide : !wide)
  };
}

export function phaseAt(reps, t, ex, inverted){
  const i = reps.findIndex(r => t >= r.start && t <= r.end);
  if(i < 0) return {rep:null, phase:'—'};
  const r = reps[i], cfg = EXERCISES[ex];
  let names = ex === 'deadlift' ? ['السحب','القفل','الإنزال'] : ['السحب','الأسفل','الإرجاع'];
  if(cfg.checks){
    const firstIsConc = inverted === (cfg.conc === 'up');
    names = firstIsConc ? ['الجهد','التوقف','الإرجاع'] : ['الإرجاع','التوقف','الجهد'];
  }
  return {rep:i+1, phase: names[t < r.pullEnd ? 0 : t <= r.lowerStart ? 1 : 2]};
}

// مسافة حافة الظهر عن الخط الواصل بين الورك والكتف (من قناع الجسم)
export function backBulge(mask, W, H, lm){
  let best = null;
  const s = (lm[11].visibility + lm[23].visibility) >= (lm[12].visibility + lm[24].visibility) ? [11,23] : [12,24];
  const sh = {x:lm[s[0]].x*W, y:lm[s[0]].y*H}, hip = {x:lm[s[1]].x*W, y:lm[s[1]].y*H};
  const facing = Math.sign((lm[31].x - lm[29].x) + (lm[32].x - lm[30].x));
  const len = Math.hypot(sh.x-hip.x, sh.y-hip.y);
  if(!facing || len < 20 || Math.min(lm[s[0]].visibility, lm[s[1]].visibility) < MIN_VIS) return null;
  // العمود على الجذع باتجاه الظهر
  const nx = facing*(sh.y-hip.y)/len, ny = -facing*(sh.x-hip.x)/len;
  const depth = f => {
    for(let d=0; d<len; d++){
      const x = Math.round(hip.x + (sh.x-hip.x)*f + nx*d), y = Math.round(hip.y + (sh.y-hip.y)*f + ny*d);
      if(x<0 || y<0 || x>=W || y>=H) return null;
      if(mask[y*W+x] < 0.5) return d/len;
    }
    return null;
  };
  const low = depth(.2), mid = depth(.5), high = depth(.8);
  if(low != null && mid != null && high != null) best = mid - (low+high)/2;
  return best;
}
