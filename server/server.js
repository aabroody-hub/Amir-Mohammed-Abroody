'use strict';
const express=require('express');
const path=require('path');
const bcrypt=require('bcryptjs');
const jwt=require('jsonwebtoken');
const helmet=require('helmet');
const cors=require('cors');
const rateLimit=require('express-rate-limit');
const {Pool}=require('pg');
const app=express();
const PORT=process.env.PORT||3000;
const JWT_SECRET=process.env.JWT_SECRET;
if(!process.env.DATABASE_URL||!JWT_SECRET){console.error('DATABASE_URL and JWT_SECRET are required');process.exit(1)}
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSLMODE==='disable'?false:{rejectUnauthorized:false},max:10,idleTimeoutMillis:30000,connectionTimeoutMillis:10000});
app.use(helmet({contentSecurityPolicy:false}));
app.use(cors({origin:process.env.ALLOWED_ORIGIN?process.env.ALLOWED_ORIGIN.split(','):true}));
app.use(express.json({limit:'32kb'}));
app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false}));
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
function auth(req,res,next){const h=req.headers.authorization||'';const token=h.startsWith('Bearer ')?h.slice(7):'';try{req.user=jwt.verify(token,JWT_SECRET);next()}catch{res.status(401).json({error:'برای ادامه وارد حساب شو.'})}}
function admin(req,res,next){if(req.user?.role!=='admin')return res.status(403).json({error:'دسترسی مدیر لازم است.'});next()}
function tokenFor(p){return jwt.sign({id:p.id,username:p.username,role:p.role},JWT_SECRET,{expiresIn:'7d',issuer:'wwgd',audience:'wwgd-player'})}
app.get('/api/health',(req,res)=>res.json({ok:true,service:'wwgd-api',version:'0.2.0'}));
app.post('/api/auth/register',asyncRoute(async(req,res)=>{
 const username=String(req.body.username||'').trim().toLowerCase(),password=String(req.body.password||''),displayName=String(req.body.display_name||username).trim().slice(0,80);
 if(!/^[a-z0-9_]{3,24}$/.test(username))return res.status(400).json({error:'نام کاربری باید ۳ تا ۲۴ حرف انگلیسی، عدد یا زیرخط باشد.'});
 if(password.length<8||password.length>72)return res.status(400).json({error:'رمز عبور باید حداقل ۸ و حداکثر ۷۲ نویسه باشد.'});
 const hash=await bcrypt.hash(password,12),client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock($1)',[734829105]);
  const count=await client.query('SELECT count(*)::int AS n FROM players');
  const first=count.rows[0].n===0;
  if(first&&(!process.env.ADMIN_BOOTSTRAP_KEY||req.body.admin_key!==process.env.ADMIN_BOOTSTRAP_KEY)){await client.query('ROLLBACK');return res.status(403).json({error:'ثبت‌نام نخستین مدیر نیازمند کلید راه‌اندازی مدیر است.'})}
  if(!first&&req.body.admin_key){await client.query('ROLLBACK');return res.status(403).json({error:'ساخت مدیر جدید از این مسیر مجاز نیست.'})}
  const q=await client.query('INSERT INTO players(username,password_hash,role,display_name) VALUES($1,$2,$3,$4) RETURNING id,username,role,display_name,created_at',[username,hash,first?'admin':'player',displayName]);
  const p=q.rows[0];await client.query('COMMIT');res.status(201).json({token:tokenFor(p),player:p});
 }catch(e){await client.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({error:'این نام کاربری قبلاً ثبت شده است.'});throw e}finally{client.release()}
}));
app.post('/api/auth/login',asyncRoute(async(req,res)=>{
 const username=String(req.body.username||'').trim().toLowerCase(),password=String(req.body.password||'');
 const q=await pool.query('SELECT id,username,password_hash,role,display_name FROM players WHERE username=$1',[username]);
 if(!q.rowCount||!await bcrypt.compare(password,q.rows[0].password_hash))return res.status(401).json({error:'نام کاربری یا رمز عبور اشتباه است.'});
 const p=q.rows[0];await pool.query('UPDATE players SET last_seen_at=now() WHERE id=$1',[p.id]);delete p.password_hash;
 res.json({token:tokenFor(p),player:p});
}));
app.get('/api/auth/me',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT id,username,role,display_name,avatar_url,created_at FROM players WHERE id=$1',[req.user.id]);if(!q.rowCount)return res.status(401).json({error:'حساب پیدا نشد.'});res.json({player:q.rows[0]})}));
app.get('/api/world',asyncRoute(async(req,res)=>{
 let [w,c]=await Promise.all([pool.query('SELECT id,status,start_at,updated_at FROM world_state WHERE id=1'),pool.query('SELECT count(*)::int AS total,count(owner_id)::int AS claimed FROM countries')]);
 if(w.rows[0]?.status==='waiting'&&w.rows[0].start_at&&new Date(w.rows[0].start_at)<=new Date()&&c.rows[0].claimed>=10){const started=await pool.query("UPDATE world_state SET status='running',updated_at=now() WHERE id=1 AND status='waiting' AND start_at<=now() RETURNING id,status,start_at,updated_at");if(started.rowCount)w={rows:started.rows}}
 res.json({world:w.rows[0]||{status:'waiting'},countries:c.rows[0]});
}));
app.get('/api/countries',asyncRoute(async(req,res)=>{
 const q=await pool.query('SELECT c.id,c.name_fa,c.name_en,c.owner_id,CASE WHEN c.owner_id IS NULL THEN NULL ELSE p.display_name END AS owner_name, e.treasury,e.population,e.food,e.energy,e.fuel,e.raw_materials,e.industry_level,e.research_level,e.tax_rate,m.land_readiness,m.air_readiness,m.naval_readiness FROM countries c LEFT JOIN players p ON p.id=c.owner_id LEFT JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id ORDER BY c.id');
 res.json({countries:q.rows});
}));
app.post('/api/countries/claim',auth,asyncRoute(async(req,res)=>{
 const id=Number(req.body.country_id);if(!Number.isInteger(id)||id<1||id>30)return res.status(400).json({error:'شناسه کشور معتبر نیست.'});
 const client=await pool.connect();try{await client.query('BEGIN');
 const own=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(own.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'هر بازیکن فقط می‌تواند مالک یک کشور باشد.'})}
 const q=await client.query('UPDATE countries SET owner_id=$1,claimed_at=now() WHERE id=$2 AND owner_id IS NULL RETURNING id,name_fa,name_en',[req.user.id,id]);
 if(!q.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'این کشور قبلاً انتخاب شده یا وجود ندارد.'})}
 await client.query('INSERT INTO country_economy(country_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
 await client.query('INSERT INTO country_military(country_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
 await client.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('country_claimed',$1,$2,jsonb_build_object('country_name',$3))",[id,req.user.id,q.rows[0].name_fa]);
 await client.query('COMMIT');res.status(201).json({country:q.rows[0]});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.get('/api/me/country',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT c.id,c.name_fa,c.name_en,e.*,m.land_readiness,m.air_readiness,m.naval_readiness,m.defense_research FROM countries c LEFT JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id WHERE c.owner_id=$1',[req.user.id]);res.json({country:q.rows[0]||null})}));
app.post('/api/economy/invest',auth,asyncRoute(async(req,res)=>{
 const kind=String(req.body.kind||'');const costs={factory:1000,farm:700,power_plant:1200,mine:900,research_lab:1500};if(!costs[kind])return res.status(400).json({error:'نوع سرمایه‌گذاری معتبر نیست.'});
 const client=await pool.connect();try{await client.query('BEGIN');const c=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(!c.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا یک کشور انتخاب کن.'})}
 const id=c.rows[0].id;const e=await client.query('SELECT treasury FROM country_economy WHERE country_id=$1 FOR UPDATE',[id]);if(!e.rowCount||Number(e.rows[0].treasury)<costs[kind]){await client.query('ROLLBACK');return res.status(400).json({error:'اعتبار خزانه کافی نیست.'})}
 await client.query('UPDATE country_economy SET treasury=treasury-$2,industry_level=industry_level+CASE WHEN $3=\'factory\' THEN 1 ELSE 0 END,research_level=research_level+CASE WHEN $3=\'research_lab\' THEN 1 ELSE 0 END,updated_at=now() WHERE country_id=$1',[id,costs[kind],kind]);
 await client.query('INSERT INTO country_buildings(country_id,building_type) VALUES($1,$2) ON CONFLICT(country_id,building_type) DO UPDATE SET level=country_buildings.level+1',[id,kind]);
 await client.query('INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES(\'investment\',$1,$2,jsonb_build_object(\'building\',$3,\'cost\',$4))',[id,req.user.id,kind,costs[kind]]);
 const updated=await client.query('SELECT treasury,industry_level,research_level FROM country_economy WHERE country_id=$1',[id]);await client.query('COMMIT');res.json({economy:updated.rows[0]});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.post('/api/diplomacy/propose',auth,asyncRoute(async(req,res)=>{
 const target=Number(req.body.target_country_id),type=String(req.body.treaty_type||'');if(!['trade','alliance','non_aggression','peace','sanction'].includes(type))return res.status(400).json({error:'نوع پیمان نامعتبر است.'});
 const own=await pool.query('SELECT id FROM countries WHERE owner_id=$1',[req.user.id]);if(!own.rowCount)return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'});if(!Number.isInteger(target)||target===own.rows[0].id)return res.status(400).json({error:'کشور مقصد معتبر نیست.'});
 const q=await pool.query('INSERT INTO diplomacy_treaties(proposer_country_id,target_country_id,treaty_type) VALUES($1,$2,$3) RETURNING *',[own.rows[0].id,target,type]);res.status(201).json({treaty:q.rows[0]});
}));
app.get('/api/diplomacy',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT t.*,a.name_fa AS proposer_name,b.name_fa AS target_name FROM diplomacy_treaties t JOIN countries a ON a.id=t.proposer_country_id JOIN countries b ON b.id=t.target_country_id WHERE a.owner_id=$1 OR b.owner_id=$1 ORDER BY t.created_at DESC LIMIT 100',[req.user.id]);res.json({treaties:q.rows})}));
app.post('/api/diplomacy/:id/respond',auth,asyncRoute(async(req,res)=>{
 const status=req.body.status;if(!['accepted','rejected'].includes(status))return res.status(400).json({error:'پاسخ نامعتبر است.'});
 const q=await pool.query("UPDATE diplomacy_treaties t SET status=$1,updated_at=now() FROM countries c WHERE t.id=$2 AND c.id=t.target_country_id AND c.owner_id=$3 AND t.status='pending' RETURNING t.*",[status,req.params.id,req.user.id]);if(!q.rowCount)return res.status(404).json({error:'پیشنهاد در انتظار برای کشور شما پیدا نشد.'});res.json({treaty:q.rows[0]});
}));
app.get('/api/messages',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT m.id,m.channel,m.body,m.created_at,p.username,p.display_name,c.name_fa AS country_name FROM game_messages m JOIN players p ON p.id=m.player_id LEFT JOIN countries c ON c.id=m.country_id ORDER BY m.id DESC LIMIT 100');res.json({messages:q.rows.reverse()})}));
app.post('/api/messages',auth,asyncRoute(async(req,res)=>{const body=String(req.body.body||'').trim(),channel=req.body.channel==='diplomacy'?'diplomacy':'global';if(!body||body.length>1000)return res.status(400).json({error:'متن پیام باید بین ۱ تا ۱۰۰۰ نویسه باشد.'});const c=await pool.query('SELECT id FROM countries WHERE owner_id=$1',[req.user.id]);const q=await pool.query('INSERT INTO game_messages(player_id,country_id,channel,body) VALUES($1,$2,$3,$4) RETURNING id,channel,body,created_at',[req.user.id,c.rows[0]?.id||null,channel,body]);res.status(201).json({message:q.rows[0]})}));
app.get('/api/admin/overview',auth,admin,asyncRoute(async(req,res)=>{const q=await pool.query("SELECT (SELECT count(*)::int FROM players) players,(SELECT count(*)::int FROM countries WHERE owner_id IS NOT NULL) claimed,(SELECT status FROM world_state WHERE id=1) world_status");res.json(q.rows[0])}));
app.post('/api/admin/world',auth,admin,asyncRoute(async(req,res)=>{const status=req.body.status;if(!['waiting','running','paused'].includes(status))return res.status(400).json({error:'وضعیت جهان نامعتبر است.'});if(status==='running'){const n=await pool.query('SELECT count(*)::int AS n FROM countries WHERE owner_id IS NOT NULL');if(n.rows[0].n<10)return res.status(409).json({error:'برای آغاز جهان حداقل ۱۰ کشور باید انتخاب شده باشد.'})}const q=await pool.query('UPDATE world_state SET status=$1,updated_at=now() WHERE id=1 RETURNING *',[status]);res.json({world:q.rows[0]})}));

app.get('/api/trade/offers',auth,asyncRoute(async(req,res)=>{const q=await pool.query("SELECT o.id,o.resource_type,o.quantity,o.unit_price,o.status,o.created_at,c.name_fa AS seller_country FROM trade_offers o JOIN countries c ON c.id=o.seller_country_id WHERE o.status='open' ORDER BY o.created_at DESC LIMIT 100");res.json({offers:q.rows})}));
app.post('/api/trade/offers',auth,asyncRoute(async(req,res)=>{
 const resource=String(req.body.resource_type||''),quantity=Number(req.body.quantity),price=Number(req.body.unit_price);
 if(!['food','energy','fuel','raw_materials'].includes(resource)||!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(price)||price<1||price>100000000)return res.status(400).json({error:'مشخصات پیشنهاد معامله معتبر نیست.'});
 const client=await pool.connect();try{await client.query('BEGIN');const own=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(!own.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'})}
 const id=own.rows[0].id;const stock=await client.query('SELECT '+resource+' AS amount FROM country_economy WHERE country_id=$1 FOR UPDATE',[id]);if(!stock.rowCount||Number(stock.rows[0].amount)<quantity){await client.query('ROLLBACK');return res.status(400).json({error:'موجودی این منبع کافی نیست.'})}
 await client.query('UPDATE country_economy SET '+resource+'='+resource+'-$2,updated_at=now() WHERE country_id=$1',[id,quantity]);
 const offer=await client.query('INSERT INTO trade_offers(seller_country_id,resource_type,quantity,unit_price) VALUES($1,$2,$3,$4) RETURNING *',[id,resource,quantity,price]);await client.query('COMMIT');res.status(201).json({offer:offer.rows[0]});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.post('/api/trade/offers/:id/buy',auth,asyncRoute(async(req,res)=>{
 const client=await pool.connect();try{await client.query('BEGIN');const offer=await client.query("SELECT * FROM trade_offers WHERE id=$1 AND status='open' FOR UPDATE",[req.params.id]);if(!offer.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'این پیشنهاد دیگر در دسترس نیست.'})}
 const o=offer.rows[0],buyer=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(!buyer.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'})}
 const buyerId=buyer.rows[0].id;if(buyerId===o.seller_country_id){await client.query('ROLLBACK');return res.status(400).json({error:'نمی‌توانی پیشنهاد کشور خودت را بخری.'})}
 const total=Number(o.quantity)*Number(o.unit_price);if(!Number.isSafeInteger(total)){await client.query('ROLLBACK');return res.status(400).json({error:'ارزش معامله بیش از حد مجاز است.'})}
 const funds=await client.query('SELECT treasury FROM country_economy WHERE country_id=$1 FOR UPDATE',[buyerId]);if(!funds.rowCount||Number(funds.rows[0].treasury)<total){await client.query('ROLLBACK');return res.status(400).json({error:'اعتبار خزانه برای این معامله کافی نیست.'})}
 const resource=o.resource_type;
 await client.query('UPDATE country_economy SET treasury=treasury-$2,'+resource+'='+resource+'+$3,updated_at=now() WHERE country_id=$1',[buyerId,total,o.quantity]);
 await client.query('UPDATE country_economy SET treasury=treasury+$2,updated_at=now() WHERE country_id=$1',[o.seller_country_id,total]);
 await client.query("UPDATE trade_offers SET status='completed',buyer_country_id=$2,completed_at=now() WHERE id=$1",[o.id,buyerId]);
 await client.query('INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES(\'trade_completed\',$1,$2,jsonb_build_object(\'offer_id\',$3,\'resource\',$4,\'total\',$5))',[buyerId,req.user.id,o.id,resource,total]);
 await client.query('COMMIT');res.json({ok:true,total});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.post('/api/trade/offers/:id/cancel',auth,asyncRoute(async(req,res)=>{
 const client=await pool.connect();try{await client.query('BEGIN');const q=await client.query("SELECT o.* FROM trade_offers o JOIN countries c ON c.id=o.seller_country_id WHERE o.id=$1 AND c.owner_id=$2 AND o.status='open' FOR UPDATE",[req.params.id,req.user.id]);if(!q.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'پیشنهاد فعال متعلق به شما پیدا نشد.'})}
 const o=q.rows[0];await client.query('UPDATE country_economy SET '+o.resource_type+'='+o.resource_type+'+$2,updated_at=now() WHERE country_id=$1',[o.seller_country_id,o.quantity]);await client.query("UPDATE trade_offers SET status='cancelled' WHERE id=$1",[o.id]);await client.query('COMMIT');res.json({ok:true});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));

app.post('/api/admin/schedule',auth,admin,asyncRoute(async(req,res)=>{const value=req.body.start_at;if(typeof value!=='string'||!value.trim()||Number.isNaN(Date.parse(value)))return res.status(400).json({error:'زمان شروع معتبر نیست.'});const q=await pool.query('UPDATE world_state SET start_at=$1,updated_at=now() WHERE id=1 RETURNING id,status,start_at,updated_at',[new Date(value).toISOString()]);res.json({world:q.rows[0]})}));
app.post('/api/economy/tax',auth,asyncRoute(async(req,res)=>{const rate=Number(req.body.tax_rate);if(!Number.isFinite(rate)||rate<0||rate>50)return res.status(400).json({error:'نرخ مالیات باید بین صفر تا ۵۰ درصد باشد.'});const q=await pool.query('UPDATE country_economy e SET tax_rate=$1,updated_at=now() FROM countries c WHERE c.id=e.country_id AND c.owner_id=$2 RETURNING e.tax_rate',[rate,req.user.id]);if(!q.rowCount)return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'});res.json({tax_rate:q.rows[0].tax_rate})}));
async function runEconomicTick(){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const w=await client.query('SELECT status,start_at,last_tick_at FROM world_state WHERE id=1 FOR UPDATE');
  if(!w.rowCount){await client.query('ROLLBACK');return {ran:false,reason:'missing_world'};}
  let world=w.rows[0];
  if(world.status==='waiting'&&world.start_at&&new Date(world.start_at)<=new Date()){
   const claimed=await client.query('SELECT count(*)::int AS n FROM countries WHERE owner_id IS NOT NULL');
   if(claimed.rows[0].n>=10){
    const begun=await client.query("UPDATE world_state SET status='running',updated_at=now() WHERE id=1 RETURNING status,start_at,last_tick_at");
    world=begun.rows[0];
   }
  }
  if(world.status!=='running'){await client.query('ROLLBACK');return {ran:false,reason:'not_running'};}
  if(world.last_tick_at&&Date.now()-new Date(world.last_tick_at).getTime()<3600000){await client.query('ROLLBACK');return {ran:false,reason:'cooldown'};}
  const changed=await client.query(`
   UPDATE country_economy e SET
    treasury=e.treasury+GREATEST(0,FLOOR(e.population*e.tax_rate/100000))::bigint+e.industry_level*100,
    food=GREATEST(0,e.food+FLOOR(e.population/1000000)::bigint*10+COALESCE((SELECT b.level*30 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='farm'),0)-FLOOR(e.population/1000000)::bigint*8),
    energy=GREATEST(0,e.energy+COALESCE((SELECT b.level*20 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='power_plant'),0)-e.industry_level*5),
    fuel=GREATEST(0,e.fuel+COALESCE((SELECT b.level*10 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='mine'),0)-e.industry_level*2),
    raw_materials=GREATEST(0,e.raw_materials+COALESCE((SELECT b.level*25 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='mine'),0)-COALESCE((SELECT b.level*10 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='factory'),0)),
    updated_at=now()
   RETURNING e.country_id
  `);
  await client.query('UPDATE world_state SET last_tick_at=now(),updated_at=now() WHERE id=1');
  await client.query("INSERT INTO game_events(event_type,payload) VALUES('economic_tick',jsonb_build_object('countries_updated',$1,'ruleset','production-consumption-v1'))",[changed.rowCount]);
  await client.query('COMMIT');
  return {ran:true,countries_updated:changed.rowCount};
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
app.post('/api/admin/tick',auth,admin,asyncRoute(async(req,res)=>{
 const result=await runEconomicTick();
 if(!result.ran&&result.reason==='not_running')return res.status(409).json({error:'جهان باید در حال اجرا باشد.'});
 if(!result.ran&&result.reason==='cooldown')return res.status(429).json({error:'هر نوبت اقتصادی فقط یک‌بار در هر ساعت اجرا می‌شود.'});
 res.json({ok:true,countries_updated:result.countries_updated});
}));

app.post('/api/military/upgrade',auth,asyncRoute(async(req,res)=>{const branch=String(req.body.branch||'');const fields={land:'land_readiness',air:'air_readiness',naval:'naval_readiness'};if(!fields[branch])return res.status(400).json({error:'شاخه نیرو معتبر نیست.'});const client=await pool.connect();try{await client.query('BEGIN');const own=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(!own.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'})}const id=own.rows[0].id;const m=await client.query('SELECT '+fields[branch]+' AS readiness FROM country_military WHERE country_id=$1 FOR UPDATE',[id]);const current=Number(m.rows[0]?.readiness||0);if(current>=100){await client.query('ROLLBACK');return res.status(409).json({error:'آمادگی این نیرو به سقف ۱۰۰ رسیده است.'})}const cost=800+current*20;const funds=await client.query('SELECT treasury FROM country_economy WHERE country_id=$1 FOR UPDATE',[id]);if(Number(funds.rows[0]?.treasury||0)<cost){await client.query('ROLLBACK');return res.status(400).json({error:'اعتبار خزانه کافی نیست؛ هزینه ارتقا '+cost+' است.'})}const next=Math.min(100,current+5);await client.query('UPDATE country_economy SET treasury=treasury-$2,updated_at=now() WHERE country_id=$1',[id,cost]);const updated=await client.query('UPDATE country_military SET '+fields[branch]+'=$2,updated_at=now() WHERE country_id=$1 RETURNING land_readiness,air_readiness,naval_readiness',[id,next]);await client.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('military_upgrade',$1,$2,jsonb_build_object('branch',$3,'readiness',$4,'cost',$5))",[id,req.user.id,branch,next,cost]);await client.query('COMMIT');res.json({military:updated.rows[0],cost})}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}));
app.put('/api/profile',auth,asyncRoute(async(req,res)=>{const name=String(req.body.display_name||'').trim();if(name.length<2||name.length>80)return res.status(400).json({error:'نام نمایشی باید بین ۲ تا ۸۰ نویسه باشد.'});const q=await pool.query('UPDATE players SET display_name=$1 WHERE id=$2 RETURNING id,username,role,display_name,avatar_url,created_at',[name,req.user.id]);res.json({player:q.rows[0]})}));
app.get('/api/leaderboard',asyncRoute(async(req,res)=>{const q=await pool.query(`SELECT c.id AS country_id,c.name_fa AS country_name,p.display_name,p.username,e.treasury,e.population,e.industry_level,e.research_level,m.land_readiness,m.air_readiness,m.naval_readiness,(e.treasury/100 + e.industry_level*500 + e.research_level*350 + m.land_readiness*15 + m.air_readiness*12 + m.naval_readiness*10)::bigint AS score FROM countries c JOIN players p ON p.id=c.owner_id JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id ORDER BY score DESC LIMIT 30`);res.json({leaders:q.rows})}));
app.get('/api/events',asyncRoute(async(req,res)=>{const q=await pool.query(`SELECT g.id,g.event_type,g.payload,g.created_at,c.name_fa AS country_name,p.display_name FROM game_events g LEFT JOIN countries c ON c.id=g.country_id LEFT JOIN players p ON p.id=g.actor_player_id ORDER BY g.id DESC LIMIT 50`);res.json({events:q.rows})}));
app.use(express.static(path.join(__dirname,'..'),{extensions:['html']}));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'..','index.html')));
app.use((err,req,res,next)=>{console.error(err);if(res.headersSent)return next(err);res.status(500).json({error:'خطای داخلی سرور رخ داد.'})});
// Automatic hourly game turns. The world_state row lock prevents duplicate turns across instances.
const tickTimer=setInterval(()=>runEconomicTick().catch(e=>console.error('Automatic economic tick failed:',e.message)),60000);
if(typeof tickTimer.unref==='function')tickTimer.unref();
app.listen(PORT,()=>console.log('WWGD server listening on '+PORT));
process.on('SIGTERM',()=>pool.end().finally(()=>process.exit(0)));
