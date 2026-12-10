'use strict';
require('dotenv').config();
const express=require('express');
const path=require('path');
const bcrypt=require('bcryptjs');
const jwt=require('jsonwebtoken');
const helmet=require('helmet');
const cors=require('cors');
const rateLimit=require('express-rate-limit');
const crypto=require('crypto');
const {ensureAiCommanders,runAiCommanderCycle,runAiCommanderStatements}=require('./ai-commanders');
const {Pool}=require('pg');
const app=express();
app.set('trust proxy',1);
const PORT=process.env.PORT||3000;
const JWT_SECRET=process.env.JWT_SECRET;
if(!process.env.DATABASE_URL||!JWT_SECRET){console.error('DATABASE_URL and JWT_SECRET are required');process.exit(1)}
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSLMODE==='disable'?false:{rejectUnauthorized:false},max:10,idleTimeoutMillis:30000,connectionTimeoutMillis:10000});
async function applyCountryOccupation(db,winnerCountryId,attackerCountryId,defenderCountryId){
 const winner=Number(winnerCountryId),attacker=Number(attackerCountryId),defender=Number(defenderCountryId);
 if(!winner||!attacker||!defender)return null;
 const loser=winner===attacker?defender:winner===defender?attacker:0;
 if(!loser)return null;
 const q=await db.query(`UPDATE countries SET occupied_by_country_id=$1,occupied_at=now() WHERE id=$2 AND id<>$1 AND owner_id IS NOT NULL AND occupied_by_country_id IS DISTINCT FROM $1 RETURNING id,name_fa`,[winner,loser]);
 if(q.rowCount) await db.query("INSERT INTO game_events(event_type,country_id,payload) VALUES('country_occupied',$1,jsonb_build_object('occupier_country_id',$2::bigint,'income_share_to_occupier',80,'income_share_retained',20))",[loser,winner]);
 return q.rows[0]||null;
}
async function creditCountryTreasury(db,countryId,amount,source='income'){
 const gross=Math.max(0,Math.floor(Number(amount)||0));
 if(!gross)return {local:0,tribute:0,occupier_country_id:null};
 const q=await db.query('SELECT occupied_by_country_id FROM countries WHERE id=$1',[countryId]);
 if(!q.rowCount)throw new Error('Country not found for treasury credit');
 const occupierId=q.rows[0].occupied_by_country_id?Number(q.rows[0].occupied_by_country_id):null;
 const tribute=occupierId?Math.floor(gross*0.8):0,local=gross-tribute;
 if(local)await db.query('UPDATE country_economy SET treasury=treasury+$2,updated_at=now() WHERE country_id=$1',[countryId,local]);
 if(tribute){
  await db.query('UPDATE country_economy SET treasury=treasury+$2,updated_at=now() WHERE country_id=$1',[occupierId,tribute]);
  await db.query("INSERT INTO game_events(event_type,country_id,payload) VALUES('occupation_income_transfer',$1,jsonb_build_object('amount',$2,'share_percent',80,'source',$3))",[occupierId,tribute,source]);
 }
 return {local,tribute,occupier_country_id:occupierId};
}

async function ensureTaekwondoSchema(){
 await pool.query(`
  CREATE TABLE IF NOT EXISTS taekwondo_rooms(
   code varchar(10) PRIMARY KEY,
   host_token_hash char(64) NOT NULL,
   viewer_token_hash char(64),
   match_state jsonb NOT NULL DEFAULT '{}'::jsonb,
   judge_mode varchar(12) NOT NULL DEFAULT 'assist' CHECK(judge_mode IN ('assist','auto')),
   status varchar(12) NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','connected','closed')),
   created_at timestamptz NOT NULL DEFAULT now(),
   updated_at timestamptz NOT NULL DEFAULT now(),
   expires_at timestamptz NOT NULL DEFAULT (now()+interval '8 hours')
  );
  CREATE INDEX IF NOT EXISTS taekwondo_rooms_expiry_idx ON taekwondo_rooms(expires_at);
 `);
}
function taekwondoTokenHash(token){return crypto.createHash('sha256').update(String(token||'')).digest('hex')}
function taekwondoRoomAuth(req,row){
 const token=String(req.get('x-room-token')||'');
 if(!token)return null;
 const hash=taekwondoTokenHash(token);
 if(crypto.timingSafeEqual(Buffer.from(hash),Buffer.from(row.host_token_hash)))return 'host';
 if(row.viewer_token_hash&&crypto.timingSafeEqual(Buffer.from(hash),Buffer.from(row.viewer_token_hash)))return 'viewer';
 return null;
}
const taekwondoLimit=rateLimit({windowMs:60*1000,limit:180,standardHeaders:true,legacyHeaders:false});
app.use('/api/taekwondo',taekwondoLimit);
app.post('/api/taekwondo/rooms',asyncRoute(async(req,res)=>{
 const state=req.body?.state&&typeof req.body.state==='object'?req.body.state:{};
 const mode=req.body?.judge_mode==='auto'?'auto':'assist';
 const stateText=JSON.stringify(state);
 if(Buffer.byteLength(stateText)>65536)return res.status(413).json({error:'حجم وضعیت مسابقه بیش از حد مجاز است.'});
 await pool.query('DELETE FROM taekwondo_rooms WHERE expires_at<now() OR status=\'closed\'');
 for(let attempt=0;attempt<5;attempt++){
  const code=crypto.randomBytes(5).toString('hex').toUpperCase();
  const hostToken=crypto.randomBytes(32).toString('hex');
  try{
   await pool.query('INSERT INTO taekwondo_rooms(code,host_token_hash,match_state,judge_mode) VALUES($1,$2,$3::jsonb,$4)',[code,taekwondoTokenHash(hostToken),stateText,mode]);
   return res.status(201).json({code,host_token:hostToken,state,judge_mode:mode,status:'waiting'});
  }catch(e){if(e.code!=='23505')throw e;}
 }
 return res.status(503).json({error:'ساخت کد مسابقه ممکن نشد؛ دوباره تلاش کنید.'});
}));
app.post('/api/taekwondo/rooms/:code/join',asyncRoute(async(req,res)=>{
 const code=String(req.params.code||'').toUpperCase().replace(/[^A-F0-9]/g,'').slice(0,10);
 const viewerToken=crypto.randomBytes(32).toString('hex');
 const q=await pool.query(`UPDATE taekwondo_rooms SET viewer_token_hash=$2,status='connected',updated_at=now()
  WHERE code=$1 AND expires_at>now() AND status<>'closed'
  RETURNING code,match_state,judge_mode,status,updated_at`,[code,taekwondoTokenHash(viewerToken)]);
 if(!q.rowCount)return res.status(404).json({error:'اتاق مسابقه پیدا نشد یا منقضی شده است.'});
 const r=q.rows[0];
 res.json({code:r.code,viewer_token:viewerToken,state:r.match_state,judge_mode:r.judge_mode,status:r.status,updated_at:r.updated_at});
}));
app.get('/api/taekwondo/rooms/:code/state',asyncRoute(async(req,res)=>{
 const code=String(req.params.code||'').toUpperCase().replace(/[^A-F0-9]/g,'').slice(0,10);
 const q=await pool.query('SELECT * FROM taekwondo_rooms WHERE code=$1 AND expires_at>now() AND status<>\'closed\'',[code]);
 if(!q.rowCount)return res.status(404).json({error:'اتاق مسابقه پیدا نشد یا منقضی شده است.'});
 const role=taekwondoRoomAuth(req,q.rows[0]);
 if(!role)return res.status(401).json({error:'کلید اتصال این دستگاه معتبر نیست.'});
 res.set('Cache-Control','no-store');
 res.json({code,state:q.rows[0].match_state,judge_mode:q.rows[0].judge_mode,status:q.rows[0].status,updated_at:q.rows[0].updated_at,role});
}));
app.put('/api/taekwondo/rooms/:code/state',asyncRoute(async(req,res)=>{
 const code=String(req.params.code||'').toUpperCase().replace(/[^A-F0-9]/g,'').slice(0,10);
 const current=await pool.query('SELECT * FROM taekwondo_rooms WHERE code=$1 AND expires_at>now() AND status<>\'closed\'',[code]);
 if(!current.rowCount)return res.status(404).json({error:'اتاق مسابقه پیدا نشد یا منقضی شده است.'});
 if(taekwondoRoomAuth(req,current.rows[0])!=='host')return res.status(403).json({error:'فقط گوشی میزبان اجازه تغییر نتیجه مسابقه را دارد.'});
 const state=req.body?.state;
 if(!state||typeof state!=='object'||Array.isArray(state))return res.status(400).json({error:'وضعیت مسابقه معتبر نیست.'});
 const stateText=JSON.stringify(state);
 if(Buffer.byteLength(stateText)>65536)return res.status(413).json({error:'حجم وضعیت مسابقه بیش از حد مجاز است.'});
 const mode=req.body?.judge_mode==='auto'?'auto':'assist';
 const q=await pool.query('UPDATE taekwondo_rooms SET match_state=$2::jsonb,judge_mode=$3,updated_at=now(),status=CASE WHEN viewer_token_hash IS NULL THEN \'waiting\' ELSE \'connected\' END WHERE code=$1 RETURNING updated_at',[code,stateText,mode]);
 res.json({ok:true,updated_at:q.rows[0].updated_at});
}));
app.delete('/api/taekwondo/rooms/:code',asyncRoute(async(req,res)=>{
 const code=String(req.params.code||'').toUpperCase().replace(/[^A-F0-9]/g,'').slice(0,10);
 const q=await pool.query('SELECT * FROM taekwondo_rooms WHERE code=$1',[code]);
 if(!q.rowCount)return res.json({ok:true});
 if(taekwondoRoomAuth(req,q.rows[0])!=='host')return res.status(403).json({error:'فقط میزبان می‌تواند اتاق را ببندد.'});
 await pool.query('UPDATE taekwondo_rooms SET status=\'closed\',updated_at=now() WHERE code=$1',[code]);
 res.json({ok:true});
}));

async function ensureAuthSchema(){
 await pool.query(`
  ALTER TABLE players ADD COLUMN IF NOT EXISTS phone varchar(20);
  ALTER TABLE players ADD COLUMN IF NOT EXISTS is_banned boolean NOT NULL DEFAULT false;
  ALTER TABLE world_state ADD COLUMN IF NOT EXISTS season_started_at timestamptz;
  ALTER TABLE world_state ADD COLUMN IF NOT EXISTS season_ends_at timestamptz;
  ALTER TABLE world_state ADD COLUMN IF NOT EXISTS season_finished_at timestamptz;
  CREATE TABLE IF NOT EXISTS daily_rankings(
   season_day smallint NOT NULL CHECK(season_day BETWEEN 1 AND 30),
   ranking_date date NOT NULL,
   country_id smallint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
   player_id bigint NOT NULL,
   country_name text NOT NULL,
   display_name text NOT NULL,
   economy_score numeric NOT NULL,
   military_score numeric NOT NULL,
   global_score numeric NOT NULL,
   economy_rank smallint NOT NULL,
   military_rank smallint NOT NULL,
   global_rank smallint NOT NULL,
   economy_points smallint NOT NULL DEFAULT 0,
   military_points smallint NOT NULL DEFAULT 0,
   global_points smallint NOT NULL DEFAULT 0,
   total_points smallint NOT NULL DEFAULT 0,
   created_at timestamptz NOT NULL DEFAULT now(),
   PRIMARY KEY(season_day,country_id)
  );
  CREATE INDEX IF NOT EXISTS daily_rankings_player_idx ON daily_rankings(player_id,season_day);
  ALTER TABLE world_state ADD COLUMN IF NOT EXISTS turn_interval_minutes smallint NOT NULL DEFAULT 60 CHECK(turn_interval_minutes BETWEEN 5 AND 240);
  ALTER TABLE world_state ADD COLUMN IF NOT EXISTS resume_on_server_start boolean NOT NULL DEFAULT false;
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS steel bigint NOT NULL DEFAULT 0 CHECK(steel>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS machinery bigint NOT NULL DEFAULT 0 CHECK(machinery>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS electronics bigint NOT NULL DEFAULT 0 CHECK(electronics>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS consumer_goods bigint NOT NULL DEFAULT 0 CHECK(consumer_goods>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS medicine bigint NOT NULL DEFAULT 0 CHECK(medicine>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS oil bigint NOT NULL DEFAULT 0 CHECK(oil>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS gas bigint NOT NULL DEFAULT 0 CHECK(gas>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS uranium bigint NOT NULL DEFAULT 0 CHECK(uranium>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS gold bigint NOT NULL DEFAULT 0 CHECK(gold>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS diamonds bigint NOT NULL DEFAULT 0 CHECK(diamonds>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS aluminum bigint NOT NULL DEFAULT 0 CHECK(aluminum>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS iron bigint NOT NULL DEFAULT 0 CHECK(iron>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS copper bigint NOT NULL DEFAULT 0 CHECK(copper>=0);
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS income_per_turn bigint NOT NULL DEFAULT 0;
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS gross_income_per_turn bigint NOT NULL DEFAULT 0;
  ALTER TABLE country_economy ADD COLUMN IF NOT EXISTS expenses_per_turn bigint NOT NULL DEFAULT 0;
  ALTER TABLE countries ADD COLUMN IF NOT EXISTS occupied_by_country_id smallint REFERENCES countries(id) ON DELETE SET NULL;
  ALTER TABLE countries ADD COLUMN IF NOT EXISTS occupied_at timestamptz;
  CREATE INDEX IF NOT EXISTS countries_occupied_by_idx ON countries(occupied_by_country_id) WHERE occupied_by_country_id IS NOT NULL;
  CREATE TABLE IF NOT EXISTS country_resource_deposits(country_id smallint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,resource_type varchar(20) NOT NULL CHECK(resource_type IN ('oil','gas','uranium','gold','diamonds','aluminum','iron','copper')),reserve bigint NOT NULL CHECK(reserve>=0),production_per_turn integer NOT NULL CHECK(production_per_turn>=0),PRIMARY KEY(country_id,resource_type));
  CREATE TABLE IF NOT EXISTS country_military_units(country_id smallint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,unit_type varchar(24) NOT NULL,branch varchar(12) NOT NULL CHECK(branch IN ('land','air','naval','missile','defense')),quantity bigint NOT NULL DEFAULT 0 CHECK(quantity>=0),maintenance_per_turn bigint NOT NULL DEFAULT 0 CHECK(maintenance_per_turn>=0),combat_power integer NOT NULL DEFAULT 1 CHECK(combat_power>0),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(country_id,unit_type));
  CREATE TABLE IF NOT EXISTS country_bulletins(id bigserial PRIMARY KEY,country_id smallint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,author_player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,category varchar(20) NOT NULL DEFAULT 'tip' CHECK(category IN ('tip','announcement','trade','diplomacy','security')),title varchar(100) NOT NULL,body varchar(1000) NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
  CREATE INDEX IF NOT EXISTS country_bulletins_created_idx ON country_bulletins(created_at DESC);
  CREATE TABLE IF NOT EXISTS country_statements(country_id smallint PRIMARY KEY REFERENCES countries(id) ON DELETE CASCADE,author_player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,title varchar(120) NOT NULL,body varchar(2000) NOT NULL,updated_at timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS political_action_statements(id bigserial PRIMARY KEY,country_id smallint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,author_player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,action_path varchar(160) NOT NULL,statement varchar(2000) NOT NULL CHECK(length(trim(statement))>=10),created_at timestamptz NOT NULL DEFAULT now());
  CREATE INDEX IF NOT EXISTS political_action_statements_created_idx ON political_action_statements(created_at DESC);
  CREATE INDEX IF NOT EXISTS country_statements_updated_idx ON country_statements(updated_at DESC);
  CREATE TABLE IF NOT EXISTS country_daily_reports(country_id smallint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,report_date date NOT NULL,report jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(country_id,report_date));
  CREATE INDEX IF NOT EXISTS country_daily_reports_created_idx ON country_daily_reports(country_id,created_at DESC);
  ALTER TABLE country_buildings DROP CONSTRAINT IF EXISTS country_buildings_building_type_check;
  ALTER TABLE country_buildings ADD CONSTRAINT country_buildings_building_type_check CHECK(building_type IN ('factory','farm','power_plant','mine','research_lab','oil_well','steelworks','electronics_factory','consumer_factory','chemical_plant'));
  ALTER TABLE trade_offers DROP CONSTRAINT IF EXISTS trade_offers_resource_type_check;
  ALTER TABLE trade_offers ADD CONSTRAINT trade_offers_resource_type_check CHECK(resource_type IN ('food','energy','fuel','raw_materials','steel','machinery','electronics','consumer_goods','medicine','oil','gas','uranium','gold','diamonds','aluminum','iron','copper'));
  CREATE UNIQUE INDEX IF NOT EXISTS players_phone_unique_idx ON players(phone) WHERE phone IS NOT NULL;
  CREATE TABLE IF NOT EXISTS admin_owner(id smallint PRIMARY KEY CHECK(id=1),player_id bigint UNIQUE REFERENCES players(id) ON DELETE RESTRICT,claimed_at timestamptz);
  INSERT INTO admin_owner(id) VALUES(1) ON CONFLICT(id) DO NOTHING;
  UPDATE admin_owner SET player_id=(SELECT id FROM players WHERE role='admin' ORDER BY id LIMIT 1),claimed_at=COALESCE(claimed_at,now()) WHERE id=1 AND player_id IS NULL AND EXISTS(SELECT 1 FROM players WHERE role='admin');
  CREATE TABLE IF NOT EXISTS phone_login_codes(id bigserial PRIMARY KEY,phone varchar(20) NOT NULL,code_hash text NOT NULL,code_value char(6) NOT NULL,display_name varchar(80),created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,used_at timestamptz,attempts smallint NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5));
  CREATE INDEX IF NOT EXISTS phone_login_codes_pending_idx ON phone_login_codes(phone,created_at DESC) WHERE used_at IS NULL;
  CREATE TABLE IF NOT EXISTS game_wars(
   id bigserial PRIMARY KEY,attacker_country_id smallint NOT NULL REFERENCES countries(id),
   defender_country_id smallint NOT NULL REFERENCES countries(id),
   status varchar(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','ended','rejected')),
   round_no smallint NOT NULL DEFAULT 0 CHECK(round_no BETWEEN 0 AND 3),
   attacker_points integer NOT NULL DEFAULT 0,defender_points integer NOT NULL DEFAULT 0,
   attacker_action_round smallint NOT NULL DEFAULT 0,defender_action_round smallint NOT NULL DEFAULT 0,
   winner_country_id smallint REFERENCES countries(id),created_at timestamptz NOT NULL DEFAULT now(),
   updated_at timestamptz NOT NULL DEFAULT now(),ended_at timestamptz,CHECK(attacker_country_id<>defender_country_id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS game_wars_one_open_pair_idx ON game_wars(LEAST(attacker_country_id,defender_country_id),GREATEST(attacker_country_id,defender_country_id)) WHERE status IN ('pending','active');
  CREATE INDEX IF NOT EXISTS game_wars_status_idx ON game_wars(status,updated_at DESC);
  ALTER TABLE game_wars DROP CONSTRAINT IF EXISTS game_wars_round_no_check;
  ALTER TABLE game_wars ADD CONSTRAINT game_wars_round_no_check CHECK(round_no BETWEEN 0 AND 10);
  CREATE TABLE IF NOT EXISTS war_front_units(
   id bigserial PRIMARY KEY,war_id bigint NOT NULL REFERENCES game_wars(id) ON DELETE CASCADE,
   country_id smallint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
   unit_type varchar(24) NOT NULL,branch varchar(12) NOT NULL CHECK(branch IN ('land','air','naval','missile','defense')),
   x smallint NOT NULL CHECK(x BETWEEN 1 AND 10),y smallint NOT NULL CHECK(y BETWEEN 1 AND 10),
   strength bigint NOT NULL CHECK(strength>=0),combat_power integer NOT NULL DEFAULT 1,
   updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(war_id,country_id,unit_type)
  );
  CREATE INDEX IF NOT EXISTS war_front_units_war_idx ON war_front_units(war_id,country_id);
  CREATE TABLE IF NOT EXISTS war_front_participants(
   war_id bigint NOT NULL REFERENCES game_wars(id) ON DELETE CASCADE,
   country_id smallint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
   side varchar(8) NOT NULL CHECK(side IN ('attacker','defender')),
   joined_at timestamptz NOT NULL DEFAULT now(),
   PRIMARY KEY(war_id,country_id)
  );
  ALTER TABLE war_front_objectives ADD COLUMN IF NOT EXISTS reward_credits integer NOT NULL DEFAULT 0;
  ALTER TABLE war_front_objectives ADD COLUMN IF NOT EXISTS reward_resource varchar(20);
  ALTER TABLE war_front_objectives ADD COLUMN IF NOT EXISTS reward_amount bigint NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS war_front_objectives(
   id bigserial PRIMARY KEY,war_id bigint NOT NULL REFERENCES game_wars(id) ON DELETE CASCADE,
   objective_code varchar(20) NOT NULL,label varchar(60) NOT NULL,
   x smallint NOT NULL CHECK(x BETWEEN 1 AND 10),y smallint NOT NULL CHECK(y BETWEEN 1 AND 10),
   controller_country_id smallint REFERENCES countries(id) ON DELETE SET NULL,
   reward_credits integer NOT NULL DEFAULT 0 CHECK(reward_credits>=0),
   reward_resource varchar(20),reward_amount bigint NOT NULL DEFAULT 0 CHECK(reward_amount>=0),
   UNIQUE(war_id,objective_code)
  );

 `);
}
async function resumeWorldAfterBoot(){
 await pool.query("UPDATE world_state SET status=CASE WHEN resume_on_server_start THEN 'running' ELSE status END,season_started_at=CASE WHEN resume_on_server_start THEN COALESCE(season_started_at,now()) ELSE season_started_at END,season_ends_at=CASE WHEN resume_on_server_start THEN COALESCE(season_ends_at,now()+interval '30 days') ELSE season_ends_at END,last_tick_at=CASE WHEN status='running' OR resume_on_server_start THEN now() ELSE last_tick_at END,resume_on_server_start=false,updated_at=now() WHERE id=1");
}
function normalizePhone(value){
 let phone=String(value||'').trim();
 // Accept Persian and Arabic-Indic digits commonly entered on mobile keyboards.
 phone=phone.replace(/[۰-۹٠-٩]/g,ch=>String(ch.charCodeAt(0)>=0x06f0?ch.charCodeAt(0)-0x06f0:ch.charCodeAt(0)-0x0660));
 phone=phone.replace(/[\s().-]/g,'');
 // Normalize Iranian mobile formats to one canonical E.164 representation.
 if(/^09\d{9}$/.test(phone))phone='+98'+phone.slice(1);
 else if(/^989\d{9}$/.test(phone))phone='+'+phone;
 else if(/^00989\d{9}$/.test(phone))phone='+'+phone.slice(2);
 else if(/^\+989\d{9}$/.test(phone))return phone;
 return /^\+?[1-9]\d{7,14}$/.test(phone)?phone:null;
}
function codeDigest(code){return crypto.createHash('sha256').update(String(code)+'|'+JWT_SECRET).digest('hex')}

app.use(helmet({contentSecurityPolicy:false}));
app.use(cors({origin:process.env.ALLOWED_ORIGIN?process.env.ALLOWED_ORIGIN.split(','):true}));
app.use(express.json({limit:'2mb'}));
app.use('/api/auth',rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false}));
const asyncRoute=fn=>(req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
async function auth(req,res,next){
 const h=req.headers.authorization||'',token=h.startsWith('Bearer ')?h.slice(7):'';
 try{req.user=jwt.verify(token,JWT_SECRET);const q=await pool.query('SELECT is_banned FROM players WHERE id=$1',[req.user.id]);if(!q.rowCount)return res.status(401).json({error:'حساب پیدا نشد.'});if(q.rows[0].is_banned)return res.status(403).json({error:'دسترسی این حساب توسط مدیر مسدود شده است.'});await pool.query('UPDATE players SET last_seen_at=now() WHERE id=$1',[req.user.id]);next()}catch(e){if(e.name==='JsonWebTokenError'||e.name==='TokenExpiredError')return res.status(401).json({error:'برای ادامه وارد حساب شو.'});next(e)}
}
async function admin(req,res,next){
 if(req.user?.role!=='admin')return res.status(403).json({error:'دسترسی مدیر لازم است.'});
 try{const q=await pool.query('SELECT player_id FROM admin_owner WHERE id=1');if(!q.rowCount||String(q.rows[0].player_id)!==String(req.user.id))return res.status(403).json({error:'فقط مدیر اصلی ثبت‌شده اجازه دسترسی دارد.'});next()}catch(e){next(e)}
}
function tokenFor(p){return jwt.sign({id:p.id,username:p.username,role:p.role},JWT_SECRET,{expiresIn:'7d',issuer:'wwgd',audience:'wwgd-player'})}
app.get('/api/health',(req,res)=>res.json({ok:true,service:'wwgd-api',version:'0.2.0'}));
app.post('/api/auth/register',asyncRoute(async(req,res)=>{
 const username=String(req.body.username||'').trim().toLowerCase(),password=String(req.body.password||''),displayName=String(req.body.display_name||username).trim().slice(0,80),phone=normalizePhone(req.body.phone);
 if(!/^[a-z0-9_]{3,24}$/.test(username))return res.status(400).json({error:'نام کاربری باید ۳ تا ۲۴ حرف انگلیسی، عدد یا زیرخط باشد.'});
 if(password.length<8||password.length>72)return res.status(400).json({error:'رمز عبور باید حداقل ۸ و حداکثر ۷۲ نویسه باشد.'});
 if(!phone)return res.status(400).json({error:'شماره تلفن معتبر با کد کشور وارد کن.'});
 const hash=await bcrypt.hash(password,12),client=await pool.connect();
 try{
  await client.query('BEGIN');await client.query('SELECT pg_advisory_xact_lock($1)',[734829105]);
  const owner=await client.query('SELECT player_id FROM admin_owner WHERE id=1 FOR UPDATE');
  const first=!owner.rows[0]?.player_id;
  if(first&&(!process.env.ADMIN_BOOTSTRAP_KEY||req.body.admin_key!==process.env.ADMIN_BOOTSTRAP_KEY)){await client.query('ROLLBACK');return res.status(403).json({error:'برای ساخت نخستین حساب مدیر، کلید راه‌اندازی معتبر لازم است.'})}
  if(!first&&req.body.admin_key){await client.query('ROLLBACK');return res.status(403).json({error:'مالک مدیر قبلاً ثبت شده و قابل واگذاری مجدد نیست.'})}
  const q=await client.query('INSERT INTO players(username,password_hash,role,display_name,phone) VALUES($1,$2,$3,$4,$5) RETURNING id,username,role,display_name,phone,avatar_url,created_at',[username,hash,first?'admin':'player',displayName,phone]);
  const p=q.rows[0];
  if(first)await client.query('UPDATE admin_owner SET player_id=$1,claimed_at=now() WHERE id=1 AND player_id IS NULL',[p.id]);
  await client.query('COMMIT');res.status(201).json({token:tokenFor(p),player:p});
 }catch(e){await client.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({error:'نام کاربری یا شماره تلفن قبلاً ثبت شده است.'});throw e}finally{client.release()}
}));
app.post('/api/auth/request-code',asyncRoute(async(req,res)=>{
 const phone=normalizePhone(req.body.phone),displayName=String(req.body.display_name||'فرمانده').trim().slice(0,80);
 if(!phone)return res.status(400).json({error:'شماره تلفن معتبر با کد کشور وارد کن.'});
 const owner=await pool.query('SELECT player_id FROM admin_owner WHERE id=1');
 if(!owner.rows[0]?.player_id)return res.status(503).json({error:'ورود بازیکنان تا ثبت مدیر اصلی فعال نمی‌شود.'});
 const recent=await pool.query("SELECT count(*)::int AS n FROM phone_login_codes WHERE phone=$1 AND created_at>now()-interval '15 minutes'",[phone]);
 if(recent.rows[0].n>=3)return res.status(429).json({error:'برای این شماره بیش از حد درخواست کد ثبت شده؛ ۱۵ دقیقه دیگر تلاش کن.'});
 const code=String(crypto.randomInt(100000,1000000));
 await pool.query("UPDATE phone_login_codes SET used_at=now() WHERE phone=$1 AND used_at IS NULL",[phone]);
 const q=await pool.query("INSERT INTO phone_login_codes(phone,code_hash,code_value,display_name,expires_at) VALUES($1,$2,$3,$4,now()+interval '10 minutes') RETURNING id,expires_at",[phone,codeDigest(code),code,displayName]);
 res.status(201).json({ok:true,request_id:q.rows[0].id,expires_at:q.rows[0].expires_at,message:'درخواست ورود ثبت شد. کد یک‌بارمصرف در پنل مدیر نمایش داده می‌شود.'});
}));
app.post('/api/auth/verify-code',asyncRoute(async(req,res)=>{
 const phone=normalizePhone(req.body.phone),code=String(req.body.code||'').trim();
 if(!phone||!/^\d{6}$/.test(code))return res.status(400).json({error:'شماره تلفن یا کد شش‌رقمی معتبر نیست.'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const q=await client.query("SELECT * FROM phone_login_codes WHERE phone=$1 AND used_at IS NULL AND expires_at>now() ORDER BY id DESC LIMIT 1 FOR UPDATE",[phone]);
  if(!q.rowCount){await client.query('ROLLBACK');return res.status(401).json({error:'کد ورود پیدا نشد یا منقضی شده است.'})}
  const row=q.rows[0];
  if(row.attempts>=5){await client.query("UPDATE phone_login_codes SET used_at=now() WHERE id=$1",[row.id]);await client.query('COMMIT');return res.status(429).json({error:'تعداد تلاش مجاز تمام شده؛ کد تازه درخواست کن.'})}
  const expected=Buffer.from(row.code_hash,'hex'),actual=Buffer.from(codeDigest(code),'hex');
  if(expected.length!==actual.length||!crypto.timingSafeEqual(expected,actual)){
   const attempts=Number(row.attempts)+1;
   await client.query('UPDATE phone_login_codes SET attempts=$2,used_at=CASE WHEN $2>=5 THEN now() ELSE used_at END WHERE id=$1',[row.id,attempts]);
   await client.query('COMMIT');return res.status(401).json({error:attempts>=5?'تعداد تلاش مجاز تمام شد؛ کد تازه درخواست کن.':'کد ورود اشتباه است.'});
  }
  let p=(await client.query('SELECT id,username,role,display_name,phone,avatar_url,is_banned FROM players WHERE phone=$1 FOR UPDATE',[phone])).rows[0];
  if(p?.is_banned){await client.query('ROLLBACK');return res.status(403).json({error:'دسترسی این حساب توسط مدیر مسدود شده است.'})}
  if(!p){
   const username='p'+phone.replace(/\D/g,'').slice(-18),randomPassword=crypto.randomBytes(32).toString('hex'),passwordHash=await bcrypt.hash(randomPassword,12);
   const created=await client.query("INSERT INTO players(username,password_hash,role,display_name,phone) VALUES($1,$2,'player',$3,$4) RETURNING id,username,role,display_name,phone,avatar_url",[username,passwordHash,row.display_name||'فرمانده',phone]);
   p=created.rows[0];
  }
  await client.query('UPDATE phone_login_codes SET used_at=now() WHERE id=$1',[row.id]);
  await client.query('UPDATE players SET last_seen_at=now() WHERE id=$1',[p.id]);
  await client.query('COMMIT');res.json({token:tokenFor(p),player:p});
 }catch(e){await client.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({error:'این شماره قبلاً به حساب دیگری متصل شده است.'});throw e}finally{client.release()}
}));
app.post('/api/auth/login',asyncRoute(async(req,res)=>{
 const username=String(req.body.username||'').trim().toLowerCase(),password=String(req.body.password||'');
 const q=await pool.query('SELECT id,username,password_hash,role,display_name,avatar_url,is_banned FROM players WHERE username=$1 AND is_ai=false',[username]);
 if(!q.rowCount||!await bcrypt.compare(password,q.rows[0].password_hash))return res.status(401).json({error:'نام کاربری یا رمز عبور اشتباه است.'});if(q.rows[0].is_banned)return res.status(403).json({error:'دسترسی این حساب توسط مدیر مسدود شده است.'});
 const p=q.rows[0];await pool.query('UPDATE players SET last_seen_at=now() WHERE id=$1',[p.id]);delete p.password_hash;
 res.json({token:tokenFor(p),player:p});
}));
app.get('/api/auth/me',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT id,username,role,display_name,avatar_url,created_at FROM players WHERE id=$1',[req.user.id]);if(!q.rowCount)return res.status(401).json({error:'حساب پیدا نشد.'});res.json({player:q.rows[0]})}));
app.get('/api/world',asyncRoute(async(req,res)=>{
 let [w,c]=await Promise.all([pool.query('SELECT id,status,start_at,updated_at,season_started_at,season_ends_at,season_finished_at FROM world_state WHERE id=1'),pool.query('SELECT count(*)::int AS total,count(owner_id)::int AS claimed FROM countries')]);
 if(w.rows[0]?.status==='waiting'&&w.rows[0].start_at&&new Date(w.rows[0].start_at)<=new Date()&&c.rows[0].claimed>=10){const started=await pool.query("UPDATE world_state SET status='running',season_started_at=COALESCE(season_started_at,now()),season_ends_at=COALESCE(season_ends_at,now()+interval '30 days'),last_tick_at=now(),updated_at=now() WHERE id=1 AND status='waiting' AND start_at<=now() RETURNING id,status,start_at,updated_at,season_started_at,season_ends_at,season_finished_at");if(started.rowCount)w={rows:started.rows}}
 res.json({world:w.rows[0]||{status:'waiting'},countries:c.rows[0]});
}));
app.post('/api/presence/heartbeat',auth,asyncRoute(async(req,res)=>{await pool.query('UPDATE players SET last_seen_at=now() WHERE id=$1',[req.user.id]);res.json({ok:true,at:new Date().toISOString()})}));
app.get('/api/world/atlas',asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT c.id,c.name_fa,c.name_en,c.owner_id,p.display_name AS owner_name,c.occupied_by_country_id,occupier.name_fa AS occupied_by_country_name,(c.occupied_by_country_id IS NOT NULL) AS is_occupied,
 CASE WHEN c.owner_id IS NULL THEN false ELSE COALESCE(p.last_seen_at>now()-interval '3 minutes',false) END AS online,
 COALESCE(e.industry_level,1)::int AS industry_level,COALESCE(e.research_level,1)::int AS research_level,
 COALESCE((SELECT SUM(b.level) FROM country_buildings b WHERE b.country_id=c.id),0)::int AS building_levels,
 COALESCE(m.land_readiness,0)::int AS land_readiness,COALESCE(m.air_readiness,0)::int AS air_readiness,COALESCE(m.naval_readiness,0)::int AS naval_readiness,
 CASE WHEN c.owner_id IS NULL THEN 'آزاد' WHEN p.last_seen_at>now()-interval '3 minutes' THEN 'آنلاین' ELSE 'غیرفعال' END AS activity_status
 FROM countries c LEFT JOIN players p ON p.id=c.owner_id LEFT JOIN countries occupier ON occupier.id=c.occupied_by_country_id LEFT JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id ORDER BY c.id`);
 const rankings=await pool.query(`
  WITH base AS (
   SELECT c.id AS country_id,c.owner_id,COALESCE(p.display_name,p.username) AS display_name,
    (COALESCE(e.treasury,0)+COALESCE(e.income_per_turn,0)*100+COALESCE(e.industry_level,0)*1000+COALESCE(e.research_level,0)*700+COALESCE(e.population,0)/10000
     +COALESCE(e.food,0)+COALESCE(e.energy,0)+COALESCE(e.fuel,0)+COALESCE(e.raw_materials,0)+COALESCE(e.steel,0)+COALESCE(e.machinery,0)+COALESCE(e.electronics,0)+COALESCE(e.consumer_goods,0)+COALESCE(e.medicine,0)
     +COALESCE(e.oil,0)+COALESCE(e.gas,0)+COALESCE(e.uranium,0)+COALESCE(e.gold,0)*2+COALESCE(e.diamonds,0)*3+COALESCE(e.aluminum,0)+COALESCE(e.iron,0)+COALESCE(e.copper,0))::numeric AS economy_score,
    (COALESCE((SELECT SUM(u.quantity*u.combat_power) FROM country_military_units u WHERE u.country_id=c.id),0)
     +COALESCE(m.land_readiness,0)*20+COALESCE(m.air_readiness,0)*20+COALESCE(m.naval_readiness,0)*20+COALESCE(m.defense_research,0)*100)::numeric AS military_score
   FROM countries c LEFT JOIN players p ON p.id=c.owner_id LEFT JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id
  ), scored AS (
   SELECT *,economy_score+military_score*250 AS global_score FROM base
  ), ranked AS (
   SELECT *,
    CASE WHEN owner_id IS NULL THEN NULL ELSE ROW_NUMBER() OVER(ORDER BY (owner_id IS NULL),economy_score DESC,country_id) END AS economy_rank,
    CASE WHEN owner_id IS NULL THEN NULL ELSE ROW_NUMBER() OVER(ORDER BY (owner_id IS NULL),military_score DESC,country_id) END AS military_rank,
    CASE WHEN owner_id IS NULL THEN NULL ELSE ROW_NUMBER() OVER(ORDER BY (owner_id IS NULL),global_score DESC,country_id) END AS global_rank
   FROM scored
  )
  SELECT country_id,owner_id,display_name,economy_score,military_score,global_score,economy_rank,military_rank,global_rank
  FROM ranked ORDER BY (owner_id IS NULL),global_rank NULLS LAST,country_id
 `);
 res.set('Cache-Control','no-store');
 res.json({countries:q.rows,rankings:rankings.rows,updated_at:new Date().toISOString()});
}));
app.get('/api/reports/daily/mine',auth,asyncRoute(async(req,res)=>{
 const owned=await pool.query('SELECT id,name_fa,name_en FROM countries WHERE owner_id=$1',[req.user.id]);
 if(!owned.rowCount)return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'});
 const id=owned.rows[0].id;
 const [economy,deposits,units,buildings]=await Promise.all([
  pool.query('SELECT treasury,population,food,energy,fuel,raw_materials,steel,machinery,electronics,consumer_goods,medicine,oil,gas,uranium,gold,diamonds,aluminum,iron,copper,industry_level,research_level,income_per_turn,expenses_per_turn,tax_rate,updated_at FROM country_economy WHERE country_id=$1',[id]),
  pool.query('SELECT resource_type,reserve,production_per_turn FROM country_resource_deposits WHERE country_id=$1 ORDER BY resource_type',[id]),
  pool.query('SELECT unit_type,branch,quantity,maintenance_per_turn,combat_power FROM country_military_units WHERE country_id=$1 ORDER BY branch,unit_type',[id]),
  pool.query('SELECT building_type,level FROM country_buildings WHERE country_id=$1 ORDER BY building_type',[id])
 ]);
 const report={country:owned.rows[0],economy:economy.rows[0]||{},deposits:deposits.rows,units:units.rows,buildings:buildings.rows};
 const saved=await pool.query(`INSERT INTO country_daily_reports(country_id,report_date,report) VALUES($1,(now() AT TIME ZONE 'UTC')::date,$2::jsonb)
 ON CONFLICT(country_id,report_date) DO UPDATE SET report=EXCLUDED.report,created_at=now()
 RETURNING report_date,created_at`,[id,JSON.stringify(report)]);
 const history=await pool.query('SELECT report_date,created_at,report FROM country_daily_reports WHERE country_id=$1 ORDER BY report_date DESC LIMIT 7',[id]);
 res.json({today:{...report,report_date:saved.rows[0].report_date,created_at:saved.rows[0].created_at},history:history.rows});
}));
app.get('/api/countries',asyncRoute(async(req,res)=>{
 const q=await pool.query('SELECT c.id,c.name_fa,c.name_en,c.owner_id,CASE WHEN c.owner_id IS NULL THEN NULL ELSE p.display_name END AS owner_name,c.occupied_by_country_id,occupier.name_fa AS occupied_by_country_name,(c.occupied_by_country_id IS NOT NULL) AS is_occupied,e.treasury,e.population,e.food,e.energy,e.fuel,e.raw_materials,e.industry_level,e.research_level,e.tax_rate,e.income_per_turn,e.gross_income_per_turn,m.land_readiness,m.air_readiness,m.naval_readiness FROM countries c LEFT JOIN players p ON p.id=c.owner_id LEFT JOIN countries occupier ON occupier.id=c.occupied_by_country_id LEFT JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id ORDER BY c.id');
 res.json({countries:q.rows});
}));
app.post('/api/countries/claim',auth,asyncRoute(async(req,res)=>{
 const id=Number(req.body.country_id);if(!Number.isInteger(id)||id<1||id>30)return res.status(400).json({error:'شناسه کشور معتبر نیست.'});
 const client=await pool.connect();try{await client.query('BEGIN');
 const own=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(own.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'هر بازیکن فقط می‌تواند مالک یک کشور باشد.'})}
 const q=await client.query('UPDATE countries SET owner_id=$1,claimed_at=now() WHERE id=$2 AND owner_id IS NULL RETURNING id,name_fa,name_en',[req.user.id,id]);
 if(!q.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'این کشور قبلاً انتخاب شده یا وجود ندارد.'})}
 await client.query('INSERT INTO country_economy(country_id,steel,machinery,electronics,consumer_goods,medicine) VALUES($1,120,45,30,25,10) ON CONFLICT DO NOTHING',[id]);
 await client.query('INSERT INTO country_military(country_id) VALUES($1) ON CONFLICT DO NOTHING',[id]);
 const units=[['infantry','land',150,1,1],['tank','land',8,8,8],['artillery','land',4,6,7],['fighter','air',4,12,14],['bomber','air',1,15,18],['frigate','naval',1,20,20],['submarine','naval',0,22,24],['missile','missile',6,5,12],['air_defense','defense',2,10,16]];
 for(const [type,branch,quantity,maintenance,power] of units) await client.query('INSERT INTO country_military_units(country_id,unit_type,branch,quantity,maintenance_per_turn,combat_power) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(country_id,unit_type) DO NOTHING',[id,type,branch,quantity,maintenance,power]);
 const resourceTypes=['oil','gas','uranium','gold','diamonds','aluminum','iron','copper'],indexes=[(id-1)%8,(id+2)%8,(id+5)%8];
 for(let n=0;n<indexes.length;n++){const type=resourceTypes[indexes[n]],reserve=7000+((id*791+n*1301)%6000),production=12+((id*13+n*7)%28);await client.query('INSERT INTO country_resource_deposits(country_id,resource_type,reserve,production_per_turn) VALUES($1,$2,$3,$4) ON CONFLICT(country_id,resource_type) DO NOTHING',[id,type,reserve,production]);}
 await client.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('country_claimed',$1,$2,jsonb_build_object('country_name',$3::text))",[id,req.user.id,q.rows[0].name_fa]);
 await client.query('COMMIT');res.status(201).json({country:q.rows[0]});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.get('/api/me/country',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT c.id,c.name_fa,c.name_en,c.occupied_by_country_id,occupier.name_fa AS occupied_by_country_name,(c.occupied_by_country_id IS NOT NULL) AS is_occupied,e.*,m.land_readiness,m.air_readiness,m.naval_readiness,m.defense_research FROM countries c LEFT JOIN countries occupier ON occupier.id=c.occupied_by_country_id LEFT JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id WHERE c.owner_id=$1',[req.user.id]);res.json({country:q.rows[0]||null})}));
app.get('/api/public/economy/overview',asyncRoute(async(req,res)=>{
 const totals=await pool.query(`SELECT COUNT(*)::int AS country_count,COALESCE(SUM(e.treasury),0)::bigint AS treasury,COALESCE(SUM(e.population),0)::bigint AS population,COALESCE(SUM(e.food),0)::bigint AS food,COALESCE(SUM(e.energy),0)::bigint AS energy,COALESCE(SUM(e.fuel),0)::bigint AS fuel,COALESCE(SUM(e.raw_materials),0)::bigint AS raw_materials,COALESCE(SUM(e.steel),0)::bigint AS steel,COALESCE(SUM(e.machinery),0)::bigint AS machinery,COALESCE(SUM(e.electronics),0)::bigint AS electronics,COALESCE(SUM(e.consumer_goods),0)::bigint AS consumer_goods,COALESCE(SUM(e.medicine),0)::bigint AS medicine,COALESCE(SUM(e.oil),0)::bigint AS oil,COALESCE(SUM(e.gas),0)::bigint AS gas,COALESCE(SUM(e.uranium),0)::bigint AS uranium,COALESCE(SUM(e.gold),0)::bigint AS gold,COALESCE(SUM(e.diamonds),0)::bigint AS diamonds,COALESCE(SUM(e.aluminum),0)::bigint AS aluminum,COALESCE(SUM(e.iron),0)::bigint AS iron,COALESCE(SUM(e.copper),0)::bigint AS copper,COALESCE(SUM(e.income_per_turn),0)::bigint AS income_per_turn,COALESCE(SUM(e.expenses_per_turn),0)::bigint AS expenses_per_turn,COALESCE(ROUND(AVG(e.tax_rate),1),0)::numeric AS average_tax_rate FROM country_economy e`);
 const deposits=await pool.query('SELECT resource_type,COALESCE(SUM(reserve),0)::bigint AS reserve,COALESCE(SUM(production_per_turn),0)::bigint AS production_per_turn FROM country_resource_deposits GROUP BY resource_type ORDER BY resource_type');
 const buildings=await pool.query('SELECT building_type,COALESCE(SUM(level),0)::int AS level FROM country_buildings GROUP BY building_type ORDER BY building_type');
 res.json({economy:totals.rows[0],deposits:deposits.rows,buildings:buildings.rows,scope:'world'});
}));
app.get('/api/economy/overview',auth,asyncRoute(async(req,res)=>{
 const c=await pool.query('SELECT c.id,c.name_fa,c.occupied_by_country_id,occupier.name_fa AS occupied_by_country_name,(c.occupied_by_country_id IS NOT NULL) AS is_occupied FROM countries c LEFT JOIN countries occupier ON occupier.id=c.occupied_by_country_id WHERE c.owner_id=$1',[req.user.id]);
 if(!c.rowCount)return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'});
 const id=c.rows[0].id;
 await pool.query(`UPDATE country_economy e SET gross_income_per_turn=FLOOR(e.population*e.tax_rate/100000)::bigint+e.industry_level*100+COALESCE((SELECT SUM(LEAST(d.reserve,d.production_per_turn)*CASE d.resource_type WHEN 'oil' THEN 18 WHEN 'gas' THEN 12 WHEN 'uranium' THEN 80 WHEN 'gold' THEN 55 WHEN 'diamonds' THEN 95 WHEN 'aluminum' THEN 10 WHEN 'iron' THEN 8 WHEN 'copper' THEN 12 ELSE 0 END) FROM country_resource_deposits d WHERE d.country_id=e.country_id),0),income_per_turn=FLOOR((FLOOR(e.population*e.tax_rate/100000)::bigint+e.industry_level*100+COALESCE((SELECT SUM(LEAST(d.reserve,d.production_per_turn)*CASE d.resource_type WHEN 'oil' THEN 18 WHEN 'gas' THEN 12 WHEN 'uranium' THEN 80 WHEN 'gold' THEN 55 WHEN 'diamonds' THEN 95 WHEN 'aluminum' THEN 10 WHEN 'iron' THEN 8 WHEN 'copper' THEN 12 ELSE 0 END) FROM country_resource_deposits d WHERE d.country_id=e.country_id),0))*CASE WHEN c.occupied_by_country_id IS NULL THEN 1 ELSE 0.2 END),expenses_per_turn=e.industry_level*20+COALESCE((SELECT SUM(u.quantity*u.maintenance_per_turn) FROM country_military_units u WHERE u.country_id=e.country_id),0) FROM countries c WHERE c.id=e.country_id AND e.country_id=$1`,[id]);
 const [economy,deposits,buildings]=await Promise.all([
  pool.query('SELECT * FROM country_economy WHERE country_id=$1',[id]),
  pool.query('SELECT resource_type,reserve,production_per_turn FROM country_resource_deposits WHERE country_id=$1 ORDER BY resource_type',[id]),
  pool.query('SELECT building_type,level FROM country_buildings WHERE country_id=$1 ORDER BY building_type',[id])
 ]);
 res.json({country:c.rows[0],economy:economy.rows[0],deposits:deposits.rows,buildings:buildings.rows});
}));
app.post('/api/economy/invest',auth,asyncRoute(async(req,res)=>{
 const kind=String(req.body.kind||'');const costs={factory:1000,farm:700,power_plant:1200,mine:900,research_lab:1500,oil_well:1100,steelworks:1800,electronics_factory:2500,consumer_factory:2100,chemical_plant:1900};if(!costs[kind])return res.status(400).json({error:'نوع سرمایه‌گذاری معتبر نیست.'});
 const client=await pool.connect();try{await client.query('BEGIN');const c=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(!c.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا یک کشور انتخاب کن.'})}
 const id=c.rows[0].id;const e=await client.query('SELECT treasury FROM country_economy WHERE country_id=$1 FOR UPDATE',[id]);if(!e.rowCount||Number(e.rows[0].treasury)<costs[kind]){await client.query('ROLLBACK');return res.status(400).json({error:'اعتبار خزانه کافی نیست.'})}
 await client.query("UPDATE country_economy SET treasury=treasury-$2,industry_level=industry_level+CASE WHEN $3::text IN ('factory','electronics_factory','consumer_factory','steelworks') THEN 1 ELSE 0 END,research_level=research_level+CASE WHEN $3::text='research_lab' THEN 1 ELSE 0 END,updated_at=now() WHERE country_id=$1",[id,costs[kind],kind]);
 await client.query('INSERT INTO country_buildings(country_id,building_type) VALUES($1,$2) ON CONFLICT(country_id,building_type) DO UPDATE SET level=country_buildings.level+1',[id,kind]);
  await client.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('investment',$1,$2,jsonb_build_object('building',$3::text,'cost',$4::bigint))",[id,req.user.id,kind,costs[kind]]);
 const updated=await client.query('SELECT treasury,industry_level,research_level FROM country_economy WHERE country_id=$1',[id]);await client.query('COMMIT');res.json({economy:updated.rows[0]});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.post('/api/diplomacy/propose',auth,asyncRoute(async(req,res)=>{
 const target=Number(req.body.target_country_id),type=String(req.body.treaty_type||''),message=String(req.body.message||'').trim().slice(0,1000);
 if(!['trade','alliance','non_aggression','peace','sanction'].includes(type))return res.status(400).json({error:'نوع پیمان نامعتبر است.'});
 const own=await pool.query('SELECT id FROM countries WHERE owner_id=$1',[req.user.id]);
 if(!own.rowCount)return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'});
 if(!Number.isInteger(target)||target<1||target>30||target===Number(own.rows[0].id))return res.status(400).json({error:'کشور مقصد را از فهرست انتخاب کن.'});
 const destination=await pool.query('SELECT id FROM countries WHERE id=$1 AND owner_id IS NOT NULL',[target]);
 if(!destination.rowCount)return res.status(404).json({error:'کشور مقصد وجود ندارد یا هنوز فرمانده‌ای ندارد.'});
 const q=await pool.query("INSERT INTO diplomacy_treaties(proposer_country_id,target_country_id,treaty_type,terms) VALUES($1,$2,$3,$4::jsonb) RETURNING *",[own.rows[0].id,target,type,JSON.stringify(message?{message}:{})]);
 res.status(201).json({treaty:q.rows[0]});
}));
app.get('/api/diplomacy',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT t.*,a.name_fa AS proposer_name,b.name_fa AS target_name FROM diplomacy_treaties t JOIN countries a ON a.id=t.proposer_country_id JOIN countries b ON b.id=t.target_country_id WHERE a.owner_id=$1 OR b.owner_id=$1 ORDER BY t.created_at DESC LIMIT 100',[req.user.id]);res.json({treaties:q.rows})}));
app.post('/api/diplomacy/:id/respond',auth,asyncRoute(async(req,res)=>{
 const status=req.body.status;if(!['accepted','rejected'].includes(status))return res.status(400).json({error:'پاسخ نامعتبر است.'});
 const q=await pool.query("UPDATE diplomacy_treaties t SET status=$1,updated_at=now() FROM countries c WHERE t.id=$2 AND c.id=t.target_country_id AND c.owner_id=$3 AND t.status='pending' RETURNING t.*",[status,req.params.id,req.user.id]);if(!q.rowCount)return res.status(404).json({error:'پیشنهاد در انتظار برای کشور شما پیدا نشد.'});if(status==='accepted'&&q.rows[0].treaty_type==='peace'){await pool.query("UPDATE game_wars SET status='ended',winner_country_id=NULL,ended_at=now(),updated_at=now() WHERE status='active' AND ((attacker_country_id=$1 AND defender_country_id=$2) OR (attacker_country_id=$2 AND defender_country_id=$1))",[q.rows[0].proposer_country_id,q.rows[0].target_country_id])}res.json({treaty:q.rows[0]});
}));
app.get('/api/wars',auth,asyncRoute(async(req,res)=>{
 const q=await pool.query(`
  SELECT w.*,a.name_fa AS attacker_name,d.name_fa AS defender_name,win.name_fa AS winner_name,
   CASE WHEN a.owner_id=$1 OR EXISTS(SELECT 1 FROM diplomacy_treaties t JOIN countries ally ON ally.id=CASE WHEN t.proposer_country_id=a.id THEN t.target_country_id ELSE t.proposer_country_id END WHERE t.treaty_type='alliance' AND t.status='accepted' AND (t.proposer_country_id=a.id OR t.target_country_id=a.id) AND ally.owner_id=$1) THEN 'attacker' ELSE 'defender' END AS my_side
  FROM game_wars w JOIN countries a ON a.id=w.attacker_country_id
  JOIN countries d ON d.id=w.defender_country_id LEFT JOIN countries win ON win.id=w.winner_country_id
  WHERE a.owner_id=$1 OR d.owner_id=$1
   OR EXISTS(SELECT 1 FROM diplomacy_treaties t JOIN countries ally ON ally.id=CASE WHEN t.proposer_country_id=a.id THEN t.target_country_id ELSE t.proposer_country_id END WHERE t.treaty_type='alliance' AND t.status='accepted' AND (t.proposer_country_id=a.id OR t.target_country_id=a.id) AND ally.owner_id=$1)
   OR EXISTS(SELECT 1 FROM diplomacy_treaties t JOIN countries ally ON ally.id=CASE WHEN t.proposer_country_id=d.id THEN t.target_country_id ELSE t.proposer_country_id END WHERE t.treaty_type='alliance' AND t.status='accepted' AND (t.proposer_country_id=d.id OR t.target_country_id=d.id) AND ally.owner_id=$1)
  ORDER BY w.updated_at DESC LIMIT 50
 `,[req.user.id]);
 res.json({wars:q.rows});
}));
app.post('/api/wars/declare',auth,asyncRoute(async(req,res)=>{
 const target=Number(req.body.target_country_id);
 if(!Number.isInteger(target)||target<1||target>30)return res.status(400).json({error:'کشور مقصد معتبر نیست.'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const own=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);
  if(!own.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'})}
  const attacker=Number(own.rows[0].id);
  if(attacker===target){await client.query('ROLLBACK');return res.status(400).json({error:'نمی‌توانی به کشور خودت اعلان جنگ کنی.'})}
  const defender=await client.query('SELECT id FROM countries WHERE id=$1 AND owner_id IS NOT NULL FOR UPDATE',[target]);
  if(!defender.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'کشور مقصد هنوز بازیکن ندارد.'})}
  const pact=await client.query("SELECT id FROM diplomacy_treaties WHERE treaty_type IN ('non_aggression','alliance') AND status='accepted' AND ((proposer_country_id=$1 AND target_country_id=$2) OR (proposer_country_id=$2 AND target_country_id=$1)) LIMIT 1",[attacker,target]);
  if(pact.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'میان دو کشور پیمان عدم تعرض یا ائتلاف برقرار است.'})}
  const funds=await client.query('SELECT treasury FROM country_economy WHERE country_id=$1 FOR UPDATE',[attacker]);
  if(Number(funds.rows[0]?.treasury||0)<2000){await client.query('ROLLBACK');return res.status(400).json({error:'برای اعلان جنگ حداقل ۲۰۰۰ اعتبار لازم است.'})}
  await client.query('UPDATE country_economy SET treasury=treasury-2000,updated_at=now() WHERE country_id=$1',[attacker]);
  const created=await client.query("INSERT INTO game_wars(attacker_country_id,defender_country_id) VALUES($1,$2) RETURNING *",[attacker,target]);
  await client.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('war_declared',$1,$2,jsonb_build_object('target_country_id',$3,'war_id',$4))",[attacker,req.user.id,target,created.rows[0].id]);
  await client.query('COMMIT');res.status(201).json({war:created.rows[0]});
 }catch(e){await client.query('ROLLBACK');if(e.code==='23505')return res.status(409).json({error:'میان این دو کشور جنگ در انتظار یا در جریان است.'});throw e}finally{client.release()}
}));
app.post('/api/wars/:id/respond',auth,asyncRoute(async(req,res)=>{
 const status=req.body.status;
 if(!['accepted','rejected'].includes(status))return res.status(400).json({error:'پاسخ جنگ معتبر نیست.'});
 const q=await pool.query("UPDATE game_wars w SET status=$1,updated_at=now() FROM countries c WHERE w.id=$2 AND c.id=w.defender_country_id AND c.owner_id=$3 AND w.status='pending' RETURNING w.*",[status==='accepted'?'active':'rejected',req.params.id,req.user.id]);
 if(!q.rowCount)return res.status(404).json({error:'درخواست جنگ در انتظار برای کشور شما پیدا نشد.'});
 await pool.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES($1,$2,$3,jsonb_build_object('war_id',$4))",[status==='accepted'?'war_accepted':'war_rejected',q.rows[0].defender_country_id,req.user.id,q.rows[0].id]);
 res.json({war:q.rows[0]});
}));

app.get('/api/wars/:id/front',auth,asyncRoute(async(req,res)=>{
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const q=await client.query(`SELECT w.*,a.name_fa AS attacker_name,d.name_fa AS defender_name,a.owner_id AS attacker_owner,d.owner_id AS defender_owner FROM game_wars w JOIN countries a ON a.id=w.attacker_country_id JOIN countries d ON d.id=w.defender_country_id WHERE w.id=$1`,[req.params.id]);
  if(!q.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'جنگ یا دسترسی شما پیدا نشد.'})}
  const war=q.rows[0];
  await client.query("INSERT INTO war_front_participants(war_id,country_id,side) VALUES($1,$2,'attacker'),($1,$3,'defender') ON CONFLICT(war_id,country_id) DO NOTHING",[war.id,war.attacker_country_id,war.defender_country_id]);
  await client.query(`INSERT INTO war_front_participants(war_id,country_id,side)
   SELECT $1,ally.id,$3 FROM diplomacy_treaties t JOIN countries ally ON ally.id=CASE WHEN t.proposer_country_id=$2 THEN t.target_country_id ELSE t.proposer_country_id END
   WHERE t.treaty_type='alliance' AND t.status='accepted' AND (t.proposer_country_id=$2 OR t.target_country_id=$2) AND ally.owner_id IS NOT NULL AND ally.id<>$2 AND ally.id<>$4
   ON CONFLICT(war_id,country_id) DO NOTHING`,[war.id,war.attacker_country_id,'attacker',war.defender_country_id]);
  await client.query(`INSERT INTO war_front_participants(war_id,country_id,side)
   SELECT $1,ally.id,$3 FROM diplomacy_treaties t JOIN countries ally ON ally.id=CASE WHEN t.proposer_country_id=$2 THEN t.target_country_id ELSE t.proposer_country_id END
   WHERE t.treaty_type='alliance' AND t.status='accepted' AND (t.proposer_country_id=$2 OR t.target_country_id=$2) AND ally.owner_id IS NOT NULL AND ally.id<>$2 AND ally.id<>$4
   ON CONFLICT(war_id,country_id) DO NOTHING`,[war.id,war.defender_country_id,'defender',war.attacker_country_id]);
  const mine=await client.query('SELECT p.country_id FROM war_front_participants p JOIN countries c ON c.id=p.country_id WHERE p.war_id=$1 AND c.owner_id=$2 LIMIT 1',[war.id,req.user.id]);
  if(!mine.rowCount){await client.query('ROLLBACK');return res.status(403).json({error:'فقط طرف‌های جنگ و متحدان دارای پیمان فعال می‌توانند وارد جبهه شوند.'})}
  const myCountryId=Number(mine.rows[0].country_id);
  if(war.status==='active'){
   await client.query(`INSERT INTO war_front_objectives(war_id,objective_code,label,x,y,reward_credits,reward_resource,reward_amount) VALUES ($1,'north','شهرک شمالی',5,2,300,'food',250),($1,'central','مرکز صنعتی',5,5,500,'steel',150),($1,'south','بندر جنوبی',5,8,400,'fuel',200) ON CONFLICT(war_id,objective_code) DO NOTHING`,[war.id]);
   await client.query(`INSERT INTO war_front_units(war_id,country_id,unit_type,branch,x,y,strength,combat_power) SELECT $1,u.country_id,u.unit_type,u.branch,CASE WHEN p.side='attacker' THEN 2 ELSE 9 END,CASE u.branch WHEN 'land' THEN 2 WHEN 'air' THEN 4 WHEN 'naval' THEN 7 WHEN 'missile' THEN 9 ELSE 6 END,u.quantity,u.combat_power FROM country_military_units u JOIN war_front_participants p ON p.country_id=u.country_id AND p.war_id=$1 WHERE u.quantity>0 ON CONFLICT(war_id,country_id,unit_type) DO NOTHING`,[war.id]);
  }
  const [units,objectives]=await Promise.all([client.query('SELECT id,country_id,unit_type,branch,x,y,strength,combat_power,updated_at FROM war_front_units WHERE war_id=$1 AND strength>0 ORDER BY country_id,branch,unit_type',[war.id]),client.query('SELECT id,objective_code,label,x,y,controller_country_id FROM war_front_objectives WHERE war_id=$1 ORDER BY y',[war.id])]);
  await client.query('COMMIT');res.json({war:{id:war.id,status:war.status,attacker_country_id:war.attacker_country_id,defender_country_id:war.defender_country_id,attacker_name:war.attacker_name,defender_name:war.defender_name},my_country_id:myCountryId,participants:(await client.query('SELECT p.country_id,p.side,c.name_fa,c.owner_id FROM war_front_participants p JOIN countries c ON c.id=p.country_id WHERE p.war_id=$1 ORDER BY p.side,p.country_id',[war.id])).rows,units:units.rows,objectives:objectives.rows});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.post('/api/wars/:id/front/move',auth,asyncRoute(async(req,res)=>{
 const unitId=Number(req.body.unit_id),x=Number(req.body.x),y=Number(req.body.y);
 if(!Number.isInteger(unitId)||!Number.isInteger(x)||!Number.isInteger(y)||x<1||x>10||y<1||y>10)return res.status(400).json({error:'موقعیت یا یگان انتخاب‌شده معتبر نیست.'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const q=await client.query(`SELECT u.*,w.status,w.attacker_country_id,w.defender_country_id,c.owner_id AS unit_owner,p.side AS front_side FROM war_front_units u JOIN game_wars w ON w.id=u.war_id JOIN war_front_participants p ON p.war_id=w.id AND p.country_id=u.country_id JOIN countries c ON c.id=u.country_id WHERE u.id=$1 AND u.war_id=$2 FOR UPDATE OF u,w`,[unitId,req.params.id]);
  if(!q.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'یگان در میدان پیدا نشد.'})}
  const u=q.rows[0],mine=Number(u.unit_owner)===Number(req.user.id)?Number(u.country_id):0;
  if(!mine||Number(u.country_id)!==mine){await client.query('ROLLBACK');return res.status(403).json({error:'فقط می‌توانی یگان‌های کشور خودت را حرکت بدهی.'})}
  if(u.status!=='active'){await client.query('ROLLBACK');return res.status(409).json({error:'این جبهه دیگر فعال نیست.'})}
  if(Math.abs(Number(u.x)-x)+Math.abs(Number(u.y)-y)>2){await client.query('ROLLBACK');return res.status(400).json({error:'برد حرکت هر دستور حداکثر دو خانه است.'})}
  const moved=await client.query('UPDATE war_front_units SET x=$2,y=$3,updated_at=now() WHERE id=$1 RETURNING *',[unitId,x,y]);
  const captured=await client.query('UPDATE war_front_objectives SET controller_country_id=$3 WHERE war_id=$1 AND x=$2 AND y=$4 AND controller_country_id IS DISTINCT FROM $3 RETURNING label,reward_credits,reward_resource,reward_amount',[req.params.id,x,mine,y]);
  if(captured.rowCount){const resourceColumns={food:'food',steel:'steel',fuel:'fuel'};const resource=resourceColumns[captured.rows[0].reward_resource];if(Number(captured.rows[0].reward_credits)>0)await creditCountryTreasury(client,mine,captured.rows[0].reward_credits,'battle_objective_reward');if(resource){const reward=Number(captured.rows[0].reward_amount)||0,owner=await client.query('SELECT occupied_by_country_id FROM countries WHERE id=$1',[mine]),occupierId=owner.rows[0]?.occupied_by_country_id?Number(owner.rows[0].occupied_by_country_id):null,localAmount=occupierId?Math.floor(reward*0.2):reward,tributeAmount=reward-localAmount;await client.query('UPDATE country_economy SET '+resource+'='+resource+'+$2,updated_at=now() WHERE country_id=$1',[mine,localAmount]);if(occupierId&&tributeAmount)await client.query('UPDATE country_economy SET '+resource+'='+resource+'+$2,updated_at=now() WHERE country_id=$1',[occupierId,tributeAmount]);}}
  const control=await client.query(`SELECT count(*)::int AS n FROM war_front_objectives o JOIN war_front_participants p ON p.war_id=o.war_id AND p.country_id=o.controller_country_id WHERE o.war_id=$1 AND p.side=$2`,[req.params.id,u.front_side]);
  let victory=false;
  if(Number(control.rows[0]?.n||0)>=2){
   const ended=await client.query("UPDATE game_wars SET status='ended',winner_country_id=$2,ended_at=now(),updated_at=now() WHERE id=$1 AND status='active' RETURNING id",[req.params.id,mine]);
   if(ended.rowCount){await creditCountryTreasury(client,mine,1500,'war_victory_reward');await applyCountryOccupation(client,mine,u.attacker_country_id,u.defender_country_id);victory=true;}
  }
  await client.query('COMMIT');res.json({unit:moved.rows[0],captured:captured.rows[0]||null,victory,message:(captured.rowCount?'هدف '+captured.rows[0].label+' تصرف شد؛ '+captured.rows[0].reward_credits+' اعتبار و '+captured.rows[0].reward_amount+' واحد '+captured.rows[0].reward_resource+' دریافت کردی. ':'موقعیت یگان به‌روزرسانی شد. ')+(victory?'با کنترل دو هدف از سه هدف راهبردی، جنگ را بردی و ۱۵۰۰ اعتبار پاداش گرفتی.':'')});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.post('/api/wars/:id/front/attack',auth,asyncRoute(async(req,res)=>{
 const unitId=Number(req.body.unit_id),targetId=Number(req.body.target_unit_id);
 if(!Number.isInteger(unitId)||!Number.isInteger(targetId)||unitId===targetId)return res.status(400).json({error:'یگان مهاجم یا هدف معتبر نیست.'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const q=await client.query(`SELECT u.*,w.status,w.attacker_country_id,w.defender_country_id,c.owner_id AS unit_owner,p.side AS front_side FROM war_front_units u JOIN game_wars w ON w.id=u.war_id JOIN war_front_participants p ON p.war_id=w.id AND p.country_id=u.country_id JOIN countries c ON c.id=u.country_id WHERE u.id IN ($1,$2) AND u.war_id=$3 FOR UPDATE OF u,w`,[unitId,targetId,req.params.id]);
  const own=q.rows.find(v=>Number(v.id)===unitId),enemy=q.rows.find(v=>Number(v.id)===targetId);
  if(!own||!enemy){await client.query('ROLLBACK');return res.status(404).json({error:'یگان مهاجم یا هدف پیدا نشد.'})}
  const mine=Number(own.unit_owner)===Number(req.user.id)?Number(own.country_id):0;
  if(!mine||own.front_side===enemy.front_side){await client.query('ROLLBACK');return res.status(403).json({error:'برای حمله باید یگان خودت و یگان دشمن را انتخاب کنی.'})}
  if(own.status!=='active'||enemy.status!=='active'){await client.query('ROLLBACK');return res.status(409).json({error:'جنگ فعال نیست.'})}
  if(Math.abs(Number(own.x)-Number(enemy.x))+Math.abs(Number(own.y)-Number(enemy.y))>1){await client.query('ROLLBACK');return res.status(400).json({error:'حمله فقط به خانه مجاور امکان‌پذیر است.'})}
  const damage=Math.max(1,Math.floor(Number(own.combat_power)/25)),remaining=Math.max(0,Number(enemy.strength)-damage);
  if(remaining===0)await client.query('DELETE FROM war_front_units WHERE id=$1',[targetId]);else await client.query('UPDATE war_front_units SET strength=$2,updated_at=now() WHERE id=$1',[targetId,remaining]);
  await client.query('COMMIT');res.json({damage,remaining,eliminated:remaining===0,message:remaining===0?'یگان هدف از میدان خارج شد.':'به یگان دشمن آسیب وارد شد.'});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.post('/api/wars/:id/engage',auth,asyncRoute(async(req,res)=>{
 const branch=String(req.body.branch||''),fields={land:'land_readiness',air:'air_readiness',naval:'naval_readiness'};
 if(!fields[branch])return res.status(400).json({error:'شاخه نیرو معتبر نیست.'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const wq=await client.query("SELECT * FROM game_wars WHERE id=$1 AND status='active' FOR UPDATE",[req.params.id]);
  if(!wq.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'جنگ فعالی پیدا نشد.'})}
  const war=wq.rows[0],own=await client.query('SELECT id FROM countries WHERE owner_id=$1',[req.user.id]);
  const countryId=Number(own.rows[0]?.id||0);
  const side=countryId===Number(war.attacker_country_id)?'attacker':countryId===Number(war.defender_country_id)?'defender':null;
  if(!side){await client.query('ROLLBACK');return res.status(403).json({error:'شما یکی از طرف‌های این جنگ نیستی.'})}
  const round=Number(war.round_no)+1,actionColumn=side+'_action_round';
  if(Number(war[actionColumn])===round){await client.query('ROLLBACK');return res.status(409).json({error:'نیروی کشور شما در این دور اقدام کرده است؛ منتظر طرف مقابل بمان.'})}
  const military=await client.query('SELECT '+fields[branch]+' AS readiness FROM country_military WHERE country_id=$1 FOR UPDATE',[countryId]);
  const readiness=Number(military.rows[0]?.readiness||0),cost=600+readiness*10;
  const funds=await client.query('SELECT treasury FROM country_economy WHERE country_id=$1 FOR UPDATE',[countryId]);
  if(Number(funds.rows[0]?.treasury||0)<cost){await client.query('ROLLBACK');return res.status(400).json({error:'اعتبار خزانه برای این عملیات کافی نیست.'})}
  const force=await client.query("SELECT COALESCE(SUM(quantity*combat_power),0)::bigint AS power FROM country_military_units WHERE country_id=$1 AND (branch=$2 OR ($2='air' AND branch='defense') OR ($2='land' AND branch='missile'))",[countryId,branch]);
  const score=readiness+Math.min(80,Math.floor(Number(force.rows[0]?.power||0)/10))+crypto.randomInt(0,16);
  await client.query('UPDATE country_economy SET treasury=treasury-$2,updated_at=now() WHERE country_id=$1',[countryId,cost]);
  await client.query('UPDATE country_military SET '+fields[branch]+'=GREATEST(0,'+fields[branch]+'-1),updated_at=now() WHERE country_id=$1',[countryId]);
  const attackerPoints=Number(war.attacker_points)+(side==='attacker'?score:0),defenderPoints=Number(war.defender_points)+(side==='defender'?score:0);
  const updated=await client.query(`
   UPDATE game_wars SET attacker_points=$2,defender_points=$3,
    attacker_action_round=CASE WHEN $4='attacker' THEN $5 ELSE attacker_action_round END,
    defender_action_round=CASE WHEN $4='defender' THEN $5 ELSE defender_action_round END,
    updated_at=now() WHERE id=$1 RETURNING *
  `,[war.id,attackerPoints,defenderPoints,side,round]);
  let result=updated.rows[0];
  const roundComplete=Number(result.attacker_action_round)===round&&Number(result.defender_action_round)===round;
  if(roundComplete&&round>=10){
   const winner=attackerPoints===defenderPoints?null:attackerPoints>defenderPoints?Number(war.attacker_country_id):Number(war.defender_country_id);
   const ended=await client.query("UPDATE game_wars SET status='ended',round_no=$2,winner_country_id=$3,ended_at=now(),updated_at=now() WHERE id=$1 RETURNING *",[war.id,round,winner]);
   result=ended.rows[0];
   if(winner){await creditCountryTreasury(client,winner,1500,'war_victory_reward');await applyCountryOccupation(client,winner,war.attacker_country_id,war.defender_country_id);}
   await client.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('war_ended',$1,$2,jsonb_build_object('war_id',$3,'winner_country_id',$4))",[winner||countryId,req.user.id,war.id,winner]);
  }else if(roundComplete){
   const next=await client.query('UPDATE game_wars SET round_no=$2,updated_at=now() WHERE id=$1 RETURNING *',[war.id,round]);
   result=next.rows[0];
  }
  await client.query('COMMIT');res.json({war:result,score,round_complete:roundComplete});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.get('/api/statements',asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT s.country_id,s.title,s.body,s.updated_at,c.name_fa AS country_name,p.display_name FROM country_statements s JOIN countries c ON c.id=s.country_id JOIN players p ON p.id=s.author_player_id ORDER BY s.updated_at DESC`);
 res.json({statements:q.rows});
}));
app.put('/api/statements',auth,asyncRoute(async(req,res)=>{
 const title=String(req.body.title||'').trim().slice(0,120),body=String(req.body.body||'').trim();
 if(title.length<3||body.length<10||body.length>2000)return res.status(400).json({error:'عنوان باید حداقل ۳ و متن بیانیه بین ۱۰ تا ۲۰۰۰ نویسه باشد.'});
 const country=await pool.query('SELECT id FROM countries WHERE owner_id=$1',[req.user.id]);
 if(!country.rowCount)return res.status(409).json({error:'برای انتشار بیانیه ابتدا باید کشور خود را انتخاب کنی.'});
 const q=await pool.query(`INSERT INTO country_statements(country_id,author_player_id,title,body) VALUES($1,$2,$3,$4)
 ON CONFLICT(country_id) DO UPDATE SET author_player_id=EXCLUDED.author_player_id,title=EXCLUDED.title,body=EXCLUDED.body,updated_at=now()
 RETURNING country_id,title,body,updated_at`,[country.rows[0].id,req.user.id,title,body]);
 res.status(200).json({statement:q.rows[0]});
}));
app.get('/api/bulletins',asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT b.id,b.category,b.title,b.body,b.created_at,c.name_fa AS country_name,p.display_name FROM country_bulletins b JOIN countries c ON c.id=b.country_id JOIN players p ON p.id=b.author_player_id ORDER BY b.created_at DESC LIMIT 60`);
 res.json({bulletins:q.rows});
}));
app.post('/api/bulletins',auth,asyncRoute(async(req,res)=>{
 const title=String(req.body.title||'').trim().slice(0,100),body=String(req.body.body||'').trim(),category=String(req.body.category||'tip');
 if(title.length<3||body.length<8||body.length>1000)return res.status(400).json({error:'عنوان باید حداقل ۳ و متن بین ۸ تا ۱۰۰۰ نویسه باشد.'});
 if(!['tip','announcement','trade','diplomacy','security'].includes(category))return res.status(400).json({error:'دسته‌بندی تابلو معتبر نیست.'});
 const country=await pool.query('SELECT id FROM countries WHERE owner_id=$1',[req.user.id]);
 if(!country.rowCount)return res.status(409).json({error:'برای انتشار پیام در تابلوی کشورها ابتدا کشور خود را انتخاب کن.'});
 const recent=await pool.query("SELECT count(*)::int AS n FROM country_bulletins WHERE author_player_id=$1 AND created_at>now()-interval '24 hours'",[req.user.id]);
 if(recent.rows[0].n>=5)return res.status(429).json({error:'هر کشور در ۲۴ ساعت حداکثر ۵ پیام می‌تواند منتشر کند.'});
 const q=await pool.query('INSERT INTO country_bulletins(country_id,author_player_id,category,title,body) VALUES($1,$2,$3,$4,$5) RETURNING id,category,title,body,created_at',[country.rows[0].id,req.user.id,category,title,body]);
 res.status(201).json({bulletin:q.rows[0]});
}));
app.delete('/api/admin/bulletins/:id',auth,admin,asyncRoute(async(req,res)=>{
 const q=await pool.query('DELETE FROM country_bulletins WHERE id=$1 RETURNING id',[req.params.id]);
 if(!q.rowCount)return res.status(404).json({error:'پیام پیدا نشد.'});
 res.json({ok:true});
}));
app.get('/api/messages',auth,asyncRoute(async(req,res)=>{const q=await pool.query('SELECT m.id,m.channel,m.body,m.created_at,p.username,p.display_name,c.name_fa AS country_name FROM game_messages m JOIN players p ON p.id=m.player_id LEFT JOIN countries c ON c.id=m.country_id ORDER BY m.id DESC LIMIT 100');res.json({messages:q.rows.reverse()})}));
app.post('/api/messages',auth,asyncRoute(async(req,res)=>{const body=String(req.body.body||'').trim(),channel=req.body.channel==='diplomacy'?'diplomacy':'global';if(!body||body.length>1000)return res.status(400).json({error:'متن پیام باید بین ۱ تا ۱۰۰۰ نویسه باشد.'});const c=await pool.query('SELECT id FROM countries WHERE owner_id=$1',[req.user.id]);const q=await pool.query('INSERT INTO game_messages(player_id,country_id,channel,body) VALUES($1,$2,$3,$4) RETURNING id,channel,body,created_at',[req.user.id,c.rows[0]?.id||null,channel,body]);res.status(201).json({message:q.rows[0]})}));
app.get('/api/admin/login-codes',auth,admin,asyncRoute(async(req,res)=>{
 const q=await pool.query("SELECT id,phone,code_value,display_name,created_at,expires_at,attempts FROM phone_login_codes WHERE used_at IS NULL AND expires_at>now() AND attempts<5 ORDER BY id DESC LIMIT 50");
 res.json({codes:q.rows});
}));
app.post('/api/admin/login-codes/:id/revoke',auth,admin,asyncRoute(async(req,res)=>{
 const q=await pool.query("UPDATE phone_login_codes SET used_at=now() WHERE id=$1 AND used_at IS NULL RETURNING id",[req.params.id]);
 if(!q.rowCount)return res.status(404).json({error:'درخواست فعال پیدا نشد.'});res.json({ok:true});
}));
app.get('/api/admin/players',auth,admin,asyncRoute(async(req,res)=>{
 const q=await pool.query(`
  SELECT p.id,p.username,p.display_name,p.phone,p.role,p.is_banned,p.created_at,p.last_seen_at,c.id AS country_id,c.name_fa AS country_name
  FROM players p LEFT JOIN countries c ON c.owner_id=p.id ORDER BY p.created_at DESC LIMIT 200
 `);
 res.json({players:q.rows});
}));
app.put('/api/admin/players/:id/ban',auth,admin,asyncRoute(async(req,res)=>{
 const banned=req.body.banned;
 if(typeof banned!=='boolean')return res.status(400).json({error:'وضعیت مسدودسازی معتبر نیست.'});
 if(String(req.params.id)===String(req.user.id))return res.status(400).json({error:'مدیر اصلی نمی‌تواند حساب خودش را مسدود کند.'});
 const q=await pool.query("UPDATE players SET is_banned=$1 WHERE id=$2 AND role='player' RETURNING id,username,is_banned",[banned,req.params.id]);
 if(!q.rowCount)return res.status(404).json({error:'بازیکن عادی پیدا نشد.'});
 res.json({player:q.rows[0]});
}));
app.get('/api/admin/countries',auth,admin,asyncRoute(async(req,res)=>{
 const q=await pool.query('SELECT c.id,c.name_fa,c.name_en,c.owner_id,p.display_name AS owner_name,e.treasury,e.food,e.energy,e.fuel,e.raw_materials,e.steel,e.machinery,e.electronics,e.consumer_goods,e.medicine FROM countries c LEFT JOIN players p ON p.id=c.owner_id LEFT JOIN country_economy e ON e.country_id=c.id ORDER BY c.id');
 res.json({countries:q.rows});
}));
app.put('/api/admin/countries/:id/resources',auth,admin,asyncRoute(async(req,res)=>{
 const resource=String(req.body.resource||''),mode=req.body.mode==='add'?'add':'set',amount=Number(req.body.amount);
 const allowed=['treasury','food','energy','fuel','raw_materials','steel','machinery','electronics','consumer_goods','medicine'];
 if(!allowed.includes(resource)||!Number.isSafeInteger(amount)||amount<0||amount>1000000000000)return res.status(400).json({error:'منبع یا مقدار واردشده معتبر نیست.'});
 await pool.query('INSERT INTO country_economy(country_id) VALUES($1) ON CONFLICT DO NOTHING',[req.params.id]);
 const q=await pool.query("UPDATE country_economy SET "+resource+"=CASE WHEN $2='add' THEN "+resource+"+$3 ELSE $3 END,updated_at=now() WHERE country_id=$1 RETURNING country_id,"+resource+" AS value",[req.params.id,mode,amount]);
 if(!q.rowCount)return res.status(404).json({error:'کشور پیدا نشد.'});res.json({economy:q.rows[0]});
}));
app.put('/api/admin/countries/:id/owner',auth,admin,asyncRoute(async(req,res)=>{
 const ownerId=req.body.player_id===null||Number(req.body.player_id)===0?null:Number(req.body.player_id);
 if(ownerId!==null&&(!Number.isInteger(ownerId)||ownerId<1))return res.status(400).json({error:'شناسه بازیکن معتبر نیست.'});
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const country=await client.query('SELECT id FROM countries WHERE id=$1 FOR UPDATE',[req.params.id]);
  if(!country.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'کشور پیدا نشد.'})}
  if(ownerId!==null){
   const player=await client.query('SELECT id FROM players WHERE id=$1 AND is_banned=false FOR UPDATE',[ownerId]);
   if(!player.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'بازیکن فعال پیدا نشد.'})}
   const existing=await client.query('SELECT id FROM countries WHERE owner_id=$1 AND id<>$2',[ownerId,req.params.id]);
   if(existing.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'این بازیکن هم‌اکنون مالک کشور دیگری است.'})}
  }
  const q=await client.query('UPDATE countries SET owner_id=$1,claimed_at=CASE WHEN $1 IS NULL THEN NULL ELSE COALESCE(claimed_at,now()) END WHERE id=$2 RETURNING id,name_fa,owner_id',[ownerId,req.params.id]);
  if(ownerId!==null){await client.query('INSERT INTO country_economy(country_id) VALUES($1) ON CONFLICT DO NOTHING',[req.params.id]);await client.query('INSERT INTO country_military(country_id) VALUES($1) ON CONFLICT DO NOTHING',[req.params.id])}
  await client.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('admin_country_owner_changed',$1,$2,jsonb_build_object('new_owner_id',$3))",[req.params.id,req.user.id,ownerId]);
  await client.query('COMMIT');res.json({country:q.rows[0]});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.get('/api/admin/messages',auth,admin,asyncRoute(async(req,res)=>{
 const q=await pool.query('SELECT m.id,m.body,m.channel,m.created_at,p.display_name,p.username,c.name_fa AS country_name FROM game_messages m JOIN players p ON p.id=m.player_id LEFT JOIN countries c ON c.id=m.country_id ORDER BY m.id DESC LIMIT 100');
 res.json({messages:q.rows});
}));
app.delete('/api/admin/messages/:id',auth,admin,asyncRoute(async(req,res)=>{
 const q=await pool.query('DELETE FROM game_messages WHERE id=$1 RETURNING id',[req.params.id]);
 if(!q.rowCount)return res.status(404).json({error:'پیام پیدا نشد.'});res.json({ok:true});
}));
app.post('/api/admin/events',auth,admin,asyncRoute(async(req,res)=>{
 const title=String(req.body.title||'').trim().slice(0,100),body=String(req.body.body||'').trim().slice(0,1000);
 if(title.length<2||body.length<2)return res.status(400).json({error:'عنوان و متن اعلان را کامل وارد کن.'});
 const q=await pool.query("INSERT INTO game_events(event_type,actor_player_id,payload) VALUES('admin_announcement',$1,jsonb_build_object('title',$2,'body',$3)) RETURNING id,created_at",[req.user.id,title,body]);
 res.status(201).json({event:q.rows[0]});
}));
app.put('/api/admin/settings',auth,admin,asyncRoute(async(req,res)=>{
 const interval=Number(req.body.turn_interval_minutes);
 if(!Number.isInteger(interval)||interval<5||interval>240)return res.status(400).json({error:'فاصله نوبت باید بین ۵ تا ۲۴۰ دقیقه باشد.'});
 const q=await pool.query("UPDATE world_state SET turn_interval_minutes=$1,last_tick_at=CASE WHEN status='running' THEN now() ELSE last_tick_at END,updated_at=now() WHERE id=1 RETURNING turn_interval_minutes",[interval]);
 res.json({settings:q.rows[0]});
}));
app.get('/api/admin/wars',auth,admin,asyncRoute(async(req,res)=>{
 const q=await pool.query("SELECT w.id,w.status,w.round_no,w.attacker_points,w.defender_points,a.name_fa AS attacker_name,d.name_fa AS defender_name FROM game_wars w JOIN countries a ON a.id=w.attacker_country_id JOIN countries d ON d.id=w.defender_country_id WHERE w.status IN ('pending','active') ORDER BY w.updated_at DESC LIMIT 100");
 res.json({wars:q.rows});
}));
app.post('/api/admin/wars/:id/end',auth,admin,asyncRoute(async(req,res)=>{
 const q=await pool.query("UPDATE game_wars SET status='ended',winner_country_id=NULL,ended_at=now(),updated_at=now() WHERE id=$1 AND status IN ('pending','active') RETURNING id,status",[req.params.id]);
 if(!q.rowCount)return res.status(404).json({error:'جنگ باز پیدا نشد.'});res.json({war:q.rows[0]});
}));
app.get('/api/admin/overview',auth,admin,asyncRoute(async(req,res)=>{const q=await pool.query("SELECT (SELECT count(*)::int FROM players) players,(SELECT count(*)::int FROM countries WHERE owner_id IS NOT NULL) claimed,(SELECT status FROM world_state WHERE id=1) world_status,(SELECT count(*)::int FROM players WHERE is_banned) banned_players,(SELECT count(*)::int FROM phone_login_codes WHERE used_at IS NULL AND expires_at>now()) pending_codes,(SELECT count(*)::int FROM game_wars WHERE status='active') active_wars,(SELECT turn_interval_minutes FROM world_state WHERE id=1) turn_interval_minutes");res.json(q.rows[0])}));
app.post('/api/admin/world',auth,admin,asyncRoute(async(req,res)=>{const status=req.body.status;if(!['waiting','running','paused'].includes(status))return res.status(400).json({error:'وضعیت جهان نامعتبر است.'});if(status==='running'){const n=await pool.query('SELECT count(*)::int AS n FROM countries WHERE owner_id IS NOT NULL');if(n.rows[0].n<10)return res.status(409).json({error:'برای آغاز جهان حداقل ۱۰ کشور باید انتخاب شده باشد.'})}const q=await pool.query("UPDATE world_state SET status=$1,last_tick_at=CASE WHEN $1='running' THEN now() ELSE last_tick_at END,season_started_at=CASE WHEN $1='running' THEN COALESCE(season_started_at,now()) ELSE season_started_at END,season_ends_at=CASE WHEN $1='running' THEN COALESCE(season_ends_at,now()+interval '30 days') ELSE season_ends_at END,resume_on_server_start=false,updated_at=now() WHERE id=1 RETURNING *",[status]);res.json({world:q.rows[0]})}));

app.get('/api/public/trade/offers',asyncRoute(async(req,res)=>{
 const q=await pool.query("SELECT o.id,o.resource_type,o.quantity,o.unit_price,o.status,o.created_at,c.name_fa AS seller_country FROM trade_offers o JOIN countries c ON c.id=o.seller_country_id WHERE o.status='open' ORDER BY o.created_at DESC LIMIT 100");
 res.json({offers:q.rows,public:true});
}));
app.get('/api/trade/offers',auth,asyncRoute(async(req,res)=>{const q=await pool.query("SELECT o.id,o.resource_type,o.quantity,o.unit_price,o.status,o.created_at,c.name_fa AS seller_country FROM trade_offers o JOIN countries c ON c.id=o.seller_country_id WHERE o.status='open' ORDER BY o.created_at DESC LIMIT 100");res.json({offers:q.rows})}));
app.post('/api/trade/offers',auth,asyncRoute(async(req,res)=>{
 const resource=String(req.body.resource_type||''),quantity=Number(req.body.quantity),price=Number(req.body.unit_price);
 if(!['food','energy','fuel','raw_materials','steel','machinery','electronics','consumer_goods','medicine','oil','gas','uranium','gold','diamonds','aluminum','iron','copper'].includes(resource)||!Number.isSafeInteger(quantity)||quantity<1||!Number.isSafeInteger(price)||price<1||price>100000000)return res.status(400).json({error:'مشخصات پیشنهاد معامله معتبر نیست.'});
 const client=await pool.connect();try{await client.query('BEGIN');const own=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(!own.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'})}
 const id=own.rows[0].id;const stock=await client.query('SELECT '+resource+' AS amount FROM country_economy WHERE country_id=$1 FOR UPDATE',[id]);if(!stock.rowCount||Number(stock.rows[0].amount)<quantity){await client.query('ROLLBACK');return res.status(400).json({error:'موجودی این منبع کافی نیست.'})}
 await client.query('UPDATE country_economy SET '+resource+'='+resource+'-$2,updated_at=now() WHERE country_id=$1',[id,quantity]);
 const offer=await client.query('INSERT INTO trade_offers(seller_country_id,resource_type,quantity,unit_price) VALUES($1,$2,$3,$4) RETURNING *',[id,resource,quantity,price]);await client.query('COMMIT');res.status(201).json({offer:offer.rows[0]});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.post('/api/trade/offers/:id/buy',auth,asyncRoute(async(req,res)=>{
 const client=await pool.connect();try{await client.query('BEGIN');const offer=await client.query("SELECT * FROM trade_offers WHERE id=$1 AND status='open' FOR UPDATE",[req.params.id]);if(!offer.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'این پیشنهاد دیگر در دسترس نیست.'})}
 const o=offer.rows[0],buyer=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(!buyer.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'})}
 const buyerId=buyer.rows[0].id;if(buyerId===o.seller_country_id){await client.query('ROLLBACK');return res.status(400).json({error:'نمی‌توانی پیشنهاد کشور خودت را بخری.'})}const sanction=await client.query("SELECT id FROM diplomacy_treaties WHERE treaty_type='sanction' AND status='accepted' AND ((proposer_country_id=$1 AND target_country_id=$2) OR (proposer_country_id=$2 AND target_country_id=$1)) LIMIT 1",[buyerId,o.seller_country_id]);if(sanction.rowCount){await client.query('ROLLBACK');return res.status(403).json({error:'میان دو کشور تحریم تجاری فعال است.'})}
 const total=Number(o.quantity)*Number(o.unit_price);if(!Number.isSafeInteger(total)){await client.query('ROLLBACK');return res.status(400).json({error:'ارزش معامله بیش از حد مجاز است.'})}
 const funds=await client.query('SELECT treasury FROM country_economy WHERE country_id=$1 FOR UPDATE',[buyerId]);if(!funds.rowCount||Number(funds.rows[0].treasury)<total){await client.query('ROLLBACK');return res.status(400).json({error:'اعتبار خزانه برای این معامله کافی نیست.'})}
 const resource=o.resource_type;
 await client.query('UPDATE country_economy SET treasury=treasury-$2,'+resource+'='+resource+'+$3,updated_at=now() WHERE country_id=$1',[buyerId,total,o.quantity]);
 await creditCountryTreasury(client,o.seller_country_id,total,'trade_sale');
 await client.query("UPDATE trade_offers SET status='completed',buyer_country_id=$2,completed_at=now() WHERE id=$1",[o.id,buyerId]);
 await client.query('INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES(\'trade_completed\',$1,$2,jsonb_build_object(\'offer_id\',$3::bigint,\'resource\',$4::text,\'total\',$5::bigint))',[buyerId,req.user.id,o.id,resource,total]);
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
  const w=await client.query('SELECT status,start_at,last_tick_at,resume_on_server_start,turn_interval_minutes FROM world_state WHERE id=1 FOR UPDATE');
  if(!w.rowCount){await client.query('ROLLBACK');return {ran:false,reason:'missing_world'};}
  let world=w.rows[0];
  if(world.status==='waiting'&&world.start_at&&new Date(world.start_at)<=new Date()){
   const claimed=await client.query('SELECT count(*)::int AS n FROM countries WHERE owner_id IS NOT NULL');
   if(claimed.rows[0].n>=10){
    const begun=await client.query("UPDATE world_state SET status='running',season_started_at=COALESCE(season_started_at,now()),season_ends_at=COALESCE(season_ends_at,now()+interval '30 days'),last_tick_at=now(),updated_at=now() WHERE id=1 RETURNING status,start_at,last_tick_at,season_started_at,season_ends_at");
    world=begun.rows[0];
   }
  }
  if(world.status!=='running'){await client.query('ROLLBACK');return {ran:false,reason:'not_running'};}
  if(world.last_tick_at&&Date.now()-new Date(world.last_tick_at).getTime()<Number(world.turn_interval_minutes||60)*60000){await client.query('ROLLBACK');return {ran:false,reason:'cooldown'};}
  await client.query(`
   UPDATE country_economy e SET
    raw_materials=e.raw_materials+COALESCE((SELECT b.level*25 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='mine'),0),
    fuel=e.fuel+COALESCE((SELECT b.level*18 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='oil_well'),0),
    food=e.food+COALESCE((SELECT b.level*35 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='farm'),0)
  `);
  await client.query(`
   WITH power AS (
    SELECT e.country_id,LEAST(e.fuel,COALESCE((SELECT SUM(b.level)*12 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='power_plant'),0))::bigint AS consumed
    FROM country_economy e
   )
   UPDATE country_economy e SET fuel=e.fuel-power.consumed,energy=e.energy+power.consumed*2
   FROM power WHERE power.country_id=e.country_id
  `);
  await client.query(`
   UPDATE country_economy e SET
    machinery=e.machinery+LEAST(e.raw_materials,e.energy/2,COALESCE((SELECT SUM(b.level)*10 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='factory'),0)),
    raw_materials=e.raw_materials-LEAST(e.raw_materials,e.energy/2,COALESCE((SELECT SUM(b.level)*10 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='factory'),0)),
    energy=e.energy-LEAST(e.raw_materials,e.energy/2,COALESCE((SELECT SUM(b.level)*10 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='factory'),0))*2
  `);
  await client.query(`
   UPDATE country_economy e SET
    steel=e.steel+LEAST(e.raw_materials,e.energy/2,COALESCE((SELECT SUM(b.level)*12 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='steelworks'),0))*2,
    raw_materials=e.raw_materials-LEAST(e.raw_materials,e.energy/2,COALESCE((SELECT SUM(b.level)*12 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='steelworks'),0)),
    energy=e.energy-LEAST(e.raw_materials,e.energy/2,COALESCE((SELECT SUM(b.level)*12 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='steelworks'),0))*2
  `);
  await client.query(`
   UPDATE country_economy e SET
    electronics=e.electronics+LEAST(e.steel,e.energy,COALESCE((SELECT SUM(b.level)*5 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='electronics_factory'),0)),
    steel=e.steel-LEAST(e.steel,e.energy,COALESCE((SELECT SUM(b.level)*5 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='electronics_factory'),0)),
    energy=e.energy-LEAST(e.steel,e.energy,COALESCE((SELECT SUM(b.level)*5 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='electronics_factory'),0))
  `);
  await client.query(`
   UPDATE country_economy e SET
    consumer_goods=e.consumer_goods+LEAST(e.machinery,e.energy,COALESCE((SELECT SUM(b.level)*8 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='consumer_factory'),0)),
    machinery=e.machinery-LEAST(e.machinery,e.energy,COALESCE((SELECT SUM(b.level)*8 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='consumer_factory'),0)),
    energy=e.energy-LEAST(e.machinery,e.energy,COALESCE((SELECT SUM(b.level)*8 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='consumer_factory'),0))
  `);
  await client.query(`
   UPDATE country_economy e SET
    medicine=e.medicine+LEAST(e.raw_materials,e.energy,COALESCE((SELECT SUM(b.level)*3 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='chemical_plant'),0)),
    raw_materials=e.raw_materials-LEAST(e.raw_materials,e.energy,COALESCE((SELECT SUM(b.level)*3 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='chemical_plant'),0)),
    energy=e.energy-LEAST(e.raw_materials,e.energy,COALESCE((SELECT SUM(b.level)*3 FROM country_buildings b WHERE b.country_id=e.country_id AND b.building_type='chemical_plant'),0))
  `);
  const changed=await client.query(`
   WITH production AS (
    SELECT country_id,
     SUM(CASE WHEN resource_type='oil' THEN LEAST(reserve,production_per_turn) ELSE 0 END)::bigint AS oil,
     SUM(CASE WHEN resource_type='gas' THEN LEAST(reserve,production_per_turn) ELSE 0 END)::bigint AS gas,
     SUM(CASE WHEN resource_type='uranium' THEN LEAST(reserve,production_per_turn) ELSE 0 END)::bigint AS uranium,
     SUM(CASE WHEN resource_type='gold' THEN LEAST(reserve,production_per_turn) ELSE 0 END)::bigint AS gold,
     SUM(CASE WHEN resource_type='diamonds' THEN LEAST(reserve,production_per_turn) ELSE 0 END)::bigint AS diamonds,
     SUM(CASE WHEN resource_type='aluminum' THEN LEAST(reserve,production_per_turn) ELSE 0 END)::bigint AS aluminum,
     SUM(CASE WHEN resource_type='iron' THEN LEAST(reserve,production_per_turn) ELSE 0 END)::bigint AS iron,
     SUM(CASE WHEN resource_type='copper' THEN LEAST(reserve,production_per_turn) ELSE 0 END)::bigint AS copper,
     SUM(LEAST(reserve,production_per_turn)*CASE resource_type WHEN 'oil' THEN 18 WHEN 'gas' THEN 12 WHEN 'uranium' THEN 80 WHEN 'gold' THEN 55 WHEN 'diamonds' THEN 95 WHEN 'aluminum' THEN 10 WHEN 'iron' THEN 8 WHEN 'copper' THEN 12 ELSE 0 END)::bigint AS market_value
    FROM country_resource_deposits GROUP BY country_id
   ), exhausted AS (
    UPDATE country_resource_deposits d SET reserve=GREATEST(0,d.reserve-LEAST(d.reserve,d.production_per_turn)) RETURNING d.country_id
   ), maintenance AS (SELECT country_id,SUM(quantity*maintenance_per_turn)::bigint AS cost FROM country_military_units GROUP BY country_id)
   UPDATE country_economy e SET
    oil=e.oil+COALESCE(p.oil,0),gas=e.gas+COALESCE(p.gas,0),uranium=e.uranium+COALESCE(p.uranium,0),
    gold=e.gold+COALESCE(p.gold,0),diamonds=e.diamonds+COALESCE(p.diamonds,0),aluminum=e.aluminum+COALESCE(p.aluminum,0),
    iron=e.iron+COALESCE(p.iron,0),copper=e.copper+COALESCE(p.copper,0),
    gross_income_per_turn=GREATEST(0,FLOOR(e.population*e.tax_rate/100000)::bigint+e.industry_level*100+COALESCE(p.market_value,0)),
    income_per_turn=FLOOR((FLOOR(e.population*e.tax_rate/100000)::bigint+e.industry_level*100+COALESCE(p.market_value,0))*CASE WHEN c.occupied_by_country_id IS NULL THEN 1 ELSE 0.2 END),
    expenses_per_turn=COALESCE(m.cost,0)+e.industry_level*20,
    treasury=GREATEST(0,e.treasury+FLOOR((FLOOR(e.population*e.tax_rate/100000)::bigint+e.industry_level*100+COALESCE(p.market_value,0))*CASE WHEN c.occupied_by_country_id IS NULL THEN 1 ELSE 0.2 END)-COALESCE(m.cost,0)-e.industry_level*20),
    food=GREATEST(0,e.food-FLOOR(e.population/1000000)::bigint*8),energy=GREATEST(0,e.energy-e.industry_level*2),updated_at=now()
   FROM production p LEFT JOIN maintenance m ON m.country_id=p.country_id
   LEFT JOIN countries c ON c.id=p.country_id
   LEFT JOIN (SELECT count(*) AS rows_changed FROM exhausted) x ON true
   WHERE e.country_id=p.country_id RETURNING e.country_id
  `);
  const occupationTransfers=await client.query(`WITH transfers AS (SELECT c.occupied_by_country_id AS country_id,SUM(FLOOR(e.gross_income_per_turn*0.8))::bigint AS amount FROM countries c JOIN country_economy e ON e.country_id=c.id WHERE c.occupied_by_country_id IS NOT NULL GROUP BY c.occupied_by_country_id) UPDATE country_economy recipient SET treasury=recipient.treasury+transfers.amount,updated_at=now() FROM transfers WHERE recipient.country_id=transfers.country_id AND transfers.amount>0 RETURNING recipient.country_id,transfers.amount`);
  for(const transfer of occupationTransfers.rows) await client.query("INSERT INTO game_events(event_type,country_id,payload) VALUES('occupation_income_transfer',$1,jsonb_build_object('amount',$2::bigint,'share_percent',80))",[transfer.country_id,transfer.amount]);
  await client.query('UPDATE world_state SET last_tick_at=now(),updated_at=now() WHERE id=1');
  await client.query("INSERT INTO game_events(event_type,payload) VALUES('economic_tick',jsonb_build_object('countries_updated',$1::integer,'ruleset','production-consumption-v1'))",[changed.rowCount]);
  await client.query('COMMIT');
  return {ran:true,countries_updated:changed.rowCount};
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
app.post('/api/admin/tick',auth,admin,asyncRoute(async(req,res)=>{
 const result=await runEconomicTick();
 if(!result.ran&&result.reason==='not_running')return res.status(409).json({error:'جهان باید در حال اجرا باشد.'});
 if(!result.ran&&result.reason==='cooldown'){const w=await pool.query('SELECT turn_interval_minutes FROM world_state WHERE id=1');return res.status(429).json({error:'هر نوبت اقتصادی فقط هر '+(w.rows[0]?.turn_interval_minutes||60)+' دقیقه اجرا می‌شود.'})}
 res.json({ok:true,countries_updated:result.countries_updated});
}));

const MILITARY_CATALOG={
 infantry:{label:'نیروی پیاده',branch:'land',price:45,steel:0,electronics:0,fuel:0,maintenance:1,power:1},
 tank:{label:'تانک',branch:'land',price:720,steel:5,electronics:0,fuel:2,maintenance:8,power:8},
 artillery:{label:'توپخانه',branch:'land',price:880,steel:6,electronics:1,fuel:1,maintenance:6,power:7},
 fighter:{label:'جنگنده',branch:'air',price:1850,steel:6,electronics:5,fuel:3,maintenance:12,power:14},
 bomber:{label:'بمب‌افکن',branch:'air',price:2450,steel:8,electronics:7,fuel:4,maintenance:15,power:18},
 frigate:{label:'ناوچه',branch:'naval',price:3100,steel:12,electronics:6,fuel:5,maintenance:20,power:20},
 submarine:{label:'زیردریایی',branch:'naval',price:3600,steel:14,electronics:8,fuel:6,maintenance:22,power:24},
 missile:{label:'موشک راهبردی',branch:'missile',price:1250,steel:3,electronics:3,fuel:2,maintenance:5,power:12},
 air_defense:{label:'سامانه پدافند',branch:'defense',price:2200,steel:8,electronics:6,fuel:2,maintenance:10,power:16}
};
app.get('/api/public/military/units',asyncRoute(async(req,res)=>{
 const q=await pool.query('SELECT unit_type,branch,COALESCE(SUM(quantity),0)::bigint AS quantity FROM country_military_units GROUP BY unit_type,branch ORDER BY branch,unit_type');
 res.json({units:q.rows,catalog:Object.entries(MILITARY_CATALOG).map(([unit_type,v])=>({unit_type,...v})),public:true});
}));
app.get('/api/military/units',auth,asyncRoute(async(req,res)=>{
 const c=await pool.query('SELECT id FROM countries WHERE owner_id=$1',[req.user.id]);
 if(!c.rowCount)return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'});
 const q=await pool.query('SELECT unit_type,branch,quantity,maintenance_per_turn,combat_power FROM country_military_units WHERE country_id=$1 ORDER BY branch,unit_type',[c.rows[0].id]);
 res.json({units:q.rows,catalog:Object.entries(MILITARY_CATALOG).map(([unit_type,v])=>({unit_type,...v}))});
}));
app.post('/api/military/purchase',auth,asyncRoute(async(req,res)=>{
 const type=String(req.body.unit_type||''),quantity=Number(req.body.quantity||1),item=MILITARY_CATALOG[type];
 if(!item||!Number.isInteger(quantity)||quantity<1||quantity>100)return res.status(400).json({error:'نوع یا تعداد تجهیزات معتبر نیست؛ تعداد باید بین ۱ تا ۱۰۰ باشد.'});
 const total={treasury:item.price*quantity,steel:item.steel*quantity,electronics:item.electronics*quantity,fuel:item.fuel*quantity};
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const c=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);
  if(!c.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'})}
  const id=c.rows[0].id,e=await client.query('SELECT treasury,steel,electronics,fuel FROM country_economy WHERE country_id=$1 FOR UPDATE',[id]),stock=e.rows[0];
  if(Number(stock.treasury)<total.treasury||Number(stock.steel)<total.steel||Number(stock.electronics)<total.electronics||Number(stock.fuel)<total.fuel){await client.query('ROLLBACK');return res.status(400).json({error:'منابع کافی نیست. هزینه: '+total.treasury+' اعتبار، '+total.steel+' فولاد، '+total.electronics+' الکترونیک و '+total.fuel+' سوخت.'})}
  await client.query('UPDATE country_economy SET treasury=treasury-$2,steel=steel-$3,electronics=electronics-$4,fuel=fuel-$5,updated_at=now() WHERE country_id=$1',[id,total.treasury,total.steel,total.electronics,total.fuel]);
  const q=await client.query(`INSERT INTO country_military_units(country_id,unit_type,branch,quantity,maintenance_per_turn,combat_power) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(country_id,unit_type) DO UPDATE SET quantity=country_military_units.quantity+EXCLUDED.quantity,updated_at=now() RETURNING unit_type,quantity`,[id,type,item.branch,quantity,item.maintenance,item.power]);
  await client.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('military_purchase',$1,$2,jsonb_build_object('unit_type',$3::text,'quantity',$4::int,'cost',$5::bigint))",[id,req.user.id,type,quantity,total.treasury]);
  await client.query('COMMIT');res.status(201).json({unit:q.rows[0],cost:total});
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}));
app.post('/api/military/upgrade',auth,asyncRoute(async(req,res)=>{const branch=String(req.body.branch||'');const fields={land:'land_readiness',air:'air_readiness',naval:'naval_readiness'};if(!fields[branch])return res.status(400).json({error:'شاخه نیرو معتبر نیست.'});const client=await pool.connect();try{await client.query('BEGIN');const own=await client.query('SELECT id FROM countries WHERE owner_id=$1 FOR UPDATE',[req.user.id]);if(!own.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'ابتدا کشور خود را انتخاب کن.'})}const id=own.rows[0].id;const m=await client.query('SELECT '+fields[branch]+' AS readiness FROM country_military WHERE country_id=$1 FOR UPDATE',[id]);const current=Number(m.rows[0]?.readiness||0);if(current>=100){await client.query('ROLLBACK');return res.status(409).json({error:'آمادگی این نیرو به سقف ۱۰۰ رسیده است.'})}const cost=800+current*20;const funds=await client.query('SELECT treasury FROM country_economy WHERE country_id=$1 FOR UPDATE',[id]);if(Number(funds.rows[0]?.treasury||0)<cost){await client.query('ROLLBACK');return res.status(400).json({error:'اعتبار خزانه کافی نیست؛ هزینه ارتقا '+cost+' است.'})}const next=Math.min(100,current+5);await client.query('UPDATE country_economy SET treasury=treasury-$2,updated_at=now() WHERE country_id=$1',[id,cost]);const updated=await client.query('UPDATE country_military SET '+fields[branch]+'=$2,updated_at=now() WHERE country_id=$1 RETURNING land_readiness,air_readiness,naval_readiness',[id,next]);await client.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('military_upgrade',$1,$2,jsonb_build_object('branch',$3,'readiness',$4,'cost',$5))",[id,req.user.id,branch,next,cost]);await client.query('COMMIT');res.json({military:updated.rows[0],cost})}catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}}));
app.put('/api/profile/avatar',auth,asyncRoute(async(req,res)=>{
 const data=String(req.body.avatar_data||'');
 const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
 if(!match)return res.status(400).json({error:'فقط تصویر PNG، JPEG یا WEBP پذیرفته می‌شود.'});
 const bytes=Buffer.from(match[2],'base64');
 if(!bytes.length||bytes.length>1024*1024)return res.status(413).json({error:'حجم تصویر باید حداکثر ۱ مگابایت باشد.'});
 const mime=match[1],png=Buffer.from([137,80,78,71,13,10,26,10]);
 const valid=mime==='png'?bytes.subarray(0,8).equals(png):mime==='jpeg'?(bytes[0]===255&&bytes[1]===216&&bytes[2]===255):(bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP');
 if(!valid)return res.status(400).json({error:'ساختار فایل تصویر معتبر نیست.'});
 const q=await pool.query('UPDATE players SET avatar_url=$1 WHERE id=$2 RETURNING id,username,role,display_name,avatar_url,created_at',[data,req.user.id]);
 res.json({player:q.rows[0]});
}));
app.put('/api/profile',auth,asyncRoute(async(req,res)=>{const name=String(req.body.display_name||'').trim();if(name.length<2||name.length>80)return res.status(400).json({error:'نام نمایشی باید بین ۲ تا ۸۰ نویسه باشد.'});const q=await pool.query('UPDATE players SET display_name=$1 WHERE id=$2 RETURNING id,username,role,display_name,avatar_url,created_at',[name,req.user.id]);res.json({player:q.rows[0]})}));
app.get('/api/leaderboard',asyncRoute(async(req,res)=>{const q=await pool.query(`SELECT c.id AS country_id,c.name_fa AS country_name,p.display_name,p.username,e.treasury,e.population,e.industry_level,e.research_level,m.land_readiness,m.air_readiness,m.naval_readiness,(e.treasury/100 + e.industry_level*500 + e.research_level*350 + m.land_readiness*15 + m.air_readiness*12 + m.naval_readiness*10)::bigint AS score FROM countries c JOIN players p ON p.id=c.owner_id JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id ORDER BY score DESC LIMIT 30`);res.json({leaders:q.rows})}));
app.get('/api/rankings/live',asyncRoute(async(req,res)=>{
 const q=await pool.query(`
  WITH base AS (
   SELECT c.id AS country_id,c.name_fa AS country_name,COALESCE(p.display_name,p.username) AS display_name,
    (COALESCE(e.treasury,0)+COALESCE(e.income_per_turn,0)*100+COALESCE(e.industry_level,0)*1000+COALESCE(e.research_level,0)*700+COALESCE(e.population,0)/10000
     +COALESCE(e.food,0)+COALESCE(e.energy,0)+COALESCE(e.fuel,0)+COALESCE(e.raw_materials,0)+COALESCE(e.steel,0)+COALESCE(e.machinery,0)+COALESCE(e.electronics,0)+COALESCE(e.consumer_goods,0)+COALESCE(e.medicine,0)
     +COALESCE(e.oil,0)+COALESCE(e.gas,0)+COALESCE(e.uranium,0)+COALESCE(e.gold,0)*2+COALESCE(e.diamonds,0)*3+COALESCE(e.aluminum,0)+COALESCE(e.iron,0)+COALESCE(e.copper,0))::numeric AS economy_score,
    (COALESCE((SELECT SUM(u.quantity*u.combat_power) FROM country_military_units u WHERE u.country_id=c.id),0)
     +COALESCE(m.land_readiness,0)*20+COALESCE(m.air_readiness,0)*20+COALESCE(m.naval_readiness,0)*20+COALESCE(m.defense_research,0)*100)::numeric AS military_score
   FROM countries c JOIN players p ON p.id=c.owner_id JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id
  ), scored AS (
   SELECT *,economy_score+military_score*250 AS global_score FROM base
  ), ranked AS (
   SELECT *,
    ROW_NUMBER() OVER(ORDER BY economy_score DESC,country_id) AS economy_rank,
    ROW_NUMBER() OVER(ORDER BY military_score DESC,country_id) AS military_rank,
    ROW_NUMBER() OVER(ORDER BY global_score DESC,country_id) AS global_rank
   FROM scored
  )
  SELECT country_id,country_name,display_name,economy_score,military_score,global_score,economy_rank,military_rank,global_rank
  FROM ranked ORDER BY global_rank
 `);
 const rows=q.rows;
 const shape=(key,rankKey)=>rows.slice().sort((a,b)=>Number(a[rankKey])-Number(b[rankKey])).slice(0,3).map(x=>({country_id:x.country_id,country_name:x.country_name,display_name:x.display_name,rank:Number(x[rankKey]),points:Number(x[key])}));
 res.set('Cache-Control','no-store');
 res.json({
  updated_at:new Date().toISOString(),
  economy:shape('economy_score','economy_rank'),
  military:shape('military_score','military_rank'),
  global:shape('global_score','global_rank'),
  overall:shape('global_score','global_rank')
 });
}));
app.get('/api/rankings/season',asyncRoute(async(req,res)=>{
 await runDailyRankings();
 const wq=await pool.query("SELECT status,season_started_at,season_ends_at,season_finished_at FROM world_state WHERE id=1");
 const w=wq.rows[0]||{},started=w.season_started_at?new Date(w.season_started_at):null;
 const elapsed=started?Math.max(0,Math.floor((Date.now()-started.getTime())/86400000)):0;
 const day=started?Math.min(30,elapsed+1):0;
 const latest=await pool.query("SELECT COALESCE(MAX(season_day),0)::int AS day FROM daily_rankings");
 const d=Number(latest.rows[0].day);
 const [economy,military,global,overall,seasonLeaders,history]=await Promise.all([
  pool.query("SELECT country_id,country_name,display_name,economy_score AS score,economy_rank AS rank,economy_points AS points FROM daily_rankings WHERE season_day=$1 ORDER BY economy_rank LIMIT 3",[d]),
  pool.query("SELECT country_id,country_name,display_name,military_score AS score,military_rank AS rank,military_points AS points FROM daily_rankings WHERE season_day=$1 ORDER BY military_rank LIMIT 3",[d]),
  pool.query("SELECT country_id,country_name,display_name,global_score AS score,global_rank AS rank,global_points AS points FROM daily_rankings WHERE season_day=$1 ORDER BY global_rank LIMIT 3",[d]),
  pool.query("SELECT country_id,country_name,display_name,total_points AS points,economy_rank,military_rank,global_rank FROM daily_rankings WHERE season_day=$1 ORDER BY total_points DESC,global_rank,country_id LIMIT 30",[d]),
  pool.query("SELECT player_id,country_name,display_name,SUM(total_points)::int AS total_points,SUM(economy_points)::int AS economy_points,SUM(military_points)::int AS military_points,SUM(global_points)::int AS global_points,COUNT(*)::int AS days_played FROM daily_rankings GROUP BY player_id,country_name,display_name ORDER BY total_points DESC,SUM(global_score) DESC LIMIT 30"),
  pool.query("SELECT season_day,ranking_date,country_name,display_name,total_points FROM (SELECT DISTINCT ON (season_day) season_day,ranking_date,country_name,display_name,total_points FROM daily_rankings ORDER BY season_day,total_points DESC,global_rank) h ORDER BY season_day DESC LIMIT 30")
 ]);
 res.json({season:{status:w.season_finished_at?'completed':started?'running':'waiting',day,days_total:30,days_elapsed:elapsed,started_at:w.season_started_at||null,ends_at:w.season_ends_at||null,finished_at:w.season_finished_at||null,latest_ranked_day:d},daily:{day:d,economy:economy.rows,military:military.rows,global:global.rows,overall:overall.rows},season_leaders:seasonLeaders.rows,history:history.rows});
}));
app.get('/api/events',asyncRoute(async(req,res)=>{
 const q=await pool.query(`
  SELECT g.id,g.event_type,g.payload,g.created_at,
   CASE
    WHEN g.event_type='war_declared' THEN COALESCE(c.name_fa,'کشور مهاجم')||' به '||COALESCE(target.name_fa,'کشور مقصد')
    WHEN g.event_type IN ('war_accepted','war_rejected','war_ended') THEN COALESCE(c.name_fa,'کشور')||' در جنگ با '||COALESCE(opponent.name_fa,'کشور دیگر')
    WHEN g.event_type='country_occupied' THEN COALESCE(c.name_fa,'کشور')||' تحت اشغال '||COALESCE(occupier.name_fa,'کشور پیروز')
    WHEN g.event_type='occupation_income_transfer' THEN COALESCE(c.name_fa,'کشور پیروز')||' درآمد اشغال دریافت کرد'
    ELSE c.name_fa
   END AS country_name,
   p.display_name,
   CASE
    WHEN g.event_type='war_declared' THEN 'درخواست جنگ از طرف '||COALESCE(c.name_fa,'کشور ناشناس')||' علیه '||COALESCE(target.name_fa,'کشور شما')
    WHEN g.event_type='war_accepted' THEN COALESCE(c.name_fa,'کشور')||' درخواست جنگ را پذیرفت.'
    WHEN g.event_type='war_rejected' THEN COALESCE(c.name_fa,'کشور')||' درخواست جنگ را رد کرد.'
    WHEN g.event_type='war_ended' THEN 'جنگ میان '||COALESCE(c.name_fa,'کشور')||' و '||COALESCE(opponent.name_fa,'کشور دیگر')||' پایان یافت.'
    WHEN g.event_type='country_occupied' THEN COALESCE(c.name_fa,'کشور')||' اشغال شد؛ ۸۰٪ درآمد آن به '||COALESCE(occupier.name_fa,'کشور پیروز')||' و ۲۰٪ برای خودش ثبت می‌شود.'
    WHEN g.event_type='occupation_income_transfer' THEN '۸۰٪ درآمد کشور تحت اشغال، به خزانه '||COALESCE(c.name_fa,'کشور پیروز')||' منتقل شد: '||(g.payload->>'amount')||' اعتبار.'
    ELSE NULL
   END AS notification_text
  FROM game_events g
  LEFT JOIN countries c ON c.id=g.country_id
  LEFT JOIN countries target ON target.id::text=g.payload->>'target_country_id' AND g.event_type='war_declared'
  LEFT JOIN countries occupier ON occupier.id::text=g.payload->>'occupier_country_id' AND g.event_type='country_occupied'
  LEFT JOIN game_wars w ON w.id::text=g.payload->>'war_id' AND g.event_type IN ('war_accepted','war_rejected','war_ended')
  LEFT JOIN countries opponent ON opponent.id=CASE WHEN w.attacker_country_id=g.country_id THEN w.defender_country_id ELSE w.attacker_country_id END
  LEFT JOIN players p ON p.id=g.actor_player_id
  ORDER BY g.id DESC LIMIT 50
 `);
 res.json({events:q.rows});
}));
async function runDailyRankings(){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock($1)',[734829106]);
  const w=await client.query('SELECT status,season_started_at,season_ends_at,season_finished_at FROM world_state WHERE id=1 FOR UPDATE');
  if(!w.rowCount){await client.query('ROLLBACK');return}
  let world=w.rows[0];
  if(!world.season_started_at&&world.status==='running'){
   const started=await client.query("UPDATE world_state SET season_started_at=now(),season_ends_at=now()+interval '30 days',updated_at=now() WHERE id=1 RETURNING season_started_at,season_ends_at");
   world={...world,...started.rows[0]};
  }
  if(!world.season_started_at||world.season_finished_at){await client.query('COMMIT');return}
  const dueDay=Math.min(30,Math.floor((Date.now()-new Date(world.season_started_at).getTime())/86400000));
  if(dueDay<1){await client.query('COMMIT');return}
  const exists=await client.query('SELECT 1 FROM daily_rankings WHERE season_day=$1 LIMIT 1',[dueDay]);
  if(!exists.rowCount){
   await client.query(`
    INSERT INTO daily_rankings(season_day,ranking_date,country_id,player_id,country_name,display_name,economy_score,military_score,global_score,economy_rank,military_rank,global_rank,economy_points,military_points,global_points,total_points)
    WITH base AS (
     SELECT c.id AS country_id,c.owner_id AS player_id,c.name_fa AS country_name,COALESCE(p.display_name,p.username) AS display_name,
      (COALESCE(e.treasury,0)+COALESCE(e.income_per_turn,0)*100+COALESCE(e.industry_level,0)*1000+COALESCE(e.research_level,0)*700+COALESCE(e.population,0)/10000
       +COALESCE(e.food,0)+COALESCE(e.energy,0)+COALESCE(e.fuel,0)+COALESCE(e.raw_materials,0)+COALESCE(e.steel,0)+COALESCE(e.machinery,0)+COALESCE(e.electronics,0)+COALESCE(e.consumer_goods,0)+COALESCE(e.medicine,0)
       +COALESCE(e.oil,0)+COALESCE(e.gas,0)+COALESCE(e.uranium,0)+COALESCE(e.gold,0)*2+COALESCE(e.diamonds,0)*3+COALESCE(e.aluminum,0)+COALESCE(e.iron,0)+COALESCE(e.copper,0))::numeric AS economy_score,
      (COALESCE((SELECT SUM(u.quantity*u.combat_power) FROM country_military_units u WHERE u.country_id=c.id),0)
       +COALESCE(m.land_readiness,0)*20+COALESCE(m.air_readiness,0)*20+COALESCE(m.naval_readiness,0)*20+COALESCE(m.defense_research,0)*100)::numeric AS military_score
     FROM countries c JOIN players p ON p.id=c.owner_id JOIN country_economy e ON e.country_id=c.id LEFT JOIN country_military m ON m.country_id=c.id
    ), scored AS (
     SELECT *,economy_score+military_score*250 AS global_score FROM base
    ), ranked AS (
     SELECT *,ROW_NUMBER() OVER(ORDER BY economy_score DESC,country_id) AS economy_rank,
      ROW_NUMBER() OVER(ORDER BY military_score DESC,country_id) AS military_rank,
      ROW_NUMBER() OVER(ORDER BY global_score DESC,country_id) AS global_rank FROM scored
    )
    SELECT $1,(($2::timestamptz+$1*interval '1 day') AT TIME ZONE 'UTC')::date,country_id,player_id,country_name,display_name,economy_score,military_score,global_score,economy_rank,military_rank,global_rank,
     CASE WHEN economy_rank<=3 THEN 4-economy_rank ELSE 0 END,
     CASE WHEN military_rank<=3 THEN 4-military_rank ELSE 0 END,
     CASE WHEN global_rank<=3 THEN 4-global_rank ELSE 0 END,
     (CASE WHEN economy_rank<=3 THEN 4-economy_rank ELSE 0 END+CASE WHEN military_rank<=3 THEN 4-military_rank ELSE 0 END+CASE WHEN global_rank<=3 THEN 4-global_rank ELSE 0 END)
    FROM ranked ON CONFLICT(season_day,country_id) DO NOTHING
   `,[dueDay,world.season_started_at]);
   await client.query("INSERT INTO game_events(event_type,payload) VALUES('daily_ranking',jsonb_build_object('season_day',$1,'description','رتبه‌بندی روزانه فصل ثبت شد'))",[dueDay]);
  }
  if(dueDay>=30)await client.query("UPDATE world_state SET season_finished_at=COALESCE(season_finished_at,now()),updated_at=now() WHERE id=1");
  await client.query('COMMIT');
 }catch(e){await client.query('ROLLBACK');throw e}finally{client.release()}
}
const PUBLIC_DIR=path.join(__dirname,'public');
app.use(express.static(PUBLIC_DIR,{extensions:['html']}));
app.get('*',(req,res)=>res.sendFile(path.join(PUBLIC_DIR,'index.html')));
app.use((err,req,res,next)=>{console.error(err);if(res.headersSent)return next(err);res.status(500).json({error:'خطای داخلی سرور رخ داد.'})});
// Automatic game turns. The world_state row lock prevents duplicate turns across instances.
const tickTimer=setInterval(()=>runEconomicTick().catch(e=>console.error('Automatic economic tick failed:',e.message)),60000);
const rankingTimer=setInterval(()=>runDailyRankings().catch(e=>console.error('Daily ranking failed:',e.message)),60000);
const aiCommanderTimer=setInterval(()=>runAiCommanderCycle(pool).catch(e=>console.error('AI commander action cycle failed:',e.message)),7200000);
if(typeof rankingTimer.unref==='function')rankingTimer.unref();
if(typeof aiCommanderTimer.unref==='function')aiCommanderTimer.unref();
if(typeof tickTimer.unref==='function')tickTimer.unref();
ensureAuthSchema().then(()=>ensureTaekwondoSchema()).then(()=>ensureAiCommanders(pool)).then(async()=>{await runAiCommanderStatements(pool).catch(e=>console.error('Initial AI commander statements failed:',e.message));await runAiCommanderCycle(pool).catch(e=>console.error('Initial AI commander action cycle failed:',e.message));const statementTimer=setInterval(()=>runAiCommanderStatements(pool).catch(e=>console.error('AI commander statement cycle failed:',e.message)),7200000);if(typeof statementTimer.unref==='function')statementTimer.unref();await resumeWorldAfterBoot();app.listen(PORT,process.env.HOST||'0.0.0.0',()=>console.log('WWGD server listening on '+PORT));}).catch(e=>{console.error('Database migration failed:',e);process.exit(1)});
async function stopServer(){
 try{await pool.query("UPDATE world_state SET resume_on_server_start=(status='running'),status=CASE WHEN status='running' THEN 'paused' ELSE status END,updated_at=now() WHERE id=1")}catch(e){console.error('Could not pause world on shutdown:',e.message)}
 await pool.end();process.exit(0);
}
process.on('SIGTERM',stopServer);
process.on('SIGINT',stopServer);
