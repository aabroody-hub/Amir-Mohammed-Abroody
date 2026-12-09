-- WORLD WAR: GLOBAL DOMINION PostgreSQL schema
CREATE TABLE IF NOT EXISTS players (
 id bigserial PRIMARY KEY,
 username varchar(24) NOT NULL UNIQUE,
 password_hash text NOT NULL,
 role varchar(16) NOT NULL DEFAULT 'player' CHECK (role IN ('player','admin')),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE players ADD COLUMN IF NOT EXISTS display_name varchar(80);
ALTER TABLE players ADD COLUMN IF NOT EXISTS avatar_url text;
ALTER TABLE players ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
ALTER TABLE players ADD COLUMN IF NOT EXISTS phone varchar(20);
ALTER TABLE players ADD COLUMN IF NOT EXISTS is_banned boolean NOT NULL DEFAULT false;
ALTER TABLE players ADD COLUMN IF NOT EXISTS is_ai boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS players_phone_unique_idx ON players(phone) WHERE phone IS NOT NULL;
CREATE TABLE IF NOT EXISTS admin_owner(
 id smallint PRIMARY KEY CHECK(id=1),
 player_id bigint UNIQUE REFERENCES players(id) ON DELETE RESTRICT,
 claimed_at timestamptz
);
INSERT INTO admin_owner(id) VALUES(1) ON CONFLICT(id) DO NOTHING;
UPDATE admin_owner SET player_id=(SELECT id FROM players WHERE role='admin' ORDER BY id LIMIT 1),claimed_at=COALESCE(claimed_at,now())
 WHERE id=1 AND player_id IS NULL AND EXISTS(SELECT 1 FROM players WHERE role='admin');
CREATE TABLE IF NOT EXISTS phone_login_codes(
 id bigserial PRIMARY KEY,phone varchar(20) NOT NULL,code_hash text NOT NULL,code_value char(6) NOT NULL,
 display_name varchar(80),created_at timestamptz NOT NULL DEFAULT now(),expires_at timestamptz NOT NULL,
 used_at timestamptz,attempts smallint NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5)
);
CREATE INDEX IF NOT EXISTS phone_login_codes_pending_idx ON phone_login_codes(phone,created_at DESC) WHERE used_at IS NULL;
CREATE TABLE IF NOT EXISTS countries (
 id smallint PRIMARY KEY,
 name_fa varchar(100) NOT NULL,
 name_en varchar(100) NOT NULL,
 owner_id bigint UNIQUE REFERENCES players(id),
 claimed_at timestamptz,
 occupied_by_country_id smallint REFERENCES countries(id) ON DELETE SET NULL,
 occupied_at timestamptz
);
CREATE INDEX IF NOT EXISTS countries_occupied_by_idx ON countries(occupied_by_country_id) WHERE occupied_by_country_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS world_state (
 id smallint PRIMARY KEY CHECK(id=1),
 status varchar(16) NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','running','paused')),
 start_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE world_state ADD COLUMN IF NOT EXISTS last_tick_at timestamptz;
ALTER TABLE world_state ADD COLUMN IF NOT EXISTS resume_on_server_start boolean NOT NULL DEFAULT false;
ALTER TABLE world_state ADD COLUMN IF NOT EXISTS turn_interval_minutes smallint NOT NULL DEFAULT 60 CHECK(turn_interval_minutes BETWEEN 5 AND 240);
INSERT INTO world_state(id,status) VALUES(1,'waiting') ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS country_economy (
 country_id smallint PRIMARY KEY REFERENCES countries(id) ON DELETE CASCADE,
 treasury bigint NOT NULL DEFAULT 12500 CHECK(treasury>=0),
 population bigint NOT NULL DEFAULT 8400000 CHECK(population>=0),
 food bigint NOT NULL DEFAULT 1200 CHECK(food>=0),
 energy bigint NOT NULL DEFAULT 680 CHECK(energy>=0),
 fuel bigint NOT NULL DEFAULT 420 CHECK(fuel>=0),
 raw_materials bigint NOT NULL DEFAULT 920 CHECK(raw_materials>=0),
 industry_level integer NOT NULL DEFAULT 1,
 research_level integer NOT NULL DEFAULT 1,
 tax_rate numeric(5,2) NOT NULL DEFAULT 10 CHECK(tax_rate BETWEEN 0 AND 50),
 steel bigint NOT NULL DEFAULT 0 CHECK(steel>=0),
 machinery bigint NOT NULL DEFAULT 0 CHECK(machinery>=0),
 electronics bigint NOT NULL DEFAULT 0 CHECK(electronics>=0),
 consumer_goods bigint NOT NULL DEFAULT 0 CHECK(consumer_goods>=0),
 medicine bigint NOT NULL DEFAULT 0 CHECK(medicine>=0),
 gross_income_per_turn bigint NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS country_military (
 country_id smallint PRIMARY KEY REFERENCES countries(id) ON DELETE CASCADE,
 land_readiness integer NOT NULL DEFAULT 24 CHECK(land_readiness BETWEEN 0 AND 100),
 air_readiness integer NOT NULL DEFAULT 18 CHECK(air_readiness BETWEEN 0 AND 100),
 naval_readiness integer NOT NULL DEFAULT 12 CHECK(naval_readiness BETWEEN 0 AND 100),
 defense_research integer NOT NULL DEFAULT 1,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS diplomacy_treaties (
 id bigserial PRIMARY KEY,
 proposer_country_id smallint NOT NULL REFERENCES countries(id),
 target_country_id smallint NOT NULL REFERENCES countries(id),
 treaty_type varchar(32) NOT NULL CHECK(treaty_type IN ('trade','alliance','non_aggression','peace','sanction')),
 status varchar(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected','cancelled')),
 terms jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(proposer_country_id<>target_country_id)
);
CREATE TABLE IF NOT EXISTS game_wars(
 id bigserial PRIMARY KEY,
 attacker_country_id smallint NOT NULL REFERENCES countries(id),
 defender_country_id smallint NOT NULL REFERENCES countries(id),
 status varchar(16) NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','ended','rejected')),
 round_no smallint NOT NULL DEFAULT 0 CHECK(round_no BETWEEN 0 AND 3),
 attacker_points integer NOT NULL DEFAULT 0,
 defender_points integer NOT NULL DEFAULT 0,
 attacker_action_round smallint NOT NULL DEFAULT 0,
 defender_action_round smallint NOT NULL DEFAULT 0,
 winner_country_id smallint REFERENCES countries(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 ended_at timestamptz,
 CHECK(attacker_country_id<>defender_country_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS game_wars_one_open_pair_idx ON game_wars(LEAST(attacker_country_id,defender_country_id),GREATEST(attacker_country_id,defender_country_id)) WHERE status IN ('pending','active');
CREATE INDEX IF NOT EXISTS game_wars_status_idx ON game_wars(status,updated_at DESC);
CREATE TABLE IF NOT EXISTS game_messages (
 id bigserial PRIMARY KEY,
 player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
 country_id smallint REFERENCES countries(id) ON DELETE SET NULL,
 channel varchar(20) NOT NULL DEFAULT 'global' CHECK(channel IN ('global','diplomacy')),
 body varchar(1000) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS game_events (
 id bigserial PRIMARY KEY,
 event_type varchar(40) NOT NULL,
 country_id smallint REFERENCES countries(id) ON DELETE SET NULL,
 actor_player_id bigint REFERENCES players(id) ON DELETE SET NULL,
 payload jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS country_buildings (
 id bigserial PRIMARY KEY,
 country_id smallint NOT NULL REFERENCES countries(id) ON DELETE CASCADE,
 building_type varchar(32) NOT NULL CHECK(building_type IN ('factory','farm','power_plant','mine','research_lab','oil_well','steelworks','electronics_factory','consumer_factory','chemical_plant')),
 level integer NOT NULL DEFAULT 1 CHECK(level BETWEEN 1 AND 100),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(country_id,building_type)
);
CREATE TABLE IF NOT EXISTS trade_offers (
 id bigserial PRIMARY KEY,
 seller_country_id smallint NOT NULL REFERENCES countries(id),
 resource_type varchar(24) NOT NULL CHECK(resource_type IN ('food','energy','fuel','raw_materials','steel','machinery','electronics','consumer_goods','medicine')),
 quantity bigint NOT NULL CHECK(quantity>0),
 unit_price bigint NOT NULL CHECK(unit_price>0),
 status varchar(16) NOT NULL DEFAULT 'open' CHECK(status IN ('open','completed','cancelled')),
 buyer_country_id smallint REFERENCES countries(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS game_messages_created_idx ON game_messages(created_at DESC);
CREATE INDEX IF NOT EXISTS diplomacy_target_status_idx ON diplomacy_treaties(target_country_id,status);
CREATE INDEX IF NOT EXISTS game_events_created_idx ON game_events(created_at DESC);
CREATE INDEX IF NOT EXISTS trade_offers_open_idx ON trade_offers(status,created_at DESC);
INSERT INTO countries(id,name_fa,name_en) VALUES
(1,'ایران','Iran'),(2,'آلمان','Germany'),(3,'فرانسه','France'),(4,'بریتانیا','United Kingdom'),(5,'ترکیه','Turkey'),
(6,'ژاپن','Japan'),(7,'چین','China'),(8,'هند','India'),(9,'برزیل','Brazil'),(10,'کانادا','Canada'),
(11,'استرالیا','Australia'),(12,'مصر','Egypt'),(13,'عربستان','Saudi Arabia'),(14,'پاکستان','Pakistan'),(15,'اندونزی','Indonesia'),
(16,'مکزیک','Mexico'),(17,'آرژانتین','Argentina'),(18,'آفریقای جنوبی','South Africa'),(19,'ایتالیا','Italy'),(20,'اسپانیا','Spain'),
(21,'لهستان','Poland'),(22,'اوکراین','Ukraine'),(23,'سوئد','Sweden'),(24,'نروژ','Norway'),(25,'کره جنوبی','South Korea'),
(26,'تایلند','Thailand'),(27,'نیجریه','Nigeria'),(28,'کنیا','Kenya'),(29,'شیلی','Chile'),(30,'هلند','Netherlands')
ON CONFLICT(id) DO NOTHING;
