/* Movement animations — a stick figure on a small 2D rig, keyframed per exercise.

   Coordinates: viewBox 0 0 200 160, floor at y=150, figure faces right (+x).
   Angles are absolute, in degrees: 0 = up, 90 = forward (right), 180 = down, 270 = back (left).

   A pose:
     hip:[x,y]          where the hips are
     t                  torso angle (hip → shoulder); h = head angle (defaults to t)
     arms (1 = near side, 2 = far side), either
       ua1, fa1         upper-arm / forearm angles, or
       w1:[x,y]         a hand target, solved with 2-bone IK (e1 = elbow bend side, ±1)
     legs, either
       th1, sh1         thigh / shin angles, or
       f1:[x,y]         an ankle target, solved with IK (k1 = knee bend side, ±1)
     ft1                foot angle (90 = flat, toes forward)
     ls1 / ls2          arm length scale (foreshortening when an arm points at the camera)
   Keyframes inherit from the previous one, so each only lists what changes. */
const MOVES = (() => {
  const FLOOR = 150;
  const L = { t:46, neck:5, head:8.5, ua:24, fa:22, th:34, sh:33, ft:10 };
  const rad = a => a*Math.PI/180;
  const dir = (a, len) => [Math.sin(rad(a))*len, -Math.cos(rad(a))*len];
  const add = (p, v) => [p[0]+v[0], p[1]+v[1]];
  const angOf = (v) => (Math.atan2(v[0], -v[1]) * 180/Math.PI + 360) % 360;

  // 2-bone IK: joint position between root and target. side ±1 picks which way it bends.
  function ik(root, target, a, b, side) {
    const dx = target[0]-root[0], dy = target[1]-root[1];
    let d = Math.hypot(dx, dy);
    const ux = dx/(d||1), uy = dy/(d||1);
    d = Math.max(Math.abs(a-b)+0.01, Math.min(a+b-0.01, d));
    const cos = Math.max(-1, Math.min(1, (a*a + d*d - b*b) / (2*a*d)));
    const th = -side * Math.acos(cos);
    const rx = ux*Math.cos(th) - uy*Math.sin(th), ry = ux*Math.sin(th) + uy*Math.cos(th);
    const j = [root[0] + rx*a, root[1] + ry*a];
    // End point is clamped to the reachable range.
    const ex = target[0]-j[0], ey = target[1]-j[1], el = Math.hypot(ex, ey) || 1;
    return [j, [j[0] + ex/el*b, j[1] + ey/el*b]];
  }

  function limb(root, p, n, kind) {
    const isArm = kind==='arm';
    const a = isArm ? L.ua : L.th, b = isArm ? L.fa : L.sh;
    const s = p['ls'+n] ?? 1;
    const tgt = p[(isArm?'w':'f')+n];
    if(tgt) return ik(root, tgt, a*s, b*s, p[(isArm?'e':'k')+n] ?? (isArm ? -1 : 1));
    const j = add(root, dir(p[(isArm?'ua':'th')+n], a*s));
    return [j, add(j, dir(p[(isArm?'fa':'sh')+n], b*s))];
  }

  function joints(p) {
    const H = p.hip, S = add(H, dir(p.t, L.t)), hd = p.h ?? p.t;
    const [E1, W1] = limb(S, p, 1, 'arm'), [E2, W2] = limb(S, p, 2, 'arm');
    const [K1, A1] = limb(H, p, 1, 'leg'), [K2, A2] = limb(H, p, 2, 'leg');
    return {
      hip:H, sh:S, neck:add(S, dir(hd, L.neck)), head:add(S, dir(hd, L.neck+L.head)),
      el1:E1, hand1:W1, el2:E2, hand2:W2,
      knee1:K1, ankle1:A1, toe1:add(A1, dir(p.ft1 ?? 90, L.ft)),
      knee2:K2, ankle2:A2, toe2:add(A2, dir(p.ft2 ?? 90, L.ft)),
    };
  }

  /* ---------- interpolation ---------- */
  const ANGLE_KEYS = ['t','h','ua1','fa1','ua2','fa2','th1','sh1','th2','sh2','ft1','ft2'];
  const LIMBS = [['w1','e1','ua1','fa1','el1','hand1'],['w2','e2','ua2','fa2','el2','hand2'],['f1','k1','th1','sh1','knee1','ankle1'],['f2','k2','th2','sh2','knee2','ankle2']];
  const ease = x => 0.5 - Math.cos(Math.PI*x)/2;
  const lerpAng = (a, b, x) => { const d = ((b-a)%360+540)%360-180; return a + d*x; };
  // Fill defaults and work out every limb's angles, so any two keyframes can be blended.
  function prep(f) {
    if(f._ok) return f;
    f.h = f.h ?? f.t; f.ls1 = f.ls1 ?? 1; f.ls2 = f.ls2 ?? 1; f.ft1 = f.ft1 ?? 90; f.ft2 = f.ft2 ?? 90;
    const j = joints(f);
    f._a = {};
    LIMBS.forEach(([, , a1, a2, jn, en]) => {
      const root = a1[0]==='u' ? j.sh : j.hip;
      f._a[a1] = angOf([j[jn][0]-root[0], j[jn][1]-root[1]]);
      f._a[a2] = angOf([j[en][0]-j[jn][0], j[en][1]-j[jn][1]]);
    });
    f._ok = true;
    return f;
  }
  function lerpPose(a, b, x) {
    prep(a); prep(b);
    const o = { hip:[a.hip[0]+(b.hip[0]-a.hip[0])*x, a.hip[1]+(b.hip[1]-a.hip[1])*x], kb: x<0.5 ? a.kb : b.kb };
    ['t','h','ft1','ft2'].forEach(k => o[k] = lerpAng(a[k], b[k], x));
    o.ls1 = a.ls1 + (b.ls1-a.ls1)*x; o.ls2 = a.ls2 + (b.ls2-a.ls2)*x;
    LIMBS.forEach(([tg, sd, a1, a2]) => {
      if(a[tg] && b[tg]) { // both pinned: move the pin, so planted feet and hands stay put
        o[tg] = [a[tg][0]+(b[tg][0]-a[tg][0])*x, a[tg][1]+(b[tg][1]-a[tg][1])*x];
        o[sd] = x<0.5 ? (a[sd]??b[sd]) : (b[sd]??a[sd]);
      } else { o[a1] = lerpAng(a._a[a1], b._a[a1], x); o[a2] = lerpAng(a._a[a2], b._a[a2], x); }
    });
    return o;
  }

  /* ---------- poses and animations ---------- */
  const STAND = { hip:[100,79], t:0, ua1:180, fa1:180, ua2:180, fa2:180, f1:[100,146], f2:[100,146], ft1:90, ft2:90 };
  const GOBLET = { ua1:165, fa1:15, ua2:165, fa2:15 };
  const P = (...o) => Object.assign({}, ...o);
  // Keyframes inherit from the one before.
  function chain(...frames) { const out = []; frames.forEach((f, i) => out.push(i ? P(out[i-1], f) : P(f))); return out; }

  // Lying on the back, head to the left, knees bent, feet flat.
  const LIE = { hip:[112,143], t:270, h:270, ua1:90, fa1:90, ua2:90, fa2:90, f1:[146,146], f2:[146,146], k1:1, k2:1, ft1:90, ft2:90 };

  const A = {};

  A.goblet_squat = { kb:'hang', frames: chain(
    P(STAND, GOBLET),
    { hip:[80,116], t:32, h:22, ua1:172, fa1:48, ua2:172, fa2:48 }),
    ms:[1100, 900], hold:[250, 450] };
  A.goblet_squat_pause = P(A.goblet_squat, { hold:[250, 1600] });
  A.box_squat = P(A.goblet_squat, { props:[{ type:'box', x:52, w:30, top:122, r:4 }] });

  A.deadlift = { kb:'hang', frames: chain(
    P(STAND, { w1:[103,80], w2:[103,80] }),
    { hip:[64,104], t:66, h:58, w1:[108,134], w2:[108,134] }),
    ms:[1100, 1000], hold:[350, 250] };
  A.deadlift_fast = P(A.deadlift, { ms:[900, 380], hold:[350, 150] });
  A.rdl = { kb:'hang', frames: chain(
    P(STAND, { w1:[103,80], w2:[103,80] }),
    { hip:[74,84], t:72, h:66, w1:[114,116], w2:[114,116] }),
    ms:[1200, 1000], hold:[300, 250] };
  A.staggered_rdl = { kb:'hang', frames: chain(
    P(STAND, { f2:[80,144], ft2:115, w1:[103,80], w2:[103,80] }),
    { hip:[76,84], t:72, h:66, w1:[114,116], w2:[114,116] }),
    ms:[1200, 1000], hold:[300, 250] };

  A.swing = { kb:'extend', frames: chain(
    P(STAND, { hip:[66,98], t:64, h:56, f1:[100,146], f2:[100,146], ua1:205, fa1:205, ua2:205, fa2:205 }),
    { hip:[100,79], t:-4, h:0, ua1:88, fa1:88, ua2:88, fa2:88 }),
    ms:[420, 480], hold:[60, 120] };

  A.reverse_lunge = { kb:'hang', frames: chain(
    P(STAND, GOBLET, { f1:[110,146], f2:[106,146] }),
    { hip:[86,113], f2:[56,141], ft2:120, k2:1 }),
    ms:[1000, 900], hold:[300, 350] };
  A.suitcase_lunge = P(A.reverse_lunge, { frames: A.reverse_lunge.frames.map(f => P(f, { ua1:180, fa1:180, ua2:180, fa2:180 })) });
  A.split_squat = { kb:'hang', frames: chain(
    P(STAND, GOBLET, { hip:[86,82], f1:[110,146], f2:[58,141], ft2:120 }),
    { hip:[86,113] }),
    ms:[1000, 900], hold:[300, 350] };
  A.step_up = { kb:'hang', frames: chain(
    P(STAND, GOBLET, { hip:[90,94], t:12, f1:[114,126], f2:[82,146], k1:1 }),
    { hip:[112,61], t:0, f2:[108,126] }),
    ms:[1000, 1000], hold:[250, 350],
    props:[{ type:'box', x:96, w:46, top:130, r:3 }] };

  A.calf_raise = { kb:'hang', frames: chain(
    P(STAND, { ua1:180, fa1:180, w2:[136,62], e2:1 }),
    { hip:[100,70], f1:[100,137], f2:[100,137], ft1:152, ft2:152 }),
    ms:[700, 1000], hold:[250, 400], props:[{ type:'wall', x:140 }] };
  A.calf_raise_bw = P(A.calf_raise, { kb:null });

  A.bridge = { kb:'hips', frames: chain(
    P(LIE),
    { hip:[110,121], t:250, h:265 }),
    ms:[900, 1000], hold:[250, 500] };
  A.bridge_bw = P(A.bridge, { kb:null });
  A.sl_bridge = { kb:null, frames: chain(
    P(LIE, { th2:40, sh2:40, f2:null }),
    { hip:[110,121], t:250, h:265, th2:52, sh2:52 }),
    ms:[900, 1000], hold:[250, 500] };
  A.hip_thrust = { kb:'hips', frames: chain(
    P(LIE, { hip:[96,140], t:304, h:300, f1:[138,146], f2:[138,146], ua1:110, fa1:110, ua2:110, fa2:110 }),
    { hip:[104,117], t:270, h:275 }),
    ms:[900, 1000], hold:[250, 500], props:[{ type:'box', x:14, w:50, top:122, r:6 }] };

  A.floor_press = { kb:'top', frames: chain(
    P(LIE, { hip:[120,143], ua1:110, fa1:0, ua2:90, fa2:90, f1:[154,146], f2:[154,146] }),
    { ua1:0, fa1:0 }),
    ms:[800, 1000], hold:[250, 300] };
  A.floor_triceps = { kb:'top', frames: chain(
    P(LIE, { hip:[120,143], ua1:350, fa1:255, ua2:350, fa2:255, f1:[154,146], f2:[154,146] }),
    { fa1:350, fa2:350 }),
    ms:[800, 1000], hold:[250, 300] };

  // Incline push-up, hands on a counter.
  // Straight body line from the ankles: hip and shoulder sit on one angle.
  A.pushup_incline = { kb:null, frames: chain(
    { hip:[95,91], t:38, h:42, w1:[126,100], w2:[126,100], e1:-1, e2:-1, f1:[54,143], f2:[54,143], ft1:140, ft2:140 },
    { hip:[102.6,97.6], t:47, h:52 }),
    ms:[1000, 800], hold:[250, 200], props:[{ type:'box', x:122, w:56, top:100, r:3 }] };
  const PUSH_TOP = { hip:[96,119.7], t:68.6, h:74, w1:[139,148], w2:[139,148], e1:-1, e2:-1, f1:[34,142], f2:[34,142], ft1:150, ft2:150 };
  A.pushup = { kb:null, frames: chain(
    P(PUSH_TOP),
    { hip:[99.9,133], t:82, h:84 }),
    ms:[1000, 800], hold:[250, 200] };
  A.pushup_knee = { kb:null, frames: chain(
    { hip:[94,118], t:66, h:70, w1:[137,148], w2:[137,148], e1:-1, e2:-1, th1:225, sh1:270, th2:225, sh2:270, ft1:270, ft2:270 },
    { hip:[96,128], t:80, h:82, th1:240, th2:240 }),
    ms:[1000, 800], hold:[250, 200] };

  // Single-arm row, free hand on a chair.
  const ROW = { hip:[74,84], t:76, h:70, f1:[96,146], f2:[76,146], w2:[130,103], e2:1, ua1:180, fa1:180 };
  A.row = { kb:'hang', frames: chain(
    P(ROW),
    { w1:[98,96], e1:-1, ua1:null, fa1:null }),
    ms:[800, 1100], hold:[250, 450], props:[{ type:'box', x:118, w:40, top:106, r:4 }] };
  A.rear_raise = { kb:'hang', frames: chain(
    P(ROW),
    { ua1:176, fa1:176, ls1:0.22 }),
    ms:[900, 1100], hold:[200, 400], props:[{ type:'box', x:118, w:40, top:106, r:4 }] };
  A.high_pull = { kb:'hang', frames: chain(
    P(ROW),
    { w1:[118,86], e1:-1, ua1:null, fa1:null }),
    ms:[800, 1000], hold:[200, 400], props:[{ type:'box', x:118, w:40, top:106, r:4 }] };

  // Half-kneeling press: near knee up front, far knee down.
  const HK = { hip:[86,113], t:0, h:0, f1:[118,146], k1:1, f2:[54,145], k2:1, ft2:180, ua1:172, fa1:12, ua2:180, fa2:180 };
  A.hk_press = { kb:'rack', frames: chain(
    P(HK),
    { ua1:356, fa1:358 }),
    ms:[900, 1100], hold:[300, 400] };
  A.bottoms_up = P(A.hk_press, { kb:'bottomsup' });

  A.curl = { kb:'hang', frames: chain(
    P(STAND, { ua1:180, fa1:180, ua2:180, fa2:180 }),
    { fa1:22, fa2:22 }),
    ms:[800, 1200], hold:[200, 300] };

  A.halo = { kb:'bottomsup', frames: chain(
    P(STAND, { w1:[112,26], w2:[112,26], e1:-1, e2:-1 }),
    { w1:[100,6], w2:[100,6] },
    { w1:[84,20], w2:[84,20], e1:1, e2:1 },
    { w1:[100,6], w2:[100,6] }),
    ms:[700, 700, 700, 700], hold:[100, 100, 100, 100] };

  A.sl_rdl = { kb:'hang', frames: chain(
    P(STAND, { f1:[100,146], f2:null, th2:184, sh2:196, ft2:120, w2:[146,52], e2:1 }),
    { hip:[86,80], t:80, h:74, th2:256, sh2:258, ft2:170, w2:[148,90] }),
    ms:[1200, 1100], hold:[300, 300], props:[{ type:'wall', x:152 }] };

  // Front view: feet wide.
  A.lateral_lunge = { kb:'hang', front:true, frames: chain(
    P(STAND, { hip:[100,86], f1:[132,146], f2:[68,146], k1:-1, k2:1, ft1:90, ft2:270, ua1:200, fa1:150, ua2:160, fa2:210 }),
    { hip:[124,112], t:-8, h:-4, k1:1 }),
    ms:[1000, 900], hold:[300, 350] };

  /* ---------- core ---------- */
  A.dead_bug = { kb:null, frames: chain(
    P(LIE, { hip:[118,143], f1:null, f2:null, th1:0, sh1:90, th2:0, sh2:90, ua1:0, fa1:0, ua2:0, fa2:0 }),
    { ua1:272, fa1:272, th2:76, sh2:82 },
    { ua1:0, fa1:0, th2:0, sh2:90 },
    { ua2:272, fa2:272, th1:76, sh1:82 },
    { ua2:0, fa2:0, th1:0, sh1:90 }),
    ms:[1100, 900, 1100, 900, 10], hold:[150, 400, 150, 400, 0] };
  A.plank = { kb:null, frames: chain(
    { hip:[103,128], t:76, h:80, ua1:180, fa1:90, ua2:180, fa2:90, f1:[40,143], f2:[40,143], ft1:150, ft2:150 },
    { hip:[103,126] }),
    ms:[1600, 1600], hold:[200, 200] };
  A.plank_tap = { kb:null, frames: chain(
    P(PUSH_TOP),
    { w1:[132,110] },
    { w1:[142,148] },
    { w2:[132,112] },
    { w2:[142,148] }),
    ms:[500, 500, 500, 500, 10], hold:[250, 250, 250, 250, 0] };
  A.side_plank = { kb:null, front:true, frames: chain(
    { hip:[91,137], t:67, h:72, ua1:180, fa1:90, ls1:1, ua2:250, fa2:200, th1:263, sh1:263, th2:263, sh2:263, ft1:0, ft2:0 },
    { hip:[88,128], t:79, h:79, th1:257, sh1:257, th2:257, sh2:257 }),
    ms:[900, 900], hold:[250, 900] };
  A.bird_dog = { kb:null, frames: chain(
    { hip:[72,113], t:75, h:84, w1:[117,147], w2:[117,147], e1:-1, e2:-1, th1:180, sh1:270, th2:180, sh2:270, ft1:180, ft2:180 },
    { w1:null, ua1:90, fa1:90, th2:270, sh2:270, ft2:270 },
    { w1:[117,147], th2:180 },
    { w2:null, ua2:90, fa2:90, th1:270, sh1:270, ft1:270 },
    { w2:[117,147], th1:180 }),
    ms:[1000, 900, 1000, 900, 10], hold:[600, 150, 600, 150, 0] };
  A.suitcase_hold = { kb:'hang', frames: chain(
    P(STAND, { ua1:180, fa1:180, ua2:182, fa2:182 }),
    { hip:[100,78] }),
    ms:[1500, 1500], hold:[300, 300] };
  A.suitcase_march = { kb:'hang', frames: chain(
    P(STAND, { ua1:180, fa1:180, ua2:186, fa2:186 }),
    { f1:null, th1:95, sh1:180 },
    { f1:[100,146] },
    { f2:null, th2:95, sh2:180 },
    { f2:[100,146] }),
    ms:[500, 500, 500, 500, 10], hold:[200, 50, 200, 50, 0] };
  A.goblet_march = P(A.suitcase_march, { frames: A.suitcase_march.frames.map(f => P(f, GOBLET)) });
  A.carry = { kb:'hang', frames: chain(
    P(STAND, { hip:[100,82], f1:[116,146], f2:[86,144], ft2:120, ua1:180, fa1:180, ua2:200, fa2:200 }),
    { hip:[100,79], f1:[104,138], f2:[98,146], ft2:90, ft1:90, ua2:180, fa2:180 },
    { hip:[100,82], f1:[86,144], f2:[116,146], ft1:120, ua2:160, fa2:160 },
    { hip:[100,79], f1:[98,146], f2:[104,138], ft1:90, ua2:180, fa2:180 }),
    ms:[380, 380, 380, 380], hold:[0, 0, 0, 0] };

  /* ---------- exercise id → animation ---------- */
  const MAP = {
    kb_goblet_squat:'goblet_squat', kb_goblet_squat_pause:'goblet_squat_pause', kb_box_squat:'box_squat',
    kb_glute_bridge:'bridge', bw_glute_bridge:'bridge_bw', kb_hip_thrust:'hip_thrust', bw_sl_bridge:'sl_bridge',
    kb_reverse_lunge:'reverse_lunge', kb_suitcase_lunge:'suitcase_lunge', kb_split_squat:'split_squat', kb_step_up:'step_up',
    kb_calf_raise:'calf_raise', kb_sl_calf_raise:'calf_raise', bw_calf_raise:'calf_raise_bw',
    kb_floor_press:'floor_press', kb_floor_skull:'floor_triceps',
    bw_incline_pushup:'pushup_incline', bw_knee_pushup:'pushup_knee', bw_pushup:'pushup',
    kb_row:'row', kb_row_pause:'row', kb_row_kneel:'row', kb_rear_raise:'rear_raise', kb_high_pull:'high_pull',
    kb_hk_press:'hk_press', kb_seated_press:'hk_press', kb_bottoms_up_press:'bottoms_up',
    kb_deadlift:'deadlift', kb_deadlift_fast:'deadlift_fast', kb_rdl:'rdl', kb_staggered_rdl:'staggered_rdl',
    kb_swing:'swing', kb_sl_rdl:'sl_rdl', kb_lateral_lunge:'lateral_lunge',
    kb_curl:'curl', kb_hammer_curl:'curl', kb_halo:'halo',
    dead_bug:'dead_bug', plank:'plank', side_plank:'side_plank', bird_dog:'bird_dog',
    suitcase_hold:'suitcase_hold', suitcase_march:'suitcase_march', goblet_hold:'goblet_march',
    farmer_carry:'carry', plank_shoulder_tap:'plank_tap',
  };

  /* ---------- drawing ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => { const e = document.createElementNS(NS, tag); for(const k in attrs) e.setAttribute(k, attrs[k]); return e; };

  function build(svg) {
    const g = {};
    const mk = (name, tag, attrs, parent) => { g[name] = el(tag, attrs); (parent||svg).appendChild(g[name]); };
    mk('far', 'g', { class:'mv-far' });
    ['ua2','fa2','th2','sh2','ft2'].forEach(n => mk(n, 'line', {}, g.far));
    mk('near', 'g', { class:'mv-near' });
    ['th1','sh1','ft1','torso','neck'].forEach(n => mk(n, 'line', {}, g.near));
    mk('head', 'circle', { r:L.head }, g.near);
    ['ua1','fa1'].forEach(n => mk(n, 'line', {}, g.near));
    mk('bell', 'g', { class:'mv-bell' });
    mk('bellBody', 'circle', { r:6.5 }, g.bell);
    mk('bellHandle', 'path', { d:'M -4 -4 Q -4.5 -11 0 -11 Q 4.5 -11 4 -4', fill:'none' }, g.bell);
    return g;
  }
  const setLine = (l, a, b) => { l.setAttribute('x1', a[0].toFixed(1)); l.setAttribute('y1', a[1].toFixed(1)); l.setAttribute('x2', b[0].toFixed(1)); l.setAttribute('y2', b[1].toFixed(1)); };

  function bellPos(mode, j) {
    const h = j.hand1;
    if(mode==='hang') return { c:[h[0], h[1]+8.5], rot:0 };
    if(mode==='hips') return { c:[j.hip[0]+2, j.hip[1]-9], rot:0 };
    if(mode==='top') return { c:[h[0], h[1]-2], rot:180 };
    if(mode==='rack') return { c:[h[0]-5, h[1]+3], rot:0 };
    if(mode==='bottomsup') return { c:[h[0], h[1]-9.5], rot:180 };
    if(mode==='extend') { const v = [h[0]-j.el1[0], h[1]-j.el1[1]], len = Math.hypot(...v) || 1; return { c:[h[0]+v[0]/len*8.5, h[1]+v[1]/len*8.5], rot:angOf(v)+180 }; }
    return null;
  }

  function draw(g, anim, pose) {
    const j = joints(pose);
    setLine(g.torso, j.hip, j.sh); setLine(g.neck, j.sh, j.neck);
    g.head.setAttribute('cx', j.head[0].toFixed(1)); g.head.setAttribute('cy', j.head[1].toFixed(1));
    setLine(g.ua1, j.sh, j.el1); setLine(g.fa1, j.el1, j.hand1);
    setLine(g.ua2, j.sh, j.el2); setLine(g.fa2, j.el2, j.hand2);
    setLine(g.th1, j.hip, j.knee1); setLine(g.sh1, j.knee1, j.ankle1); setLine(g.ft1, j.ankle1, j.toe1);
    setLine(g.th2, j.hip, j.knee2); setLine(g.sh2, j.knee2, j.ankle2); setLine(g.ft2, j.ankle2, j.toe2);
    const mode = pose.kb !== undefined ? pose.kb : anim.kb;
    const b = mode ? bellPos(mode, j) : null;
    g.bell.style.display = b ? '' : 'none';
    if(b) g.bell.setAttribute('transform', `translate(${b.c[0].toFixed(1)} ${b.c[1].toFixed(1)}) rotate(${b.rot.toFixed(0)})`);
  }

  // Pose at time ms into the loop.
  function poseAt(anim, ms) {
    const n = anim.frames.length;
    const segs = anim.frames.map((_, i) => (anim.hold?.[i] ?? 300) + (anim.ms?.[i] ?? 900));
    const total = segs.reduce((a, b) => a+b, 0);
    let t = ms % total;
    for(let i=0; i<n; i++) {
      const hold = anim.hold?.[i] ?? 300, move = anim.ms?.[i] ?? 900;
      if(t < hold) return prep(anim.frames[i]);
      t -= hold;
      if(t < move) return lerpPose(anim.frames[i], anim.frames[(i+1)%n], ease(t/move));
      t -= move;
    }
    return anim.frames[0];
  }

  function makeSvg(anim, tone) {
    const svg = el('svg', { viewBox:'0 -12 200 168', class:'mv', role:'img' });
    if(tone) svg.style.setProperty('--mv-tone', `var(--tone-${tone})`);
    (anim.props||[]).forEach(p => {
      if(p.type==='box') svg.appendChild(el('rect', { class:'mv-prop', x:p.x, y:p.top, width:p.w, height:FLOOR-p.top, rx:p.r||3 }));
      if(p.type==='wall') svg.appendChild(el('rect', { class:'mv-prop', x:p.x, y:20, width:8, height:FLOOR-20 }));
    });
    svg.appendChild(el('line', { class:'mv-floor', x1:6, y1:FLOOR, x2:194, y2:FLOOR }));
    const fig = el('g', { class:`mv-fig${anim.front?' front':''}` });
    svg.appendChild(fig);
    return { svg, g: build(fig) };
  }

  /* ---------- one animation loop for every figure on the page ---------- */
  const live = new Set();
  let raf = null;
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function tick(now) {
    raf = null;
    for(const m of live) {
      if(!m.svg.isConnected) { live.delete(m); continue; }
      if(m.paused) continue;
      draw(m.g, m.anim, poseAt(m.anim, now - m.t0));
    }
    if(live.size) raf = requestAnimationFrame(tick);
  }

  function animFor(id) { const a = MAP[id] || (A[id] ? id : null); return a ? A[a] : null; }

  // Returns an <svg> that animates on its own, or null if there's no drawing for this id.
  function figure(id, tone) {
    const anim = animFor(id);
    if(!anim) return null;
    const { svg, g } = makeSvg(anim, tone);
    const m = { svg, g, anim, t0: 0, paused:false };
    if(reduced()) { draw(g, anim, anim.frames[Math.min(1, anim.frames.length-1)]); return svg; }
    draw(g, anim, anim.frames[0]);
    svg.addEventListener('click', e => { e.stopPropagation(); m.paused = !m.paused; svg.classList.toggle('paused', m.paused); if(!m.paused) m.t0 = performance.now() - (m.pausedAt||0); else m.pausedAt = performance.now() - m.t0; });
    live.add(m);
    if(!raf) raf = requestAnimationFrame(tick);
    return svg;
  }

  // Static keyframes side by side — used by the preview page.
  function stills(id, tone) {
    const anim = animFor(id);
    return anim.frames.map(f => { const { svg, g } = makeSvg(anim, tone); draw(g, anim, f); return svg; });
  }

  return { figure, stills, has: id => !!animFor(id), ids: () => Object.keys(MAP), names: () => Object.keys(A) };
})();
