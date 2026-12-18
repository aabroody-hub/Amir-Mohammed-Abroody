import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as cloneSkeleton} from 'three/addons/utils/SkeletonUtils.js';
import './style.css';

const gltfLoader=new GLTFLoader(),gltfCache=new Map(),activeMixers=[];
function loadAnimatedAsset(group,url,height,initial='Idle'){
 if(!gltfCache.has(url))gltfCache.set(url,new Promise((resolve,reject)=>gltfLoader.load(url,resolve,undefined,reject)));
 gltfCache.get(url).then(gltf=>{
  if(!group.parent)return;
  const visual=cloneSkeleton(gltf.scene),bounds=new THREE.Box3().setFromObject(visual),size=new THREE.Vector3();bounds.getSize(size);
  const scale=height/Math.max(size.y,.001);visual.scale.setScalar(scale);visual.rotation.y=Math.PI;visual.updateMatrixWorld(true);
  const grounded=new THREE.Box3().setFromObject(visual);visual.position.y-=grounded.min.y;
  visual.traverse(o=>{if(o.isMesh){o.castShadow=true;o.receiveShadow=true;o.userData.isAssetMesh=true;const tune=m=>{if(!m)return m;const material=m.clone();material.roughness=Math.max(material.roughness??0.8,url.includes('zombie') ? 0.94 : 0.86);material.metalness=Math.min(material.metalness??0,.08);material.dithering=true;material.needsUpdate=true;return material};o.material=Array.isArray(o.material)?o.material.map(tune):tune(o.material);if(/head|skull/i.test(o.name))o.userData.head=true}});
  group.traverse(child=>{if(child.isMesh)child.visible=false});group.add(visual);
  const mixer=new THREE.AnimationMixer(visual),actions={};gltf.animations.forEach(clip=>{actions[clip.name]=mixer.clipAction(clip)});mixer.addEventListener('finished',()=>{if(group.userData.assetAnimation)group.userData.assetAnimation.current=null});
  const headBone=visual.getObjectByName('Head');if(headBone){const proxy=new THREE.Mesh(new THREE.SphereGeometry(.23,12,10),new THREE.MeshBasicMaterial({transparent:true,opacity:0,depthWrite:false,colorWrite:false}));proxy.position.set(0,.1,0);proxy.userData.head=true;proxy.userData.isAssetMesh=true;headBone.add(proxy)}
  group.userData.assetAnimation={mixer,actions,current:null};activeMixers.push(mixer);playAssetAnimation(group,group.userData.dying?'Death':initial,!group.userData.dying,.05);
 }).catch(err=>console.warn('Animated asset unavailable; procedural model remains active:',url,err));
}
function playAssetAnimation(group,name,loop=true,fade=.14){
 const state=group.userData.assetAnimation;if(!state)return;
 const key=state.actions[name]?name:(state.actions.Idle?'Idle':Object.keys(state.actions)[0]);if(!key||(state.current===key&&loop))return;
 const next=state.actions[key],prev=state.actions[state.current];if(prev)prev.fadeOut(fade);
 next.reset();next.setLoop(loop?THREE.LoopRepeat:THREE.LoopOnce,loop?Infinity:1);next.clampWhenFinished=!loop;next.fadeIn(fade).play();state.current=key;
}
const root=document.querySelector('#game');
root.innerHTML=`
<div id="hud" class="hidden">
 <div class="top">
  <div class="pill brandbox"><b>ZOMBIE WILD</b><small>ABROODY · SURVIVAL</small></div>
  <div class="pill">❤ <b id="hp">100</b><small>سلامتی</small></div>
  <div class="pill">☠ <b id="kills">0</b><small>هدشات</small></div>
  <div class="pill">🎒 <b id="bagcount">0/24</b><small>کوله</small></div>
 </div>
 <div id="objective">هدف: زنده بمان و منابع جمع کن</div>
 <div id="message"></div><div id="cross"></div>
 <div class="bottom">
  <div class="controls"><button class="ctrl" data-move="forward">▲</button><button class="ctrl" data-move="left">◀</button><button class="ctrl" data-move="back">▼</button><button class="ctrl" data-move="right">▶</button></div>
  <div class="actions">
   <button id="mapbtn" class="action">نقشه</button><button id="bagbtn" class="action">کوله</button>
   <button id="camera" class="action">دید</button><button id="interact" class="action">برداشت</button><button id="attack" class="action fire">چاقو</button>
  </div>
 </div>
 <div id="weaponbar" class="pill">سلاح: چاقوی بقا</div>
</div>
<div id="mapmodal" class="modal hidden"><div class="modalcard"><div class="modalhead"><b>نقشه منطقه</b><button class="close" data-close="mapmodal">×</button></div><canvas id="worldmap" width="640" height="480"></canvas><p>روی مقصد بزن تا مسیر حرکت مشخص شود. نقشه با اکتشاف کامل‌تر می‌شود.</p><div id="mapinfo">موقعیت: جنگل</div></div></div>
<div id="bagmodal" class="modal hidden"><div class="modalcard"><div class="modalhead"><b>کوله‌پشتی و تجهیزات</b><button class="close" data-close="bagmodal">×</button></div><div id="inventory"></div><div id="crafting"><button id="buildhut">ارتقای خانه اصلی · ۱۲ چوب + ۴ سنگ</button><button id="upgradebase">تقویت دفاع خانه · ۱۰ چوب + ۸ سنگ + ۴ قطعه</button></div></div></div>
<div id="start"><div class="panel"><div class="sigil">☣</div><h1>ZOMBIE WILD</h1><div class="gold">ABROODY SURVIVAL</div><p>جهان سقوط کرده است. با یک چاقوی بقا شروع می‌کنی. برای پیدا کردن تفنگ، مهمات، غذا و مصالح باید شهر و جنگل را بگردی.</p><div class="featureline">بقا · اکتشاف · لوت · ساخت‌وساز · زامبی</div><button id="startbtn" class="startbtn">شروع بقا</button><div class="small">نسخه توسعه‌ای · حالت آفلاین</div></div></div>`;
const $=id=>document.getElementById(id);
let scene,camera,renderer,player,clock,sunLight=null,qualityTier='high',third=false,started=false,hp=100,kills=0,gameOver=false;
let atmospherePoints=null,atmospherePositions=null,atmosphereDrift=null;
const SAVE_KEY='abroody-zombie-wild-save-v1';
const FOREST_REGIONS=[{id:'golestan',name:'جنگل‌های گلستان',sky:0x7d918c,fog:0x71877e,fogDensity:.0042,canopy:[0x9ab18a,0x78966d,0x607f5b],bush:0x35583a,fern:0x63804a,grass:0x62764a,ground:[.17,.23,.14]},{id:'mazandaran',name:'جنگل‌های مازندران',sky:0x718b91,fog:0x607b78,fogDensity:.0048,canopy:[0x87a77b,0x668d65,0x456f52],bush:0x2d5539,fern:0x557c4a,grass:0x587349,ground:[.14,.22,.15]},{id:'gilan',name:'جنگل‌های گیلان',sky:0x80999a,fog:0x6d8580,fogDensity:.0052,canopy:[0x91aa87,0x6f9273,0x4f755d],bush:0x315b42,fern:0x5d8050,grass:0x627b4e,ground:[.15,.22,.16]},{id:'arasbaran',name:'جنگل‌های ارسباران',sky:0x87938b,fog:0x7a8275,fogDensity:.0038,canopy:[0xa0a77a,0x858d5e,0x66754a],bush:0x4c6035,fern:0x71804b,grass:0x6c7946,ground:[.19,.22,.13]}];
let forestProfile=FOREST_REGIONS[0],homePosition=null,homeLevel=1,homeDefense=0,mainBase=null,saveAccumulator=0;
let zombies=[],trees=[],loot=[],buildings=[],targetPoint=null,knifeCooldown=0,gunCooldown=0,weapon='knife',ammo=0,bagOpen=false;
const inventory={wood:0,stone:0,parts:0,food:0,med:0,ammo:0,knife:1,pistol:0,rifle:0};
const labels={wood:'چوب',stone:'سنگ',parts:'قطعات',food:'غذا',med:'دارو',ammo:'مهمات',knife:'چاقو',pistol:'کلت',rifle:'تفنگ'};
const keys={forward:false,back:false,left:false,right:false};let lookId=null,lastX=0,lastY=0,cameraPitch=0;
const raycaster=new THREE.Raycaster(),center=new THREE.Vector2(0,0);
const mat=(c,r=0.92)=>new THREE.MeshStandardMaterial({color:c,roughness:r});
function addBox(parent,w,h,d,m,x,y,z){const o=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.castShadow=true;o.receiveShadow=true;parent.add(o);return o}

function makeDetailTexture(base,accent,kind='fabric',repeatX=1,repeatY=1){
 const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;const ctx=canvas.getContext('2d');
 ctx.fillStyle=base;ctx.fillRect(0,0,256,256);
 for(let i=0;i<2300;i++){const x=Math.random()*256,y=Math.random()*256,a=.025+Math.random()*.16;ctx.fillStyle=accent;ctx.globalAlpha=a;const w=kind==='bark'?1+Math.random()*4:1+Math.random()*2;const h=kind==='bark'?8+Math.random()*36:1+Math.random()*3;ctx.fillRect(x,y,w,h)}
 ctx.globalAlpha=1;
 if(kind==='fabric'){
  ctx.globalAlpha=.22;ctx.strokeStyle='#c2c2a8';ctx.lineWidth=1;
  for(let y=5;y<256;y+=9){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(256,y+Math.sin(y)*2);ctx.stroke()}
  ctx.globalAlpha=.3;ctx.strokeStyle='#151b18';for(let x=0;x<256;x+=12){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,256);ctx.stroke()}
 }else if(kind==='bark'){
  ctx.globalAlpha=.35;ctx.strokeStyle='#1d2119';ctx.lineWidth=3;
  for(let x=12;x<256;x+=29){ctx.beginPath();ctx.moveTo(x,0);ctx.bezierCurveTo(x-9,70,x+10,170,x-3,256);ctx.stroke()}
 }else if(kind==='skin'){
  for(let i=0;i<100;i++){ctx.globalAlpha=.08+Math.random()*.12;ctx.fillStyle=i%3?'#d7c6a9':'#28342d';ctx.beginPath();ctx.ellipse(Math.random()*256,Math.random()*256,2+Math.random()*5,1+Math.random()*3,Math.random()*Math.PI,0,Math.PI*2);ctx.fill()}
 }
 ctx.globalAlpha=1;
 const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.repeat.set(repeatX,repeatY);t.anisotropy=4;return t;
}
const detailTextures={
 skin:makeDetailTexture('#788578','#35453b','skin',2,2),
 cloth:makeDetailTexture('#343e38','#111a16','fabric',2,2),
 pants:makeDetailTexture('#292d2a','#70756a','fabric',2,2),
 bark:makeDetailTexture('#51402c','#1d2119','bark',1,1),
 ground:makeDetailTexture('#35402e','#9a946b','ground',14,14),
 road:makeDetailTexture('#343936','#a19b83','ground',3,28)
};
function texturedMaterial(color,texture,roughness=0.96,bump=.16){
 return new THREE.MeshStandardMaterial({color,map:texture,bumpMap:texture,bumpScale:bump,roughness});
}

function makeLeafTexture(){
 const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const ctx=canvas.getContext('2d');
 const grad=ctx.createRadialGradient(64,58,8,64,64,62);grad.addColorStop(0,'#52754a');grad.addColorStop(.58,'#294d32');grad.addColorStop(1,'#142d20');ctx.fillStyle=grad;ctx.fillRect(0,0,128,128);
 for(let i=0;i<38;i++){const x=Math.random()*128,y=Math.random()*128;ctx.strokeStyle=i%2?'rgba(147,164,103,.18)':'rgba(9,28,17,.22)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(Math.random()-.5)*18,y+Math.random()*20);ctx.stroke()}
 const t=new THREE.CanvasTexture(canvas);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=4;return t;
}
const leafTexture=makeLeafTexture();
function makeTree(x,z){
 const g=new THREE.Group(),bark=texturedMaterial(0xffffff,detailTextures.bark,1,.22),leafMats=forestProfile.canopy.map(color=>new THREE.MeshStandardMaterial({color,map:leafTexture,roughness:1}));
 const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.19,.42,4.7,9),bark);trunk.position.y=2.35;trunk.castShadow=true;trunk.receiveShadow=true;g.add(trunk);
 for(let i=0;i<4;i++){const branch=new THREE.Mesh(new THREE.CylinderGeometry(.07,.14,1.5,6),bark);branch.position.set((i%2?1:-1)*.52,2.3+i*.42,0);branch.rotation.z=(i%2?-.7:.7);g.add(branch)}
 for(let i=0;i<13;i++){const a=i*2.399,r=.35+(i%4)*.26,y=3.2+(i%5)*.62;const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(.95+(i%3)*.17,1),leafMats[i%3]);crown.position.set(Math.cos(a)*r,y,Math.sin(a)*r);crown.scale.set(1.05,.82,1);crown.castShadow=true;g.add(crown)}
 // Small hanging vines and root flares give forest trunks more silhouette detail
 for(let i=0;i<3;i++){const vine=new THREE.Mesh(new THREE.CylinderGeometry(.018,.012,1.25+(i%2)*.5,5),mat(0x293d27));vine.position.set(Math.cos(i*2.1)*.34,2.8,Math.sin(i*2.1)*.34);vine.rotation.z=(i-1)*.17;g.add(vine)}
 for(let i=0;i<4;i++){const root=new THREE.Mesh(new THREE.CylinderGeometry(.035,.12,1.05,5),bark);root.position.set(Math.cos(i*Math.PI/2)*.32,.18,Math.sin(i*Math.PI/2)*.32);root.rotation.z=Math.cos(i*Math.PI/2)*.65;root.rotation.x=Math.sin(i*Math.PI/2)*.65;g.add(root)}
 g.position.set(x,0,z);g.userData={kind:'tree',hp:3,harvested:false,windPhase:Math.random()*Math.PI*2,windBase:g.rotation.z};scene.add(g);trees.push(g);return g
}
function makeZombie(x,z){
 const g=new THREE.Group(),skin=texturedMaterial(0xb9c0ad,detailTextures.skin,.94,.11),shirt=texturedMaterial(0x9ca99a,detailTextures.cloth,.98,.18),pants=texturedMaterial(0x777e75,detailTextures.pants,1,.2),blood=mat(0x512d28),bone=mat(0x9b9b84);
 const wardrobe=[0x68746a,0x77766b,0x626e64,0x6f6255,0x555f60];shirt.color.setHex(wardrobe[Math.floor(Math.random()*wardrobe.length)]);pants.color.setHex([0x777e75,0x565d58,0x65645c,0x4c5654][Math.floor(Math.random()*4)]);skin.color.offsetHSL((Math.random()-.5)*.045,(Math.random()-.5)*.12,(Math.random()-.5)*.12);
 const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.37,.72,6,10),shirt);torso.position.y=1.28;torso.castShadow=true;g.add(torso);
 const chest=new THREE.Mesh(new THREE.BoxGeometry(.52,.38,.16),mat(0x465047));chest.position.set(0,1.43,.25);g.add(chest);
 const neck=new THREE.Mesh(new THREE.CylinderGeometry(.11,.14,.2,9),skin);neck.position.y=1.78;g.add(neck);
 const head=new THREE.Mesh(new THREE.SphereGeometry(.27,18,14),skin);head.position.set(0,2.02,.04);head.userData.head=true;head.castShadow=true;g.add(head);
 const jaw=new THREE.Mesh(new THREE.BoxGeometry(.24,.12,.19),blood);jaw.position.set(0,1.83,.22);g.add(jaw);
 // Facial decay: bruised temple, torn cheek and exposed teeth
 const woundMat=new THREE.MeshStandardMaterial({color:0x492b2b,roughness:1});
 const rawMat=new THREE.MeshStandardMaterial({color:0x9a5c50,roughness:1});
 const temple=new THREE.Mesh(new THREE.SphereGeometry(.072,10,8),woundMat);temple.position.set(-.19,2.1,.13);temple.scale.set(1.25,.7,.45);g.add(temple);
 const cheek=new THREE.Mesh(new THREE.SphereGeometry(.052,9,7),rawMat);cheek.position.set(.19,1.98,.22);cheek.scale.set(1,.7,.5);g.add(cheek);
 for(let i=0;i<3;i++){const tooth=new THREE.Mesh(new THREE.ConeGeometry(.025,.075,5),bone);tooth.position.set(-.065+i*.065,1.82,.31);tooth.rotation.x=Math.PI;g.add(tooth)}
 // Torn fabric and dried-blood stains on the chest
 const tear=addBox(g,.16,.29,.025,woundMat,.2,1.42,.335);tear.rotation.z=-.28;
 const stain=new THREE.Mesh(new THREE.SphereGeometry(.09,8,7),blood);stain.position.set(-.2,1.25,.31);stain.scale.set(1.4,.65,.25);g.add(stain);
 const hair=new THREE.Mesh(new THREE.SphereGeometry(.275,12,8,0,Math.PI*2,0,Math.PI*.42),mat(0x393a32));hair.position.set(0,2.12,-.015);g.add(hair);
 const eyeColors=[0xc52c20,0xd66a28,0x9d3028,0xb7a34b],eyeMat=new THREE.MeshBasicMaterial({color:eyeColors[Math.floor(Math.random()*eyeColors.length)]});for(const s of [-1,1]){const eyeSize=.027+Math.random()*.018,e=new THREE.Mesh(new THREE.SphereGeometry(eyeSize,10,8),eyeMat);e.position.set(s*.095,2.06,.285);e.scale.y=.7+Math.random()*.6;g.add(e)}
 function limb(side,isArm){
  const pivot=new THREE.Group();pivot.position.set(side*(isArm?.47:.19),isArm?1.57:.88,0);g.add(pivot);
  const length=isArm?.37:.43, radius=isArm?.105:.135;
  const upper=new THREE.Mesh(new THREE.CapsuleGeometry(radius,length,5,8),isArm?skin:pants);upper.position.y=-length*.55;upper.castShadow=true;pivot.add(upper);
  const joint=new THREE.Group();joint.position.y=-length*1.05;pivot.add(joint);
  const lower=new THREE.Mesh(new THREE.CapsuleGeometry(isArm?.09:.12,isArm?.34:.36,5,8),isArm?skin:pants);lower.position.y=-.19;lower.castShadow=true;joint.add(lower);
  if(isArm){const hand=new THREE.Mesh(new THREE.SphereGeometry(.105,10,8),skin);hand.position.y=-.4;joint.add(hand)}
  else{const foot=addBox(pivot,.25,.16,.38,mat(0x242724),0,-.72,.08)}
  return {pivot,joint};
 }
 const leftArm=limb(-1,true),rightArm=limb(1,true),leftLeg=limb(-1,false),rightLeg=limb(1,false);
 // Individual silhouette details keep the infected from looking like clones.
 const shoulderTear=addBox(g,.22,.3,.2,woundMat,-.42,1.58,.015);shoulderTear.rotation.z=.24;
 const exposedRib=addBox(g,.22,.055,.025,bone,.22,1.34,.34);exposedRib.rotation.z=-.12;
 const neckStain=new THREE.Mesh(new THREE.SphereGeometry(.055,8,7),blood);neckStain.position.set(.13,1.78,.13);neckStain.scale.set(1,.7,.35);g.add(neckStain);
 // Random clothing silhouettes: scavenged vest, torn shoulder pad and head covering.
 if(Math.random()<.48){
  const vestMat=mat([0x343d35,0x4a4b3e,0x3e4544][Math.floor(Math.random()*3)]);
  addBox(g,.16,.58,.11,vestMat,-.19,1.39,.31);addBox(g,.16,.58,.11,vestMat,.19,1.39,.31);
  addBox(g,.48,.12,.1,vestMat,0,1.67,.31);
  for(let p=0;p<2;p++)addBox(g,.11,.13,.035,mat(0x252a25),p? .18:-.18,1.28,.39);
 }
 if(Math.random()<.3){
  const hoodMat=mat([0x383c35,0x4a4940,0x303a3b][Math.floor(Math.random()*3)]);
  const hood=new THREE.Mesh(new THREE.SphereGeometry(.3,12,9,0,Math.PI*2,0,Math.PI*.62),hoodMat);hood.position.set(0,2.1,-.055);hood.scale.set(1.05,1,.92);g.add(hood);
 }
 if(Math.random()<.36){
  const band=mat(0x373a35);addBox(g,.23,.07,.17,band,.0,.98,.12);
 }

 const bodyWidth=.88+Math.random()*.24,bodyHeight=.93+Math.random()*.15;g.scale.set(bodyWidth,bodyHeight,.9+Math.random()*.18);torso.rotation.z=(Math.random()-.5)*.12;head.rotation.z=(Math.random()-.5)*.16;head.rotation.x=(Math.random()-.5)*.1;
 g.position.set(x,0,z);g.userData={alive:true,dying:false,deathTime:0,speed:.82+Math.random()*.68,attack:0,attackPhase:0,phase:Math.random()*6,idlePhase:Math.random()*Math.PI*2,gaitRate:6.1+Math.random()*2.2,hunch:.035+Math.random()*.075,headLean:(Math.random()-.5)*.09,armReach:.9+Math.random()*.25,stagger:0,rig:{torso,head,leftArm,rightArm,leftLeg,rightLeg}};scene.add(g);loadAnimatedAsset(g,'/assets/models/zombie-basic.gltf',2.05,'Idle');zombies.push(g)
}
function killZombie(z){
 if(!z||!z.userData.alive||z.userData.dying)return;
 z.userData.alive=false;z.userData.dying=true;z.userData.deathTime=1.25;playAssetAnimation(z,'Death',false,.08);
 kills++;updateStats();saveGame();
}
function makeHouse(x,z,w=5,d=5){
 const g=new THREE.Group(),wall=mat(0x77766b),roof=mat(0x383c39),dark=mat(0x202a29),glass=new THREE.MeshStandardMaterial({color:0x263e43,roughness:.2,metalness:.35});
 addBox(g,w,3.5,d,wall,0,1.75,0);addBox(g,w+.65,.32,d+.65,roof,0,3.62,0);
 addBox(g,1.15,2.2,.16,dark,0,1.1,d/2+.09);
 for(let s of [-1,1]){addBox(g,1.05,1.05,.12,glass,s*w*.29,2.15,d/2+.1);addBox(g,1.15,.12,.18,dark,s*w*.29,2.15,d/2+.18);addBox(g,.12,1.15,.18,dark,s*w*.29,2.15,d/2+.18)}
 // Cracked parapet, roof vent and facade rubble
 addBox(g,w*.35,.7,.25,roof,-w*.28,3.95,-d*.25);addBox(g,.6,.8,.6,mat(0x555650),w*.28,4.0,-d*.2);
 for(let i=0;i<5;i++){const debris=new THREE.Mesh(new THREE.DodecahedronGeometry(.22+Math.random()*.2),mat(0x5c5b51));debris.position.set((Math.random()-.5)*w,.12,(Math.random()-.5)*d);debris.rotation.set(Math.random(),Math.random(),Math.random());g.add(debris)}
 g.position.set(x,0,z);g.userData={kind:'building',searched:false};scene.add(g);buildings.push(g);return g
}
function addLoot(x,z,type,amount=1){const colors={pistol:0x9ca3a7,rifle:0x6d7854,ammo:0xd9b65d,food:0x8eaa4c,med:0xd9e4dc,parts:0x9b9b9b,stone:0x777777};const mesh=new THREE.Mesh(new THREE.BoxGeometry(.55,.35,.55),new THREE.MeshStandardMaterial({color:colors[type]||0xd2b66a,metalness:type==='parts'?.5:0}));mesh.position.set(x,.35,z);mesh.castShadow=true;scene.add(mesh);mesh.userData={kind:'loot',type,amount,taken:false};loot.push(mesh)}
function init(){scene=new THREE.Scene();scene.background=new THREE.Color(forestProfile.sky);scene.fog=new THREE.FogExp2(forestProfile.fog,forestProfile.fogDensity);camera=new THREE.PerspectiveCamera(68,innerWidth/innerHeight,.1,360);const ram=Number(navigator.deviceMemory)||4,cores=Number(navigator.hardwareConcurrency)||6;qualityTier=ram>=6&&cores>=8?'high':ram>=4&&cores>=6?'balanced':'performance';const pixelCap=qualityTier==='high'?1.65:qualityTier==='balanced'?1.35:1.1;renderer=new THREE.WebGLRenderer({antialias:qualityTier!=='performance',powerPreference:'high-performance',alpha:false});renderer.setPixelRatio(Math.min(devicePixelRatio,pixelCap));renderer.setSize(innerWidth,innerHeight);const maxAnisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),8);Object.values(detailTextures).forEach(texture=>{texture.anisotropy=maxAnisotropy;texture.needsUpdate=true});leafTexture.anisotropy=maxAnisotropy;leafTexture.needsUpdate=true;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;renderer.setClearColor(0x9aa9a5);root.prepend(renderer.domElement);
scene.add(new THREE.HemisphereLight(0xdde8e0,0x1d2b20,1.05));sunLight=new THREE.DirectionalLight(0xffd5a1,3.2);sunLight.position.set(-35,65,28);sunLight.castShadow=true;const shadowSize=qualityTier==='high'?2048:qualityTier==='balanced'?1536:1024;sunLight.shadow.mapSize.set(shadowSize,shadowSize);sunLight.shadow.camera.left=-55;sunLight.shadow.camera.right=55;sunLight.shadow.camera.top=55;sunLight.shadow.camera.bottom=-55;sunLight.shadow.camera.near=1;sunLight.shadow.camera.far=150;sunLight.shadow.camera.updateProjectionMatrix();sunLight.shadow.bias=-.00015;sunLight.shadow.normalBias=.035;scene.add(sunLight);scene.add(sunLight.target);
const fill=new THREE.DirectionalLight(0x91aab8,.55);fill.position.set(45,22,-45);scene.add(fill);
const skyGeo=new THREE.SphereGeometry(340,24,16);const skyMat=new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,uniforms:{lowColor:{value:new THREE.Color(forestProfile.sky).multiplyScalar(1.05)},highColor:{value:new THREE.Color(forestProfile.fog).multiplyScalar(.48)}},vertexShader:'varying vec3 vPos; void main(){vPos=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',fragmentShader:'uniform vec3 lowColor; uniform vec3 highColor; varying vec3 vPos; void main(){float h=normalize(vPos).y;float t=smoothstep(-0.15,0.85,h);gl_FragColor=vec4(mix(lowColor,highColor,t),1.0);}'});
scene.add(new THREE.Mesh(skyGeo,skyMat));
// Floating ash and pollen create cinematic depth at low mobile rendering cost.
const particleCanvas=document.createElement('canvas');particleCanvas.width=64;particleCanvas.height=64;
const particleCtx=particleCanvas.getContext('2d'),particleGrad=particleCtx.createRadialGradient(32,32,1,32,32,31);
particleGrad.addColorStop(0,'rgba(255,255,255,.9)');particleGrad.addColorStop(.35,'rgba(220,230,210,.35)');particleGrad.addColorStop(1,'rgba(220,230,210,0)');
particleCtx.fillStyle=particleGrad;particleCtx.fillRect(0,0,64,64);
const particleMap=new THREE.CanvasTexture(particleCanvas);particleMap.anisotropy=Math.min(renderer.capabilities.getMaxAnisotropy(),4);const particleCount=qualityTier==='high'?420:qualityTier==='balanced'?300:180;
atmospherePositions=new Float32Array(particleCount*3);atmosphereDrift=new Float32Array(particleCount*3);
for(let i=0;i<particleCount;i++){atmospherePositions[i*3]=(Math.random()-.5)*95;atmospherePositions[i*3+1]=1+Math.random()*15;atmospherePositions[i*3+2]=(Math.random()-.5)*95;atmosphereDrift[i*3]=.08+Math.random()*.16;atmosphereDrift[i*3+1]=.04+Math.random()*.11;atmosphereDrift[i*3+2]=-.08+Math.random()*.16}
const atmosphereGeo=new THREE.BufferGeometry();atmosphereGeo.setAttribute('position',new THREE.BufferAttribute(atmospherePositions,3));
const atmosphereMat=new THREE.PointsMaterial({color:0xc4d0bb,size:.42,map:particleMap,transparent:true,opacity:.32,depthWrite:false,sizeAttenuation:true});
atmospherePoints=new THREE.Points(atmosphereGeo,atmosphereMat);atmospherePoints.frustumCulled=false;scene.add(atmospherePoints);
const groundGeo=new THREE.PlaneGeometry(260,260,90,90);groundGeo.rotateX(-Math.PI/2);const pos=groundGeo.attributes.position,cols=[];for(let i=0;i<pos.count;i++){const x=pos.getX(i),z=pos.getZ(i);const h=(Math.sin(x*.055)*Math.cos(z*.047)+Math.sin((x+z)*.12)*.22)*.42;pos.setY(i,h);const n=(Math.sin(x*1.7+z*.8)*Math.cos(z*1.3)+1)*.5;const c=new THREE.Color().setRGB(forestProfile.ground[0]+n*.055,forestProfile.ground[1]+n*.07,forestProfile.ground[2]+n*.035);cols.push(c.r,c.g,c.b)}groundGeo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));groundGeo.computeVertexNormals();const groundMat=new THREE.MeshStandardMaterial({vertexColors:true,map:detailTextures.ground,bumpMap:detailTextures.ground,bumpScale:.12,roughness:1});const ground=new THREE.Mesh(groundGeo,groundMat);ground.receiveShadow=true;scene.add(ground);
 // Ground cover: instanced grass clumps keep the mobile draw-call count low
 const grassGeo=new THREE.ConeGeometry(.12,.55,4);grassGeo.translate(0,.27,0);const grassMat=new THREE.MeshStandardMaterial({color:forestProfile.grass,roughness:1});const grassCount=qualityTier==='high'?5200:qualityTier==='balanced'?3400:2100;const grass=new THREE.InstancedMesh(grassGeo,grassMat,grassCount);const dummy=new THREE.Object3D();for(let i=0;i<grassCount;i++){const x=(Math.random()-.5)*235,z=(Math.random()-.5)*235;dummy.position.set(x,Math.sin(x*.055)*Math.cos(z*.047)*.42,z);dummy.rotation.y=Math.random()*Math.PI;const s=.35+Math.random()*.85;dummy.scale.set(s,s,s);dummy.updateMatrix();grass.setMatrixAt(i,dummy.matrix)}grass.receiveShadow=true;scene.add(grass);
 // Scattered stones add scale and texture to the forest floor
 const rockGeo=new THREE.DodecahedronGeometry(1,1),rockMat=new THREE.MeshStandardMaterial({color:0x62645b,roughness:1});const rockCount=qualityTier==='high'?260:qualityTier==='balanced'?190:130;const rocks=new THREE.InstancedMesh(rockGeo,rockMat,rockCount);for(let i=0;i<rockCount;i++){const x=(Math.random()-.5)*220,z=(Math.random()-.5)*220,s=.25+Math.random()*.8;dummy.position.set(x,s*.32,z);dummy.rotation.set(Math.random(),Math.random(),Math.random());dummy.scale.set(s,s*.55,s*.8);dummy.updateMatrix();rocks.setMatrixAt(i,dummy.matrix)}
rocks.castShadow=true;rocks.receiveShadow=true;scene.add(rocks);
// Dense undergrowth: low-poly bushes, fern fronds and fallen timber in instanced batches.
const bushGeo=new THREE.IcosahedronGeometry(1,1),bushMat=new THREE.MeshStandardMaterial({color:forestProfile.bush,map:leafTexture,roughness:1});
const bushCount=qualityTier==='high'?780:qualityTier==='balanced'?520:320;const bushes=new THREE.InstancedMesh(bushGeo,bushMat,bushCount);
for(let i=0;i<bushCount;i++){const x=(Math.random()-.5)*225,z=(Math.random()-.5)*225;if(Math.hypot(x,z)<8)continue;const s=.35+Math.random()*1.05;dummy.position.set(x,.35+s*.32,z);dummy.rotation.set(Math.random()*.25,Math.random()*Math.PI,Math.random()*.25);dummy.scale.set(s*.95,s*.65,s);dummy.updateMatrix();bushes.setMatrixAt(i,dummy.matrix)}
bushes.castShadow=true;bushes.receiveShadow=true;scene.add(bushes);
// Ferns use a shared leaf blade geometry to keep draw calls low on mobile.
const fernGeo=new THREE.SphereGeometry(1,7,5);fernGeo.scale(.075,.018,.42);
const fernMat=new THREE.MeshStandardMaterial({color:forestProfile.fern,roughness:1});
const fernCount=qualityTier==='high'?1650:qualityTier==='balanced'?1050:650;const ferns=new THREE.InstancedMesh(fernGeo,fernMat,fernCount);
for(let i=0;i<fernCount;i++){const x=(Math.random()-.5)*225,z=(Math.random()-.5)*225;if(Math.hypot(x,z)<7)continue;const a=Math.random()*Math.PI*2,r=.12+Math.random()*.28;dummy.position.set(x,.12+Math.random()*.12,z);dummy.rotation.set((Math.random()-.5)*.4,a+Math.PI/2,Math.cos(a)*.35);const s=.65+Math.random()*.85;dummy.scale.set(s,s,s);dummy.updateMatrix();ferns.setMatrixAt(i,dummy.matrix)}
ferns.receiveShadow=true;scene.add(ferns);
// Fallen wet logs break up the forest floor silhouette.
const logGeo=new THREE.CylinderGeometry(.13,.2,1,7);logGeo.rotateZ(Math.PI/2);
const logMat=texturedMaterial(0xffffff,detailTextures.bark,1,.22);
const logCount=qualityTier==='high'?78:qualityTier==='balanced'?58:38;const logs=new THREE.InstancedMesh(logGeo,logMat,logCount);
for(let i=0;i<logCount;i++){const x=(Math.random()-.5)*215,z=(Math.random()-.5)*215,l=2+Math.random()*5;dummy.position.set(x,.22,z);dummy.rotation.set((Math.random()-.5)*.12,Math.random()*Math.PI,(Math.random()-.5)*.12);dummy.scale.set(l,1+Math.random()*.45,1+Math.random()*.45);dummy.updateMatrix();logs.setMatrixAt(i,dummy.matrix)}
logs.castShadow=true;logs.receiveShadow=true;scene.add(logs);
// Leaf litter breaks up the uniform ground plane while using a single instanced draw call.
const litterGeo=new THREE.SphereGeometry(1,6,4);litterGeo.scale(.13,.018,.065);
const litterMat=new THREE.MeshStandardMaterial({color:0x8a7950,roughness:1});
const litter=new THREE.InstancedMesh(litterGeo,litterMat,1450);
const litterColors=[new THREE.Color(0x796c45),new THREE.Color(0x4f633d),new THREE.Color(0x9b8351),new THREE.Color(0x5c5140)];
for(let i=0;i<1450;i++){const x=(Math.random()-.5)*225,z=(Math.random()-.5)*225;dummy.position.set(x,.035+Math.random()*.025,z);dummy.rotation.set((Math.random()-.5)*.2,Math.random()*Math.PI,(Math.random()-.5)*.2);const s=.55+Math.random()*1.5;dummy.scale.set(s,s,s);dummy.updateMatrix();litter.setMatrixAt(i,dummy.matrix);litter.setColorAt(i,litterColors[Math.floor(Math.random()*litterColors.length)])}
litter.receiveShadow=true;scene.add(litter);
for(let i=0;i<190;i++){const x=(Math.random()-.5)*190,z=(Math.random()-.5)*190;if(Math.hypot(x,z)>9&&!(x>36&&z<35))makeTree(x,z)}
// Road and transition from forest to ruined town
const road=new THREE.Mesh(new THREE.PlaneGeometry(13,180),texturedMaterial(0x777b75,detailTextures.road,1,.14));road.rotation.x=-Math.PI/2;road.position.set(32,.025,-12);road.receiveShadow=true;scene.add(road);
for(let i=0;i<24;i++){const x=53+(i%4)*12,z=-58+Math.floor(i/4)*19;makeHouse(x,z,6+Math.random()*2,5+Math.random()*2);if(i%3===0)addLoot(x+3,z+2,'parts',1);if(i%4===0)addLoot(x-2,z+3,'food',1)}
for(let i=0;i<5;i++){const a=Math.random()*Math.PI*2,r=14+Math.random()*30;makeZombie(Math.cos(a)*r,Math.sin(a)*r)}
for(let i=0;i<8;i++){const x=45+Math.random()*70,z=-70+Math.random()*90;makeZombie(x,z)}
// starter knife is represented by inventory; guns are loot only
addLoot(12,-5,'stone',2);addLoot(-12,10,'food',1);addLoot(48,-18,'pistol',1);addLoot(82,12,'rifle',1);addLoot(50,-28,'ammo',12);addLoot(72,-45,'med',1);
player=new THREE.Group();player.userData.rig={};createSurvivorModel(player);player.position.set(0,0,0);scene.add(player);loadAnimatedAsset(player,'/assets/models/survivor-matt.gltf',2.05,'Idle');clock=new THREE.Clock();window.addEventListener('resize',resize);updateCamera();animate()}
function createSurvivorModel(rootGroup){
 const rig=rootGroup.userData.rig,skin=texturedMaterial(0xb98568,detailTextures.skin,.88,.07),jacket=texturedMaterial(0x34483d,detailTextures.cloth,.96,.12),jacketDark=mat(0x202d27),pants=texturedMaterial(0x303b36,detailTextures.pants,.98,.1),boots=mat(0x191d1b),cloth=texturedMaterial(0x68735e,detailTextures.cloth,.96,.1),metal=new THREE.MeshStandardMaterial({color:0x9ca6a0,metalness:.78,roughness:.27}),leather=mat(0x49382a);
 // Layered torso and waist
 const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.34,.68,7,12),jacket);torso.position.y=1.28;torso.castShadow=true;torso.receiveShadow=true;rootGroup.add(torso);
 const chest=new THREE.Mesh(new THREE.BoxGeometry(.52,.38,.16),cloth);chest.position.set(0,1.43,.27);chest.castShadow=true;rootGroup.add(chest);
 const belt=addBox(rootGroup,.58,.12,.38,leather,0,.91,0);addBox(rootGroup,.16,.13,.06,metal,0,.91,.22);
 // Shoulder pads, collar and utility pouches
 addBox(rootGroup,.72,.16,.42,jacketDark,0,1.67,0);addBox(rootGroup,.32,.19,.3,cloth,0,1.72,.02);
 for(const s of [-1,1]){addBox(rootGroup,.15,.22,.12,leather,s*.3,1.12,.2);addBox(rootGroup,.12,.1,.1,metal,s*.3,1.12,.27)}
 // Chest harness, stitched utility panels and worn shoulder patches.
 const harnessL=addBox(rootGroup,.085,.72,.055,leather,-.19,1.35,.355);harnessL.rotation.z=-.28;
 const harnessR=addBox(rootGroup,.085,.72,.055,leather,.19,1.35,.355);harnessR.rotation.z=.28;
 addBox(rootGroup,.22,.18,.055,jacketDark,0,1.55,.37);
 for(const s of [-1,1]){const patch=addBox(rootGroup,.19,.12,.035,leather,s*.34,1.61,.12);patch.rotation.z=s*.1;}
 // Head, neck, hair/beanie and face details
 const neck=new THREE.Mesh(new THREE.CylinderGeometry(.11,.13,.2,10),skin);neck.position.y=1.79;rootGroup.add(neck);
 const head=new THREE.Mesh(new THREE.SphereGeometry(.235,20,16),skin);head.scale.set(.9,1.12,.92);head.position.set(0,2.02,.025);head.castShadow=true;rootGroup.add(head);
 const hair=new THREE.Mesh(new THREE.SphereGeometry(.238,16,10,0,Math.PI*2,0,Math.PI*.48),mat(0x29251f));hair.position.set(0,2.09,-.015);hair.scale.set(1,1.02,1);rootGroup.add(hair);
 const brow=mat(0x3c2b23),eye= new THREE.MeshStandardMaterial({color:0x171b18,roughness:.4});
 for(const s of [-1,1]){addBox(rootGroup,.105,.035,.035,brow,s*.09,2.08,.22);const e=new THREE.Mesh(new THREE.SphereGeometry(.022,8,8),eye);e.position.set(s*.085,2.035,.229);rootGroup.add(e)}
 addBox(rootGroup,.12,.035,.045,mat(0x67483b),0,1.91,.222);
 // Backpack body, top flap, straps and side pockets
 const pack=addBox(rootGroup,.48,.68,.24,mat(0x3c4937),0,1.32,-.34);pack.rotation.x=-.06;
 addBox(rootGroup,.42,.18,.27,cloth,0,1.72,-.34);
 // Rolled bedroll and side canteen give the pack a more believable survival loadout.
 const bedroll=new THREE.Mesh(new THREE.CylinderGeometry(.13,.13,.55,10),cloth);bedroll.rotation.z=Math.PI/2;bedroll.position.set(0,1.82,-.36);rootGroup.add(bedroll);
 const canteen=new THREE.Mesh(new THREE.CylinderGeometry(.085,.085,.28,9),leather);canteen.position.set(.34,1.28,-.35);canteen.rotation.z=.12;rootGroup.add(canteen);
 addBox(rootGroup,.28,.22,.055,jacketDark,0,1.22,-.48);
 for(const s of [-1,1]){const strap=addBox(rootGroup,.095,.66,.08,leather,s*.245,1.36,-.12);strap.rotation.z=s*.12;addBox(rootGroup,.13,.27,.2,jacketDark,s*.28,1.28,-.35)}
 // Articulated arms
 function makeArm(side){
  const pivot=new THREE.Group();pivot.position.set(side*.43,1.56,0);rootGroup.add(pivot);
  const upper=new THREE.Mesh(new THREE.CapsuleGeometry(.115,.38,5,9),jacket);upper.position.y=-.25;upper.castShadow=true;pivot.add(upper);
  const elbow=new THREE.Group();elbow.position.y=-.48;pivot.add(elbow);
  const fore=new THREE.Mesh(new THREE.CapsuleGeometry(.095,.34,5,9),cloth);fore.position.y=-.2;fore.castShadow=true;elbow.add(fore);
  const hand=new THREE.Mesh(new THREE.SphereGeometry(.105,12,10),skin);hand.position.y=-.43;elbow.add(hand);
  const glove=new THREE.Mesh(new THREE.CapsuleGeometry(.085,.12,4,8),leather);glove.position.y=-.46;elbow.add(glove);
  addBox(pivot,.25,.13,.25,jacketDark,0,-.08,.02);
  return {pivot,elbow,hand};
 }
 const leftArm=makeArm(-1),rightArm=makeArm(1);
 // Survival knife held in right hand: dark grip and metallic blade
 const grip=addBox(rightArm.elbow,.075,.22,.075,leather,0,-.54,.02);grip.rotation.x=-.18;
 const blade=new THREE.Mesh(new THREE.BoxGeometry(.045,.38,.018),metal);blade.position.set(0,-.83,.04);blade.rotation.x=-.15;blade.castShadow=true;rightArm.elbow.add(blade);
 const guard=addBox(rightArm.elbow,.16,.035,.07,metal,0,-.64,.025);
 // Articulated legs and heavy boots
 function makeLeg(side){
  const pivot=new THREE.Group();pivot.position.set(side*.19,.88,0);rootGroup.add(pivot);
  const thigh=new THREE.Mesh(new THREE.CapsuleGeometry(.145,.42,5,9),pants);thigh.position.y=-.25;thigh.castShadow=true;pivot.add(thigh);
  const knee=addBox(pivot,.24,.17,.27,jacketDark,0,-.46,.08);
  const kneePad=addBox(pivot,.2,.13,.045,leather,0,-.47,.225);
  addBox(pivot,.27,.055,.44,boots,0,-1.005,.09);
  const shin=new THREE.Mesh(new THREE.CapsuleGeometry(.12,.34,5,9),pants);shin.position.y=-.68;shin.castShadow=true;pivot.add(shin);
  const boot=addBox(pivot,.25,.18,.42,boots,0,-.91,.09);boot.rotation.x=-.06;
  return pivot;
 }
 const leftLeg=makeLeg(-1),rightLeg=makeLeg(1);
 rig.leftArm=leftArm;rig.rightArm=rightArm;rig.leftLeg=leftLeg;rig.rightLeg=rightLeg;rig.torso=torso;rig.head=head;rig.walkPhase=0;rig.idlePhase=Math.random()*Math.PI*2;rig.attack=0;rig.baseTorsoY=torso.position.y;rig.baseHeadY=head.position.y;
}
function resize(){if(!camera)return;camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();const cap=qualityTier==='high'?1.65:qualityTier==='balanced'?1.35:1.1;renderer.setPixelRatio(Math.min(devicePixelRatio,cap));renderer.setSize(innerWidth,innerHeight)}
function msg(t){$('message').textContent=t;$('message').classList.add('show');clearTimeout(msg.timer);msg.timer=setTimeout(()=>$('message').classList.remove('show'),1900)}
function updateCamera(){if(!player)return;player.visible=third;const bob=player.userData.rig?Math.sin(player.userData.rig.walkPhase*2)*.025:0;const target=player.position.clone().add(new THREE.Vector3(0,1.68+bob,0));if(third){const offset=new THREE.Vector3(0,3.4,6.4).applyAxisAngle(new THREE.Vector3(0,1,0),player.rotation.y);offset.applyAxisAngle(new THREE.Vector3(1,0,0),cameraPitch);camera.position.copy(player.position).add(offset);camera.lookAt(target)}else{camera.position.copy(target);camera.rotation.order='YXZ';camera.rotation.set(cameraPitch,player.rotation.y,0,'YXZ')}}
function nearestInteract(){let best=null,dist=4.2;for(const t of trees){if(t.userData.harvested)continue;const d=t.position.distanceTo(player.position);if(d<dist){dist=d;best=t}}for(const l of loot){if(l.userData.taken)continue;const d=l.position.distanceTo(player.position);if(d<dist){dist=d;best=l}}for(const b of buildings){if(b.userData.searched)continue;const d=b.position.distanceTo(player.position);if(d<dist){dist=d;best=b}}return best}
function updateStats(){$('hp').textContent=hp;$('kills').textContent=kills;const used=Object.values(inventory).reduce((a,b)=>a+b,0);$('bagcount').textContent=used+'/24';$('weaponbar').textContent=weapon==='knife'?'سلاح: چاقوی بقا':weapon==='pistol'?'سلاح: کلت · '+ammo+' تیر':'سلاح: تفنگ · '+ammo+' تیر'}
function readSave(){try{const raw=localStorage.getItem(SAVE_KEY);if(!raw)return null;const data=JSON.parse(raw);if(data?.version!==1||!data.position||!data.homePosition)return null;return data}catch(e){console.warn('Save data unavailable:',e);return null}}
function saveGame(){if(!player||!started||hp<=0)return;try{localStorage.setItem(SAVE_KEY,JSON.stringify({version:1,hp,kills,position:{x:player.position.x,y:player.position.y,z:player.position.z},rotation:player.rotation.y,inventory,weapon,ammo,homePosition,homeLevel,homeDefense,forestId:forestProfile.id,updatedAt:Date.now()}))}catch(e){console.warn('Could not save local progress:',e)}}
function buildMainBase(){if(!scene||!homePosition)return;if(mainBase)scene.remove(mainBase);mainBase=new THREE.Group();const wood=texturedMaterial(0xffffff,detailTextures.bark,1,.16),plank=mat(0x66503a),dark=mat(0x343b32),stone=mat(0x686b61),metal=new THREE.MeshStandardMaterial({color:0x777e78,metalness:.48,roughness:.62});const bx=homePosition.x,bz=homePosition.z+4;addBox(mainBase,6.2,.22,5.8,plank,0,.12,0);for(const x of [-2.8,2.8])for(const z of [-2.5,2.5]){const post=new THREE.Mesh(new THREE.CylinderGeometry(.13,.18,3.1,7),wood);post.position.set(x,1.65,z);post.castShadow=true;mainBase.add(post)}addBox(mainBase,5.5,.18,.22,wood,0,2.55,-2.5);addBox(mainBase,5.5,.18,.22,wood,0,.75,-2.5);addBox(mainBase,.18,1.9,5,wood,-2.7,1.65,0);addBox(mainBase,.18,1.9,5,wood,2.7,1.65,0);addBox(mainBase,6.7,.22,6.2,dark,0,3.18,0).rotation.x=-.13;if(homeLevel>=2){for(const z of [-1.4,0,1.4]){addBox(mainBase,5.3,.16,.14,wood,0,.95,z);addBox(mainBase,5.3,.16,.14,wood,0,1.55,z)}}if(homeLevel>=3){for(const x of [-2.7,2.7])for(const z of [-2.4,2.4])addBox(mainBase,.22,2.2,.22,wood,x,1.1,z);addBox(mainBase,5.7,.18,.18,wood,0,2.15,2.45)}if(homeLevel>=4){const tower=new THREE.Group();addBox(tower,1.35,.16,1.35,plank,0,4.2,-1.7);for(const x of [-.6,.6])for(const z of [-.6,.6])addBox(tower,.12,4,.12,wood,x,2,z-1.7);addBox(tower,1.55,.14,1.55,dark,0,4.8,-1.7);mainBase.add(tower)}if(homeLevel>=5){addBox(mainBase,.8,.65,.55,stone,1.65,.55,1.65);const generator=new THREE.Mesh(new THREE.CylinderGeometry(.28,.28,.7,12),metal);generator.position.set(1.65,1.18,1.65);mainBase.add(generator)}for(let i=0;i<Math.min(homeDefense+1,4);i++){const x=-2.7+i*1.8;addBox(mainBase,.16,.85,.16,wood,x,.43,3.5);addBox(mainBase,1.8,.13,.16,dark,x+.8,.82,3.5)}const fire=new THREE.Mesh(new THREE.CylinderGeometry(.48,.55,.18,10),stone);fire.position.set(-1.55,.13,3.1);mainBase.add(fire);const flame=new THREE.Mesh(new THREE.ConeGeometry(.22,.65,7),new THREE.MeshBasicMaterial({color:0xe88a36}));flame.position.set(-1.55,.52,3.1);mainBase.add(flame);const light=new THREE.PointLight(0xff9a4a,homeLevel>=3?1.1:.45,homeLevel>=3?12:6);light.position.set(-1.55,1,3.1);mainBase.add(light);mainBase.position.set(bx,0,bz);mainBase.userData={kind:'home',level:homeLevel,defense:homeDefense};scene.add(mainBase)}
function upgradeMainBase(){if(homeLevel>=5){msg('خانه اصلی به بالاترین سطح رسیده است');return}if(inventory.wood<12||inventory.stone<4){msg('برای ارتقای خانه ۱۲ چوب و ۴ سنگ لازم داری');return}inventory.wood-=12;inventory.stone-=4;homeLevel++;buildMainBase();updateStats();renderInventory();saveGame();msg('خانه اصلی به سطح '+homeLevel+' ارتقا یافت')}

function addItem(type,n){inventory[type]=(inventory[type]||0)+n;updateStats();msg((labels[type]||type)+' +'+n)}
function interact(){if(!started||gameOver)return;const o=nearestInteract();if(!o){msg('چیزی برای برداشتن نزدیکت نیست');return}if(o.userData.kind==='tree'){o.userData.hp--;msg('در حال قطع درخت...');if(o.userData.hp<=0){o.userData.harvested=true;scene.remove(o);addItem('wood',5);saveGame()}return}if(o.userData.kind==='loot'){o.userData.taken=true;scene.remove(o);const t=o.userData.type;addItem(t,o.userData.amount);if(t==='pistol'||t==='rifle'){weapon=t;ammo=inventory.ammo;updateStats();msg('سلاح پیدا کردی: '+labels[t])}saveGame();return}if(o.userData.kind==='building'){o.userData.searched=true;const drops=[['parts',2],['wood',2],['stone',1],['food',1],['ammo',5]];const d=drops[Math.floor(Math.random()*drops.length)];addItem(d[0],d[1]);msg('ساختمان جست‌وجو شد؛ منابع پیدا کردی');saveGame()} }
function attack(){if(!started||gameOver)return;if(weapon==='knife'){if(knifeCooldown>0)return;knifeCooldown=.65;if(player.userData.rig)player.userData.rig.attack=.42;player.userData.assetAttackTimer=.9;playAssetAnimation(player,'Stab',false,.06);raycaster.setFromCamera(center,camera);const knifeHeadMeshes=[];zombies.filter(z=>z.userData.alive).forEach(z=>z.traverse(o=>{if(o.isMesh&&o.userData.head&&(!z.userData.assetAnimation||o.userData.isAssetMesh)){o.userData.zombie=z;knifeHeadMeshes.push(o)}}));const knifeHit=raycaster.intersectObjects(knifeHeadMeshes,false)[0];if(knifeHit&&knifeHit.distance<=2.8){killZombie(knifeHit.object.userData.zombie);msg('هدشات با چاقو!')}else msg('برای کشتن با چاقو باید سر زامبی را هدف بگیری');return}if(gunCooldown>0)return;if(ammo<=0){msg('مهمات نداری؛ باید پیدا کنی');return}gunCooldown=.3;ammo--;inventory.ammo=Math.max(0,inventory.ammo-1);updateStats();updateCamera();raycaster.setFromCamera(center,camera);const meshes=[];zombies.filter(z=>z.userData.alive).forEach(z=>z.traverse(o=>{if(o.isMesh&&(!z.userData.assetAnimation||o.userData.isAssetMesh)){o.userData.zombie=z;meshes.push(o)}}));const hits=raycaster.intersectObjects(meshes,false);if(hits.length){const h=hits[0],z=h.object.userData.zombie;if(h.object.userData.head){killZombie(z);msg('هدشات!')}else msg('برای کشتن زامبی باید به سرش بزنی')}else msg('شلیک؛ هدفی در مسیر نیست')}
function renderMap(){const c=$('worldmap'),ctx=c.getContext('2d');ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle='#253b2d';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#38563c';ctx.fillRect(0,0,330,480);ctx.fillStyle='#555a55';ctx.fillRect(340,0,300,480);ctx.fillStyle='#9b9279';ctx.fillRect(320,0,22,480);ctx.fillStyle='#c2b9a2';ctx.fillRect(295,0,5,480);ctx.fillRect(320,0,22,480);ctx.strokeStyle='#d5c9a7';ctx.lineWidth=7;ctx.beginPath();ctx.moveTo(310,480);ctx.lineTo(310,0);ctx.stroke();ctx.fillStyle='#e2d4b0';ctx.font='bold 22px sans-serif';ctx.fillText(forestProfile.name,42,70);ctx.fillText('شهر آلوده',420,70);ctx.fillStyle='#a5a5a5';for(let i=0;i<10;i++){ctx.fillRect(380+(i%3)*70,110+Math.floor(i/3)*75,38,32)}ctx.fillStyle='#d8bb67';ctx.beginPath();ctx.arc(320,240,9,0,Math.PI*2);ctx.fill();ctx.fillStyle='#fff';ctx.font='16px sans-serif';ctx.fillText('موقعیت تو',335,245);const px=320+player.position.x*2.2,py=240+player.position.z*2.2;ctx.fillStyle='#48d4a0';ctx.beginPath();ctx.arc(Math.max(8,Math.min(632,px)),Math.max(8,Math.min(472,py)),7,0,Math.PI*2);ctx.fill();ctx.fillStyle='#d8bb67';ctx.fillText('پایگاه اصلی',30,440);ctx.fillStyle='#e2e8e4';ctx.font='14px sans-serif';ctx.fillText('برای تعیین مقصد، روی نقشه لمس کن',15,465);if(homePosition){const hx=Math.max(8,Math.min(632,320+homePosition.x*2.2)),hy=Math.max(8,Math.min(472,240+homePosition.z*2.2));ctx.fillStyle='#d8bb67';ctx.fillRect(hx-6,hy-6,12,12);ctx.fillStyle='#fff0c1';ctx.font='bold 13px sans-serif';ctx.fillText('خانه اصلی',Math.min(535,hx+10),Math.max(18,hy-8))}if(targetPoint){ctx.fillStyle='#ffcf62';ctx.beginPath();ctx.arc(Math.max(8,Math.min(632,320+targetPoint.x*2.2)),Math.max(8,Math.min(472,240+targetPoint.z*2.2)),9,0,Math.PI*2);ctx.fill()}$('mapinfo').textContent=forestProfile.name+' · مختصات: '+Math.round(player.position.x)+', '+Math.round(player.position.z)+' · شهر آلوده در شرق'}
function openModal(id){$(id).classList.remove('hidden');if(id==='mapmodal')renderMap();if(id==='bagmodal')renderInventory()}
function renderInventory(){const rows=Object.entries(inventory).filter(([k,v])=>v>0).map(([k,v])=>'<div class="invrow"><span>'+labels[k]+'</span><b>'+v+'</b></div>').join('');$('inventory').innerHTML='<div class="invrow"><span>خانه اصلی ثابت</span><b>سطح '+homeLevel+' · دفاع '+homeDefense+'/3</b></div>'+(rows||'کوله‌پشتی خالی است.');$('buildhut').textContent=homeLevel>=5?'خانه اصلی · بالاترین سطح':'ارتقای خانه اصلی · سطح '+homeLevel+' به '+(homeLevel+1)+' · ۱۲ چوب + ۴ سنگ';$('upgradebase').textContent=homeDefense>=3?'دفاع خانه · تکمیل شده':'تقویت دفاع خانه · '+(homeDefense+1)+'/3 · ۱۰ چوب + ۸ سنگ + ۴ قطعه';$('buildhut').disabled=homeLevel>=5||!(inventory.wood>=12&&inventory.stone>=4);$('upgradebase').disabled=homeDefense>=3||!(inventory.wood>=10&&inventory.stone>=8&&inventory.parts>=4)}
function upgradeBase(){if(homeDefense>=3){msg('دفاع خانه به بالاترین سطح رسیده است');return}if(inventory.wood<10||inventory.stone<8||inventory.parts<4){msg('برای تقویت دفاع ۱۰ چوب، ۸ سنگ و ۴ قطعه لازم داری');return}inventory.wood-=10;inventory.stone-=8;inventory.parts-=4;homeDefense++;buildMainBase();updateStats();renderInventory();saveGame();msg('دفاع خانه اصلی تقویت شد')}
function updateAtmosphere(dt){
 if(!atmospherePoints||!player)return;
 const t=clock.elapsedTime,bx=player.position.x,bz=player.position.z;
 for(let i=0;i<atmospherePositions.length/3;i++){const k=i*3;
  atmospherePositions[k]+=atmosphereDrift[k]*dt;
  atmospherePositions[k+1]+=Math.sin(t*.7+i*.31)*.018+atmosphereDrift[k+1]*dt;
  atmospherePositions[k+2]+=atmosphereDrift[k+2]*dt;
  if(Math.abs(atmospherePositions[k]-bx)>52||Math.abs(atmospherePositions[k+2]-bz)>52){
   atmospherePositions[k]=bx+(Math.random()-.5)*90;atmospherePositions[k+1]=1+Math.random()*14;atmospherePositions[k+2]=bz+(Math.random()-.5)*90;
  }
 }
 atmospherePoints.geometry.attributes.position.needsUpdate=true;
}
function animate(){requestAnimationFrame(animate);const dt=Math.min(clock.getDelta(),.04);if(started&&!gameOver){knifeCooldown=Math.max(0,knifeCooldown-dt);gunCooldown=Math.max(0,gunCooldown-dt);const speed=5.1;let dx=(keys.right?1:0)-(keys.left?1:0),dz=(keys.back?1:0)-(keys.forward?1:0),len=Math.hypot(dx,dz)||1;dx/=len;dz/=len;let dir=new THREE.Vector3(dx,0,dz);if(targetPoint){const remaining=Math.hypot(targetPoint.x-player.position.x,targetPoint.z-player.position.z);if(remaining>2){dir.set(targetPoint.x-player.position.x,0,targetPoint.z-player.position.z).normalize();player.rotation.y=Math.atan2(dir.x,dir.z)}else{targetPoint=null;dir.set(0,0,0);$('objective').textContent='هدف: زنده بمان و منابع جمع کن';msg('به مقصد رسیدی')}}else{dir.applyAxisAngle(new THREE.Vector3(0,1,0),player.rotation.y)}player.position.addScaledVector(dir,speed*dt);if(sunLight){sunLight.target.position.copy(player.position);sunLight.target.updateMatrixWorld();sunLight.position.set(player.position.x-35,player.position.y+65,player.position.z+28);}
 const moving=(Math.abs(dx)+Math.abs(dz)>0.01)||!!targetPoint;const rig=player.userData.rig;if(player.userData.assetAttackTimer>0){player.userData.assetAttackTimer=Math.max(0,player.userData.assetAttackTimer-dt);if(player.userData.assetAttackTimer===0)playAssetAnimation(player,moving?'Run':'Idle',true,.12)}else playAssetAnimation(player,moving?'Run':'Idle',true,.18);if(rig){rig.idlePhase+=dt*(moving?1.6:1);if(moving)rig.walkPhase+=dt*8.4;const swing=moving?Math.sin(rig.walkPhase):0,breathe=Math.sin(rig.idlePhase*1.7);rig.torso.position.y=rig.baseTorsoY+(moving?Math.abs(swing)*.018:breathe*.012);rig.leftLeg.rotation.x=swing*.52;rig.rightLeg.rotation.x=-swing*.52;rig.leftArm.pivot.rotation.x=-swing*.42+Math.sin(rig.idlePhase)*.018;rig.rightArm.pivot.rotation.x=swing*.34+Math.sin(rig.idlePhase+1)*.018;rig.leftArm.pivot.rotation.z=.04+(moving?-.025:0);rig.rightArm.pivot.rotation.z=-.08;rig.leftArm.elbow.rotation.x=moving?Math.max(0,-swing)*.16:0;rig.rightArm.elbow.rotation.x=moving?Math.max(0,swing)*.12:0;rig.torso.rotation.z=moving?Math.sin(rig.walkPhase*.5)*.032:Math.sin(rig.idlePhase*.8)*.008;rig.torso.rotation.x=moving?-.025:Math.sin(rig.idlePhase)*.009;rig.head.position.y=rig.baseHeadY+(moving?0:breathe*.008);rig.head.rotation.y=moving?Math.sin(rig.walkPhase*.5)*.04:Math.sin(rig.idlePhase*.55)*.018;rig.head.rotation.x=moving?-.025:Math.sin(rig.idlePhase*.7)*.012;if(rig.attack>0)rig.attack=Math.max(0,rig.attack-dt);const strike=rig.attack>0?Math.sin((.42-rig.attack)/.42*Math.PI):0;rig.rightArm.pivot.rotation.x-=strike*1.42;rig.rightArm.pivot.rotation.z-=strike*.36;rig.rightArm.elbow.rotation.x-=strike*.22}
 if(targetPoint&&Math.hypot(targetPoint.x-player.position.x,targetPoint.z-player.position.z)<2){targetPoint=null;$('objective').textContent='به مقصد رسیدی · محیط را جست‌وجو کن';msg('به مقصد رسیدی')}player.position.x=THREE.MathUtils.clamp(player.position.x,-115,115);player.position.z=THREE.MathUtils.clamp(player.position.z,-115,115);
zombies.forEach(z=>{
 const u=z.userData,rig=u.rig;
 if(u.dying){u.deathTime=Math.max(0,u.deathTime-dt);if(z.userData.assetAnimation){if(u.deathTime<=0){scene.remove(z);z.userData.dying=false}return}const p=THREE.MathUtils.clamp(1-u.deathTime/.78,0,1),fall=THREE.MathUtils.smoothstep(p,0,1);z.rotation.z=Math.min(1.48,fall*1.58);z.rotation.x=Math.sin(p*Math.PI)*.12;z.position.y=-fall*.3;z.scale.setScalar(Math.max(.78,1-fall*.2));rig.leftArm.pivot.rotation.x=-.25-fall*.9;rig.rightArm.pivot.rotation.x=.18+fall*.72;rig.leftArm.pivot.rotation.z=fall*.32;rig.rightArm.pivot.rotation.z=-fall*.28;rig.leftLeg.pivot.rotation.x=fall*.22;rig.rightLeg.pivot.rotation.x=-fall*.18;rig.head.rotation.x=fall*.18;if(u.deathTime<=0){scene.remove(z);z.userData.dying=false}return}
 if(!u.alive)return;
 const d=z.position.distanceTo(player.position),v=player.position.clone().sub(z.position).normalize();
 if(d>1.55){
  playAssetAnimation(z,d>7?'Run':'Walk',true,.16);z.position.addScaledVector(v,u.speed*dt);z.rotation.y=Math.atan2(v.x,v.z);
  u.phase+=dt*(d>5?u.gaitRate:u.gaitRate*.72);u.idlePhase+=dt;const swing=Math.sin(u.phase),stumble=Math.max(0,Math.sin(u.phase*.47+u.idlePhase*.2))*.08;
  rig.leftLeg.pivot.rotation.x=swing*.62;rig.rightLeg.pivot.rotation.x=-swing*.62;
  rig.leftArm.pivot.rotation.x=(-swing*.46-.2-stumble)*u.armReach;rig.rightArm.pivot.rotation.x=(swing*.46-.2+stumble*.35)*u.armReach;rig.leftArm.pivot.rotation.z=.16+Math.sin(u.phase*.5)*.08;rig.rightArm.pivot.rotation.z=-.18-Math.cos(u.phase*.43)*.07;rig.leftArm.joint.rotation.x=-.12+Math.max(0,-swing)*.24;rig.rightArm.joint.rotation.x=-.12+Math.max(0,swing)*.24;
  rig.leftLeg.joint.rotation.x=Math.max(0,-swing)*.42;rig.rightLeg.joint.rotation.x=Math.max(0,swing)*.42;
  rig.torso.position.y=1.28+Math.abs(swing)*.025+Math.sin(u.idlePhase*2)*.012;rig.torso.rotation.x=-u.hunch-stumble*.5;rig.torso.rotation.z=Math.sin(u.phase*.5)*.025;rig.head.rotation.x=.04+Math.sin(u.phase*.5)*.045;rig.head.rotation.z=u.headLean+Math.sin(u.idlePhase*1.3)*.025;
 }else{
  if(u.attack<=dt)playAssetAnimation(z,'Punch',false,.08);u.attack+=dt;const wind=Math.min(1,u.attack/.42),lunge=Math.sin(Math.min(1,u.attack/.72)*Math.PI);
  rig.torso.rotation.x=-.18-wind*.2-lunge*.08;rig.torso.rotation.y=Math.sin(u.attack*5)*.035;rig.leftArm.pivot.rotation.x=-1.05-wind*.3-lunge*.22;rig.rightArm.pivot.rotation.x=-1.05-wind*.3-lunge*.22;rig.leftArm.joint.rotation.x=-.22-lunge*.28;rig.rightArm.joint.rotation.x=-.22-lunge*.28;
  rig.leftArm.pivot.rotation.z=.38;rig.rightArm.pivot.rotation.z=-.38;
  rig.leftLeg.pivot.rotation.x=-lunge*.16;rig.rightLeg.pivot.rotation.x=-lunge*.16;rig.head.rotation.x=.08+wind*.06;
  if(u.attack>1.45){u.attack=0;rig.torso.rotation.x=.1;rig.torso.rotation.y=0;u.stagger=.18;hp=Math.max(0,hp-7);$('hp').textContent=hp;saveGame();if(hp<=0){gameOver=true;msg('در این تلاش زنده نماندی')}}
 }
 });
 trees.forEach(t=>{if(!t.userData.harvested){const p=t.userData.windPhase||0;t.rotation.z=(t.userData.windBase||0)+Math.sin(clock.elapsedTime*.55+p)*.006;t.rotation.x=Math.cos(clock.elapsedTime*.42+p)*.004}});
 activeMixers.forEach(mixer=>mixer.update(dt));updateAtmosphere(dt);saveAccumulator+=dt;if(saveAccumulator>=6){saveAccumulator=0;saveGame()}updateCamera()}renderer.render(scene,camera)}
function start(){if(started)return;const saved=readSave();forestProfile=FOREST_REGIONS.find(region=>region.id===saved?.forestId)||FOREST_REGIONS[Math.floor(Math.random()*FOREST_REGIONS.length)];init();if(saved){player.position.set(saved.position.x||0,saved.position.y||0,saved.position.z||0);player.rotation.y=Number(saved.rotation)||0;hp=Math.max(0,Math.min(100,Number.isFinite(Number(saved.hp))?Number(saved.hp):100));kills=Math.max(0,Number(saved.kills)||0);for(const key of Object.keys(inventory)){const value=Number(saved.inventory?.[key]);if(Number.isFinite(value))inventory[key]=Math.max(0,Math.floor(value))}weapon=['knife','pistol','rifle'].includes(saved.weapon)?saved.weapon:'knife';ammo=Math.max(0,Math.floor(Number(saved.ammo)||0));homePosition={x:Number(saved.homePosition.x)||0,z:Number(saved.homePosition.z)||0};homeLevel=Math.max(1,Math.min(5,Math.floor(Number(saved.homeLevel)||1)));homeDefense=Math.max(0,Math.min(3,Math.floor(Number(saved.homeDefense)||0)));}else{homePosition={x:player.position.x,z:player.position.z};homeLevel=1;homeDefense=0}buildMainBase();updateCamera();started=true;$('start').classList.add('hidden');$('hud').classList.remove('hidden');updateStats();$('objective').textContent='منطقه شروع: '+forestProfile.name+' · خانه اصلی ثابت است';if(saved)msg('پیشرفت قبلی بازی بازیابی شد');else msg('در '+forestProfile.name+' شروع کردی؛ برای یافتن سلاح شهر را بگرد');saveGame();}
try{if(readSave())$('startbtn').textContent='ادامه بقا'}catch(e){}window.addEventListener('pagehide',saveGame);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')saveGame()});$('startbtn').addEventListener('click',start);$('attack').addEventListener('pointerdown',e=>{e.preventDefault();attack()});$('interact').addEventListener('click',interact);$('camera').addEventListener('click',()=>{third=!third;updateCamera();msg(third?'دید سوم‌شخص':'دید اول‌شخص')});$('worldmap').addEventListener('click',e=>{const r=e.currentTarget.getBoundingClientRect(),mx=(e.clientX-r.left)/r.width*640,my=(e.clientY-r.top)/r.height*480;targetPoint={x:THREE.MathUtils.clamp((mx-320)/2.2,-110,110),z:THREE.MathUtils.clamp((my-240)/2.2,-105,105)};$('mapmodal').classList.add('hidden');$('objective').textContent='مقصد انتخاب شد · در جهت نشانگر حرکت کن';msg('نقطه مقصد روی نقشه ثبت شد');});$('mapbtn').addEventListener('click',()=>openModal('mapmodal'));$('bagbtn').addEventListener('click',()=>openModal('bagmodal'));document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>$(b.dataset.close).classList.add('hidden')));$('buildhut').addEventListener('click',upgradeMainBase);$('upgradebase').addEventListener('click',upgradeBase);
document.querySelectorAll('[data-move]').forEach(b=>{const k=b.dataset.move;b.addEventListener('pointerdown',e=>{e.preventDefault();keys[k]=true;b.setPointerCapture(e.pointerId)});['pointerup','pointercancel','lostpointercapture'].forEach(ev=>b.addEventListener(ev,()=>keys[k]=false))});
root.addEventListener('pointerdown',e=>{if(e.target.closest('button')||e.target.closest('.modal'))return;lookId=e.pointerId;lastX=e.clientX;lastY=e.clientY});root.addEventListener('pointermove',e=>{if(lookId!==e.pointerId||!started)return;const dx=e.clientX-lastX,dy=e.clientY-lastY;player.rotation.y-=dx*.006;cameraPitch=THREE.MathUtils.clamp(cameraPitch+dy*.004,-.58,.58);lastX=e.clientX;lastY=e.clientY;updateCamera()});root.addEventListener('pointerup',e=>{if(lookId===e.pointerId)lookId=null});
document.addEventListener('keydown',e=>{if(e.code==='KeyW'||e.code==='ArrowUp')keys.forward=true;if(e.code==='KeyS'||e.code==='ArrowDown')keys.back=true;if(e.code==='KeyA'||e.code==='ArrowLeft')keys.left=true;if(e.code==='KeyD'||e.code==='ArrowRight')keys.right=true;if(e.code==='Space')attack();if(e.code==='KeyE')interact()});document.addEventListener('keyup',e=>{if(e.code==='KeyW'||e.code==='ArrowUp')keys.forward=false;if(e.code==='KeyS'||e.code==='ArrowDown')keys.back=false;if(e.code==='KeyA'||e.code==='ArrowLeft')keys.left=false;if(e.code==='KeyD'||e.code==='ArrowRight')keys.right=false});
