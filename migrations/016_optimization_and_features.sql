BEGIN;
-- Performance indexes eliminating full-table and FIT JSONB de-TOAST scans.
CREATE INDEX IF NOT EXISTS raw_records_activity_hr_day
 ON health.raw_records(owner_id, (payload->>'day'), external_id, revision DESC)
 WHERE source='garmin' AND kind='activity_hr';
CREATE INDEX IF NOT EXISTS raw_records_garmin_created
 ON health.raw_records(owner_id, kind, created_at DESC)
 WHERE source='garmin';
CREATE INDEX IF NOT EXISTS samples_owner_day
 ON health.samples(owner_id, local_day, metric);
CREATE INDEX IF NOT EXISTS daily_metrics_owner_day
 ON health.daily_metrics(owner_id, local_day, metric);
CREATE INDEX IF NOT EXISTS journal_definitions
 ON health.journal_revisions(owner_id, id, revision DESC)
 WHERE body->>'kind'='definition';
CREATE INDEX IF NOT EXISTS sync_jobs_retry
 ON health.sync_jobs(owner_id, provider, retry_at)
 WHERE retry_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS energy_runs_latest
 ON health.energy_runs(owner_id, local_day DESC, as_of DESC, created_at DESC);

-- Append-only delete tombstones for workouts and templates.
ALTER TABLE health.training_history DROP CONSTRAINT training_history_category_check;
ALTER TABLE health.training_history ADD CONSTRAINT training_history_category_check
 CHECK(category IN ('edit','template','import','link','plan','settings','classification','draft','delete'));

-- Persistent AI coach conversation history (append-only; clearing inserts tombstones).
CREATE TABLE IF NOT EXISTS health.ai_chat_messages (
 owner_id uuid NOT NULL,
 id uuid NOT NULL,
 thread_id uuid NOT NULL,
 role text NOT NULL CHECK(role IN ('user','assistant')),
 content text NOT NULL,
 response jsonb,
 deleted boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id, id)
);
CREATE INDEX IF NOT EXISTS ai_chat_messages_thread
 ON health.ai_chat_messages(owner_id, thread_id, created_at ASC);

-- Append-only tombstones for body measurements.
CREATE TABLE IF NOT EXISTS health.body_measurement_tombstones (
 owner_id uuid NOT NULL,
 measurement_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id, measurement_id)
);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['ai_chat_messages','body_measurement_tombstones'] LOOP
  EXECUTE format('ALTER TABLE health.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE health.%I FORCE ROW LEVEL SECURITY',t);
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='health' AND tablename=t AND policyname='owner_only') THEN
   EXECUTE format('CREATE POLICY owner_only ON health.%I USING(owner_id=nullif(current_setting(''health.owner'',true),'''')::uuid) WITH CHECK(owner_id=nullif(current_setting(''health.owner'',true),'''')::uuid)',t);
  END IF;
 END LOOP;
END $$;
GRANT SELECT,INSERT ON health.ai_chat_messages, health.body_measurement_tombstones TO health_app;
COMMIT;
