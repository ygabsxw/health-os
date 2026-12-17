BEGIN;
CREATE TABLE health.workouts (
 owner_id uuid NOT NULL,
 id uuid NOT NULL,
 started_at timestamptz NOT NULL,
 details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY (owner_id, id)
);
CREATE INDEX workouts_recent ON health.workouts (owner_id, started_at DESC, id);
ALTER TABLE health.workouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE health.workouts FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_only ON health.workouts
 USING (owner_id = nullif(current_setting('health.owner', true), '')::uuid)
 WITH CHECK (owner_id = nullif(current_setting('health.owner', true), '')::uuid);
GRANT SELECT, INSERT ON health.workouts TO health_app;
COMMIT;
