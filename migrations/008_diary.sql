BEGIN;
CREATE TABLE health.diary_entries (
 owner_id uuid NOT NULL,
 day date NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 body jsonb NOT NULL CHECK(jsonb_typeof(body)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,day,revision)
);
ALTER TABLE health.diary_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE health.diary_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_only ON health.diary_entries
 USING(owner_id=nullif(current_setting('health.owner',true),'')::uuid)
 WITH CHECK(owner_id=nullif(current_setting('health.owner',true),'')::uuid);
GRANT SELECT,INSERT ON health.diary_entries TO health_app;
COMMIT;
