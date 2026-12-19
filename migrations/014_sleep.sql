BEGIN;
CREATE TABLE health.sleep_revisions (
 owner_id uuid NOT NULL,
 day date NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 body jsonb NOT NULL CHECK(jsonb_typeof(body)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,day,revision)
);
ALTER TABLE health.sleep_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE health.sleep_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_only ON health.sleep_revisions USING(owner_id=nullif(current_setting('health.owner',true),'')::uuid) WITH CHECK(owner_id=nullif(current_setting('health.owner',true),'')::uuid);
GRANT SELECT, INSERT ON health.sleep_revisions TO health_app;
COMMIT;
