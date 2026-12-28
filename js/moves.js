/* Movement animations — a stick figure on a small 2D rig, keyframed per exercise.

   Coordinates: viewBox 0 -12 200 168, mat top at y=150, figure faces right (+x). 1 unit ≈ 0.52 in.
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
     lg1 / lg2          leg length scale (a bent knee pointing at the camera, in front views)
     sp                 spine curve: + rounds the back (bulges up/back), − arches it
   Keyframes inherit from the previous one, so each only lists what changes.

   Callouts (anim.cl):
     { t:'ang',  f, j, a, b, txt }   arc at joint j between points a and b, shown while frame f is held
     { t:'line', f, a, b, txt }      dashed guide line, shown while frame f is held
     { t:'note', f, at, txt }        plain text at a spot, shown while frame f is held
     { t:'path', from, to, pt, txt } the travel of the bell (or point pt) from frame `from` to `to`,
                                     labelled with its distance; always shown
   Points: hip, sh, head, el1, hand1, el2, hand2, knee1, ankle1, toe1, knee2, ankle2, toe2, bell, and
   'up' (straight up from the joint) for angles against vertical. */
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
    const s = p[(isArm?'ls':'lg')+n] ?? 1; // foreshortening: ls for arms, lg for legs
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
    f.h = f.h ?? f.t; f.sp = f.sp ?? 0; f.ls1 = f.ls1 ?? 1; f.ls2 = f.ls2 ?? 1; f.lg1 = f.lg1 ?? 1; f.lg2 = f.lg2 ?? 1; f.ft1 = f.ft1 ?? 90; f.ft2 = f.ft2 ?? 90;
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
    o.sp = a.sp + (b.sp-a.sp)*x; o.ls1 = a.ls1 + (b.ls1-a.ls1)*x; o.ls2 = a.ls2 + (b.ls2-a.ls2)*x; o.lg1 = a.lg1 + (b.lg1-a.lg1)*x; o.lg2 = a.lg2 + (b.lg2-a.lg2)*x;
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
  // Row stance: staggered feet, hinged ~55°, free hand braced on the front knee.
  const ROWK = { hip:[86,92], t:55, h:52, f1:[112,146], f2:[74,146], ft2:100, w2:[114,111], e2:1, ua1:180, fa1:180 };
  // Tall kneeling: both knees on the mat, shins flat behind.
  const TK = { hip:[92,113], t:0, h:0, th1:180, sh1:270, th2:180, sh2:270, ft1:262, ft2:262, ua2:180, fa2:180 };
  // Half kneeling: near foot forward, far knee down.
  const HK = { hip:[86,113], t:0, h:0, f1:[118,146], k1:1, th2:180, sh2:270, ft2:262, ua1:172, fa1:12, ua2:180, fa2:180 };
  // All fours.
  const FOURS = { hip:[72,113], t:75, h:84, w1:[117,147], w2:[117,147], e1:-1, e2:-1, th1:180, sh1:270, th2:180, sh2:270, ft1:262, ft2:262 };
  const WALL = [{ type:'wall', x:150 }];

  const A = {};

  A.goblet_squat = { kb:'hang', frames: chain(
    P(STAND, GOBLET),
    { hip:[82,116], t:26, h:18 }),
    ms:[1100, 900], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, txt:'straight down', dx:14, dy:-4, in:20 },
        { t:'ang', f:1, j:'knee1', a:'hip', b:'ankle1', txt:'knees ~90° or deeper', dx:8, dy:16 },
        { t:'ang', f:1, j:'hip', a:'up', b:'sh', txt:'chest up', dx:-8, dy:-12, anchor:'end' }] };
  A.goblet_squat_pause = P(A.goblet_squat, { hold:[300, 2000] });
  A.bw_squat = { kb:null, frames: chain(
    P(STAND, { ua1:90, fa1:90, ua2:90, fa2:90 }),
    { hip:[82,116], t:26, h:18 }),
    ms:[1100, 900], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, pt:'hip', txt:'hips down and back', dx:-10, dy:0, anchor:'end', in:18 },
        { t:'ang', f:1, j:'knee1', a:'hip', b:'ankle1', txt:'knees ~90°', dx:8, dy:16 }] };
  A.deadlift = { kb:'hang', frames: chain(
    P(STAND, { w1:[103,80], w2:[103,80] }),
    { hip:[64,104], t:66, h:58, w1:[108,134], w2:[108,134] }),
    ms:[1100, 1000], hold:[400, 900],
    cl:[{ t:'path', from:0, to:1, txt:'mat → hips', dx:14, dy:0, in:22 },
        { t:'ang', f:1, j:'hip', a:'up', b:'sh', txt:'flat back', dx:-8, dy:-14, anchor:'end' },
        { t:'ang', f:1, j:'knee1', a:'hip', b:'ankle1', txt:'soft knees', dx:-10, dy:22, anchor:'end' }] };
  A.deadlift_fast = P(A.deadlift, { ms:[900, 380], hold:[350, 700] });
  A.rdl = { kb:'hang', frames: chain(
    P(STAND, { w1:[103,80], w2:[103,80] }),
    { hip:[74,84], t:72, h:66, w1:[114,116], w2:[114,116] }),
    ms:[1200, 1000], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, txt:'slides down the legs', dx:14, dy:2, in:16 },
        { t:'ang', f:1, j:'hip', a:'up', b:'sh', txt:'hips back, back flat', dx:-8, dy:-14, anchor:'end' },
        { t:'ang', f:1, j:'knee1', a:'hip', b:'ankle1', txt:'knees soft', dx:-10, dy:20, anchor:'end' }] };
  A.swing = { kb:'extend', frames: chain(
    P(STAND, { hip:[66,98], t:64, h:56, ua1:205, fa1:205, ua2:205, fa2:205 }),
    { hip:[100,79], t:-4, h:0, ua1:88, fa1:88, ua2:88, fa2:88 }),
    ms:[420, 480], hold:[500, 700],
    cl:[{ t:'path', from:0, to:1, txt:'hike → float to chest height', at:[196,138], anchor:'end', nodist:true },
        { t:'ang', f:0, j:'hip', a:'up', b:'sh', txt:'hinge, not squat', dx:-10, dy:-18, anchor:'end' },
        { t:'line', f:1, a:'ankle1', b:'head', txt:'stand tall, glutes tight', dx:-6, dy:0, anchor:'end' }] };
  A.reverse_lunge = { kb:'hang', frames: chain(
    P(STAND, GOBLET, { hip:[104,79], f1:[112,146], f2:[104,146] }),
    { hip:[92,113], f2:[58,141], ft2:120, k2:1 }),
    ms:[1000, 900], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, txt:'step back, drop straight down', dx:24, dy:-2, in:18 },
        { t:'ang', f:1, j:'knee1', a:'hip', b:'ankle1', txt:'~90°', dx:10, dy:-2 },
        { t:'ang', f:1, j:'knee2', a:'hip', b:'ankle2', txt:'knee hovers', dx:-8, dy:-10, anchor:'end' }] };
  A.reverse_lunge_pause = P(A.reverse_lunge, { hold:[300, 2000] });
  A.suitcase_lunge = P(A.reverse_lunge, { frames: A.reverse_lunge.frames.map(f => P(f, { ua1:180, fa1:180, ua2:180, fa2:180 })),
    cl:[{ t:'path', from:0, to:1, txt:'down, no lean to the bell', dx:22, dy:4, in:18 },
        { t:'ang', f:1, j:'knee2', a:'hip', b:'ankle2', txt:'knee hovers', dx:-8, dy:-10, anchor:'end' }] });
  A.split_squat = { kb:'hang', frames: chain(
    P(STAND, GOBLET, { hip:[90,82], f1:[114,146], f2:[60,141], ft2:120 }),
    { hip:[90,113] }),
    ms:[1000, 900], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, txt:'straight down', dx:14, dy:-6, in:16 },
        { t:'ang', f:1, j:'knee1', a:'hip', b:'ankle1', txt:'~90°', dx:10, dy:-2 },
        { t:'ang', f:1, j:'knee2', a:'hip', b:'ankle2', txt:'knee hovers', dx:-8, dy:-10, anchor:'end' }] };
  A.calf_raise = { kb:'hang', props: WALL, frames: chain(
    P(STAND, { ua1:180, fa1:180, w2:[146,62], e2:1 }),
    { hip:[100,70], f1:[100,137], f2:[100,137], ft1:152, ft2:152 }),
    ms:[700, 1000], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, pt:'ankle1', txt:'heels all the way up', dx:-10, dy:-10, anchor:'end', in:3 }] };
  A.calf_raise_bw = P(A.calf_raise, { kb:null });
  A.bridge = { kb:'hips', frames: chain(
    P(LIE),
    { hip:[110,121], t:250, h:265 }),
    ms:[900, 1000], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, txt:'hips up', at:[168,96], anchor:'middle', in:10 },
        { t:'line', f:1, a:'knee1', b:'sh', txt:'knees → shoulders in one line', at:[60,100], anchor:'middle', off:9 }] };
  A.bridge_hold = P(A.bridge, { hold:[300, 3000] });
  A.bridge_bw = P(A.bridge, { kb:null, cl:[P(A.bridge.cl[0], { pt:'hip' }), A.bridge.cl[1]] });
  A.sl_bridge = { kb:null, frames: chain(
    P(LIE, { th2:40, sh2:40, f2:null }),
    { hip:[110,121], t:250, h:265, th2:52, sh2:52 }),
    ms:[900, 1000], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, pt:'hip', txt:'hips up, level', at:[60,100], anchor:'middle', in:10 },
        { t:'line', f:1, a:'knee1', b:'sh', txt:'one line', at:[60,132], anchor:'middle', off:9 }] };
  A.floor_press = { kb:'top', frames: chain(
    P(LIE, { hip:[120,143], ua1:100, fa1:0, ls1:0.6, ua2:90, fa2:90, f1:[154,146], f2:[154,146] }),
    { ua1:0, fa1:0, ls1:1 }),
    ms:[800, 1000], hold:[700, 500],
    cl:[{ t:'path', from:0, to:1, txt:'press up over the shoulder', dx:10, dy:-8, in:14 },
        { t:'ang', f:0, j:'el1', a:'sh', b:'hand1', txt:'elbow rests on the mat', at:[48,122], anchor:'middle' }] };
  A.floor_triceps = { kb:'top', frames: chain(
    P(LIE, { hip:[120,143], ua1:350, fa1:255, ua2:350, fa2:255, f1:[154,146], f2:[154,146] }),
    { fa1:350, fa2:350 }),
    ms:[800, 1000], hold:[700, 400],
    cl:[{ t:'path', from:0, to:1, txt:'beside the head → straight up', dx:16, dy:-12, in:12 },
        { t:'ang', f:0, j:'el1', a:'sh', b:'hand1', txt:'only the elbows bend', at:[150,118], anchor:'middle' }] };
  A.pullover = { kb:'top', frames: chain(
    P(LIE, { hip:[124,143], ua1:358, fa1:358, ua2:358, fa2:358, f1:[158,146], f2:[158,146] }),
    { ua1:284, fa1:280, ua2:284, fa2:280 }),
    ms:[1200, 1000], hold:[300, 700],
    cl:[{ t:'path', from:0, to:1, txt:'arc back, arms by the ears', dx:14, dy:-20, in:24 },
        { t:'ang', f:1, j:'sh', a:'hip', b:'el1', txt:'ribs stay down', at:[150,118], anchor:'middle' }] };
  // Push-ups: a straight line from the ankles (or knees) through the hips to the shoulders.
  const PUSH_TOP = { hip:[96,119.7], t:68.6, h:74, w1:[139,148], w2:[139,148], e1:-1, e2:-1, f1:[31,143], f2:[31,143], ft1:150, ft2:150 };
  A.pushup = { kb:null, frames: chain(
    P(PUSH_TOP),
    { hip:[99.9,133], t:82, h:84 }),
    ms:[1000, 800], hold:[500, 500],
    cl:[{ t:'path', from:0, to:1, pt:'sh', txt:'chest to a fist off the mat', at:[150,70], anchor:'middle', in:10 },
        { t:'line', f:0, a:'ankle1', b:'sh', txt:'one straight line', at:[60,104], anchor:'middle' },
        { t:'ang', f:1, j:'el1', a:'sh', b:'hand1', txt:'elbows ~45° from the body', at:[60,112], anchor:'middle' }] };
  A.pushup_knee = { kb:null, frames: chain(
    { hip:[94,118], t:66, h:70, w1:[137,148], w2:[137,148], e1:-1, e2:-1, th1:225, sh1:270, th2:225, sh2:270, ft1:270, ft2:270 },
    { hip:[96,128], t:80, h:82, th1:240, th2:240 }),
    ms:[1000, 800], hold:[500, 500],
    cl:[{ t:'path', from:0, to:1, pt:'sh', txt:'chest to a fist off the mat', at:[150,70], anchor:'middle', in:9 },
        { t:'line', f:0, a:'knee1', b:'sh', txt:'knees → shoulders, one line', at:[60,100], anchor:'middle' }] };
  A.pushup_knee_slow = P(A.pushup_knee, { ms:[3000, 800] });
  A.row_knee = { kb:'hang', frames: chain(
    P(ROWK),
    { w1:[100,95], e1:-1, ua1:null, fa1:null }),
    ms:[800, 1100], hold:[400, 800],
    cl:[{ t:'path', from:0, to:1, txt:'pull to the hip pocket', at:[150,30], anchor:'middle', in:12 },
        { t:'ang', f:0, j:'hip', a:'up', b:'sh', txt:'flat back', dx:-8, dy:-16, anchor:'end' }] };
  A.row_3pt = { kb:'hang', frames: chain(
    P(FOURS, { w1:[119,131] }),
    { w1:[100,113] }),
    ms:[800, 1100], hold:[400, 800],
    cl:[{ t:'path', from:0, to:1, txt:'from the mat to the hip', at:[150,60], anchor:'middle', in:12 },
        { t:'line', f:0, a:'hip', b:'sh', txt:'flat like a table', at:[56,92], anchor:'middle' }] };
  A.rear_raise = { kb:'hang', frames: chain(
    P(ROWK),
    { ua1:176, fa1:176, ls1:0.22 }),
    ms:[900, 1100], hold:[300, 800],
    cl:[{ t:'path', from:0, to:1, txt:'out to the side, thumbs forward', at:[150,30], anchor:'middle', in:18 }] };
  A.high_pull = { kb:'hang', frames: chain(
    P(ROWK),
    { w1:[116,70], e1:-1, ua1:null, fa1:null }),
    ms:[800, 1000], hold:[300, 800],
    cl:[{ t:'path', from:0, to:1, txt:'elbow leads, up to the chest', at:[150,30], anchor:'middle', in:16 }] };
  A.kickback = { kb:'hang', frames: chain(
    P(ROWK, { ua1:235, fa1:178 }),
    { fa1:233 }),
    ms:[700, 1000], hold:[300, 800],
    cl:[{ t:'path', from:0, to:1, txt:'straighten back', dx:-10, dy:16, anchor:'end', in:12 },
        { t:'ang', f:0, j:'el1', a:'sh', b:'hand1', txt:'upper arm stays still', dx:-12, dy:-22, anchor:'end' }] };
  A.hk_press = { kb:'rack', frames: chain(
    P(HK, { w1:[94,69], e1:-1, ua1:null, fa1:null }),
    { w1:[84,21] }),
    ms:[900, 1100], hold:[400, 800],
    cl:[{ t:'path', from:0, to:1, txt:'rack → lockout', at:[124,36], in:20 },
        { t:'ang', f:0, j:'knee1', a:'hip', b:'ankle1', txt:'90°', dx:10, dy:-4 },
        { t:'line', f:1, a:'hip', b:'hand1', txt:'biceps by the ear', at:[40,60], anchor:'middle' }] };
  A.bottoms_up = P(A.hk_press, { kb:'bottomsup' });
  A.tk_press = { kb:'rack', frames: chain(
    P(TK, { w1:[100,69], e1:-1 }),
    { w1:[90,21] }),
    ms:[900, 1100], hold:[400, 800],
    cl:[{ t:'path', from:0, to:1, txt:'rack → lockout', at:[124,36], in:20 },
        { t:'line', f:1, a:'knee1', b:'hand1', txt:'knees, hips, bell stacked', at:[44,60], anchor:'middle' }] };
  A.tk_overhead_ext = { kb:'top', frames: chain(
    P(TK, { ua1:352, fa1:200, ua2:352, fa2:200 }),
    { fa1:354, fa2:354 }),
    ms:[900, 1000], hold:[600, 500],
    cl:[{ t:'path', from:0, to:1, txt:'behind the head → straight up', at:[150,20], anchor:'middle', in:12 },
        { t:'ang', f:0, j:'el1', a:'sh', b:'hand1', txt:'elbows point up', at:[44,40], anchor:'middle' }] };
  A.curl = { kb:'hang', frames: chain(
    P(STAND, { ua1:180, fa1:180, ua2:180, fa2:180 }),
    { fa1:22, fa2:22 }),
    ms:[800, 1200], hold:[300, 700],
    cl:[{ t:'path', from:0, to:1, txt:'thighs → chest', dx:24, dy:0 },
        { t:'ang', f:1, j:'el1', a:'sh', b:'hand1', txt:'elbows stay pinned', dx:-10, dy:8, anchor:'end' }] };
  A.halo = { kb:'bottomsup', frames: chain(
    P(STAND, { w1:[112,26], w2:[112,26], e1:-1, e2:-1 }),
    { w1:[100,6], w2:[100,6] },
    { w1:[84,20], w2:[84,20], e1:1, e2:1 },
    { w1:[100,6], w2:[100,6] }),
    ms:[700, 700, 700, 700], hold:[100, 100, 100, 100],
    cl:[{ t:'path', from:0, to:2, txt:'tight circle around the head', dx:24, dy:4, nodist:true }] };
  A.sl_rdl = { kb:'hang', props: WALL, frames: chain(
    P(STAND, { f1:[100,146], f2:null, th2:184, sh2:196, ft2:120, w2:[146,52], e2:1 }),
    { hip:[86,80], t:80, h:74, th2:256, sh2:258, ft2:170, w2:[148,90] }),
    ms:[1200, 1100], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, txt:'toward the mat', at:[50,124], anchor:'middle', in:20 },
        { t:'line', f:1, a:'ankle2', b:'head', txt:'one long line, hips square', dx:-6, dy:-14, anchor:'middle' }] };

  // Front view: feet wide.
  // Front view. Hands meet at the chest holding the bell, elbows out. The bending leg is
  // foreshortened (lg1) because that knee points toward you, out over the toes.
  A.lateral_lunge = { kb:'hang', front:true, frames: chain(
    P(STAND, { hip:[97,84], f1:[128,146], f2:[66,146], k1:-1, k2:1, ft1:105, ft2:255,
      w1:[97,62], w2:[97,62], e1:-1, e2:1, ua1:null, fa1:null, ua2:null, fa2:null }),
    { hip:[126,113], t:-6, h:-3, lg1:0.62, k1:1, w1:[121,92], w2:[121,92] }),
    ms:[1000, 900], hold:[300, 900],
    cl:[{ t:'path', from:0, to:1, txt:'step out, sit into that hip', at:[36,22], anchor:'middle', in:14 },
        { t:'note', f:1, at:[170,124], txt:'knee over the toes' },
        { t:'line', f:1, a:'hip', b:'ankle2', txt:'other leg straight', at:[44,112], anchor:'middle' },
        { t:'note', f:0, at:[150,8], txt:'feet wide, toes slightly out' }] };

  /* ---------- warm-up ---------- */
  A.march = { kb:null, frames: chain(
    P(STAND, { ua1:180, fa1:180, ua2:180, fa2:180 }),
    { f1:null, th1:95, sh1:180, ua1:215, fa1:150, ua2:140, fa2:60 },
    { f1:[100,146], ua1:180, fa1:180, ua2:180, fa2:180 },
    { f2:null, th2:95, sh2:180, ua2:215, fa2:150, ua1:140, fa1:60 },
    { f2:[100,146], ua1:180, fa1:180, ua2:180, fa2:180 }),
    ms:[420, 420, 420, 420, 10], hold:[120, 60, 120, 60, 0],
    cl:[{ t:'ang', f:1, j:'hip', a:'up', b:'knee1', txt:'knee to hip height', dx:10, dy:-16 },
        { t:'note', f:3, at:[150,30], txt:'opposite arm swings' }] };
  A.cat_cow = { kb:null, frames: chain(
    P(FOURS),
    { h:150, sp:7, hip:[72,111] },
    { h:84, sp:0, hip:[72,113] },
    { h:40, sp:-6, hip:[72,114] },
    { h:84, sp:0, hip:[72,113] }),
    ms:[1100, 900, 1100, 900, 10], hold:[200, 700, 200, 700, 0],
    cl:[{ t:'note', f:1, at:[95,62], txt:'cat: round up, chin to chest' },
        { t:'note', f:3, at:[95,62], txt:'cow: chest forward, look ahead' },
        { t:'note', f:0, at:[95,62], txt:'slow, pain-free range' }] };
  A.hinge_drill = { kb:null, frames: chain(
    P(STAND, { w1:[106,82], w2:[106,82], e1:1, e2:1 }),
    { hip:[72,86], t:72, h:66, w1:[78,88], w2:[78,88] }),
    ms:[1100, 1000], hold:[300, 700],
    cl:[{ t:'path', from:0, to:1, pt:'hip', txt:'hips back, not down', at:[44,60], anchor:'middle', in:8 },
        { t:'line', f:1, a:'hip', b:'head', txt:'flat back', at:[124,40], anchor:'middle' },
        { t:'ang', f:1, j:'knee1', a:'hip', b:'ankle1', txt:'soft knees', dx:10, dy:16 }] };

  /* ---------- core ---------- */
  A.dead_bug = { kb:null, frames: chain(
    P(LIE, { hip:[118,143], f1:null, f2:null, th1:0, sh1:90, th2:0, sh2:90, ua1:0, fa1:0, ua2:0, fa2:0 }),
    { ua1:272, fa1:272, th2:76, sh2:82 },
    { ua1:0, fa1:0, th2:0, sh2:90 },
    { ua2:272, fa2:272, th1:76, sh1:82 },
    { ua2:0, fa2:0, th1:0, sh1:90 }),
    ms:[1100, 900, 1100, 900, 10], hold:[150, 600, 150, 600, 0],
    cl:[{ t:'line', f:1, a:'sh', b:'hip', txt:'low back pressed into the mat', dx:0, dy:-40, anchor:'middle' }] };
  A.plank = { kb:null, frames: chain(
    { hip:[103,128], t:76, h:80, ua1:180, fa1:90, ua2:180, fa2:90, f1:[35,144], f2:[35,144], ft1:150, ft2:150 },
    { hip:[103,126] }),
    ms:[1600, 1600], hold:[600, 600],
    cl:[{ t:'line', f:0, a:'ankle1', b:'head', txt:'straight line, glutes on', dx:0, dy:-14, anchor:'middle' }] };
  A.plank_tap = { kb:null, frames: chain(
    P(PUSH_TOP),
    { w1:[132,110] },
    { w1:[139,148] },
    { w2:[132,110] },
    { w2:[139,148] }),
    ms:[500, 500, 500, 500, 10], hold:[250, 250, 250, 250, 0],
    cl:[{ t:'line', f:1, a:'ankle1', b:'sh', txt:'hips don’t rock', dx:0, dy:-14, anchor:'middle' }] };
  A.side_plank = { kb:null, front:true, frames: chain(
    { hip:[91,137], t:67, h:72, ua1:180, fa1:90, ls1:1, ua2:248, fa2:248, th1:263, sh1:263, th2:263, sh2:263, ft1:0, ft2:0 },
    { hip:[88,128], t:79, h:79, th1:257, sh1:257, th2:257, sh2:257 }),
    ms:[900, 900], hold:[250, 1200],
    cl:[{ t:'line', f:1, a:'ankle1', b:'head', txt:'hips high, one line', dx:0, dy:-14, anchor:'middle' }] };
  A.bird_dog = { kb:null, frames: chain(
    P(FOURS),
    { w1:null, ua1:90, fa1:90, th2:270, sh2:270, ft2:270 },
    { w1:[117,147], th2:180 },
    { w2:null, ua2:90, fa2:90, th1:270, sh1:270, ft1:270 },
    { w2:[117,147], th1:180 }),
    ms:[1000, 900, 1000, 900, 10], hold:[900, 150, 900, 150, 0],
    cl:[{ t:'line', f:1, a:'ankle2', b:'hand1', txt:'reach long, hips level', dx:0, dy:-12, anchor:'middle' }] };
  A.suitcase_hold = { kb:'hang', frames: chain(
    P(STAND, { ua1:180, fa1:180, ua2:182, fa2:182 }),
    { hip:[100,78] }),
    ms:[1500, 1500], hold:[600, 600],
    cl:[{ t:'line', f:0, a:'ankle1', b:'head', txt:'tall — don’t lean', dx:-8, dy:0, anchor:'end' }] };
  A.suitcase_march = { kb:'hang', frames: chain(
    P(STAND, { ua1:180, fa1:180, ua2:186, fa2:186 }),
    { f1:null, th1:95, sh1:180 },
    { f1:[100,146] },
    { f2:null, th2:95, sh2:180 },
    { f2:[100,146] }),
    ms:[500, 500, 500, 500, 10], hold:[200, 50, 200, 50, 0],
    cl:[{ t:'ang', f:1, j:'hip', a:'up', b:'knee1', txt:'knee to hip height', dx:8, dy:-14 }] };
  A.goblet_march = P(A.suitcase_march, { frames: A.suitcase_march.frames.map(f => P(f, GOBLET)) });
  A.carry = { kb:'hang', frames: chain(
    P(STAND, { hip:[100,82], f1:[116,146], f2:[86,144], ft2:120, ua1:180, fa1:180, ua2:200, fa2:200 }),
    { hip:[100,79], f1:[104,138], f2:[98,146], ft2:90, ft1:90, ua2:180, fa2:180 },
    { hip:[100,82], f1:[86,144], f2:[116,146], ft1:120, ua2:160, fa2:160 },
    { hip:[100,79], f1:[98,146], f2:[104,138], ft1:90, ua2:180, fa2:180 }),
    ms:[380, 380, 380, 380], hold:[0, 0, 0, 0] };

  /* ---------- exercise id → animation ---------- */
  const MAP = {
    kb_goblet_squat:'goblet_squat', kb_goblet_squat_pause:'goblet_squat_pause', bw_squat:'bw_squat',
    kb_glute_bridge:'bridge', kb_bridge_hold:'bridge_hold', bw_glute_bridge:'bridge_bw', bw_sl_bridge:'sl_bridge',
    kb_reverse_lunge:'reverse_lunge', kb_reverse_lunge_pause:'reverse_lunge_pause', kb_suitcase_lunge:'suitcase_lunge', kb_split_squat:'split_squat',
    kb_calf_raise:'calf_raise', kb_sl_calf_raise:'calf_raise', bw_calf_raise:'calf_raise_bw',
    kb_floor_press:'floor_press', kb_floor_skull:'floor_triceps', kb_pullover:'pullover',
    bw_knee_pushup:'pushup_knee', bw_knee_pushup_slow:'pushup_knee_slow', bw_close_pushup:'pushup_knee', bw_pushup:'pushup',
    kb_row_knee:'row_knee', kb_row_3pt:'row_3pt', kb_rear_raise:'rear_raise', kb_high_pull:'high_pull', kb_kickback:'kickback',
    kb_hk_press:'hk_press', kb_tk_press:'tk_press', kb_bottoms_up_press:'bottoms_up', kb_tk_overhead_ext:'tk_overhead_ext',
    kb_deadlift:'deadlift', kb_deadlift_fast:'deadlift_fast', kb_rdl:'rdl',
    kb_swing:'swing', kb_sl_rdl:'sl_rdl', kb_lateral_lunge:'lateral_lunge',
    kb_curl:'curl', kb_hammer_curl:'curl', kb_halo:'halo',
    dead_bug:'dead_bug', plank:'plank', side_plank:'side_plank', bird_dog:'bird_dog',
    suitcase_hold:'suitcase_hold', suitcase_march:'suitcase_march', goblet_hold:'goblet_march',
    farmer_carry:'carry', plank_shoulder_tap:'plank_tap',
    wu_march:'march', wu_cat_cow:'cat_cow', wu_hinge:'hinge_drill',
  };

  /* ---------- drawing ---------- */
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); for(const k in attrs) if(attrs[k]!=null) e.setAttribute(k, attrs[k]); if(text!=null) e.textContent = text; return e; };
  const f1 = n => n.toFixed(1);

  function build(fig) {
    const g = {};
    const mk = (name, tag, attrs, parent) => { g[name] = el(tag, attrs); (parent||fig).appendChild(g[name]); };
    mk('far', 'g', { class:'mv-far' });
    ['ua2','fa2','th2','sh2','ft2'].forEach(n => mk(n, 'line', {}, g.far));
    mk('near', 'g', { class:'mv-near' });
    ['th1','sh1','ft1'].forEach(n => mk(n, 'line', {}, g.near));
    mk('torso', 'path', { class:'mv-torso' }, g.near);
    mk('neck', 'line', {}, g.near);
    mk('head', 'circle', { r:L.head, class:'mv-head' }, g.near);
    ['ua1','fa1'].forEach(n => mk(n, 'line', {}, g.near));
    mk('bell', 'g', { class:'mv-bell' });
    mk('bellBody', 'circle', { r:6.5 }, g.bell);
    mk('bellHandle', 'path', { d:'M -4 -4 Q -4.5 -11 0 -11 Q 4.5 -11 4 -4', fill:'none' }, g.bell);
    return g;
  }
  const setLine = (l, a, b) => { l.setAttribute('x1', f1(a[0])); l.setAttribute('y1', f1(a[1])); l.setAttribute('x2', f1(b[0])); l.setAttribute('y2', f1(b[1])); };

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
    { // the torso is a curve so cat-cow and rounding can show; sp = 0 draws it straight
      const d = [j.sh[0]-j.hip[0], j.sh[1]-j.hip[1]], len = Math.hypot(...d) || 1, k = 2*(pose.sp||0)/len;
      const c = [(j.hip[0]+j.sh[0])/2 + d[1]*k, (j.hip[1]+j.sh[1])/2 - d[0]*k];
      g.torso.setAttribute('d', `M${f1(j.hip[0])} ${f1(j.hip[1])} Q${f1(c[0])} ${f1(c[1])} ${f1(j.sh[0])} ${f1(j.sh[1])}`);
    }
    setLine(g.neck, j.sh, j.neck);
    g.head.setAttribute('cx', f1(j.head[0])); g.head.setAttribute('cy', f1(j.head[1]));
    setLine(g.ua1, j.sh, j.el1); setLine(g.fa1, j.el1, j.hand1);
    setLine(g.ua2, j.sh, j.el2); setLine(g.fa2, j.el2, j.hand2);
    setLine(g.th1, j.hip, j.knee1); setLine(g.sh1, j.knee1, j.ankle1); setLine(g.ft1, j.ankle1, j.toe1);
    setLine(g.th2, j.hip, j.knee2); setLine(g.sh2, j.knee2, j.ankle2); setLine(g.ft2, j.ankle2, j.toe2);
    const mode = pose.kb !== undefined ? pose.kb : anim.kb;
    const b = mode ? bellPos(mode, j) : null;
    g.bell.style.display = b ? '' : 'none';
    if(b) g.bell.setAttribute('transform', `translate(${f1(b.c[0])} ${f1(b.c[1])}) rotate(${b.rot.toFixed(0)})`);
  }

  // Pose at time ms into the loop, and which keyframe (if any) is being held.
  function poseAt(anim, ms) {
    const n = anim.frames.length;
    const total = anim.frames.reduce((a, _, i) => a + (anim.hold?.[i] ?? 300) + (anim.ms?.[i] ?? 900), 0);
    let t = ms % total;
    for(let i=0; i<n; i++) {
      const hold = anim.hold?.[i] ?? 300, move = anim.ms?.[i] ?? 900;
      if(t < hold) return { pose: prep(anim.frames[i]), held: i };
      t -= hold;
      if(t < move) return { pose: lerpPose(anim.frames[i], anim.frames[(i+1)%n], ease(t/move)), held: -1 };
      t -= move;
    }
    return { pose: prep(anim.frames[0]), held: 0 };
  }

  /* ---------- callouts ---------- */
  const IN_PER_UNIT = 0.52;
  function pointOf(name, pose, anim) {
    const j = joints(pose);
    if(name==='bell') { const b = bellPos(pose.kb !== undefined && pose.kb !== null ? pose.kb : anim.kb, j); return b ? b.c : j.hand1; }
    return j[name];
  }
  function label(g, x, y, lines, anchor, cls) {
    // Keep the text inside the frame (estimated width; the svg may not be in the page yet).
    const w = Math.max(...lines.map(l => l.s.length * (l.cls ? 4.6 : 3.85)));
    const left = anchor==='end' ? x - w : anchor==='middle' ? x - w/2 : x;
    const shift = Math.min(0, 197 - (left + w)) + Math.max(0, 3 - left);
    x += shift; y = Math.max(-4, Math.min(FLOOR - 2 - (lines.length-1)*9, y));
    const t = el('text', { x:f1(x), y:f1(y), 'text-anchor':anchor||'start', class:`mv-txt ${cls||''}` });
    lines.forEach((ln, i) => t.appendChild(el('tspan', { x:f1(x), dy: i ? 9 : 0, class: ln.cls || null }, ln.s)));
    g.appendChild(t);
  }
  function samplePath(anim, c) {
    const pts = [], fr = anim.frames, n = fr.length, steps = 16;
    const to = c.to > c.from ? c.to : c.to + n;
    for(let k = c.from; k < to; k++) for(let i=0; i<=steps; i++) {
      if(k > c.from && i===0) continue;
      const pose = lerpPose(fr[k % n], fr[(k+1) % n], ease(i/steps));
      pts.push(pointOf(c.pt || 'bell', pose, anim));
    }
    return pts;
  }
  function buildCallouts(svg, anim, opts) {
    const layer = el('g', { class:'mv-cl' }); svg.appendChild(layer);
    const held = [];
    (anim.cl || []).forEach(c => {
      if(c.t==='path') {
        if(!c.pt && !anim.kb) return;
        const pts = samplePath(anim, c);
        if(pts.length < 2) return;
        layer.appendChild(el('path', { class:'mv-path', d:'M' + pts.map(p => `${f1(p[0])} ${f1(p[1])}`).join(' L') }));
        const a = pts[pts.length-2], b = pts[pts.length-1], ang = Math.atan2(b[1]-a[1], b[0]-a[0]);
        const tip = (dx, dy) => [b[0] + dx*Math.cos(ang) - dy*Math.sin(ang), b[1] + dx*Math.sin(ang) + dy*Math.cos(ang)];
        layer.appendChild(el('path', { class:'mv-arrow', d:`M${tip(2,0).map(f1).join(' ')} L${tip(-5,-3.5).map(f1).join(' ')} L${tip(-5,3.5).map(f1).join(' ')} Z` }));
        layer.appendChild(el('circle', { class:'mv-path-dot', cx:f1(pts[0][0]), cy:f1(pts[0][1]), r:1.8 }));
        const mid = c.at ? [c.at[0]-(c.dx||12), c.at[1]-(c.dy||0)] : pts[Math.floor(pts.length/2)];
        const inches = c.in ?? Math.hypot(b[0]-pts[0][0], b[1]-pts[0][1]) * IN_PER_UNIT;
        const dist = opts.units==='kg' ? `≈ ${Math.max(5, Math.round(inches*2.54/5)*5)} cm` : `≈ ${Math.max(2, Math.round(inches/2)*2)} in`;
        const lines = c.nodist ? [{ s:c.txt }] : [{ s:dist, cls:'mv-dist' }, { s:c.txt }];
        label(layer, mid[0] + (c.dx||12), mid[1] + (c.dy||0), lines, c.anchor);
        return;
      }
      const pose = prep(anim.frames[c.f]);
      const g = el('g', { class:'mv-cl-f', opacity:0 });
      if(c.t==='ang') {
        const J = pointOf(c.j, pose, anim);
        const P1 = c.a==='up' ? [J[0], J[1]-30] : pointOf(c.a, pose, anim), P2 = c.b==='up' ? [J[0], J[1]-30] : pointOf(c.b, pose, anim);
        const r = c.r || 11;
        const u1 = [P1[0]-J[0], P1[1]-J[1]], u2 = [P2[0]-J[0], P2[1]-J[1]];
        const l1 = Math.hypot(...u1) || 1, l2 = Math.hypot(...u2) || 1;
        const s1 = [J[0]+u1[0]/l1*r, J[1]+u1[1]/l1*r], s2 = [J[0]+u2[0]/l2*r, J[1]+u2[1]/l2*r];
        const sweep = (u1[0]*u2[1] - u1[1]*u2[0]) > 0 ? 1 : 0;
        if(c.a==='up' || c.b==='up') g.appendChild(el('line', { class:'mv-ref', x1:f1(J[0]), y1:f1(J[1]), x2:f1(J[0]), y2:f1(J[1]-r-8) }));
        g.appendChild(el('path', { class:'mv-arc', d:`M${f1(s1[0])} ${f1(s1[1])} A${r} ${r} 0 0 ${sweep} ${f1(s2[0])} ${f1(s2[1])}` }));
        const at = c.at || [J[0] + (c.dx||8), J[1] + (c.dy||0)];
        label(g, at[0], at[1], [{ s:c.txt }], c.anchor);
      } else if(c.t==='note') {
        label(g, c.at[0], c.at[1], [{ s:c.txt }], c.anchor || 'middle');
      } else if(c.t==='line') {
        let a = pointOf(c.a, pose, anim), b = pointOf(c.b, pose, anim);
        // Draw the guide beside the body rather than on top of it: shifted up, or left if it's upright.
        const d = [b[0]-a[0], b[1]-a[1]], dl = Math.hypot(...d) || 1;
        let n = [d[1]/dl, -d[0]/dl];
        if(Math.abs(n[1]) > 0.35 ? n[1] > 0 : n[0] > 0) n = [-n[0], -n[1]];
        const off = c.off ?? 7;
        a = [a[0]+n[0]*off, a[1]+n[1]*off]; b = [b[0]+n[0]*off, b[1]+n[1]*off];
        g.appendChild(el('line', { class:'mv-guide', x1:f1(a[0]), y1:f1(a[1]), x2:f1(b[0]), y2:f1(b[1]) }));
        const at = c.at || [(a[0]+b[0])/2 + (c.dx||0), (a[1]+b[1])/2 + (c.dy||-8)];
        label(g, at[0], at[1], [{ s:c.txt }], c.anchor);
      }
      layer.appendChild(g);
      held.push({ f:c.f, g });
    });
    return held;
  }

  function makeSvg(anim, tone, opts) {
    const svg = el('svg', { viewBox:'0 -12 200 168', class:`mv${opts.small?' small':''}`, role:'img' });
    if(tone) { svg.style.setProperty('--mv-tone', `var(--tone-${tone})`); svg.style.setProperty('--mv-ink', `var(--ink-${tone})`); }
    (anim.props||[]).forEach(p => {
      if(p.type==='wall') svg.appendChild(el('rect', { class:'mv-prop', x:p.x, y:4, width:7, height:FLOOR-4, rx:2 }));
    });
    svg.appendChild(el('rect', { class:'mv-mat', x:14, y:FLOOR, width:172, height:4.5, rx:2.25 }));
    const fig = el('g', { class:`mv-fig${anim.front?' front':''}` });
    svg.appendChild(fig);
    const g = build(fig);
    const held = buildCallouts(svg, anim, opts);
    return { svg, g, held };
  }
  const showHeld = (held, i) => held.forEach(c => c.g.setAttribute('opacity', c.f===i ? 1 : 0));

  /* ---------- one animation loop for every figure on the page ---------- */
  const live = new Set();
  let raf = null;
  const reduced = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function tick(now) {
    raf = null;
    for(const m of live) {
      if(!m.svg.isConnected) { live.delete(m); continue; }
      if(m.paused) continue;
      const { pose, held } = poseAt(m.anim, now - m.t0);
      draw(m.g, m.anim, pose);
      if(held !== m.lastHeld) { showHeld(m.held, held); m.lastHeld = held; }
    }
    if(live.size) raf = requestAnimationFrame(tick);
  }

  function animFor(id) { const a = MAP[id] || (A[id] ? id : null); return a ? A[a] : null; }

  // Returns an <svg> that animates on its own, or null if there's no drawing for this id.
  // opts: { units:'lb'|'kg', small:true for thumbnails (no text) }
  function figure(id, tone, opts) {
    opts = opts || {};
    const anim = animFor(id);
    if(!anim) return null;
    const { svg, g, held } = makeSvg(anim, tone, opts);
    const m = { svg, g, held, anim, t0: 0, paused:false, lastHeld:null };
    const still = Math.min(1, anim.frames.length-1);
    if(reduced()) { draw(g, anim, prep(anim.frames[still])); showHeld(held, still); return svg; }
    draw(g, anim, prep(anim.frames[0]));
    svg.addEventListener('click', e => {
      e.stopPropagation(); m.paused = !m.paused; svg.classList.toggle('paused', m.paused);
      if(m.paused) m.pausedAt = performance.now() - m.t0; else m.t0 = performance.now() - (m.pausedAt||0);
    });
    live.add(m);
    if(!raf) raf = requestAnimationFrame(tick);
    return svg;
  }

  // Static keyframes side by side, with that frame's callouts — used to check the drawings.
  function stills(id, tone, opts) {
    const anim = animFor(id);
    return anim.frames.map((f, i) => { const { svg, g, held } = makeSvg(anim, tone, opts || {}); draw(g, anim, prep(f)); showHeld(held, i); return svg; });
  }

  return { figure, stills, has: id => !!animFor(id), ids: () => Object.keys(MAP), names: () => Object.keys(A) };
})();
