(() => {
const grid=document.getElementById('slotGrid');
for(let i=1;i<=30;i++){const el=document.createElement('div');el.className='slot';el.textContent=String(i).padStart(2,'0');grid.appendChild(el);}
const root=document.getElementById('globe');
function initGlobe(){
 if(!window.ThreeGlobe||!window.THREE||!root)return;
 const renderer=new THREE.WebGLRenderer({antialias:true,alpha:true});renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.setSize(root.clientWidth,root.clientHeight);root.appendChild(renderer.domElement);
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(38,root.clientWidth/root.clientHeight,.1,1000);camera.position.z=270;
 const globe=new ThreeGlobe().globeImageUrl('https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg').bumpImageUrl('https://unpkg.com/three-globe/example/img/earth-topology.png').showAtmosphere(true).atmosphereColor('#65cbe6').atmosphereAltitude(.16);scene.add(globe);scene.add(new THREE.AmbientLight(0xffffff,1.3));const light=new THREE.DirectionalLight(0xffffff,1.5);light.position.set(1,1,1);scene.add(light);
 let dragging=false,lastX=0,lastY=0,ry=0,rx=0;renderer.domElement.addEventListener('pointerdown',e=>{dragging=true;lastX=e.clientX;lastY=e.clientY;renderer.domElement.setPointerCapture(e.pointerId);});renderer.domElement.addEventListener('pointermove',e=>{if(!dragging)return;ry+=(e.clientX-lastX)*.006;rx+=(e.clientY-lastY)*.006;lastX=e.clientX;lastY=e.clientY;});renderer.domElement.addEventListener('pointerup',()=>dragging=false);renderer.domElement.addEventListener('pointercancel',()=>dragging=false);renderer.domElement.addEventListener('wheel',e=>{camera.position.z=Math.max(165,Math.min(380,camera.position.z+e.deltaY*.12));},{passive:true});
 function animate(){requestAnimationFrame(animate);if(!dragging)ry+=.0007;globe.rotation.y=ry;globe.rotation.x=Math.max(-.8,Math.min(.8,rx));renderer.render(scene,camera);}animate();
 new ResizeObserver(()=>{const w=root.clientWidth,h=root.clientHeight;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);}).observe(root);
}
document.getElementById('exploreButton')?.addEventListener('click',()=>root?.scrollIntoView({behavior:'smooth',block:'center'}));
document.getElementById('menuButton')?.addEventListener('click',()=>alert('منوی کامل در مراحل بعدی توسعه اضافه می‌شود.'));
if(document.readyState==='complete')initGlobe();else window.addEventListener('load',initGlobe,{once:true});
})();