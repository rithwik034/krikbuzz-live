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

INSERT INTO matches (id, home_team, away_team) VALUES ('demo', 'Mumbai Meteors', 'Bengaluru Blazers')
ON CONFLICT (id) DO NOTHING;

INSERT INTO ball_commentary(match_id,seq)
SELECT match_id,seq FROM balls ON CONFLICT (match_id,seq) DO NOTHING;
