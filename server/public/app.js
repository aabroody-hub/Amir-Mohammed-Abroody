'use strict';
const $=s=>document.querySelector(s),$$=s=>document.querySelectorAll(s);
const API='/api';let token=localStorage.getItem('wwgd-token')||'',player=null,countries=[],myCountry=null,events=[],pendingAvatarData='';
let worldTopologyPromise=null,lastMapSignature='';
const demoNames=["ایران","آلمان","فرانسه","بریتانیا","ترکیه","روسیه","چین","ژاپن","هند","پاکستان","عربستان","مصر","برزیل","آرژانتین","کانادا","آمریکا","مکزیک","استرالیا","اندونزی","کره جنوبی","ایتالیا","اسپانیا","لهستان","اوکراین","سوئد","نروژ","آفریقای جنوبی","نیجریه","امارات","عراق"];
async function api(path,opts={}){const res=await fetch(API+path,{cache:'no-store',...opts,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(opts.headers||{})}});const data=await res.json().catch(()=>({error:'پاسخ سرور قابل خواندن نیست.'}));if(!res.ok)throw new Error(data.error||'درخواست ناموفق بود.');return data}
function message(t){$('#authMessage').textContent=t}
function renderAvatar(){const img=$('#avatarThumb');if(!img)return;if(player&&player.avatar_url){img.src=player.avatar_url;img.hidden=false}else{img.hidden=true;img.removeAttribute('src')}}
function authUI(){ $('.admin-tab').hidden=!(player&&player.role==='admin'); $('#authBtn').textContent=player?('حساب: '+(player.display_name||player.username)):'ورود / ثبت‌نام';$('#connection').textContent=player?'متصل به جهان':'نیازمند ورود';renderAvatar();}
async function loadWorld(){myCountry=null;try{const w=await api('/world');const claimed=Number(w.countries?.claimed||0);$('#claimedCount').textContent=claimed.toLocaleString('fa-IR')+' از ۳۰ کشور انتخاب‌شده';$('.progress i').style.width=(claimed/30*100)+'%';$('.status').textContent=w.world.status==='running'?'جهان در حال اجرا':w.world.status==='paused'?'جهان متوقف است':'جهان در انتظار آغاز';const c=await api('/countries');countries=c.countries;$('#connection').textContent=player?'حساب متصل · جهان آنلاین':'سرور در دسترس';renderCountries();renderWorldMap();if(player){try{const mine=await api('/me/country');myCountry=mine.country;if(myCountry){renderStats();await loadEconomyOverview()}}catch(e){console.error('Could not load selected country:',e.message)}renderCountries();renderWorldMap();}}catch(e){$('#connection').textContent='حالت نمایشی / سرور در دسترس نیست';countries=[];renderCountries();}}
function mapNameKey(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'')}
async function renderWorldMap(){
 const box=$('#worldMap');if(!box)return;
 const signature=countries.map(c=>c.id+':'+(c.owner_id||0)).join('|')+':'+(player?.id||0);if(signature===lastMapSignature&&box.querySelector('svg'))return;lastMapSignature=signature;
 if(!window.d3||!window.topojson){box.textContent='کتابخانه نقشه بارگذاری نشد؛ فهرست کشورها همچنان قابل استفاده است.';return}
 try{
  if(!worldTopologyPromise)worldTopologyPromise=fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json').then(r=>{if(!r.ok)throw new Error('نقشه دریافت نشد');return r.json()});
  const topology=await worldTopologyPromise,collection=topojson.feature(topology,topology.objects.countries),features=collection.features;
  const width=1000,height=500,projection=d3.geoNaturalEarth1().fitExtent([[12,12],[width-12,height-12]],collection),path=d3.geoPath(projection);
  const byName=new Map(countries.map(c=>[mapNameKey(c.name_en),c]));
  const aliases={'unitedstatesofamerica':'unitedstates','republicofkorea':'southkorea','korearepublicof':'southkorea','turkiye':'turkey'};
  const svg=d3.create('svg').attr('viewBox','0 0 '+width+' '+height).attr('role','img').attr('aria-label','نقشه سیاسی جهان');
  svg.append('g').selectAll('path').data(features).join('path')
   .attr('class',feature=>{
    let key=mapNameKey(feature.properties?.name);key=aliases[key]||key;
    const c=byName.get(key);if(!c)return 'world-country';
    return 'world-country '+(c.owner_id?(player&&String(c.owner_id)===String(player.id)?'is-mine':'is-owned'):'is-selectable');
   })
   .attr('d',path)
   .on('click',(event,feature)=>{
    let key=mapNameKey(feature.properties?.name);key=aliases[key]||key;
    const c=byName.get(key);if(!c)return;
    if(c.owner_id){alert(c.name_fa+' قبلاً انتخاب شده است.');return}
    if(myCountry){alert('شما قبلاً کشور خود را انتخاب کرده‌اید.');return}
    claim(c);
   })
   .append('title').text(feature=>feature.properties?.name||'کشور');
  box.replaceChildren(svg.node());
 }catch(e){box.textContent='نقشه آنلاین در دسترس نیست؛ فهرست کشورها را از پایین انتخاب کن.'}
}
const countryFlags={'iran':'🇮🇷','germany':'🇩🇪','france':'🇫🇷','unitedkingdom':'🇬🇧','turkey':'🇹🇷','japan':'🇯🇵','china':'🇨🇳','india':'🇮🇳','brazil':'🇧🇷','canada':'🇨🇦','australia':'🇦🇺','egypt':'🇪🇬','saudiarabia':'🇸🇦','pakistan':'🇵🇰','indonesia':'🇮🇩','mexico':'🇲🇽','argentina':'🇦🇷','southafrica':'🇿🇦','italy':'🇮🇹','spain':'🇪🇸','poland':'🇵🇱','ukraine':'🇺🇦','sweden':'🇸🇪','norway':'🇳🇴','southkorea':'🇰🇷','thailand':'🇹🇭','nigeria':'🇳🇬','kenya':'🇰🇪','chile':'🇨🇱','netherlands':'🇳🇱','russia':'🇷🇺','unitedstates':'🇺🇸','unitedarabemirates':'🇦🇪','iraq':'🇮🇶'};
function countryFlag(c){const key=String(c?.name_en||'').toLowerCase().replace(/[^a-z]/g,'');return countryFlags[key]||'🏳️'}
function renderCountries(){const list=countries.length?countries:demoNames.map((name,i)=>({id:i+1,name_fa:name,owner_id:null,owner_name:null}));const grid=$('#countryGrid');grid.innerHTML='';list.forEach(c=>{const card=document.createElement('article');card.className='country';const info=document.createElement('div'),heading=document.createElement('div'),flag=document.createElement('span'),b=document.createElement('b'),small=document.createElement('small'),btn=document.createElement('button');heading.className='country-heading';flag.className='country-flag';flag.textContent=countryFlag(c);flag.setAttribute('aria-label','پرچم '+c.name_fa);b.textContent=c.name_fa;heading.append(flag,b);small.textContent=c.owner_id?(c.owner_name||'کشور تصاحب شده'):'آزاد';btn.textContent=c.owner_id?'دارای مالک':'انتخاب کشور';btn.disabled=!!c.owner_id||!player||!!myCountry;btn.addEventListener('click',()=>claim(c));info.append(heading,small);card.append(info,btn);grid.append(card)})}
async function claim(c){if(!player){$('#authDialog').showModal();message('برای انتخاب کشور ابتدا وارد حساب شو.');return}$('#dialogTitle').textContent='انتخاب '+c.name_fa;$('#dialogText').textContent='مالکیت این کشور به حساب شما ثبت می‌شود و قابل انتقال نیست. ادامه می‌دهید؟';const dlg=$('#claimDialog');dlg.showModal();$('#confirmClaim').onclick=async e=>{e.preventDefault();try{await api('/countries/claim',{method:'POST',body:JSON.stringify({country_id:c.id})});dlg.close();await loadWorld();events.unshift('کشور '+c.name_fa+' با موفقیت به شما واگذار شد.');renderEvents()}catch(err){alert(err.message)}}}
function renderStats(){if(!myCountry)return;$('#resFood').textContent=Number(myCountry.food||0).toLocaleString('fa-IR');$('#resEnergy').textContent=Number(myCountry.energy||0).toLocaleString('fa-IR');$('#resFuel').textContent=Number(myCountry.fuel||0).toLocaleString('fa-IR');$('#resRaw').textContent=Number(myCountry.raw_materials||0).toLocaleString('fa-IR');$('#resSteel').textContent=Number(myCountry.steel||0).toLocaleString('fa-IR');$('#resMachinery').textContent=Number(myCountry.machinery||0).toLocaleString('fa-IR');$('#resElectronics').textContent=Number(myCountry.electronics||0).toLocaleString('fa-IR');$('#resConsumer').textContent=Number(myCountry.consumer_goods||0).toLocaleString('fa-IR');$('#resMedicine').textContent=Number(myCountry.medicine||0).toLocaleString('fa-IR');$('#resOil').textContent=Number(myCountry.oil||0).toLocaleString('fa-IR');$('#resGas').textContent=Number(myCountry.gas||0).toLocaleString('fa-IR');$('#resUranium').textContent=Number(myCountry.uranium||0).toLocaleString('fa-IR');$('#resGold').textContent=Number(myCountry.gold||0).toLocaleString('fa-IR');$('#resDiamonds').textContent=Number(myCountry.diamonds||0).toLocaleString('fa-IR');$('#resAluminum').textContent=Number(myCountry.aluminum||0).toLocaleString('fa-IR');$('#resIron').textContent=Number(myCountry.iron||0).toLocaleString('fa-IR');$('#resCopper').textContent=Number(myCountry.copper||0).toLocaleString('fa-IR');$('#taxRate').value=Number(myCountry.tax_rate||0);$('#treasury').textContent=Number(myCountry.treasury||0).toLocaleString('fa-IR');$('#population').textContent=Number(myCountry.population||0).toLocaleString('fa-IR');$('#economy').textContent=myCountry.industry_level||1;$('#rank').textContent='—';$('#landReadiness').textContent=Number(myCountry.land_readiness||0).toLocaleString('fa-IR')+'٪';$('#airReadiness').textContent=Number(myCountry.air_readiness||0).toLocaleString('fa-IR')+'٪';$('#navalReadiness').textContent=Number(myCountry.naval_readiness||0).toLocaleString('fa-IR')+'٪'}
async function loadBulletins(){const box=$('#bulletinList');if(!box)return;try{const r=await api('/bulletins');box.innerHTML='';if(!r.bulletins.length){box.textContent='هنوز پیامی منتشر نشده است. اولین نکتهٔ کشور خودت را ثبت کن.';return}const labels={tip:'نکته',announcement:'اطلاعیه',trade:'تجارت',diplomacy:'دیپلماسی',security:'امنیت'};r.bulletins.forEach(b=>{const card=document.createElement('article');card.className='bulletin-card';const meta=document.createElement('small');meta.textContent=(labels[b.category]||'پیام')+' · '+b.country_name+' · '+(b.display_name||'فرمانده')+' · '+new Date(b.created_at).toLocaleString('fa-IR');const title=document.createElement('b');title.textContent=b.title;const body=document.createElement('p');body.textContent=b.body;card.append(meta,title,body);box.append(card)})}catch(e){box.textContent=e.message}}
$('#bulletinForm')?.addEventListener('submit',async e=>{e.preventDefault();if(!player){$('#authDialog').showModal();message('برای انتشار پیام ابتدا وارد حساب شو.');return}if(!myCountry){alert('ابتدا کشور خود را انتخاب کن؛ هر پیام با نام همان کشور منتشر می‌شود.');return}try{await api('/bulletins',{method:'POST',body:JSON.stringify({category:$('#bulletinCategory').value,title:$('#bulletinTitle').value,body:$('#bulletinBody').value})});$('#bulletinForm').reset();await loadBulletins();alert('پیام روی تابلوی جهانی منتشر شد.')}catch(err){alert(err.message)}});

const resourceLabels={treasury:'خزانه',population:'جمعیت',food:'غذا',energy:'انرژی',fuel:'سوخت',raw_materials:'مواد خام',steel:'فولاد',machinery:'ماشین‌آلات',electronics:'قطعات الکترونیکی',consumer_goods:'کالای مصرفی',medicine:'دارو',oil:'نفت',gas:'گاز',uranium:'اورانیوم',gold:'طلا',diamonds:'الماس',aluminum:'آلومینیوم',iron:'آهن',copper:'مس'};
const unitLabels={infantry:'نیروی پیاده',tank:'تانک',artillery:'توپخانه',fighter:'جنگنده',bomber:'بمب‌افکن',frigate:'ناوچه',submarine:'زیردریایی',missile:'موشک راهبردی',air_defense:'سامانه پدافند'};
const branchLabels={land:'زمینی',air:'هوایی',naval:'دریایی',missile:'موشکی',defense:'پدافندی'};
let atlasCountries=[],atlasTopologyPromise=null;
function atlasCountryFlag(c){return countryFlag(c)}
function renderAtlasList(){
 const box=$('#atlasCountryList');if(!box)return;box.innerHTML='';
 atlasCountries.forEach(c=>{
  const row=document.createElement('button');row.type='button';row.className='atlas-country-row';
  const name=document.createElement('span');name.className='atlas-country-name';name.textContent=atlasCountryFlag(c)+' '+c.name_fa;
  const status=document.createElement('span');status.className='atlas-activity '+(c.online?'online':c.owner_id?'offline':'free');status.textContent=c.activity_status;
  const level=document.createElement('small');level.textContent='توسعه صنعتی '+Number(c.industry_level||1).toLocaleString('fa-IR')+' · پژوهش '+Number(c.research_level||1).toLocaleString('fa-IR');
  row.append(name,status,level);row.addEventListener('click',()=>showAtlasCountry(c));box.append(row)
 })
}
function showAtlasCountry(c){
 const box=$('#atlasCountryDetail');if(!box)return;box.innerHTML='';
 const title=document.createElement('h3');title.textContent=atlasCountryFlag(c)+' '+c.name_fa;
 const activity=document.createElement('p');activity.className='atlas-activity '+(c.online?'online':c.owner_id?'offline':'free');activity.textContent=c.activity_status+(c.owner_name?' · '+c.owner_name:'');
 const details=document.createElement('div');details.className='atlas-detail-grid';
 [['توسعه صنعتی',c.industry_level],['پژوهش',c.research_level],['سطح ساختمان‌ها',c.building_levels],['آمادگی زمینی',c.land_readiness+'٪'],['آمادگی هوایی',c.air_readiness+'٪'],['آمادگی دریایی',c.naval_readiness+'٪']].forEach(([k,v])=>{const item=document.createElement('article');const small=document.createElement('small');small.textContent=k;const b=document.createElement('b');b.textContent=Number(v||0).toLocaleString('fa-IR');item.append(small,b);details.append(item)});
 const note=document.createElement('p');note.className='muted';note.textContent='اطلاعات منابع و تعداد دقیق یگان‌ها در گزارش خصوصی فرمانده همان کشور قرار دارد.';
 box.append(title,activity,details,note)
}
async function renderAtlasGlobe(){
 const box=$('#atlasGlobe');if(!box||!window.d3||!window.topojson)return;
 try{
  if(!atlasTopologyPromise)atlasTopologyPromise=fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json').then(x=>{if(!x.ok)throw new Error('map');return x.json()});
  const topology=await atlasTopologyPromise,collection=topojson.feature(topology,topology.objects.countries),features=collection.features;
  const width=700,height=460,projection=d3.geoOrthographic().translate([width/2,height/2]).scale(205).clipAngle(90).rotate([-15,-20,0]),path=d3.geoPath(projection);
  const byName=new Map(atlasCountries.map(c=>[mapNameKey(c.name_en),c])),aliases={'unitedstatesofamerica':'unitedstates','republicofkorea':'southkorea','korearepublicof':'southkorea','turkiye':'turkey'};
  const svg=d3.create('svg').attr('viewBox','0 0 '+width+' '+height).attr('role','img').attr('aria-label','کره زمین تعاملی وضعیت کشورها');
  svg.append('defs').append('radialGradient').attr('id','globeShade').selectAll('stop').data([{o:'0%',c:'#2d6b8b'},{o:'72%',c:'#12344d'},{o:'100%',c:'#071522'}]).join('stop').attr('offset',d=>d.o).attr('stop-color',d=>d.c);
  svg.append('circle').attr('cx',width/2).attr('cy',height/2).attr('r',205).attr('fill','url(#globeShade)').attr('stroke','#6fa8c3').attr('stroke-width',1.5);
  const sphere={type:'Sphere'},graticule=d3.geoGraticule10();
  const spherePath=svg.append('path').datum(sphere).attr('d',path).attr('fill','#143c55').attr('stroke','#79b5cf').attr('stroke-width',.7);
  const gridPath=svg.append('path').datum(graticule).attr('d',path).attr('fill','none').attr('stroke','#6d9eb5').attr('stroke-opacity',.25).attr('stroke-width',.55);
  const land=svg.append('g').selectAll('path').data(features).join('path').attr('class',f=>{let k=mapNameKey(f.properties?.name);k=aliases[k]||k;const c=byName.get(k);return 'globe-country '+(c?(c.online?'online':c.owner_id?'owned':'free'):'')}).attr('d',path).on('click',(event,f)=>{let k=mapNameKey(f.properties?.name);k=aliases[k]||k;const c=byName.get(k);if(c)showAtlasCountry(c)}).append('title').text(f=>{let k=mapNameKey(f.properties?.name);k=aliases[k]||k;const c=byName.get(k);return c?c.name_fa+' · '+c.activity_status:f.properties?.name||'کشور'});
  const paths=svg.selectAll('.globe-country');
  function redraw(){spherePath.attr('d',path);gridPath.attr('d',path);paths.attr('d',path)}
  svg.call(d3.drag().on('drag',event=>{const r=projection.rotate();projection.rotate([r[0]+event.dx*.35,r[1]-event.dy*.35,r[2]]);redraw()}));
  svg.on('wheel',event=>{event.preventDefault();projection.scale(Math.max(160,Math.min(450,projection.scale()*(event.deltaY<0?1.08:.92))));redraw()},{passive:false});
  box.replaceChildren(svg.node());
 }catch(e){box.textContent='کره زمین در دسترس نیست؛ فهرست کشورها همچنان قابل استفاده است.'}
}
async function loadAtlas(){
 const list=$('#atlasCountryList');if(!list)return;
 try{
  const r=await api('/world/atlas');atlasCountries=r.countries||[];
  $('#atlasUpdated').textContent='آخرین به‌روزرسانی: '+new Date(r.updated_at).toLocaleTimeString('fa-IR');
  renderAtlasList();await renderAtlasGlobe();
  const map=$('#atlasMap');
  if(window.d3&&window.topojson){
   if(!atlasTopologyPromise)atlasTopologyPromise=fetch('https://cdn.jsdelivr.net/npm/world-atlas@2/countries-50m.json').then(x=>{if(!x.ok)throw new Error('map');return x.json()});
   const topology=await atlasTopologyPromise,collection=topojson.feature(topology,topology.objects.countries),features=collection.features,width=1000,height=500;
   const projection=d3.geoNaturalEarth1().fitExtent([[12,12],[width-12,height-12]],collection),path=d3.geoPath(projection);
   const byName=new Map(atlasCountries.map(c=>[mapNameKey(c.name_en),c]));
   const aliases={'unitedstatesofamerica':'unitedstates','republicofkorea':'southkorea','korearepublicof':'southkorea','turkiye':'turkey'};
   const svg=d3.create('svg').attr('viewBox','0 0 '+width+' '+height).attr('role','img').attr('aria-label','اطلس تعاملی وضعیت کشورها');
   const mapLayer=svg.append('g');
   mapLayer.selectAll('path').data(features).join('path')
    .attr('class',f=>{let k=mapNameKey(f.properties?.name);k=aliases[k]||k;const c=byName.get(k);return 'world-country '+(c?(c.online?'is-online':c.owner_id?'is-owned':'is-selectable'):'')})
    .attr('d',path).style('cursor',f=>{let k=mapNameKey(f.properties?.name);k=aliases[k]||k;return byName.has(k)?'pointer':'default'})
    .on('click',(event,f)=>{let k=mapNameKey(f.properties?.name);k=aliases[k]||k;const c=byName.get(k);if(c)showAtlasCountry(c)})
    .append('title').text(f=>{let k=mapNameKey(f.properties?.name);k=aliases[k]||k;const c=byName.get(k);return c?c.name_fa+' · '+c.activity_status:f.properties?.name||'کشور'});
   svg.call(d3.zoom().scaleExtent([1,8]).on('zoom',event=>mapLayer.attr('transform',event.transform)));
   map.replaceChildren(svg.node());
  }else map.textContent='کتابخانه نقشه بارگذاری نشد؛ فهرست کشورها همچنان در دسترس است.';
  if(atlasCountries.length)showAtlasCountry(atlasCountries[0]);
 }catch(e){list.textContent=e.message;$('#atlasMap').textContent='دریافت نقشه و وضعیت کشورها ناموفق بود.'}
}
async function loadDailyReport(){
 const box=$('#dailyReport');if(!box)return;
 if(!player||!myCountry){box.textContent='برای مشاهده گزارش خصوصی، وارد حساب شو و کشور خود را انتخاب کن.';return}
 box.textContent='در حال تهیه گزارش امروز...';
 try{
  const r=await api('/reports/daily/mine'),d=r.today,e=d.economy||{};box.innerHTML='';
  const head=document.createElement('div');head.className='daily-report-head';const h=document.createElement('h3');h.textContent='گزارش روزانه '+d.country.name_fa;const date=document.createElement('small');date.textContent='تاریخ: '+new Date(d.created_at).toLocaleString('fa-IR');head.append(h,date);box.append(head);
  const resources=document.createElement('div');resources.className='daily-resource-grid';
  Object.entries(resourceLabels).forEach(([key,label])=>{const item=document.createElement('article');const small=document.createElement('small');small.textContent=label;const b=document.createElement('b');b.textContent=Number(e[key]||0).toLocaleString('fa-IR');item.append(small,b);resources.append(item)});
  box.append(resources);
  const deposits=document.createElement('div');deposits.className='daily-subsection';const dh=document.createElement('h4');dh.textContent='ذخایر معدنی و تولید';deposits.append(dh);
  if(!d.deposits.length){const p=document.createElement('p');p.textContent='ذخیره معدنی ثبت نشده است.';deposits.append(p)}
  d.deposits.forEach(x=>{const p=document.createElement('p');p.textContent=(resourceLabels[x.resource_type]||x.resource_type)+' · ذخیره '+Number(x.reserve).toLocaleString('fa-IR')+' · تولید هر نوبت '+Number(x.production_per_turn).toLocaleString('fa-IR');deposits.append(p)});box.append(deposits);
  const army=document.createElement('div');army.className='daily-subsection';const ah=document.createElement('h4');ah.textContent='ترکیب نیروهای نظامی';army.append(ah);
  if(!d.units.length){const p=document.createElement('p');p.textContent='یگانی ثبت نشده است.';army.append(p)}
  d.units.forEach(u=>{const p=document.createElement('p');p.textContent=(unitLabels[u.unit_type]||u.unit_type)+' · '+(branchLabels[u.branch]||u.branch)+' · '+Number(u.quantity).toLocaleString('fa-IR')+' یگان';army.append(p)});box.append(army);
  const build=document.createElement('div');build.className='daily-subsection';const bh=document.createElement('h4');bh.textContent='توسعه و ساختمان‌ها';build.append(bh);
  const bp=document.createElement('p');bp.textContent='توسعه صنعتی: '+Number(e.industry_level||1).toLocaleString('fa-IR')+' · پژوهش: '+Number(e.research_level||1).toLocaleString('fa-IR')+' · درآمد هر نوبت: '+Number(e.income_per_turn||0).toLocaleString('fa-IR')+' · هزینه هر نوبت: '+Number(e.expenses_per_turn||0).toLocaleString('fa-IR');build.append(bp);
  d.buildings.forEach(x=>{const p=document.createElement('p');p.textContent=x.building_type+' · سطح '+Number(x.level).toLocaleString('fa-IR');build.append(p)});box.append(build);
  const hist=$('#dailyReportHistory');hist.innerHTML='';const title=document.createElement('h4');title.textContent='گزارش‌های ثبت‌شده در هفت روز اخیر';hist.append(title);
  r.history.forEach(x=>{const p=document.createElement('p');p.textContent=new Date(x.report_date).toLocaleDateString('fa-IR')+' · آخرین ثبت '+new Date(x.created_at).toLocaleTimeString('fa-IR');hist.append(p)});
 }catch(e){box.textContent=e.message}
}
$('#refreshAtlas')?.addEventListener('click',loadAtlas);
$('#refreshDailyReport')?.addEventListener('click',loadDailyReport);
async function loadEconomyOverview(){
 const box=$('#resourceDeposits'),summary=$('#incomeSummary'),tax=$('#taxRate'),saveTax=$('#saveTax'),investButtons=document.querySelectorAll('[data-invest]'),publicMode=!player||!myCountry;
 try{
  const r=await api(publicMode?'/public/economy/overview':'/economy/overview');
  if(publicMode){
   const e=r.economy||{},fields={food:'resFood',energy:'resEnergy',fuel:'resFuel',raw_materials:'resRaw',steel:'resSteel',machinery:'resMachinery',electronics:'resElectronics',consumer_goods:'resConsumer',medicine:'resMedicine',oil:'resOil',gas:'resGas',uranium:'resUranium',gold:'resGold',diamonds:'resDiamonds',aluminum:'resAluminum',iron:'resIron',copper:'resCopper'};
   for(const [key,id] of Object.entries(fields))$('#'+id).textContent=Number(e[key]||0).toLocaleString('fa-IR');
   summary.textContent='نمای کلی اقتصاد '+Number(e.country_count||0).toLocaleString('fa-IR')+' کشور · مجموع خزانه: '+Number(e.treasury||0).toLocaleString('fa-IR')+' اعتبار · درآمد ثبت‌شده: '+Number(e.income_per_turn||0).toLocaleString('fa-IR')+' · هزینه: '+Number(e.expenses_per_turn||0).toLocaleString('fa-IR')+' · میانگین مالیات: '+Number(e.average_tax_rate||0).toLocaleString('fa-IR')+'٪';
   box.innerHTML='';const names={oil:'نفت',gas:'گاز',uranium:'اورانیوم',gold:'طلا',diamonds:'الماس',aluminum:'آلومینیوم',iron:'آهن',copper:'مس'};
   if(!r.deposits?.length)box.textContent='هنوز ذخیره معدنی ثبت نشده است.';
   (r.deposits||[]).forEach(d=>{const row=document.createElement('div');row.className='deposit-row';const label=document.createElement('span');label.textContent=(names[d.resource_type]||d.resource_type)+' · ذخیره جهانی: '+Number(d.reserve).toLocaleString('fa-IR');const rate=document.createElement('b');rate.textContent='تولید هر نوبت: '+Number(d.production_per_turn).toLocaleString('fa-IR');row.append(label,rate);box.append(row)});
   tax.disabled=true;saveTax.disabled=true;investButtons.forEach(b=>b.disabled=true);return;
  }
  myCountry={...myCountry,...r.economy};renderStats();
  summary.textContent='درآمد هر نوبت: '+Number(r.economy.income_per_turn||0).toLocaleString('fa-IR')+' اعتبار · هزینهٔ هر نوبت: '+Number(r.economy.expenses_per_turn||0).toLocaleString('fa-IR')+' اعتبار · مالیات: '+Number(r.economy.tax_rate||0).toLocaleString('fa-IR')+'٪';
  box.innerHTML='';const names={oil:'نفت',gas:'گاز',uranium:'اورانیوم',gold:'طلا',diamonds:'الماس',aluminum:'آلومینیوم',iron:'آهن',copper:'مس'};
  if(!r.deposits.length)box.textContent='برای این کشور ذخیرهٔ معدنی ثبت نشده است.';
  r.deposits.forEach(d=>{const row=document.createElement('div');row.className='deposit-row';const label=document.createElement('span');label.textContent=(names[d.resource_type]||d.resource_type)+' · ذخیرهٔ باقی‌مانده: '+Number(d.reserve).toLocaleString('fa-IR');const rate=document.createElement('b');rate.textContent='تولید هر نوبت: '+Number(d.production_per_turn).toLocaleString('fa-IR');row.append(label,rate);box.append(row)});
  tax.disabled=false;saveTax.disabled=false;investButtons.forEach(b=>b.disabled=false);
 }catch(e){summary.textContent='خطای دریافت اطلاعات اقتصاد: '+e.message}
}
async function loadMilitaryUnits(){
 const box=$('#militaryUnits'),catalogBox=$('#militaryCatalog');if(!box||!catalogBox)return;const publicMode=!player||!myCountry;
 try{
  const r=await api(publicMode?'/public/military/units':'/military/units');box.innerHTML='';catalogBox.innerHTML='';
  const names={infantry:'نیروی پیاده',tank:'تانک',artillery:'توپخانه',fighter:'جنگنده',bomber:'بمب‌افکن',frigate:'ناوچه',submarine:'زیردریایی',missile:'موشک راهبردی',air_defense:'سامانه پدافند'},branches={land:'زمینی',air:'هوایی',naval:'دریایی',missile:'موشکی',defense:'پدافندی'};
  r.units.forEach(u=>{const row=document.createElement('div');row.className='unit-row';const label=document.createElement('span');label.textContent=(names[u.unit_type]||u.unit_type)+' · '+(branches[u.branch]||u.branch);const qty=document.createElement('b');qty.textContent=Number(u.quantity).toLocaleString('fa-IR')+' یگان';row.append(label,qty);box.append(row)});
  if(!r.units.length)box.textContent=publicMode?'هنوز یگانی در جهان ثبت نشده است.':'هنوز یگانی برای این کشور ثبت نشده است.';
  if(publicMode){const note=document.createElement('p');note.className='muted';note.textContent='آمار عمومی جهان است؛ برای خرید یا ارتقا باید وارد حساب شوی و کشور داشته باشی.';box.prepend(note)}
  const select=$('#militaryItem'),old=select.value;select.innerHTML='';
  r.catalog.forEach(item=>{const option=document.createElement('option');option.value=item.unit_type;option.textContent=item.label+' · '+Number(item.price).toLocaleString('fa-IR')+' اعتبار';select.append(option);const card=document.createElement('article');card.className='equipment-card';const title=document.createElement('b');title.textContent=item.label;const cost=document.createElement('small');cost.textContent='اعتبار '+item.price+' · فولاد '+item.steel+' · الکترونیک '+item.electronics+' · سوخت '+item.fuel;const power=document.createElement('span');power.textContent='قدرت رزمی '+item.power+' · نگهداری '+item.maintenance+' در هر نوبت';card.append(title,cost,power);catalogBox.append(card)});
  if([...select.options].some(o=>o.value===old))select.value=old;$('#buyMilitaryItem').disabled=publicMode;document.querySelectorAll('[data-military]').forEach(b=>b.disabled=publicMode);
 }catch(e){box.textContent='خطای دریافت اطلاعات نظامی: '+e.message;catalogBox.textContent=e.message}
}
$('#buyMilitaryItem')?.addEventListener('click',async()=>{if(!player){$('#authDialog').showModal();return}if(!myCountry){alert('برای خرید، ابتدا یک کشور انتخاب کن.');return}const quantity=Number($('#militaryQuantity').value);try{const r=await api('/military/purchase',{method:'POST',body:JSON.stringify({unit_type:$('#militaryItem').value,quantity})});alert('خرید انجام شد. هزینه: '+Number(r.cost.treasury).toLocaleString('fa-IR')+' اعتبار.');await loadMilitaryUnits();await loadWorld();await loadEconomyOverview()}catch(e){alert(e.message)}});
async function renderMarket(){
 const box=$('#marketOffers'),publicMode=!player||!myCountry;
 try{
  const r=await api(publicMode?'/public/trade/offers':'/trade/offers');box.innerHTML='';
  if(!r.offers.length){box.textContent='فعلاً پیشنهادی برای معامله وجود ندارد.';return}
  r.offers.forEach(o=>{const row=document.createElement('div');row.className='offer-row';const info=document.createElement('span');info.textContent=o.seller_country+' · '+({food:'غذا',energy:'انرژی',fuel:'سوخت',raw_materials:'مواد خام',steel:'فولاد',machinery:'ماشین‌آلات',electronics:'قطعات الکترونیکی',consumer_goods:'کالای مصرفی',medicine:'دارو',oil:'نفت',gas:'گاز',uranium:'اورانیوم',gold:'طلا',diamonds:'الماس',aluminum:'آلومینیوم',iron:'آهن',copper:'مس'}[o.resource_type])+' · مقدار '+Number(o.quantity).toLocaleString('fa-IR')+' · قیمت واحد '+Number(o.unit_price).toLocaleString('fa-IR');
   const btn=document.createElement('button');btn.className='secondary';btn.textContent='خرید';btn.disabled=publicMode;btn.onclick=async()=>{if(!player){$('#authDialog').showModal();return}if(!myCountry){alert('برای خرید، ابتدا یک کشور انتخاب کن.');return}try{await api('/trade/offers/'+o.id+'/buy',{method:'POST',body:'{}'});alert('معامله انجام شد.');await renderMarket();await loadWorld()}catch(e){alert(e.message)}};row.append(info,btn);box.append(row)});
  if(publicMode){const note=document.createElement('p');note.className='muted';note.textContent='مشاهده بازار آزاد است؛ خرید و فروش به حساب و کشور نیاز دارد.';box.prepend(note)}
 }catch(e){box.textContent=e.message}
}
function loadDiplomacyTargets(){
 const select=$('#diplomacyTarget');if(!select)return;const old=select.value;select.innerHTML='';
 const eligible=countries.filter(c=>c.owner_id&&(!myCountry||Number(c.id)!==Number(myCountry.id)));
 if(!eligible.length){const opt=document.createElement('option');opt.value='';opt.textContent='کشور فرمانده‌دار دیگری در دسترس نیست';select.append(opt);return}
 const first=document.createElement('option');first.value='';first.textContent='کشور مقصد را انتخاب کن';select.append(first);
 eligible.forEach(c=>{const opt=document.createElement('option');opt.value=String(c.id);opt.textContent=c.name_fa+(c.owner_name?' · '+c.owner_name:'');select.append(opt)});
 if([...select.options].some(o=>o.value===old))select.value=old;
}
async function loadTreaties(){
 loadDiplomacyTargets();const box=$('#treatyList');if(!player){box.textContent='برای ارسال و مشاهده پیشنهادهای دیپلماتیک وارد حساب شو؛ فهرست کشورها بدون ورود قابل انتخاب است.';return}
 try{const r=await api('/diplomacy');box.innerHTML='';if(!r.treaties.length){box.textContent='هنوز پیشنهادی ثبت نشده است.';return}
  r.treaties.forEach(t=>{const row=document.createElement('div');row.className='offer-row';const info=document.createElement('span');const typeNames={trade:'تجاری',alliance:'ائتلاف',non_aggression:'عدم تعرض',peace:'صلح',sanction:'تحریم تجاری'},statusNames={pending:'در انتظار پاسخ',accepted:'پذیرفته‌شده',rejected:'ردشده'};
   const message=t.terms?.message?' · پیام: '+t.terms.message:'';info.textContent=t.proposer_name+' ← '+t.target_name+' · '+(typeNames[t.treaty_type]||t.treaty_type)+' · '+(statusNames[t.status]||t.status)+message;row.append(info);
   if(myCountry&&Number(t.target_country_id)===Number(myCountry.id)&&t.status==='pending'){for(const status of ['accepted','rejected']){const btn=document.createElement('button');btn.className='secondary';btn.textContent=status==='accepted'?'پذیرش':'رد';btn.onclick=async()=>{try{await api('/diplomacy/'+t.id+'/respond',{method:'POST',body:JSON.stringify({status})});await loadTreaties()}catch(e){alert(e.message)}};row.append(btn)}}box.append(row)
  })
 }catch(e){box.textContent=e.message}
}
async function loadMessages(){const box=$('#chatMessages');if(!player){box.textContent='برای مشاهده و ارسال پیام وارد حساب شو.';return}try{const r=await api('/messages');box.innerHTML='';if(!r.messages.length){box.textContent='هنوز پیامی ثبت نشده است.';return}r.messages.forEach(m=>{const row=document.createElement('p');const who=document.createElement('b');who.textContent=(m.display_name||m.username)+': ';const body=document.createElement('span');body.textContent=m.body;row.append(who,body);box.append(row)});box.scrollTop=box.scrollHeight}catch(e){box.textContent=e.message}}
$('#chatForm').onsubmit=async e=>{e.preventDefault();if(!player){$('#authDialog').showModal();return}const body=$('#chatInput').value.trim();if(!body)return;try{await api('/messages',{method:'POST',body:JSON.stringify({body,channel:'global'})});$('#chatInput').value='';await loadMessages()}catch(err){alert(err.message)}};
function renderEvents(){const html=events.length?events.map(x=>'<p></p>').join(''):'<p class="muted">هنوز رویدادی ثبت نشده است.</p>';$('#events').innerHTML=html;$('#reportList').innerHTML=html;[...$('#events').querySelectorAll('p'),...$('#reportList').querySelectorAll('p')].forEach((p,i)=>{p.textContent=events[i]||'هنوز رویدادی ثبت نشده است.'})}
$$('.tab').forEach(b=>b.addEventListener('click',()=>{showTab(b.dataset.tab);if(b.dataset.tab==='economy'){renderMarket();loadEconomyOverview()}if(b.dataset.tab==='military'){loadWars();loadMilitaryUnits()}if(b.dataset.tab==='diplomacy'){loadDiplomacyTargets();loadTreaties()}if(b.dataset.tab==='overview')loadBulletins();if(b.dataset.tab==='atlas'){loadAtlas();loadDailyReport()}if(b.dataset.tab==='admin')loadAdmin();if(b.dataset.tab==='reports'){loadMessages();loadWorldEvents()}if(b.dataset.tab==='leaderboard'){loadLeaderboard();loadLiveLeaderboard();}if(b.dataset.tab==='diplomacy')loadTreaties()}));function showTab(id){$$('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===id));$$('.panel').forEach(p=>p.classList.toggle('active',p.id===id))}
$$('[data-goto]').forEach(b=>b.addEventListener('click',()=>showTab(b.dataset.goto)));
$('#authBtn').onclick=async()=>{if(player){if(confirm('از حساب کاربری خارج شوی؟')){token='';player=null;myCountry=null;localStorage.removeItem('wwgd-token');authUI();await loadWorld()}else $('#profileBtn').click();return}$('#authDialog').showModal()};
$('#closeAuth').onclick=()=>$('#authDialog').close();
async function auth(mode){const f=new FormData($('#authForm'));const body={username:f.get('username'),password:f.get('password'),display_name:f.get('display_name'),phone:f.get('phone'),admin_key:f.get('admin_key')};try{const r=await api('/auth/'+mode,{method:'POST',body:JSON.stringify(body)});token=r.token;player=r.player;localStorage.setItem('wwgd-token',token);$('#authDialog').close();authUI();await loadWorld();events.unshift('ورود موفق: '+(player.display_name||player.username));renderEvents()}catch(e){message(e.message)}}
$('#loginBtn').onclick=()=>auth('login');$('#registerBtn').onclick=()=>auth('register');
$('#requestPhoneCode').onclick=async()=>{try{const r=await api('/auth/request-code',{method:'POST',body:JSON.stringify({phone:$('#phoneLogin').value,display_name:$('#phoneDisplayName').value})});message(r.message+' مهلت: ۱۰ دقیقه.');}catch(e){message(e.message)}};
$('#verifyPhoneCode').onclick=async()=>{try{const r=await api('/auth/verify-code',{method:'POST',body:JSON.stringify({phone:$('#phoneLogin').value,code:$('#phoneCode').value})});token=r.token;player=r.player;localStorage.setItem('wwgd-token',token);$('#authDialog').close();authUI();await loadWorld();await loadAdmin();}catch(e){message(e.message)}};

async function loadLoginCodes(){
 const box=$('#loginCodes');if(!box||!player||player.role!=='admin')return;
 try{const r=await api('/admin/login-codes');box.innerHTML='';if(!r.codes.length){box.textContent='درخواست ورود فعالی وجود ندارد.';return}
 r.codes.forEach(c=>{const row=document.createElement('div');row.className='offer-row';const info=document.createElement('span');info.textContent=c.phone+' · '+(c.display_name||'بازیکن')+' · پایان اعتبار: '+new Date(c.expires_at).toLocaleTimeString('fa-IR');const code=document.createElement('b');code.textContent=c.code_value;code.dir='ltr';code.style.letterSpacing='3px';const revoke=document.createElement('button');revoke.className='secondary';revoke.textContent='باطل کردن';revoke.onclick=async()=>{try{await api('/admin/login-codes/'+c.id+'/revoke',{method:'POST',body:'{}'});await loadLoginCodes()}catch(e){alert(e.message)}};row.append(info,code,revoke);box.append(row)});
 }catch(e){box.textContent=e.message}
}
async function loadAdminWars(){
 const box=$('#adminWars');if(!box)return;
 try{const r=await api('/admin/wars');box.innerHTML='';if(!r.wars.length){box.textContent='جنگ باز یا در انتظاری وجود ندارد.';return}
 r.wars.forEach(w=>{const row=document.createElement('div');row.className='offer-row';const info=document.createElement('span');info.textContent='#'+w.id+' · '+w.attacker_name+' ← '+w.defender_name+' · '+(w.status==='active'?'در جریان':'در انتظار پاسخ')+' · دور '+w.round_no+'/۳ · '+w.attacker_points+' - '+w.defender_points;const b=document.createElement('button');b.className='secondary';b.textContent='پایان دادن به جنگ';b.onclick=async()=>{if(!confirm('این جنگ خاتمه یابد؟'))return;try{await api('/admin/wars/'+w.id+'/end',{method:'POST',body:'{}'});await loadAdminWars()}catch(e){alert(e.message)}};row.append(info,b);box.append(row)})
 }catch(e){box.textContent=e.message}
}
$('#refreshAdminWars')?.addEventListener('click',loadAdminWars);
async function loadAdminPlayers(){
 const box=$('#adminPlayers');if(!box)return;
 try{const r=await api('/admin/players');box.innerHTML='';if(!r.players.length){box.textContent='بازیکنی ثبت نشده است.';return}
 r.players.forEach(p=>{const row=document.createElement('div');row.className='offer-row';const info=document.createElement('span');info.textContent='#'+p.id+' · '+(p.display_name||p.username)+' · '+(p.phone||'بدون تلفن')+' · '+(p.country_name||'بدون کشور')+' · '+(p.is_banned?'مسدود':'فعال');row.append(info);if(p.role==='player'){const b=document.createElement('button');b.className='secondary';b.textContent=p.is_banned?'رفع مسدودی':'مسدودسازی';b.onclick=async()=>{try{await api('/admin/players/'+p.id+'/ban',{method:'PUT',body:JSON.stringify({banned:!p.is_banned})});await loadAdminPlayers()}catch(e){alert(e.message)}};row.append(b)}box.append(row)});
 }catch(e){box.textContent=e.message}
}
async function loadAdminCountries(){
 const box=$('#adminCountries');if(!box)return;
 try{const r=await api('/admin/countries');box.innerHTML='';r.countries.forEach(c=>{const row=document.createElement('div');row.className='offer-row';const info=document.createElement('span');info.textContent='#'+c.id+' · '+c.name_fa+' · مالک: '+(c.owner_name||'آزاد')+' · خزانه: '+Number(c.treasury||0).toLocaleString('fa-IR');row.append(info);box.append(row)})}catch(e){box.textContent=e.message}
}
async function loadAdminMessages(){
 const box=$('#adminMessages');if(!box)return;
 try{const r=await api('/admin/messages');box.innerHTML='';if(!r.messages.length){box.textContent='پیامی برای مدیریت وجود ندارد.';return}
 r.messages.forEach(m=>{const row=document.createElement('div');row.className='offer-row';const info=document.createElement('span');info.textContent='#'+m.id+' · '+(m.display_name||m.username)+' · '+m.body;const b=document.createElement('button');b.className='secondary';b.textContent='حذف پیام';b.onclick=async()=>{try{await api('/admin/messages/'+m.id,{method:'DELETE'});await loadAdminMessages()}catch(e){alert(e.message)}};row.append(info,b);box.append(row)})
 }catch(e){box.textContent=e.message}
}
$('#refreshAdminPlayers')?.addEventListener('click',loadAdminPlayers);
$('#refreshAdminCountries')?.addEventListener('click',loadAdminCountries);
$('#refreshAdminMessages')?.addEventListener('click',loadAdminMessages);
$('#adminAdjustResource')?.addEventListener('click',async()=>{const country=Number($('#adminCountryId').value),amount=Number($('#adminResourceAmount').value);if(!$('#adminResourceAmount').value.trim()||!Number.isInteger(country)||country<1||country>30||!Number.isSafeInteger(amount)||amount<0){alert('شناسه کشور و مقدار معتبر وارد کن.');return}try{await api('/admin/countries/'+country+'/resources',{method:'PUT',body:JSON.stringify({resource:$('#adminResource').value,mode:$('#adminResourceMode').value,amount})});await loadAdminCountries();alert('منبع کشور به‌روزرسانی شد.')}catch(e){alert(e.message)}});
$('#adminSetOwner')?.addEventListener('click',async()=>{const country=Number($('#adminOwnerCountry').value),playerId=Number($('#adminOwnerPlayer').value);if(!$('#adminOwnerPlayer').value.trim()||!Number.isInteger(country)||country<1||country>30||!Number.isInteger(playerId)||playerId<0){alert('شناسه کشور و بازیکن را وارد کن؛ صفر یعنی آزادسازی.');return}try{await api('/admin/countries/'+country+'/owner',{method:'PUT',body:JSON.stringify({player_id:playerId||null})});await loadAdminCountries();await loadWorld();alert('مالکیت کشور به‌روزرسانی شد.')}catch(e){alert(e.message)}});
$('#saveTurnInterval')?.addEventListener('click',async()=>{try{const r=await api('/admin/settings',{method:'PUT',body:JSON.stringify({turn_interval_minutes:Number($('#turnInterval').value)})});alert('فاصله نوبت‌ها روی '+r.settings.turn_interval_minutes+' دقیقه تنظیم شد.')}catch(e){alert(e.message)}});
$('#sendAnnouncement')?.addEventListener('click',async()=>{try{await api('/admin/events',{method:'POST',body:JSON.stringify({title:$('#announcementTitle').value,body:$('#announcementBody').value})});$('#announcementTitle').value='';$('#announcementBody').value='';await loadWorldEvents();alert('اعلان برای همه منتشر شد.')}catch(e){alert(e.message)}});
async function loadAdmin(){if(!player||player.role!=='admin')return;try{const s=await api('/admin/overview');$('#adminStats').textContent='بازیکنان: '+s.players+' · مسدود: '+s.banned_players+' · کشورهای انتخاب‌شده: '+s.claimed+' · جنگ فعال: '+s.active_wars+' · فاصله نوبت: '+s.turn_interval_minutes+' دقیقه · وضعیت: '+s.world_status;$('#turnInterval').value=String(s.turn_interval_minutes||60);await Promise.all([loadLoginCodes(),loadAdminPlayers(),loadAdminCountries(),loadAdminMessages(),loadAdminWars()])}catch(e){$('#adminStats').textContent=e.message}}
$('#refreshLoginCodes')?.addEventListener('click',loadLoginCodes);
setInterval(()=>{if(player&&player.role==='admin'&&$('#admin').classList.contains('active'))loadLoginCodes()},10000);
$('#runTick').onclick=async()=>{if(!confirm('نوبت اقتصادی جهان اجرا شود؟'))return;try{const r=await api('/admin/tick',{method:'POST',body:'{}'});alert('نوبت اجرا شد؛ کشورهای به‌روزشده: '+r.countries_updated);await loadAdmin()}catch(e){alert(e.message)}};
$('#saveWorldStart').onclick=async()=>{const value=$('#worldStartAt').value;if(!value){alert('تاریخ و ساعت را انتخاب کن.');return}try{const r=await api('/admin/schedule',{method:'POST',body:JSON.stringify({start_at:new Date(value).toISOString()})});alert('زمان آغاز ذخیره شد: '+new Date(r.world.start_at).toLocaleString('fa-IR'))}catch(e){alert(e.message)}};
document.querySelectorAll('[data-world]').forEach(b=>b.onclick=async()=>{try{const r=await api('/admin/world',{method:'POST',body:JSON.stringify({status:b.dataset.world})});alert('وضعیت جهان: '+r.world.status);await loadWorld();await loadAdmin();await loadMessages()}catch(e){alert(e.message)}});
$('#saveTax').onclick=async()=>{if(!player||!myCountry){alert('ابتدا وارد حساب شو و کشور انتخاب کن.');return}try{await api('/economy/tax',{method:'POST',body:JSON.stringify({tax_rate:Number($('#taxRate').value)})});await loadWorld();alert('نرخ مالیات ذخیره شد.')}catch(e){alert(e.message)}};
$('#createOffer').onclick=async()=>{if(!player||!myCountry){alert('ابتدا وارد حساب شو و کشور انتخاب کن.');return}try{await api('/trade/offers',{method:'POST',body:JSON.stringify({resource_type:$('#tradeResource').value,quantity:Number($('#tradeQuantity').value),unit_price:Number($('#tradePrice').value)})});$('#tradeQuantity').value='';$('#tradePrice').value='';await renderMarket();await loadWorld();alert('پیشنهاد فروش ثبت شد.')}catch(e){alert(e.message)}};
document.querySelectorAll('[data-invest]').forEach(b=>b.onclick=async()=>{if(!player){$('#authDialog').showModal();return}if(!myCountry){alert('برای سرمایه‌گذاری، ابتدا یک کشور انتخاب کن.');return}try{await api('/economy/invest',{method:'POST',body:JSON.stringify({kind:b.dataset.invest})});await loadWorld();await loadEconomyOverview();alert('سرمایه‌گذاری با موفقیت انجام شد.')}catch(e){alert(e.message)}});
document.querySelectorAll('[data-military]').forEach(b=>b.onclick=async()=>{if(!player){$('#authDialog').showModal();return}if(!myCountry){alert('برای ارتقای نیرو، ابتدا یک کشور انتخاب کن.');return}try{const r=await api('/military/upgrade',{method:'POST',body:JSON.stringify({branch:b.dataset.military})});await loadWorld();alert('آمادگی نیرو افزایش یافت. هزینه: '+Number(r.cost).toLocaleString('fa-IR'));}catch(e){alert(e.message)}});$('#profileBtn').onclick=()=>{if(!player){$('#authDialog').showModal();return}pendingAvatarData='';$('#profileName').value=player.display_name||player.username;$('#profileMessage').textContent='';const preview=$('#avatarPreview');if(player.avatar_url){preview.src=player.avatar_url;preview.hidden=false}else{preview.hidden=true;preview.removeAttribute('src')}$('#avatarFile').value='';$('#profileDialog').showModal()};
$('#closeProfile').onclick=()=>$('#profileDialog').close();
$('#avatarFile').onchange=()=>{const file=$('#avatarFile').files[0];if(!file)return;if(file.size>1024*1024){$('#profileMessage').textContent='حجم تصویر باید حداکثر ۱ مگابایت باشد.';$('#avatarFile').value='';return}const reader=new FileReader();reader.onload=()=>{pendingAvatarData=String(reader.result||'');$('#avatarPreview').src=pendingAvatarData;$('#avatarPreview').hidden=false};reader.onerror=()=>{$('#profileMessage').textContent='خواندن تصویر ناموفق بود.'};reader.readAsDataURL(file)};
$('#saveProfile').onclick=async()=>{const name=$('#profileName').value.trim();if(name.length<2||name.length>80){$('#profileMessage').textContent='نام نمایشی باید بین ۲ تا ۸۰ نویسه باشد.';return}try{let r=await api('/profile',{method:'PUT',body:JSON.stringify({display_name:name})});player=r.player;if(pendingAvatarData){r=await api('/profile/avatar',{method:'PUT',body:JSON.stringify({avatar_data:pendingAvatarData})});player=r.player}authUI();$('#profileDialog').close();}catch(e){$('#profileMessage').textContent=e.message}};
document.querySelectorAll('[data-treaty]').forEach(b=>b.addEventListener('click',async()=>{if(!player){$('#authDialog').showModal();return}if(!myCountry){alert('برای ارسال پیشنهاد، ابتدا یک کشور انتخاب کن.');return}const target=Number($('#diplomacyTarget').value);if(!Number.isInteger(target)||target<1){alert('کشور مقصد را از فهرست انتخاب کن.');return}try{const message=$('#diplomacyMessage').value.trim();await api('/diplomacy/propose',{method:'POST',body:JSON.stringify({target_country_id:target,treaty_type:b.dataset.treaty,message})});$('#diplomacyMessage').value='';alert('پیشنهاد دیپلماتیک ثبت شد.');await loadTreaties();await loadWorldEvents()}catch(e){alert(e.message)}}));

const selectedFrontUnits={};
async function loadWarFront(warId,silent=false){
 const box=$('#warFront-'+warId);if(!box)return;
 try{
  const r=await api('/wars/'+warId+'/front');if(r.war.status!=='active'){box.textContent='این جبهه پایان یافته است.';return}
  box.innerHTML='';const head=document.createElement('div');head.className='front-head';
  const title=document.createElement('b');title.textContent='نقشه زنده جبهه · '+r.war.attacker_name+' در برابر '+r.war.defender_name;
  const refresh=document.createElement('button');refresh.type='button';refresh.className='secondary';refresh.textContent='تازه‌سازی';refresh.onclick=()=>loadWarFront(warId);head.append(title,refresh);box.append(head);
  const status=document.createElement('p');status.className='front-status';const selected=selectedFrontUnits[warId],selectedUnit=(r.units||[]).find(u=>Number(u.id)===Number(selected));
  status.textContent=selectedUnit?'یگان انتخاب‌شده: '+selectedUnit.unit_type+'؛ خانه مقصد یا یگان دشمن را لمس کن.':'برای انتخاب یگان خودت، خانه دارای نشان آبی را لمس کن؛ سپس مقصد را انتخاب کن.';box.append(status);
  const legend=document.createElement('div');legend.className='front-legend';legend.textContent='آبی: نیروهای شما · قرمز: نیروهای دشمن · نشان طلایی: هدف راهبردی · حرکت حداکثر ۲ خانه';box.append(legend);
  const grid=document.createElement('div');grid.className='front-grid';grid.setAttribute('role','grid');
  const objectives=r.objectives||[],units=r.units||[],branchName={land:'زمینی',air:'هوایی',naval:'دریایی',missile:'موشکی',defense:'پدافند'};
  for(let y=1;y<=10;y++)for(let x=1;x<=10;x++){
   const cell=document.createElement('button');cell.type='button';cell.className='front-cell';cell.setAttribute('aria-label','خانه '+x+','+y);
   const objective=objectives.find(o=>Number(o.x)===x&&Number(o.y)===y),at=units.filter(u=>Number(u.x)===x&&Number(u.y)===y);
   if(objective){cell.classList.add('front-objective');const ob=document.createElement('small');ob.textContent=objective.label;cell.append(ob);if(objective.controller_country_id)cell.classList.add(Number(objective.controller_country_id)===Number(r.my_country_id)?'objective-mine':'objective-enemy')}
   if(at.length){cell.classList.add(at.some(u=>Number(u.country_id)===Number(r.my_country_id))?'front-friendly':'front-hostile');const marker=document.createElement('span');marker.className='front-marker';marker.textContent=at.map(u=>(branchName[u.branch]||u.branch).slice(0,1)+' '+Number(u.strength).toLocaleString('fa-IR')).join(' / ');cell.append(marker)}
   cell.onclick=async()=>{
    const picked=selectedFrontUnits[warId],own=units.find(u=>Number(u.id)===Number(picked));
    if(!own){const mine=at.find(u=>Number(u.country_id)===Number(r.my_country_id));if(mine){selectedFrontUnits[warId]=mine.id;loadWarFront(warId,true)}else if(at.length)alert('این یگان متعلق به کشور مقابل است.');return}
    const enemy=at.find(u=>Number(u.country_id)!==Number(r.my_country_id));
    try{if(enemy){const out=await api('/wars/'+warId+'/front/attack',{method:'POST',body:JSON.stringify({unit_id:own.id,target_unit_id:enemy.id})});alert(out.message+' میزان خسارت: '+out.damage)}else{const out=await api('/wars/'+warId+'/front/move',{method:'POST',body:JSON.stringify({unit_id:own.id,x,y})});alert(out.message)}delete selectedFrontUnits[warId];await loadWarFront(warId,true);await loadWars()}catch(e){alert(e.message)}
   };grid.append(cell);
  }
  box.append(grid);const summary=document.createElement('p');summary.className='front-status';summary.textContent=objectives.map(o=>o.label+': '+(o.controller_country_id?(Number(o.controller_country_id)===Number(r.my_country_id)?'در کنترل شما':'در کنترل دشمن'):'بی‌طرف')).join(' · ');box.append(summary);
  if(!units.length){const empty=document.createElement('p');empty.className='muted';empty.textContent='هنوز یگانی در میدان مستقر نشده است. از فروشگاه تجهیزات نظامی یگان تهیه کن و نقشه را تازه‌سازی کن.';box.append(empty)}
 }catch(e){if(!silent)box.textContent=e.message}
}
async function loadWars(){
 const box=$('#warList');if(!box)return;if(!player){box.textContent='برای مشاهده جنگ‌ها وارد حساب شو.';return}
 try{
  const r=await api('/wars');box.innerHTML='';if(!r.wars.length){box.textContent='جنگی برای کشور شما ثبت نشده است.';return}
  r.wars.forEach(w=>{
   const row=document.createElement('div');row.className='offer-row';const info=document.createElement('span');const states={pending:'در انتظار پاسخ',active:'در جریان',ended:'پایان‌یافته',rejected:'ردشده'};
   info.textContent=w.attacker_name+' ← '+w.defender_name+' · '+states[w.status]+' · دور '+Number(w.round_no)+'/۱۰ · امتیاز '+w.attacker_points+' - '+w.defender_points+(w.winner_name?' · برنده: '+w.winner_name:'');row.append(info);
   if(w.status==='pending'&&w.my_side==='defender')for(const status of ['accepted','rejected']){const b=document.createElement('button');b.className='secondary';b.textContent=status==='accepted'?'پذیرش جنگ':'رد جنگ';b.onclick=async()=>{try{await api('/wars/'+w.id+'/respond',{method:'POST',body:JSON.stringify({status})});await loadWars()}catch(e){alert(e.message)}};row.append(b)}
   if(w.status==='active'){const round=Number(w.round_no)+1,done=Number(w[w.my_side+'_action_round'])===round;if(!done){const select=document.createElement('select');select.innerHTML='<option value="land">زمینی</option><option value="air">هوایی</option><option value="naval">دریایی</option>';const b=document.createElement('button');b.className='primary';b.textContent='ثبت اقدام این دور';b.onclick=async()=>{try{const out=await api('/wars/'+w.id+'/engage',{method:'POST',body:JSON.stringify({branch:select.value})});alert('امتیاز اقدام شما: '+out.score);await loadWars();await loadWorld()}catch(e){alert(e.message)}};row.append(select,b)}else{const wait=document.createElement('small');wait.textContent='اقدام این دور ثبت شد؛ منتظر طرف مقابل';row.append(wait)}
    const front=document.createElement('div');front.id='warFront-'+w.id;front.className='war-front';front.dataset.warId=w.id;row.append(front);box.append(row);loadWarFront(w.id);
   }
   if(w.status!=='active')box.append(row);
  });
 }catch(e){box.textContent=e.message}
}
$('#refreshWars')?.addEventListener('click',loadWars);
$('#declareWar')?.addEventListener('click',async()=>{if(!player||!myCountry){alert('ابتدا وارد حساب شو و کشور انتخاب کن.');return}const target=Number($('#warTarget').value);if(!Number.isInteger(target)||target<1||target>30){alert('شناسه کشور مقصد باید بین ۱ تا ۳۰ باشد.');return}try{await api('/wars/declare',{method:'POST',body:JSON.stringify({target_country_id:target})});$('#warTarget').value='';await loadWars();alert('اعلان جنگ ثبت شد؛ کشور مقصد باید پاسخ دهد.')}catch(e){alert(e.message)}});
setInterval(()=>document.querySelectorAll('.war-front[data-war-id]').forEach(el=>loadWarFront(el.dataset.warId,true)),15000);
function renderRankRows(target,rows,mode='points'){
 const box=$(target);if(!box)return;box.innerHTML='';
 if(!rows||!rows.length){box.textContent='هنوز نتیجه‌ای برای نمایش ثبت نشده است.';return}
 rows.forEach((p,i)=>{const row=document.createElement('div');row.className='offer-row';const info=document.createElement('span');const rank=Number(p.rank||i+1);info.textContent=rank.toLocaleString('fa-IR')+' · '+p.country_name+' · '+(p.display_name||'');const score=document.createElement('b');const val=mode==='season'?Number(p.total_points||0).toLocaleString('fa-IR')+' امتیاز فصل':Number(p.points||0).toLocaleString('fa-IR')+' امتیاز';score.textContent=val;row.append(info,score);box.append(row)})
}
async function loadLiveLeaderboard(){
 try{
  const r=await api('/rankings/live');
  renderRankRows('#dailyEconomyList',r.economy);
  renderRankRows('#dailyMilitaryList',r.military);
  renderRankRows('#dailyGlobalList',r.global);
  renderRankRows('#dailyOverallList',r.overall);
  const stamp=$('#liveRankingUpdated');
  if(stamp)stamp.textContent='آخرین به‌روزرسانی زنده: '+new Date(r.updated_at).toLocaleTimeString('fa-IR');
 }catch(e){const stamp=$('#liveRankingUpdated');if(stamp)stamp.textContent='به‌روزرسانی زنده ناموفق بود: '+e.message}
}
async function loadLeaderboard(){
 try{
  const r=await api('/rankings/season'),s=r.season||{},summary=$('#seasonSummary');
  if(summary){const state=s.status==='completed'?'فصل ۳۰روزه به پایان رسیده':s.status==='running'?'فصل در حال اجرا':'فصل هنوز با آغاز رسمی جهان شروع نشده است';summary.textContent=state+' · روز '+Number(s.day||0).toLocaleString('fa-IR')+' از ۳۰ · آخرین رتبه‌بندی ثبت‌شده: روز '+Number(s.latest_ranked_day||0).toLocaleString('fa-IR')}
  const d=r.daily||{};renderRankRows('#leaderboardList',r.season_leaders,'season');
  const history=$('#dailyHistoryList');if(history){history.innerHTML='';if(!r.history?.length)history.textContent='نتیجه روزانه هنوز ثبت نشده است.';else r.history.forEach(x=>{const row=document.createElement('div');row.className='offer-row';const label=document.createElement('span');label.textContent='روز '+Number(x.season_day).toLocaleString('fa-IR')+' · '+x.country_name+' · '+(x.display_name||'');const score=document.createElement('b');score.textContent=Number(x.total_points).toLocaleString('fa-IR')+' امتیاز';row.append(label,score);history.append(row)})}
 }catch(e){const summary=$('#seasonSummary');if(summary)summary.textContent=e.message}
}
async function loadWorldEvents(){try{const r=await api('/events');events=r.events.map(e=>{const labels={country_claimed:'انتخاب کشور',investment:'سرمایه‌گذاری',trade_completed:'معامله تکمیل‌شده',economic_tick:'نوبت اقتصادی',war_declared:'اعلان جنگ',war_accepted:'پذیرش جنگ',war_rejected:'رد جنگ',war_ended:'پایان جنگ',admin_announcement:'اعلان مدیر',ai_commander_statement:'بیانیه فرمانده هوش مصنوعی'};const extra=['admin_announcement','ai_commander_statement'].includes(e.event_type)?(e.payload?.commander||e.payload?.title||'')+' · '+(e.payload?.title||'')+' · '+(e.payload?.body||''):'';return (labels[e.event_type]||e.event_type)+' · '+(e.country_name||'جهان')+(extra?' · '+extra:'')+' · '+new Date(e.created_at).toLocaleString('fa-IR')});renderEvents()}catch{}}
$('#refreshLeaders')?.addEventListener('click',loadLeaderboard);
async function init(){authUI();if(token){try{const me=await api('/auth/me');player=me.player;authUI()}catch{token='';localStorage.removeItem('wwgd-token')}}await loadWorld();renderEvents();renderMarket();await loadBulletins();await loadAdmin();await loadWorldEvents();await loadLeaderboard();await loadLiveLeaderboard()}
setInterval(()=>{if($('#leaderboard').classList.contains('active'))loadLiveLeaderboard()},1000);
if('serviceWorker'in navigator)addEventListener('load',()=>navigator.serviceWorker.register('/service-worker.js').catch(()=>{}));init();setInterval(()=>{if(player)api('/presence/heartbeat',{method:'POST',body:'{}'}).catch(()=>{});loadWorld();if($('#reports').classList.contains('active')&&player)loadMessages();if($('#leaderboard').classList.contains('active'))loadLeaderboard();if($('#atlas').classList.contains('active'))loadAtlas();},20000);
