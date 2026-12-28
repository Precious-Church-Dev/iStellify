CREATE TABLE IF NOT EXISTS members (
 id TEXT PRIMARY KEY, pcm TEXT NOT NULL UNIQUE CHECK (pcm ~ '^PCM[0-9]{4}$'),
 name TEXT NOT NULL, nickname TEXT NOT NULL DEFAULT '', tag TEXT NOT NULL DEFAULT 'iStellify',
 email TEXT, password_hash TEXT, active BOOLEAN NOT NULL DEFAULT true,
 roles TEXT[] NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS groups (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, kind TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS memberships (member_id TEXT REFERENCES members(id), group_id TEXT REFERENCES groups(id), roles TEXT[] NOT NULL DEFAULT '{}', PRIMARY KEY(member_id,group_id));
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), last_active TIMESTAMPTZ NOT NULL DEFAULT now(), created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, reset_at TIMESTAMPTZ NOT NULL);
CREATE TABLE IF NOT EXISTS activation_tokens (token_hash TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS commitments (id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), habit TEXT NOT NULL, frequency TEXT NOT NULL, weekdays INTEGER[] NOT NULL DEFAULT '{0,1,2,3,4,5,6}', planned_time TEXT NOT NULL DEFAULT '', duration INTEGER NOT NULL DEFAULT 15 CHECK(duration>0 AND duration<=1440), plan TEXT NOT NULL DEFAULT '', start_date DATE NOT NULL, lock_until DATE NOT NULL, archived BOOLEAN NOT NULL DEFAULT false, UNIQUE(member_id,habit,start_date));
CREATE TABLE IF NOT EXISTS logs (id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id), entered_by TEXT NOT NULL REFERENCES members(id), habit TEXT NOT NULL, period TEXT NOT NULL, data JSONB NOT NULL, status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','flagged')), version INTEGER NOT NULL DEFAULT 1, group_ids TEXT[] NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(member_id,habit,period));
CREATE TABLE IF NOT EXISTS log_versions (id TEXT PRIMARY KEY, log_id TEXT NOT NULL REFERENCES logs(id), version INTEGER NOT NULL, data JSONB NOT NULL, status TEXT NOT NULL, actor_id TEXT NOT NULL REFERENCES members(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(log_id,version));
CREATE TABLE IF NOT EXISTS reviews (id TEXT PRIMARY KEY, log_id TEXT NOT NULL REFERENCES logs(id), version INTEGER NOT NULL, reviewer_id TEXT NOT NULL REFERENCES members(id), decision TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', received_cents BIGINT, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, sender_id TEXT REFERENCES members(id), recipient_id TEXT NOT NULL REFERENCES members(id), message TEXT NOT NULL, day DATE NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), read_at TIMESTAMPTZ, UNIQUE(sender_id,recipient_id,day));
CREATE TABLE IF NOT EXISTS guardian_links (guardian_id TEXT REFERENCES members(id), child_id TEXT REFERENCES members(id), consent_at TIMESTAMPTZ NOT NULL, PRIMARY KEY(guardian_id,child_id));
CREATE TABLE IF NOT EXISTS imports (id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES members(id), file_hash TEXT NOT NULL, payload JSONB NOT NULL, committed_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS imports_committed_hash ON imports(file_hash) WHERE committed_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS audit_events (id TEXT PRIMARY KEY, actor_id TEXT REFERENCES members(id), action TEXT NOT NULL, target TEXT NOT NULL, detail JSONB NOT NULL DEFAULT '{}', created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS logs_member_period ON logs(member_id,period);
CREATE INDEX IF NOT EXISTS sessions_member ON sessions(member_id);
CREATE INDEX IF NOT EXISTS notifications_recipient ON notifications(recipient_id,created_at);
CREATE TABLE IF NOT EXISTS attachments (id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES members(id),log_id TEXT REFERENCES logs(id),name TEXT NOT NULL,mime TEXT NOT NULL,body BYTEA NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now());
ALTER TABLE logs DROP CONSTRAINT IF EXISTS logs_status_check;
ALTER TABLE logs ADD CONSTRAINT logs_status_check CHECK(status IN ('draft','pending','confirmed','flagged'));
ALTER TABLE members ADD COLUMN IF NOT EXISTS spiritual_state TEXT NOT NULL DEFAULT 'SBG';
CREATE TABLE IF NOT EXISTS personal_items (
 id TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id),kind TEXT NOT NULL CHECK(kind IN ('goal','assessment','salvation','testimony')),title TEXT NOT NULL,data JSONB NOT NULL DEFAULT '{}',visibility TEXT NOT NULL DEFAULT 'private',group_ids TEXT[] NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ministry_items (
 id TEXT PRIMARY KEY,module TEXT NOT NULL CHECK(module IN ('care','share','church')),group_id TEXT REFERENCES groups(id),kind TEXT NOT NULL,title TEXT NOT NULL,body TEXT NOT NULL DEFAULT '',data JSONB NOT NULL DEFAULT '{}',visibility TEXT NOT NULL DEFAULT 'members' CHECK(visibility IN ('members','leaders','private')),owner_id TEXT NOT NULL REFERENCES members(id),state TEXT NOT NULL DEFAULT 'todo' CHECK(state IN ('todo','doing','done')),created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE ministry_items ADD COLUMN IF NOT EXISTS removed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS ministry_scope ON ministry_items(module,group_id);
CREATE INDEX IF NOT EXISTS personal_owner ON personal_items(member_id,kind);
ALTER TABLE members ADD COLUMN IF NOT EXISTS password_change_required BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE members ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
ALTER TABLE members ADD COLUMN IF NOT EXISTS birthdate DATE;
ALTER TABLE members ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'Asia/Manila';
ALTER TABLE members ADD COLUMN IF NOT EXISTS google_sub TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS avatar BYTEA;
ALTER TABLE members ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT 'unspecified' CHECK (gender IN ('male','female','unspecified'));
ALTER TABLE members ADD COLUMN IF NOT EXISTS stellar_fragments INTEGER NOT NULL DEFAULT 0;
ALTER TABLE commitments ADD COLUMN IF NOT EXISTS schedule JSONB NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX IF NOT EXISTS member_google_sub ON members(google_sub) WHERE google_sub IS NOT NULL;
CREATE TABLE IF NOT EXISTS unlock_requests (
 id TEXT PRIMARY KEY, member_id TEXT NOT NULL REFERENCES members(id),habit TEXT NOT NULL,period TEXT NOT NULL,reason TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined','used')),reviewer_id TEXT REFERENCES members(id),
 expires_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),reviewed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS unlock_pending ON unlock_requests(member_id,habit,period) WHERE status='pending';
CREATE TABLE IF NOT EXISTS fragment_credits (log_id TEXT PRIMARY KEY REFERENCES logs(id),member_id TEXT NOT NULL REFERENCES members(id),points INTEGER NOT NULL CHECK(points>=0));
CREATE TABLE IF NOT EXISTS coach_resources (
 id TEXT PRIMARY KEY,section TEXT NOT NULL CHECK(section IN ('StelliApp','StelliLearn')),title TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',
 category TEXT NOT NULL DEFAULT '',video_url TEXT NOT NULL DEFAULT '',document_url TEXT NOT NULL DEFAULT '',cover_url TEXT NOT NULL DEFAULT '',
 position INTEGER NOT NULL DEFAULT 0,archived BOOLEAN NOT NULL DEFAULT false,owner_id TEXT NOT NULL REFERENCES members(id),updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS church_events (
 id SERIAL PRIMARY KEY,name TEXT NOT NULL,starts_at TIMESTAMPTZ NOT NULL,details TEXT NOT NULL DEFAULT '',media_url TEXT NOT NULL DEFAULT '',
 images JSONB NOT NULL DEFAULT '[]',owner_id TEXT NOT NULL REFERENCES members(id),updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE church_events ADD COLUMN IF NOT EXISTS event_format TEXT CHECK(event_format IN ('online','onsite','hybrid'));
ALTER TABLE church_events ADD COLUMN IF NOT EXISTS venue TEXT NOT NULL DEFAULT '';
ALTER TABLE church_events ADD COLUMN IF NOT EXISTS online_url TEXT NOT NULL DEFAULT '';
ALTER TABLE coach_resources ADD COLUMN IF NOT EXISTS cover_body BYTEA;
ALTER TABLE coach_resources ADD COLUMN IF NOT EXISTS cover_mime TEXT;
CREATE TABLE IF NOT EXISTS event_images (id TEXT PRIMARY KEY,event_id INTEGER REFERENCES church_events(id) ON DELETE CASCADE,body BYTEA NOT NULL,mime TEXT NOT NULL,owner_id TEXT NOT NULL REFERENCES members(id));
CREATE TABLE IF NOT EXISTS church_event_requests (id TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id),name TEXT NOT NULL,starts_at TIMESTAMPTZ NOT NULL,details TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'pending',created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS password_resets (token_hash TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id),expires_at TIMESTAMPTZ NOT NULL,used_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS baptism_records (id TEXT PRIMARY KEY,member_id TEXT NOT NULL UNIQUE REFERENCES members(id),baptism_date DATE NOT NULL,location TEXT NOT NULL,minister TEXT NOT NULL,certificate_url TEXT NOT NULL DEFAULT '',photos JSONB NOT NULL DEFAULT '[]',recorded_by TEXT NOT NULL REFERENCES members(id),updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS stellinudge_logs (
 nudge_id TEXT PRIMARY KEY,sender_church_id TEXT NOT NULL REFERENCES members(id),recipient_church_id TEXT NOT NULL REFERENCES members(id),
 group_context TEXT NOT NULL,group_id TEXT NOT NULL REFERENCES groups(id),stellicard_type TEXT NOT NULL,period TEXT NOT NULL,message TEXT NOT NULL,
 recipient_completed_after_nudge BOOLEAN NOT NULL DEFAULT false,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(sender_church_id,recipient_church_id,stellicard_type,period)
);
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS drive_file_id TEXT;
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS drive_web_view_link TEXT;
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS drive_file_name TEXT;
CREATE TABLE IF NOT EXISTS pastoral_requests (
 id TEXT PRIMARY KEY,member_id TEXT NOT NULL REFERENCES members(id),period TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('prayer','counsel','review')),
 recipient_id TEXT REFERENCES members(id),data JSONB NOT NULL DEFAULT '{}',status TEXT NOT NULL DEFAULT 'open',created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS card_iblocks (
 member_id TEXT NOT NULL REFERENCES members(id),
 habit TEXT NOT NULL,
 effective_day DATE NOT NULL,
 duration INTEGER NOT NULL CHECK(duration BETWEEN 1 AND 1440),
 planned_time TEXT NOT NULL CHECK(planned_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
 PRIMARY KEY(member_id,habit,effective_day)
);
ALTER TABLE attachments ADD COLUMN IF NOT EXISTS upload_habit TEXT;
ALTER TABLE reviews ADD COLUMN IF NOT EXISTS stage TEXT CHECK(stage IN ('leader','groupAuditor','churchAuditor'));
CREATE INDEX IF NOT EXISTS reviews_log_version_stage_idx ON reviews(log_id,version,stage);
CREATE TABLE IF NOT EXISTS attachment_uploads (
 id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES members(id), owner_id TEXT NOT NULL REFERENCES members(id),
 name TEXT NOT NULL, mime TEXT NOT NULL, total_bytes BIGINT NOT NULL CHECK(total_bytes>0 AND total_bytes<=10000000000),
 received_bytes BIGINT NOT NULL DEFAULT 0, drive_session TEXT, drive_name TEXT NOT NULL,
 lease_token TEXT, lease_until TIMESTAMPTZ, completed_at TIMESTAMPTZ,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), expires_at TIMESTAMPTZ NOT NULL DEFAULT now()+interval '24 hours'
);
CREATE INDEX IF NOT EXISTS attachment_uploads_owner ON attachment_uploads(owner_id,expires_at);
ALTER TABLE attachment_uploads ADD COLUMN IF NOT EXISTS upload_habit TEXT NOT NULL DEFAULT 'iNote';
ALTER TABLE members ADD COLUMN IF NOT EXISTS digital_inote BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE card_iblocks ADD COLUMN IF NOT EXISTS planned_day TEXT CHECK(planned_day IN ('Saturday','Sunday'));
ALTER TABLE card_iblocks ADD COLUMN IF NOT EXISTS window_minutes INTEGER CHECK(window_minutes BETWEEN 1 AND 1439);
ALTER TABLE commitments ADD COLUMN IF NOT EXISTS water_target_ml INTEGER NOT NULL DEFAULT 2500 CHECK(water_target_ml BETWEEN 250 AND 20000);
ALTER TABLE logs ADD COLUMN IF NOT EXISTS required_servant_reviews INTEGER CHECK(required_servant_reviews IN (2,3));
ALTER TABLE commitments ADD COLUMN IF NOT EXISTS life_type TEXT;
ALTER TABLE commitments ADD COLUMN IF NOT EXISTS life_end DATE;
ALTER TABLE commitments ADD COLUMN IF NOT EXISTS life_paused BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE commitments ADD COLUMN IF NOT EXISTS life_paused_from DATE;
ALTER TABLE commitments ADD COLUMN IF NOT EXISTS life_request TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS managed_life_request_idx ON commitments(member_id,life_request) WHERE life_request IS NOT NULL;
CREATE TABLE IF NOT EXISTS life_configs (
  card_id TEXT NOT NULL REFERENCES commitments(id),
  effective_day DATE NOT NULL,
  revision INTEGER NOT NULL,
  config JSONB NOT NULL,
  PRIMARY KEY(card_id,effective_day,revision)
);
CREATE TABLE IF NOT EXISTS life_change_drafts (
  member_id TEXT NOT NULL REFERENCES members(id),
  draft_id TEXT NOT NULL,
  spec JSONB NOT NULL,
  PRIMARY KEY(member_id,draft_id)
);
CREATE TABLE IF NOT EXISTS life_pauses (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES commitments(id),
  start_day DATE NOT NULL,
  end_day DATE
);
CREATE UNIQUE INDEX IF NOT EXISTS life_active_pause_idx ON life_pauses(card_id) WHERE end_day IS NULL;
CREATE TABLE IF NOT EXISTS fragment_events (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id),
  card_id TEXT NOT NULL,
  occurrence TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('completion','streak')),
  policy_version INTEGER NOT NULL,
  delta INTEGER NOT NULL CHECK (delta<>0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fragment_events_member_idx ON fragment_events(member_id,card_id,reason,occurrence);
ALTER TABLE fragment_events DROP CONSTRAINT IF EXISTS fragment_events_reason_check;
ALTER TABLE fragment_events ADD CONSTRAINT fragment_events_reason_check
  CHECK (reason IN ('completion','streak','on_time'));
CREATE TABLE IF NOT EXISTS church_media_completion (
  member_id TEXT NOT NULL REFERENCES members(id),
  item_id TEXT NOT NULL REFERENCES ministry_items(id),
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(member_id,item_id)
);
CREATE TABLE IF NOT EXISTS care_tithe_audits (
  group_id TEXT NOT NULL REFERENCES groups(id),
  period TEXT NOT NULL,
  snapshot JSONB NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('submitted','correction','verified')),
  group_reviewer TEXT NOT NULL REFERENCES members(id),
  group_note TEXT NOT NULL DEFAULT '',
  church_reviewer TEXT REFERENCES members(id),
  church_note TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(group_id,period)
);
ALTER TABLE logs ADD COLUMN IF NOT EXISTS care_tithe_group_id TEXT REFERENCES groups(id);
-- Freeze legacy assignments once. A member in multiple care groups needs an explicit assignment.
WITH migrated AS (
  INSERT INTO settings(key,value) VALUES ('care-tithe-group-backfill-v1','true')
  ON CONFLICT DO NOTHING RETURNING key
), sole_group AS (
  SELECT m.member_id,min(g.id) AS group_id
  FROM memberships m JOIN groups g ON g.id=m.group_id
  WHERE g.kind='care' GROUP BY m.member_id HAVING count(*)=1
)
UPDATE logs l SET care_tithe_group_id=sg.group_id
FROM sole_group sg, migrated
WHERE l.habit='iTithes' AND l.member_id=sg.member_id AND l.care_tithe_group_id IS NULL;
CREATE INDEX IF NOT EXISTS logs_care_tithe_period
  ON logs(period,care_tithe_group_id) WHERE habit='iTithes';
CREATE TABLE IF NOT EXISTS church_bob_requests (
  id TEXT PRIMARY KEY,
  group_id TEXT NOT NULL REFERENCES groups(id),
  period TEXT NOT NULL,
  requested_by TEXT NOT NULL REFERENCES members(id),
  amount_cents BIGINT NOT NULL CHECK(amount_cents>0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined')),
  reviewed_by TEXT REFERENCES members(id),
  response TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS church_bob_pending ON church_bob_requests(group_id,period) WHERE status='pending';
CREATE INDEX IF NOT EXISTS church_bob_group_period ON church_bob_requests(group_id,period);
CREATE TABLE IF NOT EXISTS church_expenses (
  id TEXT PRIMARY KEY,
  expense_date DATE NOT NULL,
  description TEXT NOT NULL,
  amount_cents BIGINT NOT NULL CHECK(amount_cents>0),
  receipt_name TEXT NOT NULL,
  receipt_drive_id TEXT NOT NULL,
  recorded_by TEXT NOT NULL REFERENCES members(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS church_expenses_by_date ON church_expenses(expense_date);
CREATE TABLE IF NOT EXISTS life_streak_milestones (
  member_id TEXT NOT NULL REFERENCES members(id),
  card_id TEXT NOT NULL,
  day DATE NOT NULL,
  active BOOLEAN NOT NULL,
  celebrated BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY(member_id,card_id,day)
);
ALTER TABLE coach_resources ADD COLUMN IF NOT EXISTS life_cards TEXT[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS card_update_grants (
  member_id TEXT NOT NULL REFERENCES members(id),
  card_type TEXT NOT NULL CHECK(card_type IN ('light','life')),
  granted_by TEXT NOT NULL REFERENCES members(id),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  until_submission BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY(member_id,card_type)
);
ALTER TABLE logs ADD COLUMN IF NOT EXISTS removed BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS stelli_check_votes (
  member_id TEXT NOT NULL REFERENCES members(id),
  habit TEXT NOT NULL,
  period TEXT NOT NULL,
  verifier_id TEXT NOT NULL REFERENCES members(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK(member_id<>verifier_id),
  PRIMARY KEY(member_id,habit,period,verifier_id)
);
CREATE INDEX IF NOT EXISTS stelli_check_votes_period ON stelli_check_votes(period,habit);
CREATE TABLE IF NOT EXISTS stelli_check_tithe_votes (
  period TEXT NOT NULL,
  stage TEXT NOT NULL CHECK(stage IN ('group','church')),
  group_id TEXT NOT NULL,
  signature TEXT NOT NULL,
  verifier_id TEXT NOT NULL REFERENCES members(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(period,stage,group_id,signature)
);

-- Earlier church-wide approvals remain in the audit history with an empty group.
ALTER TABLE stelli_check_tithe_votes DROP CONSTRAINT IF EXISTS stelli_check_tithe_votes_check;
ALTER TABLE stelli_check_votes ADD COLUMN IF NOT EXISTS group_id TEXT REFERENCES groups(id);
ALTER TABLE stelli_check_votes ADD COLUMN IF NOT EXISTS evidence_version INTEGER;
ALTER TABLE stelli_check_votes ADD COLUMN IF NOT EXISTS approved BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE stelli_check_votes ADD COLUMN IF NOT EXISTS screenshot_drive_id TEXT;
UPDATE stelli_check_votes v SET evidence_version=l.version
FROM logs l WHERE v.habit IN ('iNote','iSpeak') AND v.evidence_version IS NULL
  AND l.member_id=v.member_id AND l.habit=v.habit AND l.period=v.period;
CREATE INDEX IF NOT EXISTS stelli_check_votes_group_period ON stelli_check_votes(group_id,period,habit);

-- Keep existing unlocks valid while requiring date selection for new historical grants.
ALTER TABLE card_update_grants ADD COLUMN IF NOT EXISTS record_access TEXT CHECK(record_access IN ('current','range'));
ALTER TABLE card_update_grants ADD COLUMN IF NOT EXISTS history_from DATE;
ALTER TABLE card_update_grants ADD COLUMN IF NOT EXISTS history_through DATE;

-- Serialize edits to the six-minister workspace across server instances.
CREATE TABLE IF NOT EXISTS stelli_bip (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  workspace JSONB NOT NULL DEFAULT '{"boards":[],"cards":[]}'::jsonb
);
INSERT INTO stelli_bip(singleton) VALUES (TRUE) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS ishare_weeks (
  member_id TEXT REFERENCES members(id),
  week_start DATE NOT NULL,
  data JSONB NOT NULL,
  submitted BOOLEAN NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(member_id,week_start)
);

CREATE TABLE IF NOT EXISTS ishare_goals (
  member_id TEXT REFERENCES members(id),
  month_start DATE NOT NULL,
  hours TEXT NOT NULL,
  PRIMARY KEY(member_id,month_start)
);

CREATE TABLE IF NOT EXISTS care_review_windows (
  servant_id TEXT NOT NULL,
  group_id TEXT NOT NULL,
  period DATE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  opened_by TEXT NOT NULL REFERENCES members(id),
  PRIMARY KEY(servant_id,group_id,period),
  FOREIGN KEY(servant_id,group_id) REFERENCES memberships(member_id,group_id) ON DELETE CASCADE
);
