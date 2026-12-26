CREATE TABLE IF NOT EXISTS users (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  home_team TEXT NOT NULL,
  away_team TEXT NOT NULL,
  innings INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE matches ADD COLUMN IF NOT EXISTS striker_index INTEGER NOT NULL DEFAULT 1;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS nonstriker_index INTEGER NOT NULL DEFAULT 2;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS next_batter_index INTEGER NOT NULL DEFAULT 3;

CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL REFERENCES matches(id),
  seq BIGINT NOT NULL,
  innings INTEGER NOT NULL,
  runs INTEGER NOT NULL CHECK (runs >= 0),
  wicket BOOLEAN NOT NULL,
  legal BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq)
);

ALTER TABLE balls ADD COLUMN IF NOT EXISTS batter_name TEXT;
ALTER TABLE balls ADD COLUMN IF NOT EXISTS batter_runs INTEGER;
ALTER TABLE balls ADD COLUMN IF NOT EXISTS bowler_name TEXT;
ALTER TABLE balls ADD COLUMN IF NOT EXISTS generated_at TIMESTAMPTZ;
ALTER TABLE balls ADD COLUMN IF NOT EXISTS dismissal_type TEXT;
ALTER TABLE balls ADD COLUMN IF NOT EXISTS fielder_name TEXT;
CREATE INDEX IF NOT EXISTS balls_match_innings_seq ON balls(match_id,innings,seq);

CREATE TABLE IF NOT EXISTS commentary_templates (
  template_key TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS innings_summaries (
  match_id TEXT NOT NULL REFERENCES matches(id),
  innings INTEGER NOT NULL,
  highlights JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, innings)
);

CREATE TABLE IF NOT EXISTS ball_commentary (
  match_id TEXT NOT NULL,
  seq BIGINT NOT NULL,
  text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, seq),
  FOREIGN KEY (match_id, seq) REFERENCES balls(match_id, seq)
);
CREATE INDEX IF NOT EXISTS ball_commentary_pending ON ball_commentary(created_at,match_id,seq) WHERE text IS NULL;

CREATE TABLE IF NOT EXISTS predictions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  innings INTEGER NOT NULL,
  over_number INTEGER NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (match_id, user_id, innings, over_number)
);
CREATE INDEX IF NOT EXISTS predictions_unscored ON predictions(match_id,innings,over_number) WHERE points IS NULL;

CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_match_id_id ON chat_messages(match_id,id DESC);
CREATE INDEX IF NOT EXISTS chat_messages_rate_limit ON chat_messages(match_id,user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS chat_attempts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS chat_attempts_user_match_time ON chat_attempts(user_id,match_id,created_at DESC);

-- A single statement commits each simulated delivery before it is broadcast.
-- Check the snapshot after acquiring the same lock used by predictions, so a
-- concurrent simulator cannot publish a delivery based on stale match state.
CREATE OR REPLACE FUNCTION store_simulated_delivery(
  p_id text, p_expected_innings int, p_expected_striker int, p_expected_nonstriker int, p_expected_next int,
  p_seq bigint, p_innings int, p_striker int, p_nonstriker int, p_next int,
  p_runs int, p_wicket boolean, p_legal boolean, p_batter text, p_bowler text,
  p_dismissal text, p_fielder text, p_generated timestamptz, p_over int, p_bucket text
) RETURNS SETOF balls LANGUAGE plpgsql VOLATILE SECURITY INVOKER AS $function$
DECLARE
  locked matches%ROWTYPE;
  stored balls%ROWTYPE;
BEGIN
  SELECT * INTO locked FROM matches WHERE id=p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Match not found' USING ERRCODE='P0002'; END IF;
  IF (locked.innings,locked.striker_index,locked.nonstriker_index,locked.next_batter_index)
       IS DISTINCT FROM (p_expected_innings,p_expected_striker,p_expected_nonstriker,p_expected_next)
     OR p_seq IS DISTINCT FROM (SELECT COALESCE(MAX(seq),0)+1 FROM balls WHERE match_id=p_id) THEN
    RAISE EXCEPTION 'Match advanced during simulation' USING ERRCODE='40001';
  END IF;
  IF p_innings <> locked.innings AND p_innings <> locked.innings + 1 THEN
    RAISE EXCEPTION 'Invalid innings transition';
  END IF;
  IF p_innings <> locked.innings THEN
    INSERT INTO innings_summaries(match_id,innings) VALUES (p_id,locked.innings) ON CONFLICT DO NOTHING;
  END IF;
  UPDATE matches SET innings=p_innings,striker_index=p_striker,nonstriker_index=p_nonstriker,next_batter_index=p_next WHERE id=p_id;
  INSERT INTO balls(match_id,seq,innings,runs,wicket,legal,batter_name,batter_runs,bowler_name,dismissal_type,fielder_name,generated_at,created_at)
    VALUES (p_id,p_seq,p_innings,p_runs,p_wicket,p_legal,p_batter,p_runs,p_bowler,p_dismissal,p_fielder,p_generated,clock_timestamp())
    RETURNING * INTO stored;
  INSERT INTO ball_commentary(match_id,seq) VALUES(p_id,p_seq);
  IF p_over IS NOT NULL THEN
    UPDATE predictions SET points = CASE WHEN bucket=p_bucket THEN 10
      WHEN ABS(array_position(ARRAY['0-5','6-10','11+']::text[],bucket) - array_position(ARRAY['0-5','6-10','11+']::text[],p_bucket)) = 1 THEN 3
      ELSE 0 END
      WHERE match_id=p_id AND innings=p_innings AND over_number=p_over AND points IS NULL;
  END IF;
  RETURN NEXT stored;
END;
$function$;

INSERT INTO matches (id, home_team, away_team) VALUES ('demo', 'Mumbai Meteors', 'Bengaluru Blazers')
ON CONFLICT (id) DO NOTHING;

INSERT INTO ball_commentary(match_id,seq)
SELECT match_id,seq FROM balls ON CONFLICT (match_id,seq) DO NOTHING;
