-- Additive after 002. Preserve the journal on application rollback.
BEGIN;
CREATE TABLE health.checkins (
 owner_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 local_day date NOT NULL,
 revision int NOT NULL CHECK(revision > 0),
 energy smallint NOT NULL CHECK (energy BETWEEN 0 AND 10),
 fatigue smallint NOT NULL CHECK (fatigue BETWEEN 0 AND 10),
 stress smallint NOT NULL CHECK (stress BETWEEN 0 AND 10),
 soreness smallint NOT NULL CHECK (soreness BETWEEN 0 AND 10),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id),
 UNIQUE(owner_id,local_day,revision)
);
ALTER TABLE health.checkins ENABLE ROW LEVEL SECURITY;
ALTER TABLE health.checkins FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_only ON health.checkins
 USING (owner_id=nullif(current_setting('health.owner',true),'')::uuid)
 WITH CHECK (owner_id=nullif(current_setting('health.owner',true),'')::uuid);
GRANT SELECT,INSERT ON health.checkins TO health_app;
COMMIT;
