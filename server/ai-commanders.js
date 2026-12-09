'use strict';
const crypto = require('crypto');

const COMMANDERS = [
 {key:'arman_voss',name:'آرمان وُس',username:'ai_arman_voss',doctrine:'economic',bio:'اقتصادگرا؛ تجارت و صنعت'},
 {key:'viktor_stahl',name:'ویکتور اشتال',username:'ai_viktor_stahl',doctrine:'military',bio:'نظامی‌گرا؛ دفاع و بازدارندگی'},
 {key:'kenji_sato',name:'کنجی ساتو',username:'ai_kenji_sato',doctrine:'technology',bio:'فناوری‌محور؛ پژوهش و توسعه'},
 {key:'nadia_karim',name:'نادیا کریم',username:'ai_nadia_karim',doctrine:'aggressive_economic_military',bio:'اقتصادگرا، نظامی‌گرا و تهاجمی؛ صلح فقط با ایران'},
 {key:'rafael_costa',name:'رافائل کاستا',username:'ai_rafael_costa',doctrine:'expansionist',bio:'توسعه‌طلب؛ رشد متوازن و نفوذ'}
];
const COSTS={factory:1000,farm:700,power_plant:1200,mine:900,research_lab:1500,oil_well:1100,steelworks:1800,electronics_factory:2500,consumer_factory:2100,chemical_plant:1900};

async function ensureAiCountryState(db,countryId){
 await db.query('INSERT INTO country_economy(country_id,steel,machinery,electronics,consumer_goods,medicine) VALUES($1,120,45,30,25,10) ON CONFLICT(country_id) DO NOTHING',[countryId]);
 await db.query('INSERT INTO country_military(country_id) VALUES($1) ON CONFLICT(country_id) DO NOTHING',[countryId]);
 const units=[['infantry','land',150,1,1],['tank','land',8,8,8],['artillery','land',4,6,7],['fighter','air',4,12,14],['bomber','air',1,15,18],['frigate','naval',1,20,20],['submarine','naval',0,22,24],['missile','missile',6,5,12],['air_defense','defense',2,10,16]];
 for(const [type,branch,quantity,maintenance,power] of units) await db.query('INSERT INTO country_military_units(country_id,unit_type,branch,quantity,maintenance_per_turn,combat_power) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(country_id,unit_type) DO NOTHING',[countryId,type,branch,quantity,maintenance,power]);
 const resourceTypes=['oil','gas','uranium','gold','diamonds','aluminum','iron','copper'],indexes=[(countryId-1)%8,(countryId+2)%8,(countryId+5)%8];
 for(let n=0;n<indexes.length;n++){const type=resourceTypes[indexes[n]],reserve=7000+((countryId*791+n*1301)%6000),production=12+((countryId*13+n*7)%28);await db.query('INSERT INTO country_resource_deposits(country_id,resource_type,reserve,production_per_turn) VALUES($1,$2,$3,$4) ON CONFLICT(country_id,resource_type) DO NOTHING',[countryId,type,reserve,production]);}
}
async function ensureAiCommanders(pool){
 await pool.query("ALTER TABLE players ADD COLUMN IF NOT EXISTS is_ai boolean NOT NULL DEFAULT false; CREATE TABLE IF NOT EXISTS ai_commanders(id bigserial PRIMARY KEY,commander_key varchar(40) NOT NULL UNIQUE,player_id bigint NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,country_id smallint NOT NULL UNIQUE REFERENCES countries(id) ON DELETE CASCADE,doctrine varchar(48) NOT NULL,profile jsonb NOT NULL DEFAULT '{}'::jsonb,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now());");
 for(const a of COMMANDERS){
  const existing=await pool.query('SELECT country_id FROM ai_commanders WHERE commander_key=$1',[a.key]);
  if(existing.rowCount){const stateDb=await pool.connect();try{await ensureAiCountryState(stateDb,existing.rows[0].country_id)}finally{stateDb.release()}continue;}
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   if((await db.query('SELECT 1 FROM ai_commanders WHERE commander_key=$1 FOR UPDATE',[a.key])).rowCount){await db.query('COMMIT');continue;}
   const free=await db.query("SELECT id FROM countries WHERE owner_id IS NULL AND name_en NOT ILIKE 'iran' AND name_fa<>'ایران' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED");
   if(!free.rowCount){await db.query('ROLLBACK');console.warn('No free non-Iran country for AI commander:',a.key);continue;}
   const p=await db.query("INSERT INTO players(username,password_hash,role,display_name,is_ai) VALUES($1,$2,'player',$3,true) ON CONFLICT(username) DO NOTHING RETURNING id",[a.username,'!AI_DISABLED!'+crypto.randomBytes(48).toString('hex'),a.name]);
   if(!p.rowCount){await db.query('ROLLBACK');console.warn('AI username is already reserved; skipping commander:',a.key);continue;}
   const claim=await db.query('UPDATE countries SET owner_id=$1,claimed_at=now() WHERE id=$2 AND owner_id IS NULL RETURNING id',[p.rows[0].id,free.rows[0].id]);
   if(!claim.rowCount){await db.query('ROLLBACK');continue;}
   await ensureAiCountryState(db,claim.rows[0].id);
   await db.query('INSERT INTO ai_commanders(commander_key,player_id,country_id,doctrine,profile) VALUES($1,$2,$3,$4,$5::jsonb)',[a.key,p.rows[0].id,claim.rows[0].id,a.doctrine,JSON.stringify({name:a.name,bio:a.bio,peace_only_with_iran:a.key==='nadia_karim'})]);
   await db.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('ai_commander_assigned',$1,$2,$3::jsonb)",[claim.rows[0].id,p.rows[0].id,JSON.stringify({commander:a.name,doctrine:a.doctrine})]);
   await db.query('COMMIT');
  }catch(e){await db.query('ROLLBACK');if(e.code!=='23505')throw e;}finally{db.release();}
 }
}
async function isMainAdminOnline(db){
 const q=await db.query("SELECT EXISTS(SELECT 1 FROM admin_owner ao JOIN players p ON p.id=ao.player_id WHERE ao.id=1 AND p.last_seen_at>now()-interval '3 minutes') AS online");
 return q.rows[0].online===true;
}
const STATEMENT_TEMPLATES={
 economic:{category:'اقتصادی',title:'بیانیه توسعه اقتصادی',body:'دولت ما تقویت تولید داخلی، گسترش زیرساخت‌ها و تجارت پایدار را در اولویت قرار می‌دهد. از همکاری اقتصادی و توافق‌های سودمند متقابل استقبال می‌کنیم.'},
 military:{category:'امنیتی',title:'بیانیه دفاع و بازدارندگی',body:'راهبرد نظامی ما بر آمادگی دفاعی، حفاظت از حاکمیت و جلوگیری از درگیری غیرضروری استوار است. هرگونه اختلاف باید از مسیرهای دیپلماتیک نیز پیگیری شود.'},
 technology:{category:'فناوری',title:'بیانیه پیشرفت علمی',body:'سرمایه‌گذاری در پژوهش، فناوری و آموزش، پایه قدرت پایدار کشور ماست. آماده همکاری علمی و تبادل دانش با کشورهای علاقه‌مند هستیم.'},
 aggressive_economic_military:{category:'سیاسی',title:'بیانیه منافع ملی',body:'کشور ما برای حفظ منافع ملی و تقویت توان اقتصادی و دفاعی خود اقدام خواهد کرد. در عین حال، راه گفت‌وگو و صلح عادلانه را باز می‌دانیم.'},
 expansionist:{category:'دیپلماسی',title:'بیانیه همکاری منطقه‌ای',body:'ما به دنبال گسترش نفوذ از مسیر توسعه، مشارکت اقتصادی و روابط دیپلماتیک هستیم. همکاری متوازن می‌تواند ثبات و رفاه مشترک ایجاد کند.'}
};
async function publishAiCommanderStatement(db,c){
 const guard=await db.query("SELECT pg_try_advisory_xact_lock(hashtext('wwgd-ai-statement-'||$1)) AS locked",[c.commander_key]);
 if(!guard.rows[0]?.locked)return false;
 const recent=await db.query("SELECT 1 FROM game_events WHERE event_type='ai_commander_statement' AND payload->>'commander_key'=$1 AND created_at>now()-interval '30 minutes' LIMIT 1",[c.commander_key]);
 if(recent.rowCount)return false;
 const commander=COMMANDERS.find(x=>x.key===c.commander_key);
 const template=STATEMENT_TEMPLATES[c.doctrine]||STATEMENT_TEMPLATES.expansionist;
 await db.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('ai_commander_statement',$1,$2,$3::jsonb)",[c.country_id,c.player_id,JSON.stringify({commander:commander?.name||'فرمانده هوش مصنوعی',commander_key:c.commander_key,doctrine:c.doctrine,category:template.category,title:template.title,body:template.body})]);
 return true;
}
async function runAiCommanders(db){
 const q=await db.query("SELECT ac.commander_key,ac.player_id,ac.country_id,ac.doctrine,e.treasury,m.land_readiness,m.air_readiness,m.naval_readiness FROM ai_commanders ac JOIN countries c ON c.id=ac.country_id AND c.owner_id=ac.player_id JOIN country_economy e ON e.country_id=c.id JOIN country_military m ON m.country_id=c.id ORDER BY ac.id FOR UPDATE OF e,m");
 if(!q.rowCount)return {commanders:0,admin_online:false};
 const online=await isMainAdminOnline(db);
 const iranQ=await db.query("SELECT id FROM countries WHERE name_en ILIKE 'iran' OR name_fa='ایران' LIMIT 1");
 const iranId=iranQ.rows[0]&&iranQ.rows[0].id;
 for(const c of q.rows){
  const d=c.doctrine, n=c.commander_key==='nadia_karim', money=Number(c.treasury);
  await publishAiCommanderStatement(db,c);
  let available=money;
  const priorities=d==='economic'?['factory','mine','power_plant','farm','steelworks','consumer_factory']:d==='military'?['power_plant','mine','factory','research_lab','farm']:d==='technology'?['research_lab','electronics_factory','power_plant','factory']:d==='aggressive_economic_military'?['factory','mine','power_plant','steelworks','farm']:['factory','farm','power_plant','mine','research_lab'];
  const b=await db.query('SELECT building_type,level FROM country_buildings WHERE country_id=$1',[c.country_id]);
  const levels=new Map(b.rows.map(x=>[x.building_type,Number(x.level)]));
  const kind=priorities.find(x=>(levels.get(x)||0)<8&&money>=(COSTS[x]||99999)+500);
  if(kind){
   available-=COSTS[kind];
   await db.query("UPDATE country_economy SET treasury=treasury-$2,industry_level=industry_level+CASE WHEN $3::text IN ('factory','electronics_factory','consumer_factory','steelworks') THEN 1 ELSE 0 END,research_level=research_level+CASE WHEN $3::text='research_lab' THEN 1 ELSE 0 END WHERE country_id=$1",[c.country_id,COSTS[kind],kind]);
   await db.query('INSERT INTO country_buildings(country_id,building_type) VALUES($1,$2) ON CONFLICT(country_id,building_type) DO UPDATE SET level=country_buildings.level+1',[c.country_id,kind]);
   await db.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('ai_investment',$1,$2,$3::jsonb)",[c.country_id,c.player_id,JSON.stringify({building:kind,commander:c.commander_key})]);
  }
  const branch=(d==='military'||n)?'land':d==='technology'?'air':'naval';
  const field=branch+'_readiness', ready=Number(c[field]), cost=800+ready*20;
  const limit=n?90:d==='military'?85:60;
  if(ready<limit&&available>=cost+500){
   available-=cost;
   await db.query('UPDATE country_military SET '+field+'=LEAST(100,'+field+'+5),updated_at=now() WHERE country_id=$1',[c.country_id]);
   await db.query('UPDATE country_economy SET treasury=treasury-$2 WHERE country_id=$1',[c.country_id,cost]);
   await db.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('ai_military_upgrade',$1,$2,$3::jsonb)",[c.country_id,c.player_id,JSON.stringify({branch,cost,commander:c.commander_key})]);
  }
  const pending=await db.query("SELECT * FROM diplomacy_treaties WHERE target_country_id=$1 AND status='pending' ORDER BY created_at FOR UPDATE",[c.country_id]);
  for(const t of pending.rows){
   const fromIran=iranId!=null&&Number(t.proposer_country_id)===Number(iranId);
   if(t.treaty_type==='peace'&&n&&!fromIran){await db.query("UPDATE diplomacy_treaties SET status='rejected',updated_at=now() WHERE id=$1",[t.id]);continue;}
   if(t.treaty_type==='peace'&&n&&fromIran){
    await db.query("UPDATE diplomacy_treaties SET status='accepted',updated_at=now() WHERE id=$1",[t.id]);
    await db.query("UPDATE game_wars SET status='ended',winner_country_id=NULL,ended_at=now(),updated_at=now() WHERE status='active' AND ((attacker_country_id=$1 AND defender_country_id=$2) OR (attacker_country_id=$2 AND defender_country_id=$1))",[c.country_id,iranId]);continue;
   }
   const accept=['trade','alliance','non_aggression'].includes(t.treaty_type)&&(d!=='aggressive_economic_military'||t.treaty_type!=='non_aggression');
   await db.query("UPDATE diplomacy_treaties SET status=$2,updated_at=now() WHERE id=$1",[t.id,accept?'accepted':'rejected']);
  }
  // If Iran is already fighting Nadia, she seeks peace only with Iran.
  if(n&&iranId){
   const iranWar=await db.query("SELECT id FROM game_wars WHERE status='active' AND ((attacker_country_id=$1 AND defender_country_id=$2) OR (attacker_country_id=$2 AND defender_country_id=$1)) LIMIT 1",[c.country_id,iranId]);
   const peaceExists=await db.query("SELECT 1 FROM diplomacy_treaties WHERE treaty_type='peace' AND status IN ('pending','accepted') AND ((proposer_country_id=$1 AND target_country_id=$2) OR (proposer_country_id=$2 AND target_country_id=$1)) LIMIT 1",[c.country_id,iranId]);
   if(iranWar.rowCount&&!peaceExists.rowCount){
    await db.query("INSERT INTO diplomacy_treaties(proposer_country_id,target_country_id,treaty_type,terms) VALUES($1,$2,'peace',jsonb_build_object('initiated_by','nadia_karim'))",[c.country_id,iranId]);
    await db.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('ai_peace_proposed',$1,$2,$3::jsonb)",[c.country_id,c.player_id,JSON.stringify({target_country_id:iranId,commander:'nadia_karim'})]);
   }
  }
  // New wars are gated by the registered admin's 3-minute heartbeat; active wars are never paused here.
  if(online&&['military','aggressive_economic_military','expansionist'].includes(d)&&available>=3500){
   const target=await db.query("SELECT c.id FROM countries c WHERE c.owner_id IS NOT NULL AND c.id<>$1 AND NOT ($2::boolean AND c.id=$3) AND NOT EXISTS(SELECT 1 FROM game_wars w WHERE w.status IN ('pending','active') AND (w.attacker_country_id IN ($1,c.id) OR w.defender_country_id IN ($1,c.id))) AND NOT EXISTS(SELECT 1 FROM diplomacy_treaties t WHERE t.status='accepted' AND t.treaty_type IN ('alliance','non_aggression') AND ((t.proposer_country_id=$1 AND t.target_country_id=c.id) OR (t.proposer_country_id=c.id AND t.target_country_id=$1))) ORDER BY c.id LIMIT 1",[c.country_id,n,iranId||-1]);
   if(target.rowCount){
    const war=await db.query("INSERT INTO game_wars(attacker_country_id,defender_country_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id",[c.country_id,target.rows[0].id]);
    if(war.rowCount){
     await db.query('UPDATE country_economy SET treasury=treasury-2000 WHERE country_id=$1',[c.country_id]);
     await db.query("INSERT INTO game_events(event_type,country_id,actor_player_id,payload) VALUES('war_declared',$1,$2,$3::jsonb)",[c.country_id,c.player_id,JSON.stringify({target_country_id:target.rows[0].id,war_id:war.rows[0].id,ai_commander:c.commander_key})]);
    }
   }
  }
 }
 return {commanders:q.rowCount,admin_online:online};
}
async function runAiCommanderStatements(pool){
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  const lock=await db.query('SELECT pg_try_advisory_xact_lock(734829107) AS locked');
  if(!lock.rows[0]?.locked){await db.query('ROLLBACK');return {published:0,skipped:true};}
  const q=await db.query('SELECT ac.commander_key,ac.player_id,ac.country_id,ac.doctrine FROM ai_commanders ac JOIN countries c ON c.id=ac.country_id AND c.owner_id=ac.player_id ORDER BY ac.id');
  let published=0;for(const c of q.rows)if(await publishAiCommanderStatement(db,c))published++;
  await db.query('COMMIT');return {commanders:q.rowCount,published};
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}

async function runAiCommanderCycle(pool){
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  const lock=await db.query('SELECT pg_try_advisory_xact_lock(734829108) AS locked');
  if(!lock.rows[0]?.locked){await db.query('ROLLBACK');return {ran:false,reason:'locked'};}
  const world=await db.query("SELECT status FROM world_state WHERE id=1 FOR SHARE");
  if(!world.rowCount||world.rows[0].status!=='running'){
   await db.query('ROLLBACK');
   return {ran:false,reason:'world_not_running'};
  }
  const result=await runAiCommanders(db);
  await db.query("INSERT INTO game_events(event_type,payload) VALUES('ai_commander_cycle',jsonb_build_object('commanders',$1::integer,'admin_online',$2::boolean))",[result.commanders,result.admin_online]);
  await db.query('COMMIT');
  return {ran:true,...result};
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}
module.exports={COMMANDERS,ensureAiCommanders,runAiCommanders,runAiCommanderCycle,runAiCommanderStatements,isMainAdminOnline};
