{
'use strict';
const $=id=>document.getElementById(id);
const store={get(k,d){try{return JSON.parse(localStorage.getItem('husky.'+k))??d}catch{return d}},set(k,v){try{localStorage.setItem('husky.'+k,JSON.stringify(v))}catch{}}};
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const rnd=(a=1,b)=>b===undefined?Math.random()*a:a+Math.random()*(b-a);
const pick=a=>a[Math.random()*a.length|0];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const ease=(a,b,k,dt)=>a+(b-a)*(1-Math.exp(-k*dt));

/* ---------- Difficulty: speeds in metres a second, gap in seconds between obstacles ---------- */
const LEVELS={
  easy:{v0:13,v1:22,ramp:110,gap:1.3,heal:6,busy:.35,text:'<b>Gentle pace.</b> Any bump is only a stumble, and the seal gives up after 6 seconds.'},
  normal:{v0:17,v1:32,ramp:100,gap:1.02,heal:9,busy:.6,text:'<b>Speeds up steadily.</b> Tripping is a stumble; running into something solid ends the run.'},
  hard:{v0:24,v1:42,ramp:80,gap:.88,heal:12,busy:.85,text:'<b>Fast from the first stride.</b> One head-on hit ends the run.'}
};
let level=store.get('level','normal'); if(!LEVELS[level])level='normal';
let best=store.get('best',{}), buzz=store.get('buzz',true);
const vibrate=p=>{if(buzz)try{navigator.vibrate?.(p)}catch{}};

function showLevel(){
  document.querySelectorAll('#levels button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.d===level));
  $('about').innerHTML=LEVELS[level].text+(best[level]?' Best: '+(+best[level]).toLocaleString('en')+'.':'');
}
showLevel();
document.querySelectorAll('.how span').forEach(s=>s.textContent=matchMedia('(pointer:coarse)').matches?s.dataset.t:s.dataset.k);
$('buzz').hidden=!navigator.vibrate||!matchMedia('(pointer:coarse)').matches;
const showBuzz=()=>{$('buzz').textContent='Vibration '+(buzz?'on':'off');$('buzz').setAttribute('aria-pressed',buzz)};showBuzz();

/* ---------- Renderer ---------- */
let renderer;
if(window.THREE)try{renderer=new THREE.WebGLRenderer({canvas:$('view'),antialias:true,powerPreference:'high-performance'})}catch{}
if(!renderer)$('play').textContent=window.THREE?'This browser can’t show 3D':'Couldn’t load. Refresh to retry';
else boot();

function boot(){
const T=THREE, HORIZON=0xd2f0ff;
const scene=new T.Scene(), cam=new T.PerspectiveCamera(60,1,.4,700);
scene.fog=new T.Fog(HORIZON,70,175);
renderer.shadowMap.enabled=true; renderer.shadowMap.type=T.PCFSoftShadowMap;
scene.add(new T.HemisphereLight(0xe4f5ff,0xa9d4ea,2.1));
const sun=new T.DirectionalLight(0xfff1d6,2.5);
sun.position.set(13,24,9); sun.target.position.set(0,0,-9); sun.castShadow=true;
sun.shadow.mapSize.set(1024,1024); sun.shadow.bias=-.0006; sun.shadow.normalBias=.05;
Object.assign(sun.shadow.camera,{left:-15,right:15,top:20,bottom:-20,near:1,far:70});
scene.add(sun,sun.target);

/* The world curves away: every shared-material vertex is bent in view space. */
const bend={value:0};
const curve=m=>{m.onBeforeCompile=s=>{s.uniforms.bend=bend;
  s.vertexShader='uniform float bend;\n'+s.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nfloat zz=mvPosition.z*mvPosition.z;mvPosition.y-=zz*.0005;mvPosition.x+=zz*bend;gl_Position=projectionMatrix*mvPosition;')};return m};
const MAT=curve(new T.MeshLambertMaterial({vertexColors:true}));
const SKY=new T.MeshBasicMaterial({vertexColors:true,fog:false,depthWrite:false,side:T.DoubleSide});

/* ---------- Low-poly modelling: [geometry, colour, position, rotation, scale] merged to one mesh ---------- */
const tmpO=new T.Object3D(), tmpC=new T.Color();
function merge(parts){
  const P=[],C=[];
  for(const [g,c,p=[0,0,0],r=[0,0,0],s=1] of parts){
    tmpO.position.set(...p);tmpO.rotation.set(...r);Array.isArray(s)?tmpO.scale.set(...s):tmpO.scale.setScalar(s);tmpO.updateMatrix();
    const n=(g.index?g.toNonIndexed():g.clone()).applyMatrix4(tmpO.matrix),a=n.attributes.position.array;
    const own=g.userData.col;
    for(let i=0;i<a.length;i+=3){P.push(a[i],a[i+1],a[i+2]);
      if(own)tmpC.set(own[i/9|0]);else tmpC.set(c);
      C.push(tmpC.r,tmpC.g,tmpC.b)}
  }
  const o=new T.BufferGeometry();
  o.setAttribute('position',new T.Float32BufferAttribute(P,3));
  o.setAttribute('color',new T.Float32BufferAttribute(C,3));
  o.computeVertexNormals(); return o;
}
const box=(w,h,d)=>new T.BoxGeometry(w,h,d), cyl=(a,b,h,n=8)=>new T.CylinderGeometry(a,b,h,n), cone=(r,h,n=5)=>new T.ConeGeometry(r,h,n);
const ball=(r,d=1)=>new T.IcosahedronGeometry(r,d), gem=r=>new T.OctahedronGeometry(r);
const X=Math.PI/2;
function mesh(parts,cast=true){const m=new T.Mesh(parts.isBufferGeometry?parts:merge(parts),MAT);m.castShadow=cast;m.receiveShadow=true;return m}
/* A wedge rising from its near end (+z) to its far end (-z). */
function wedge(w,h,d){const a=w/2,b=d/2,g=new T.BufferGeometry();
  const v={A:[-a,0,b],B:[a,0,b],C:[a,0,-b],D:[-a,0,-b],E:[a,h,-b],F:[-a,h,-b]};
  g.setAttribute('position',new T.Float32BufferAttribute('ABE AEF BCE ADF'.replace('ADF','AFD').split(' ').concat(['CDF','CFE']).flatMap(t=>[...t].flatMap(k=>v[k])),3));return g}

/* ---------- Husky ---------- */
const GREY=0x55657a,DARK=0x3a4759,WHITE=0xffffff,ORANGE=0xff6a2b,INK=0x101c2a;
const dog=new T.Group(), body=new T.Group(); dog.add(body);
body.add(mesh([
  [cyl(.31,.38,1.2,8),GREY,[0,.9,0],[X,0,0]],[cyl(.28,.35,1.16,8),WHITE,[0,.81,-.02],[X,0,0]],
  [ball(.36),GREY,[0,.92,.55],[0,0,0],[.95,.95,.8]],[ball(.4),WHITE,[0,.86,-.58],[0,0,0],[.92,1,.75]],
  [cyl(.27,.36,.5,8),GREY,[0,1.14,-.6],[-.55,0,0]],
  [box(.34,.05,1),DARK,[0,1.265,.02]],
]));
const head=new T.Group(); head.position.set(0,1.42,-.78); body.add(head);
head.add(mesh([
  [ball(.36),GREY,[0,.04,0],[0,0,0],[1.02,.92,.95]],
  [ball(.29),WHITE,[-.13,-.1,-.12]],[ball(.29),WHITE,[.13,-.1,-.12]],
  [box(.24,.2,.36),WHITE,[0,-.1,-.42]],[box(.2,.07,.3),0xd9e4ec,[0,-.22,-.39]],[box(.12,.09,.08),INK,[0,-.02,-.6]],
  [cone(.15,.36,4),GREY,[-.2,.4,.02],[0,.78,.14]],[cone(.15,.36,4),GREY,[.2,.4,.02],[0,.78,-.14]],
  [cone(.08,.22,4),0xffb3a0,[-.19,.36,-.07],[0,.78,.14]],[cone(.08,.22,4),0xffb3a0,[.19,.36,-.07],[0,.78,-.14]],
  [box(.13,.06,.04),WHITE,[-.14,.17,-.33],[-.3,0,.25]],[box(.13,.06,.04),WHITE,[.14,.17,-.33],[-.3,0,-.25]],
  [ball(.062,0),0x4cc4ff,[-.15,.05,-.36]],[ball(.062,0),0x4cc4ff,[.15,.05,-.36]],
  [ball(.036,0),INK,[-.15,.05,-.41]],[ball(.036,0),INK,[.15,.05,-.41]],
]));
const tongue=mesh([[box(.11,.03,.24),0xff7d8c,[0,0,-.1]]]); tongue.position.set(.05,-.23,-.5); head.add(tongue);
body.add(mesh([[new T.TorusGeometry(.32,.11,5,9),ORANGE,[0,1.16,-.62],[1.05,0,0]]]));
const scarf=[-.1,.12].map((x,i)=>{const g=new T.Group();g.position.set(x,1.32,-.45);g.add(mesh([[box(.17,.05,.62-i*.14),i?0xe2521a:ORANGE,[0,0,.32]]]));body.add(g);return g});
const tail=new T.Group(); tail.position.set(0,1.08,.72); body.add(tail);
tail.add(mesh([[ball(.16),GREY,[0,.08,.08]],[ball(.2),GREY,[0,.28,.16]],[ball(.21),GREY,[0,.5,.1]],[ball(.19),WHITE,[0,.64,-.08]],[ball(.12),WHITE,[0,.62,-.26]]]));
const legs=[[-.21,-.45],[.21,-.45],[-.21,.5],[.21,.5]].map(([x,z])=>{
  const g=new T.Group(),k=new T.Group();g.position.set(x,.8,z);k.position.y=-.4;
  g.add(mesh([[cyl(.13,.09,.5,6),z>0?GREY:0xe9f2f8,[0,-.2,0]]]),k);
  k.add(mesh([[cyl(.085,.075,.4,6),WHITE,[0,-.16,0]],[box(.17,.1,.24),WHITE,[0,-.35,-.04]]]));
  body.add(g);return{g,k,back:z>0,x};
});
scene.add(dog);

/* ---------- Leopard seal ---------- */
const S1=0x5f7488,S2=0xd9e6ee,S3=0x2f4052;
const seal=new T.Group(), spine=[];
[[.4,0],[.56,.62],[.66,1.3],[.6,2],[.44,2.65],[.26,3.2]].forEach(([r,z],i,all)=>{
  const n=all[i+1]||[.12,3.6], L=n[1]-z+.14, p=[[cyl(n[0],r,L,8),S1,[0,0,L/2],[X,0,0]],[cyl(n[0]*.9,r*.92,L,8),S2,[0,-r*.16,L/2],[X,0,0]]];
  if(i&&i<5)for(let k=0;k<7;k++){const a=-1.15+k*.38+(i%2)*.15;p.push([gem(.09),S3,[Math.sin(a)*r*.95,Math.cos(a)*r*.95,.12+((k*37)%10)/20],[0,k,-a],[1,.35,1.3]])}
  if(i===1)for(const s of[-1,1])p.push([box(.95,.09,.44),S3,[s*.85,-.3,.25],[0,-s*.5,-s*.35]]);
  if(i===5)for(const s of[-1,1])p.push([box(.26,.07,.72),S3,[s*.2,0,.65],[0,s*.35,0]]);
  const g=new T.Group();g.add(mesh(p));g.position.z=z;seal.add(g);spine.push(g);
});
const skull=new T.Group(), jaw=new T.Group(); skull.position.set(0,.06,-.05); spine[0].add(skull); jaw.position.set(0,-.12,-.1);
const teeth=(y,flip)=>[-.2,-.07,.07,.2].flatMap(x=>[[cone(.045,.15,4),WHITE,[x,y,-.92+Math.abs(x)*.35],[flip?Math.PI:0,0,0]]]);
skull.add(mesh([[ball(.45),S1,[0,.06,-.15],[0,0,0],[1,.86,1.1]],[box(.56,.26,.72),S1,[0,.05,-.6]],[box(.5,.04,.68),0xe8697a,[0,-.09,-.59]],
  [box(.2,.09,.08),INK,[0,.13,-.97]],...teeth(-.15,true),
  [ball(.09,0),WHITE,[-.29,.28,-.42]],[ball(.09,0),WHITE,[.29,.28,-.42]],[ball(.055,0),INK,[-.31,.28,-.49]],[ball(.055,0),INK,[.31,.28,-.49]],
  [box(.24,.07,.1),S3,[-.27,.39,-.43],[0,0,-.42]],[box(.24,.07,.1),S3,[.27,.39,-.43],[0,0,.42]]]),jaw);
jaw.add(mesh([[box(.5,.13,.74),S2,[0,-.06,-.45]],[box(.42,.04,.66),0xe8697a,[0,.02,-.45]],...teeth(.07,false).map(t=>{t[2][2]+=.12;return t})]));
seal.scale.setScalar(1.15); scene.add(seal);

/* ---------- Obstacle models; near face is +z, lane is 2.4 wide ---------- */
const LANE=2.4,TOP=2.9;
const container=c=>{const d=new T.Color(c).multiplyScalar(.8).getHex(),p=[[box(2.06,2.35,9.8),c,[0,1.72,0]],[box(2.14,.12,9.9),0xf7fcff,[0,TOP-.05,0]],[box(1.5,.3,9.6),0x3b4a5c,[0,.4,0]]];
  for(const s of[-1,1]){p.push([box(.22,.16,9.9),0x24313f,[s*.75,.1,0]]);for(let i=0;i<8;i++)p.push([box(.1,2,.5),d,[s*1.04,1.72,-4.2+i*1.2]])}
  p.push([box(.08,2.1,.08),0xf7fcff,[0,1.7,4.93]],[box(.95,2.05,.05),d,[-.51,1.7,4.92]],[box(.95,2.05,.05),d,[.51,1.7,4.92]],[box(.07,1.1,.1),0xe8f2f8,[-.15,1.6,4.98]],[box(.07,1.1,.1),0xe8f2f8,[.15,1.6,4.98]]);return merge(p)};
const poles=[-1.12,1.12].map(x=>[cyl(.07,.09,3.1,6),0x33475a,[x,1.55,0]]);
const MODEL={
  crates:merge([[box(.95,.85,.9),0xd98a3d,[-.52,.43,0],[0,.06,0]],[box(.95,.85,.9),0xc9772d,[.52,.43,.03],[0,-.05,0]],[box(1,.1,.96),0x8d4f1c,[-.52,.46,0],[0,.06,0]],[box(1,.1,.96),0x8d4f1c,[.52,.46,.03],[0,-.05,0]],[box(.9,.09,.85),0xf7fcff,[-.52,.89,0],[0,.06,0]],[box(.9,.09,.85),0xf7fcff,[.52,.89,.03],[0,-.05,0]]]),
  drums:merge([[cyl(.42,.42,2,9),0xe23b32,[0,.42,0],[0,0,X]],[cyl(.445,.445,.09,9),0x9c1f1c,[-.45,.42,0],[0,0,X]],[cyl(.445,.445,.09,9),0x9c1f1c,[.45,.42,0],[0,0,X]],[box(1.7,.08,.4),0xf7fcff,[0,.84,0]]]),
  ridge:merge([[cone(.62,1.15,5),0x7fd0f0,[-.6,.45,0],[.1,.3,.2]],[cone(.68,1.3,5),0xa9e2f7,[.05,.42,.05],[-.1,1,-.08]],[cone(.6,1.1,5),0x5fbbe4,[.68,.42,0],[.1,2,-.22]],[box(2.1,.25,1),0xeaf8ff,[0,.1,0]]]),
  banner:merge([...poles,[box(2.3,.13,.13),0x33475a,[0,3.02,0]],...[0,1,2,3,4,5].map(i=>[box(.375,1.65,.1),i%2?0xffffff:ORANGE,[-.94+i*.376,2.12,0]]),[box(2.28,.12,.14),0xb93e0c,[0,1.33,0]]]),
  icicles:merge([[box(.32,2.6,.7),0x8fd8f4,[-1.02,1.3,0]],[box(.32,2.6,.7),0x8fd8f4,[1.02,1.3,0]],[box(2.36,1.15,.95),0xb9e8fa,[0,2.4,0]],[box(2.4,.18,1),0xffffff,[0,3.02,0]],...[-.7,-.35,0,.35,.7].map((x,i)=>[cone(.15,.5+i%2*.16,5),0x4fb5e2,[x,1.62,.12],[Math.PI,0,0]])]),
  serac:merge([[cyl(.7,1.08,2.5,6),0x74caed,[0,1.25,0],[0,.4,0]],[cyl(.3,.72,1.2,5),0xa9e2f7,[-.12,3,0],[0,1,.12]],[cyl(.25,.6,1.8,5),0x4fb5e2,[.62,.9,.3],[0,.3,-.12]],[ball(.8),0xffffff,[0,.05,.35],[0,0,0],[1.35,.45,1]]]),
  orange:container(0xff6a2b),teal:container(0x149a9f),red:container(0xd93a3a),yellow:container(0xf5b821),
  ramp:merge([[wedge(2.1,TOP,6.4),0xffffff],[wedge(1.3,TOP-.02,6.42),0xa9e2f7,[0,.05,0]]]),
  snowcat:merge([[box(1.9,.95,3.9),0xe23b32,[0,1.25,.2]],[box(1.8,1.1,1.9),0xe23b32,[0,2.15,-.2]],[box(1.6,.7,.1),0x16364d,[0,2.25,.78]],[box(1.84,.6,1.3),0x16364d,[0,2.25,-.2]],[box(1.9,.14,2),0xffffff,[0,2.76,-.2]],
    ...[-1,1].flatMap(s=>[[box(.52,.85,4.3),0x24313f,[s*.8,.46,0]],[box(.56,.2,3.2),0x5a6d7f,[s*.8,.46,0]],[cyl(.17,.17,.08,8),0xffe889,[s*.62,1.35,2.18],[X,0,0]]]),[box(2.24,.75,.16),0xf5b821,[0,.6,2.5],[-.2,0,0]],[cyl(.1,.1,.2,6),0xffc72e,[0,2.92,-.5]]]),
  chasm:(()=>{const g=(inset,seed)=>{const s=new T.BufferGeometry(),v=[],n=12,W=8.2,e=(i,k)=>1.75-inset+Math.sin(i*2.3+k+seed)*.2;
      for(let i=0;i<n;i++){const a=-W/2+W*i/n,b=-W/2+W*(i+1)/n;v.push(a,0,e(i,0),b,0,e(i+1,0),b,0,-e(i+1,2),a,0,e(i,0),b,0,-e(i+1,2),a,0,-e(i,2))}
      s.setAttribute('position',new T.Float32BufferAttribute(v,3));return s};
    return merge([[g(0,0),0xffffff,[0,.03,0]],[g(.2,0),0x56bce6,[0,.05,0]],[g(.55,0),0x1576ab,[0,.07,-.08]],[g(.95,0),0x07375c,[0,.09,-.14]]])})(),
};

/* ---------- Scenery: 40 m sections of shelf, sea on the left, station on the right ---------- */
const SEG=40, seeded=s=>()=>(s=Math.imul(s^s>>>15,1|s)+0x6D2B79F5|0,((s^s>>>14)>>>0)/4294967296);
function strip(xs,h,cols,R){ // grid of heights; end rows are shared by every section so seams close
  const Z=8,g=new T.BufferGeometry(),v=[],col=[],E=seeded(99),ends=xs.map(()=>E()-.5),H=[];
  for(let j=0;j<=Z;j++)H.push(xs.map((x,i)=>{const n=j%Z?R()-.5:ends[i];return h[i][0]+n*h[i][1]}));
  for(let j=0;j<Z;j++)for(let i=0;i<xs.length-1;i++){const z0=SEG/2-j*SEG/Z,z1=z0-SEG/Z,a=[xs[i],H[j][i],z0],b=[xs[i+1],H[j][i+1],z0],c=[xs[i+1],H[j+1][i+1],z1],d=[xs[i],H[j+1][i],z1];
    v.push(...a,...b,...c,...a,...c,...d);col.push(cols[i],cols[i])}
  g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.userData.col=col;return g}
const penguin=(x,y,z,r,s=1)=>{const q=(dx,dy,dz)=>[x+(dx*Math.cos(r)+dz*Math.sin(r))*s,y+dy*s,z+(-dx*Math.sin(r)+dz*Math.cos(r))*s];return[
  [cyl(.2,.34,.95,7),0x22303f,q(0,.52,0),[0,r,0],s],[cyl(.17,.29,.85,7),WHITE,q(0,.5,.09),[0,r,0],s],[ball(.23),0x22303f,q(0,1.1,0),[0,r,0],s],[cone(.07,.24,4),0xff9d2e,q(0,1.08,.27),[X,0,-r],s],
  [box(.08,.6,.26),0x22303f,q(-.35,.6,0),[0,r,-.25],s],[box(.08,.6,.26),0x22303f,q(.35,.6,0),[0,r,.25],s],[box(.4,.08,.26),0xff9d2e,q(0,.05,.1),[0,r,0],s]]};
const flag=(x,z,c)=>[[cyl(.035,.045,2.3,5),0x7a5a36,[x,1.35,z]],[box(.75,.42,.05),c,[x+(x<0?-.38:.38),2.2,z],[0,.2,0]]];
function hut(x,y,z,c,r){return[[box(6,2.6,4),c,[x,y+2.2,z],[0,r,0]],[box(6.4,.35,4.4),0xffffff,[x,y+3.65,z],[0,r,0]],[box(5.6,.5,3.6),0x33475a,[x,y+.75,z],[0,r,0]],
  ...[-1.7,0,1.7].map(d=>[box(.9,.8,4.1),0x16364d,[x+d*Math.cos(r),y+2.4,z-d*Math.sin(r)],[0,r,0]])]}
function berg(x,z,s,R){const p=[],n=2+(R()*2|0);for(let i=0;i<n;i++)p.push([cyl(2.2*s,3*s,(3+R()*3)*s,6),[0xf4fbff,0xc4ecfb,0x93d9f4][i%3],[x+(R()-.5)*3*s,-1.6+s*(1+R()),z+(R()-.5)*3*s],[R()*.2,R()*3,R()*.2]]);
  p.push([cyl(3.8*s,4*s,.3,8),0x7ed3ef,[x,-2.42,z]]);return p}
function section(i){
  const R=seeded(i*7919+13),p=[];
  const sn=0xffffff,s2=0xeaf6fd,s3=0xd9eefa;
  p.push([box(7.9,.4,SEG),0xc3e7f7,[0,-.2,0]]);
  for(const x of[-1.2,1.2])p.push([box(.1,.02,SEG),0x8ecbe6,[x,.008,0]]);
  for(let k=0;k<9;k++)p.push([box(.5+R()*1,.02,1.5+R()*3),R()<.5?0xdcf3fc:0xa9dcf2,[(R()-.5)*6.4,.004,(R()-.5)*(SEG-6)],[0,(R()-.5)*.3,0]]);
  p.push([strip([3.7,4.3,5.6,8,13,20,32,60],[[0,0],[.55,.3],[.5,.5],[.9,1],[1.6,2],[3.6,3.4],[7,6],[10,8]],[sn,sn,s2,sn,s2,sn,s3],R),0]);
  p.push([strip([-10.5,-8.6,-8,-6,-4.4,-3.7],[[-2.6,0],[-2.6,.1],[.2,.4],[.35,.4],[.5,.3],[0,0]],[0x7ed3ef,0x6cc6ea,s2,sn,sn],R),0]);
  for(const z of[-10,10])p.push(...flag(-4.5,z,ORANGE),...flag(4.5,z,ORANGE));
  // left: sea ice, bergs and penguins
  for(let k=0;k<5;k++)p.push([cyl(.8+R()*1.6,1+R()*1.8,.35,6+(R()*2|0)),k%2?0xffffff:0xd3f0fb,[-14-R()*26,-2.4,(R()-.5)*SEG],[0,R()*3,0]]);
  p.push(...berg(-24-R()*24,(R()-.5)*30,1+R()*1.1,R));
  if(i%2)p.push(...berg(-52-R()*20,(R()-.5)*30,2+R(),R));
  if(i%3===0)for(let k=0;k<5;k++)p.push(...penguin(-6.4+R()*1.2,.45,-6+k*2.6+R(),1+R(),.85+R()*.3));
  // right: the research station
  if(i%3===0)p.push(...hut(14,1.3,-6,0xe23b32,-.25),[cyl(.08,.1,6,5),0x33475a,[9.4,3.5,-10]],[ball(.3,0),ORANGE,[9.4,6.6,-10]]);
  if(i%3===1)p.push([ball(3.2),0xf5b821,[14.5,2.2,4],[0,.4,0],[1,.8,1]],[box(1.3,1.7,.4),0x16364d,[11.7,1.9,4.6],[0,-1.2,0]],...hut(17,2,-9,0x149a9f,.2));
  if(i%3===2){for(let k=0;k<4;k++)p.push(...penguin(6.2+R()*2,.7,2+k*2.2,-1-R(),.85+R()*.3));
    p.push([cyl(.45,.45,1.1,9),0xe23b32,[8,1.3,-7]],[cyl(.45,.45,1.1,9),0xf5b821,[9.1,1.35,-7.3]],[cyl(.45,.45,1.1,9),0x149a9f,[8.5,1.3,-8.2]],[cyl(.09,.14,8,5),0xd9e6ee,[12,4.8,-12]],[box(4.6,.32,.12),0xffffff,[12,8.6,-11.7],[0,0,.6]],[box(4.6,.32,.12),0xffffff,[12,8.6,-11.7],[0,0,.6+Math.PI/2]])}
  for(let k=0;k<3;k++)p.push([ball(.7+R()*.9,0),k%2?0xa9c3d3:0x8facbf,[17+R()*14,3+R()*1.5,(R()-.5)*SEG],[R(),R(),R()]]);
  const m=mesh(p);m.frustumCulled=false;scene.add(m);return m;
}
const segs=[0,1,2,3,4,5,6].map(section); segs.forEach((s,i)=>s.position.z=44-i*SEG);
{const g=new T.PlaneGeometry(260,420,1,60).toNonIndexed();g.rotateX(-X);const m=mesh([[g,0x1b9ad0]],false);m.position.set(-139,-2.5,-100);m.frustumCulled=false;scene.add(m)}

/* Sky dome, sun and far ranges never bend or fade. */
{const g=new T.SphereGeometry(500,20,16).toNonIndexed(),a=g.attributes.position,c=[],hi=new T.Color(0x168ede),mid=new T.Color(0x6cc9f6),lo=new T.Color(HORIZON),o=new T.Color();
 for(let i=0;i<a.count;i++){const y=a.getY(i)/500;if(y<.16)o.copy(lo).lerp(mid,clamp(y/.16,0,1));else o.copy(mid).lerp(hi,clamp((y-.16)/.5,0,1));c.push(o.r,o.g,o.b)}
 g.setAttribute('color',new T.Float32BufferAttribute(c,3));const m=new T.Mesh(g,SKY);m.renderOrder=-3;m.frustumCulled=false;scene.add(m);
 const R=seeded(11),v=[],k=[],add=(p,h)=>{v.push(...p);const q=new T.Color(h).lerp(lo,clamp(.2-(p[1]-4)/90,0,.85));k.push(q.r,q.g,q.b)};
 for(let i=0;i<34;i++){const t=i/34*Math.PI*2+R()*.1,sea=Math.sin(t)<-.35&&Math.abs(Math.cos(t))<.9,d=330+R()*70,h=sea?10+R()*8:12+R()*R()*46+(i%3?0:14),w=(sea?30:74)+R()*46;
   const cx=Math.sin(t)*d,cz=-Math.cos(t)*d,dx=Math.cos(t)*w,dz=Math.sin(t)*w,b=-60,tip=[cx+dx*(R()-.5)*.3,h,cz],fx=cx*.93,fz=cz*.93;
   if(sea){const l=[cx-dx,b,cz-dz],r=[cx+dx,b,cz+dz],a1=[cx-dx*.7,h,cz-dz*.7],b1=[cx+dx*.8,h*.86,cz+dz*.8];for(const q of[l,r,b1,l,b1,a1])add(q,0xf3fbff)}
   else{const at=(u,y,o=1)=>[(cx+dx*u)*o,y,(cz+dz*u)*o],l=at(-1,b),r=at(1,b),sh=at(.42+R()*.2,h*.55),sl=at(-.45,h*.42),m=[fx+dx*.12,b,fz+dz*.12];
     for(const q of[l,m,sl,sl,m,tip])add(q,0xa9d6ee);for(const q of[m,sh,tip])add(q,0xffffff);for(const q of[m,r,sh])add(q,0xe6f5fd)}}
 const mg=new T.BufferGeometry();mg.setAttribute('position',new T.Float32BufferAttribute(v,3));mg.setAttribute('color',new T.Float32BufferAttribute(k,3));
 const r=new T.Mesh(mg,SKY);r.renderOrder=-1;r.frustumCulled=false;scene.add(r);
 const disc=(rad,op,o)=>{const s=new T.Mesh(new T.CircleGeometry(rad,40),new T.MeshBasicMaterial({color:0xfffbe6,fog:false,transparent:true,opacity:op,depthWrite:false}));s.position.set(120,185,-400);s.lookAt(0,0,0);s.renderOrder=o;scene.add(s)};
 disc(44,.22,-2);disc(30,.35,-2);disc(20,1,-2)}

/* ---------- Golden fish and snow puffs, one draw call each ---------- */
const NF=140,NP=90;
const fishMesh=new T.InstancedMesh(merge([[gem(.36),0xffc72e,[0,0,0],[0,0,0],[1.25,.8,.42]],[cone(.27,.36,4),0xffab14,[.55,0,0],[0,0,X],[1,1,.4]],[ball(.05,0),INK,[-.24,.08,.1]],[ball(.05,0),INK,[-.24,.08,-.1]]]),curve(new T.MeshLambertMaterial({vertexColors:true,emissive:0x6b4300})),NF);
const puffMesh=new T.InstancedMesh(ball(.2,0).toNonIndexed(),curve(new T.MeshLambertMaterial({color:0xffffff,emissive:0x557788})),NP);
fishMesh.castShadow=true; fishMesh.frustumCulled=puffMesh.frustumCulled=false; scene.add(fishMesh,puffMesh);
for(let i=0;i<NP;i++)puffMesh.setColorAt(i,tmpC.set(0xffffff));
let fishes=[],puffs=[];
function puff(n,x,y,z,o={}){for(let i=0;i<n&&puffs.length<NP;i++)puffs.push({x:x+rnd(-.3,.3),y:y+rnd(.2),z:z+rnd(-.3,.3),vx:rnd(-1,1)*(o.s||2.5),vy:rnd(1,3.4)*(o.up||1),vz:rnd(0,2)+(o.vz||0),t:0,life:rnd(.35,.7),r:rnd(.5,1.2)*(o.r||1),c:o.c||0xffffff})}

/* ---------- Track building. Every row leaves a way through, and rows are a full reaction gap apart ---------- */
let ents=[],cursor=-60,lastKind='',intro=0;
const pool={};
const LOW=['crates','drums','ridge'],HIGH=['banner','icicles'],BOX=['orange','teal','red','yellow'];
const SPEC={low:{len:1,top:.95},high:{len:.6,top:3.1},serac:{len:1.9,top:3.4},box:{len:9.9,top:TOP},ramp:{len:6.4,top:TOP},cat:{len:4.8,top:2.8},gap:{len:3.1,top:0}};
function put(type,lane,z,model,x={}){
  const m=(pool[model]||=[]).pop()||mesh(MODEL[model],model!=='chasm');
  m.rotation.set(0,0,0);m.visible=true;m.position.set(lane*LANE,0,z);scene.add(m);
  const e={type,lane,z,model,m,...SPEC[type],...x};place(e);ents.push(e);return e}
function place(e){e.pz=e.drive?e.z-e.drive*clamp(8-e.z,0,68):e.z;e.m.position.z=e.pz}
function drop(e){scene.remove(e.m);pool[e.model].push(e.m)}
const low=(l,z,x)=>put('low',l,z,pick(LOW),x), high=(l,z,x)=>put('high',l,z,pick(HIGH),x);
const fish=(lane,z,y=.85)=>{if(fishes.length<NF)fishes.push({lane,z,y})};
const line=(l,z,n,y)=>{for(let i=0;i<n;i++)fish(l,z-i*2.3,y)};
const arc=(l,z,v)=>{for(let i=-3;i<=3;i++){const u=i/3.4;fish(l,z-u*v*AIR/2,.85+JUMP*.92*(1-u*u))}};
const shuffle=()=>[-1,0,1].sort(()=>Math.random()-.5);
function chunk(){
  const D=LEVELS[level],v=G.v*1.06,gap=Math.max(D.gap*v,15),z=cursor,[a,b,c]=shuffle();
  if(intro<3){ // first run only: one of each move, with a prompt
    const touch=matchMedia('(pointer:coarse)').matches;
    if(intro===0)for(const l of[-1,0,1])low(l,z,{hint:touch?'Swipe up to jump':'Up to jump'});
    if(intro===1)for(const l of[-1,0,1])high(l,z,{hint:touch?'Swipe down to slide':'Down to slide'});
    if(intro===2){put('serac',0,z,'serac',{hint:touch?'Swipe sideways to dodge':'Left or right to dodge'});line(-1,z+4,5);line(1,z+4,5)}
    intro++;cursor=z-gap*1.7;return}
  const hot=clamp(D.busy+G.time/240,0,1);
  let bag=['row','row','row','row','train','train','wall','cats','fish'];
  if(G.time>8)bag.push('gap','gap');
  if(hot>.6)bag=bag.concat(['row','train','cats','wall']);
  bag=bag.filter(k=>k!==lastKind||k==='row');
  const kind=lastKind=pick(bag);
  if(kind==='row'){
    const way=pick(hot<.5?['free','free','low','high']:['free','low','high']);
    if(way==='free')line(a,z+5,5);else if(way==='low'){low(a,z);arc(a,z,v)}else{high(a,z);line(a,z+3.4,4,.55)}
    for(const l of[b,c])if(rnd()<.45+hot*.5){const t=pick(['low','high','serac','serac']);t==='serac'?put('serac',l,z,'serac'):t==='low'?low(l,z):high(l,z)}
    cursor=z-2-gap;
  }else if(kind==='wall'){
    const f=rnd()<.5,m=pick(f?LOW:HIGH);for(const l of[-1,0,1])put(f?'low':'high',l,z,m);
    f?arc(a,z,v):line(a,z+3.4,4,.55);cursor=z-1-gap;
  }else if(kind==='gap'){put('gap',0,z-1.5,'chasm');arc(a,z-1.5,v);cursor=z-3-gap;
  }else if(kind==='fish'){let l=a,y=z;for(let i=0;i<3;i++){line(l,y,4);y-=4*2.3+v*.28;l=l?0:pick([-1,1])}cursor=y-gap*.3;
  }else if(kind==='train'){
    const n=2+(rnd()<hot)+(rnd()<hot*.5),L=6.4+n*10;
    put('ramp',a,z-3.2,'ramp');for(let i=0;i<n;i++)put('box',a,z-6.4-5-i*10,pick(BOX));
    line(a,z-9,Math.floor((n*10-5)/2.3),TOP+.85);
    if(rnd()<.35+hot*.5)for(let i=rnd()<.5?1:0;i<n;i++)put('box',b,z-6.4-5-i*10,pick(BOX));
    if(rnd()<.4+hot*.5){const zz=z-L*.55;rnd()<.5?(low(c,zz),arc(c,zz,v)):(high(c,zz),line(c,zz+3.4,4,.55))}else line(c,z-L*.3,5);
    cursor=z-L-gap;
  }else{ // oncoming snowcats: they arrive exactly on their slot, with their lane kept clear behind
    put('cat',a,z-2.4,'snowcat',{drive:.45});if(rnd()<hot)put('cat',b,z-2.4,'snowcat',{drive:.45});
    line(c,z+4,6);cursor=z-5-Math.max(gap,34);
  }
}

/* ---------- Game state ---------- */
const JUMP=2.25,AIR=.64,GRAV=8*JUMP/(AIR*AIR),HOP=GRAV*AIR/2,SLIDE=.62;
const G={state:'menu',v:9,time:0,dist:0,fish:0,threat:0,inv:0,slow:0,shake:0,endT:0,cause:'',hint:0};
const P={lane:0,from:0,x:0,y:0,vy:0,slide:0,ground:0,air:false,queue:null,phase:0,roll:0,sealX:0,sealZ:5,sealY:0};
let look={k:0}; // 0 menu camera, 1 chase camera
function clearTrack(){ents.forEach(drop);ents=[];fishes=[];cursor=-60;lastKind=''}
function start(){
  const D=LEVELS[level];clearTrack();
  Object.assign(G,{state:'run',v:D.v0,time:0,dist:0,fish:0,threat:0,inv:0,slow:0,shake:0,cause:'',beat:false,mile:500,base:best[level]||0});
  Object.assign(P,{lane:0,from:0,x:0,y:0,vy:0,slide:0,ground:0,air:false,queue:null,roll:0,sealZ:2.6,sealX:0,sealY:0});
  dog.rotation.set(0,0,0);body.rotation.set(0,0,0);intro=store.get('taught',false)?3:0;
  show('hud');$('danger').hidden=true;hudOld={};
}
function show(id){for(const s of['menu','over','hold','hud'])$(s).hidden=s!==id;if(id==='hold')$('hud').hidden=false}
let toastT=0;
function toast(t,s=1.1){$('toast').textContent=t;$('toast').classList.add('on');toastT=s}

function act(m){
  if(G.state!=='run')return;
  if(m==='left'||m==='right'){const l=clamp(P.lane+(m==='left'?-1:1),-1,1);if(l!==P.lane){P.from=P.lane;P.lane=l}}
  if(m==='up'){if(!P.air){P.vy=HOP;P.air=true;P.slide=0;puff(4,P.x,P.y,.3)}else if(P.y-P.ground<1.1&&P.vy<0)P.queue='up'}
  if(m==='down'){if(P.air){P.vy=Math.min(P.vy,-24);P.queue='down'}else{P.slide=SLIDE;puff(5,P.x,P.y,-.3)}}
}
function stumble(cause,ends){
  if(G.inv>0)return;
  if(ends||G.threat>0){finish(cause,!ends);return}
  G.threat=1;G.inv=1.1;G.slow=1;G.shake=.35;vibrate(60);puff(12,P.x,P.y+.4,-.6);
}
function finish(cause,caught){
  G.state='end';G.endT=0;G.shake=.6;G.cause=cause;G.caught=caught;P.slide=0;for(const e of ents)if(['low','high','serac'].includes(e.type)&&Math.abs(e.pz)<3&&!e.fly)knock(e);vibrate([120,50,200]);puff(26,P.x,P.y+.4,-.5,{s:4});
  $('danger').hidden=true;$('toast').classList.remove('on');toastT=0;
}
const score=()=>Math.floor(G.dist)+G.fish*10;
const WHY={low:'Tripped on a barrier',high:'Needed to slide under that one',serac:'Ran straight into the ice',box:'Ran straight into a cargo sledge',cat:'Met a snowcat head-on',gap:'Dropped into a crevasse'};
function card(){
  const s=score(),nb=s>(best[level]||0);if(nb){best[level]=s;store.set('best',best)}
  $('what').textContent=G.caught?'The seal caught up':G.cause?'Wipeout':'Run over';$('why').textContent=G.caught?'Two stumbles too close together.':(WHY[G.cause]||'You called it a day')+'.';
  $('fscore').textContent=s.toLocaleString('en');$('fnew').hidden=!nb;$('fbest').hidden=nb;$('fbest').textContent='Best '+(best[level]||0).toLocaleString('en');
  $('fline').textContent=`${Math.floor(G.dist).toLocaleString('en')} m, plus ${G.fish} fish worth 10 each, on ${level}.`;
  G.state='card';show('over');showLevel();if(!matchMedia('(pointer:coarse)').matches)$('again').focus();
}
function pause(){if(G.state!=='run'&&G.state!=='count')return;G.state='hold';$('toast').classList.remove('on');show('hold')}
function resume(){if(G.state!=='hold')return;show('hud');G.state='count';G.count=3;G.shown=0}

function world(dt){ // move everything towards the camera
  const step=G.v*(1-.35*G.slow)*dt; cursor+=step;
  for(const s of segs){s.position.z+=step;if(s.position.z>72)s.position.z-=SEG*segs.length}
  for(const e of ents){e.z+=step;
    place(e);
    if(e.fly){e.fly.t+=dt;e.m.position.x+=e.fly.x*dt;e.m.position.y+=(7-22*e.fly.t)*dt;e.m.rotation.x+=6*dt;e.m.rotation.z+=e.fly.x*dt}
    if(e.hint&&!e.told&&e.pz>-G.v*1.35){e.told=true;toast(e.hint,1.3)}
  }
  for(const f of fishes)f.z+=step;
  ents=ents.filter(e=>{if(e.pz-e.len/2>16||e.m.position.y<-6){drop(e);return false}return true});
  fishes=fishes.filter(f=>f.z<9);
  return step;
}
function knock(e){e.fly={t:0,x:(rnd()<.5?-1:1)*rnd(5,9)}}
function step(dt){
  const D=LEVELS[level];
  G.time+=dt;G.v=D.v0+(D.v1-D.v0)*(1-Math.exp(-G.time/D.ramp*1.6));
  G.slow=Math.max(0,G.slow-dt*1.3);G.inv=Math.max(0,G.inv-dt);
  G.threat=Math.max(0,G.threat-dt/D.heal);
  G.dist+=world(dt);
  while(cursor>-175)chunk();
  if(intro===3&&!store.get('taught',false)&&G.time>9)store.set('taught',true);
  // sideways
  const tx=P.lane*LANE,mv=17+G.v*.22,dx=tx-P.x;P.x+=Math.sign(dx)*Math.min(Math.abs(dx),mv*dt);
  // ground under the paws
  let ground=0;
  for(const e of ents)if(!e.fly){const near=Math.abs(P.x-e.lane*LANE)<1.35&&Math.abs(e.pz)<e.len/2+.35;if(!near)continue;
    if(e.type==='ramp'){const h=TOP*clamp((e.pz+e.len/2)/e.len,0,1);if(P.y>=h-.8)ground=Math.max(ground,h)}
    else if((e.type==='box'||e.type==='cat')&&P.y>=e.top-.5)ground=Math.max(ground,e.top)}
  P.ground=ground;
  if(P.air||P.y>ground+.25){P.air=true;P.vy-=GRAV*dt;P.y+=P.vy*dt;
    if(P.y<=ground&&P.vy<=0){P.y=ground;P.air=false;P.vy=0;puff(5,P.x,P.y,.1);if(P.queue){const q=P.queue;P.queue=null;act(q)}}
  }else{P.y=ground;P.vy=0}
  P.slide=Math.max(0,P.slide-dt);
  // collisions
  const tall=P.slide>0?.8:1.5;
  for(const e of ents){
    if(e.fly||e.done)continue;
    const face=e.pz+e.len/2; if(face<-.75||e.pz-e.len/2>.6)continue;
    if(e.type==='gap'){if(P.y<.12&&Math.abs(e.pz)<e.len/2-.45&&G.inv<=0){e.done=true;stumble('gap',level!=='easy');if(G.state!=='run')return;P.vy=HOP*.9;P.air=true}continue}
    if(e.type==='ramp'){const h=TOP*clamp(face/e.len,0,1);if(P.y<h-.8&&Math.abs(P.x-e.lane*LANE)<1.45)bump();continue}
    const off=Math.abs(P.x-e.lane*LANE),hit=e.type==='low'?P.y<e.top-.25:e.type==='high'?P.y+tall>1.2&&P.y<e.top:P.y<e.top-.5;
    if(!hit||off>1.5)continue;
    const deep=face+.75>G.v*dt*2.2+.5,solid=e.type==='box'||e.type==='cat'||e.type==='serac';
    if(solid&&deep&&P.lane===e.lane&&P.from!==P.lane&&off>.35){bump();continue}
    if(off>1.05)continue;
    if(G.inv<=0){stumble(e.type,level==='hard'||(level==='normal'&&solid));if(G.state!=='run')return}
    if(e.type==='box'||e.type==='cat'){P.y=e.top+.05;P.vy=HOP*.6;P.air=true}else{knock(e);puff(8,P.x,P.y+.6,-.8)}
  }
  // fish
  fishes=fishes.filter(f=>{if(Math.abs(f.z)<1&&Math.abs(f.lane*LANE-P.x)<1.15&&Math.abs(f.y-P.y-.75)<1.25){G.fish++;puff(3,P.x,f.y,-.4,{c:0xffc72e,r:.55,vz:3});return false}return true});
  if(G.dist>=G.mile){toast(G.mile.toLocaleString('en')+' m');G.mile+=500}
  if(!G.beat&&G.base&&score()>G.base){G.beat=true;toast('New best!')}
}
function bump(){const back=P.from;P.from=P.lane;P.lane=back;G.shake=Math.max(G.shake,.2);stumble('side',false)}

/* ---------- Animation ---------- */
let clock=0;
function pose(dt){
  clock+=dt;
  const run=G.state!=='end'&&G.state!=='card',rate=run?9+G.v*.32:0;P.phase+=rate*dt;
  const f=P.phase,sl=P.slide>0&&!P.air;
  dog.position.x=P.x;dog.position.y=ease(dog.position.y,P.y,P.air?60:38,dt);
  const lean=clamp((P.lane*LANE-P.x)*.22,-.4,.4);
  if(run){
    dog.rotation.y=ease(dog.rotation.y,-lean*1.1,16,dt);dog.rotation.z=ease(dog.rotation.z,-lean*.5,16,dt);
    body.position.y=ease(body.position.y,sl?-.5:Math.abs(Math.sin(f))*.13,sl?26:30,dt);
    body.rotation.x=P.air?ease(body.rotation.x,clamp(P.vy*.03,-.35,.35),14,dt):sl?ease(body.rotation.x,-.05,20,dt):Math.sin(f*1)*.1;
    for(const l of legs){let a,k;
      if(sl){a=l.back?1.35:-1.35;k=0}else if(P.air){a=l.back?.95:-1;k=l.back?-.5:.35}
      else{const o=f+(l.back?Math.PI*.95:0)+(l.x>0?.45:0);a=Math.sin(o)*.95;k=-Math.max(0,Math.cos(o))*1.05}
      l.g.rotation.x=ease(l.g.rotation.x,a,28,dt);l.k.rotation.x=ease(l.k.rotation.x,k,28,dt)}
    head.rotation.x=sl?.12:-body.rotation.x*.8+Math.sin(f+.6)*.05;head.position.y=1.42;
    if(sl&&rnd()<dt*50)puff(1,P.x+rnd(-.4,.4),P.y,.4,{vz:4});
    if(!P.air&&!sl&&rnd()<dt*14)puff(1,P.x,P.y,.6,{r:.6,vz:3,s:1});
  }else{ // sat down in the snow, dizzy
    const t=G.endT,k=clamp(t/.55,0,1);dog.rotation.y=k*(G.caught?5.2:Math.PI*1.1+Math.PI*2);dog.position.y=P.y+Math.sin(k*Math.PI)*1.1;
    body.rotation.x=ease(body.rotation.x,.42,8,dt);body.position.y=ease(body.position.y,-.22,8,dt);
    for(const l of legs){l.g.rotation.x=ease(l.g.rotation.x,l.back?-1.4:-.42,9,dt);l.k.rotation.x=ease(l.k.rotation.x,l.back?.35:0,9,dt)}
    head.rotation.x=-.35+Math.sin(clock*5)*.06;
  }
  head.rotation.z=run?0:Math.sin(clock*5)*.2;
  tongue.rotation.x=.35+Math.sin(f*2)*.18;tail.rotation.z=Math.sin(run?f*.9:clock*3)*.22;
  scarf.forEach((s,i)=>{s.rotation.x=(run?.05:-.9)+Math.sin(clock*15+i*1.7)*(run?.22:.03);s.rotation.y=Math.sin(clock*11+i)*.18});
  dog.visible=!(G.inv>0&&Math.floor(clock*16)%2)||G.state!=='run';
  // seal
  let z=15,x=P.x;
  if(G.state==='menu'){z=2.9+Math.sin(clock*.9)*.35;x=.35}
  else if(G.state==='end'||G.state==='card'){z=G.caught?3.5:15;x=P.x+1.25}
  else if(G.threat>0){z=2.75+(1-G.threat)*1.6+Math.sin(clock*3)*.25;x=P.x+(P.x>1?-.55:.55)}
  else if(G.state==='run'&&G.time<2.2)z=3+G.time*1.2;
  P.sealZ=ease(P.sealZ,z,z>P.sealZ?1.6:G.state==='end'?4:5,dt);P.sealX=ease(P.sealX,x,7,dt);P.sealY=ease(P.sealY,P.ground,8,dt);
  seal.position.set(P.sealX,P.sealY+.62,P.sealZ);seal.visible=P.sealZ<13;
  const w=run?clock*11:clock*2.5,amp=run?.17:.03;
  spine.forEach((s,i)=>{s.position.y=Math.sin(w-i*.85)*amp-(i>3?(i-3)*.1:0);s.rotation.x=Math.cos(w-i*.85)*amp*.9});
  jaw.rotation.x=run?.42+Math.sin(clock*9)*.28:.1;skull.rotation.x=run?.05+Math.sin(clock*9)*.14:0;
  if(seal.visible&&run&&rnd()<dt*16)puff(1,P.sealX+rnd(-.7,.7),P.sealY,P.sealZ+1,{vz:3});
  if(G.state==='run'&&P.sealZ<6)for(const e of ents)if(!e.fly&&(e.type==='low'||e.type==='high')&&e.pz>P.sealZ-1.2&&e.pz<P.sealZ+2&&Math.abs(e.lane*LANE-P.sealX)<1.3)knock(e);
  // instanced bits
  let n=0;const spin=clock*3.2;
  for(const c of fishes){tmpO.position.set(c.lane*LANE,c.y+Math.sin(clock*4+c.z*.4)*.06,c.z);tmpO.rotation.set(0,spin+c.z*.12,0);tmpO.scale.setScalar(1.15);tmpO.updateMatrix();fishMesh.setMatrixAt(n++,tmpO.matrix)}
  fishMesh.count=n;fishMesh.instanceMatrix.needsUpdate=true;
  puffs=puffs.filter(p=>(p.t+=dt)<p.life);n=0;
  for(const p of puffs){p.vy-=8*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;tmpO.position.set(p.x,Math.max(.05,p.y),p.z);tmpO.rotation.set(p.x,p.y,0);tmpO.scale.setScalar(p.r*(1-p.t/p.life)+.01);tmpO.updateMatrix();puffMesh.setMatrixAt(n,tmpO.matrix);puffMesh.setColorAt(n++,tmpC.set(p.c))}
  puffMesh.count=n;puffMesh.instanceMatrix.needsUpdate=true;puffMesh.instanceColor.needsUpdate=true;
}

/* ---------- Camera ---------- */
let W=1,H=1,tallView=false,pr=Math.min(devicePixelRatio||1,2);
const eyeA=new T.Vector3(),eyeB=new T.Vector3(),aimA=new T.Vector3(),aimB=new T.Vector3(),aim=new T.Vector3();
let camX=0,camY=0,back=0;
function size(){W=innerWidth||1;H=innerHeight||1;renderer.setPixelRatio(pr);renderer.setSize(W,H,false);cam.aspect=W/H;tallView=W/H<1}
addEventListener('resize',size);size();
function camera(dt){
  const play=G.state==='menu'?0:1;look.k=ease(look.k,play,play?3.4:3,dt);if(calm)look.k=play;
  const k=look.k*look.k*(3-2*look.k),t=clock*.25;
  camX=ease(camX,P.x*.74,10,dt);camY=ease(camY,P.ground,5,dt);
  const close=G.state==='run'&&(G.threat>0||G.time<2)?1:0;back=ease(back,close,3,dt);
  const ended=G.state==='end'||G.state==='card';
  eyeA.set(4.3+Math.sin(t)*.25,1.75,-5.2);aimA.set(0,1.02,.9);if(tallView){eyeA.set(4.6,2,-6.6)}
  eyeB.set(camX,(tallView?5:4.3)+camY*.85+back*1.1,(tallView?7.7:7.4)+back*1.9);aimB.set(camX*.96,1.35+camY*.8,-7);
  if(ended){const e=clamp(G.endT*1.1,0,1);eyeB.lerp(eyeA.set(P.x-(tallView?3.9:3),P.y+2.3,tallView?-6.8:-5),e*e*(3-2*e));aimB.lerp(aimA.set(P.x+.3,P.y+.9,.6),e*e*(3-2*e))}
  cam.position.lerpVectors(eyeA,eyeB,ended?1:k);aim.lerpVectors(aimA,aimB,ended?1:k);
  G.shake=Math.max(0,G.shake-dt);if(!calm&&G.shake>0){cam.position.x+=Math.sin(clock*70)*G.shake*.3;cam.position.y+=Math.sin(clock*57)*G.shake*.25}
  cam.lookAt(aim);
  const fast=calm?0:clamp((G.v-16)/26,0,1)*7,fv=tallView?clamp(2*Math.atan(Math.tan(.36)/cam.aspect)*57.3,62,78):56;
  cam.fov=ended||G.state==='menu'?ease(cam.fov,tallView?58:46,5,dt):ease(cam.fov,fv+fast,4,dt);
  const m=ended?1:1-k,side=!tallView&&W>=680,col=clamp(W*.42,320,440);
  cam.setViewOffset(W,H,side?-col/2*m:0,tallView?H*(ended?.2:.1)*m:0,W,H);
  bend.value=calm?0:Math.sin(G.dist*.0045)*.00042*k*(ended?0:1);
}

/* ---------- HUD ---------- */
let hudOld={};
function put2(id,v){if(hudOld[id]!==v){hudOld[id]=v;$(id).textContent=v}}
function hud(dt){
  put2('score',score().toLocaleString('en'));put2('metres',Math.floor(G.dist).toLocaleString('en')+' m');put2('fish',G.fish);
  const d=G.threat>0;if(hudOld.d!==d){hudOld.d=d;$('danger').hidden=!d}if(d)$('dbar').style.transform=`scaleX(${G.threat})`;
  if(toastT>0&&(toastT-=dt)<=0)$('toast').classList.remove('on');
}

/* ---------- Loop: fixed small steps so fast runs never skip an obstacle ---------- */
function tick(dt){
  if(G.state==='hold')return;
  if(G.state==='count'){G.count-=dt*1.6;const n=Math.ceil(G.count);if(n<=0){G.state='run';$('toast').classList.remove('on')}else if(n!==G.shown){G.shown=n;toast(String(n),9)}camera(dt);return}
  if(G.state==='run'){const n=Math.ceil(dt/.0085);for(let i=0;i<n&&G.state==='run';i++)step(dt/n);hud(dt)}
  else if(G.state==='menu'){G.v=11;world(dt);cursor=-60}
  else{G.endT+=dt;for(const e of ents)if(e.fly){e.fly.t+=dt;e.m.position.x+=e.fly.x*dt;e.m.position.y+=(7-22*e.fly.t)*dt;e.m.rotation.z+=e.fly.x*dt}if(G.state==='end'&&G.endT>1.35)card()}
  pose(dt);camera(dt);
}
let last=0,slowN=0,seen=0,tier=0;
function frame(now){
  requestAnimationFrame(frame);
  const raw=(now-last)/1000;last=now;tick(clamp(raw,.001,.05));renderer.render(scene,cam);
  // step quality down if the phone can't hold about 45 frames a second
  if(raw<.2&&!document.hidden){seen++;if(raw>.0225)slowN++;if(seen>=100){if(slowN>60&&tier<3){tier++;if(tier===1)pr=Math.min(pr,1.4);if(tier===2)pr=1;if(tier===3)sun.castShadow=false;size()}seen=slowN=0}}
}

/* ---------- Input: a swipe fires as soon as the finger has moved far enough, and one touch can chain several ---------- */
let touch=null;
addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;touch={id:e.pointerId,x:e.clientX,y:e.clientY,used:false}});
addEventListener('pointermove',e=>{if(!touch||e.pointerId!==touch.id)return;
  const dx=e.clientX-touch.x,dy=e.clientY-touch.y,ax=Math.abs(dx),ay=Math.abs(dy),need=touch.used?46:22;
  if(Math.max(ax,ay)<need)return;const m=ax>ay?(dx<0?'left':'right'):(dy<0?'up':'down');
  if(m!==touch.last||Math.max(ax,ay)>=46){act(m);touch.last=m;touch.used=true}
  touch.x=e.clientX;touch.y=e.clientY});
for(const t of['pointerup','pointercancel'])addEventListener(t,e=>{if(touch&&e.pointerId===touch.id)touch=null});
document.addEventListener('touchmove',e=>{if(G.state==='run'||G.state==='count')e.preventDefault()},{passive:false});
document.addEventListener('contextmenu',e=>e.preventDefault());
const KEYS={ArrowLeft:'left',KeyA:'left',ArrowRight:'right',KeyD:'right',ArrowUp:'up',KeyW:'up',Space:'up',ArrowDown:'down',KeyS:'down'};
addEventListener('keydown',e=>{
  if(e.code==='Escape'||e.code==='KeyP'){G.state==='hold'?resume():pause();return}
  if(G.state==='run'&&KEYS[e.code]){e.preventDefault();if(!e.repeat)act(KEYS[e.code])}
});
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});addEventListener('blur',pause);
document.querySelectorAll('#levels button').forEach(b=>b.onclick=()=>{level=b.dataset.d;store.set('level',level);showLevel()});
const go=()=>{document.activeElement?.blur();start()};
$('play').onclick=go;$('again').onclick=go;$('pause').onclick=()=>{$('pause').blur();pause()};$('resume').onclick=()=>{$('resume').blur();resume()};
const home=()=>{clearTrack();G.state='menu';Object.assign(P,{lane:0,x:0,y:0,vy:0,slide:0,ground:0,air:false});G.threat=G.inv=0;dog.visible=true;show('menu');showLevel()};
$('change').onclick=home;$('quit').onclick=()=>{G.cause='';G.caught=false;G.state='end';card()};
$('buzz').onclick=()=>{buzz=!buzz;store.set('buzz',buzz);showBuzz();vibrate(40)};
$('play').disabled=false;$('play').textContent='Start running';
requestAnimationFrame(t=>{last=t;frame(t)});
}
}
