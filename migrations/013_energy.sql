BEGIN;
-- Immutable, daily snapshots. Raw Garmin revisions remain in raw_records.
CREATE TABLE health.energy_runs (
 owner_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 local_day date NOT NULL,
 as_of timestamptz NOT NULL,
 version text NOT NULL,
 digest text NOT NULL CHECK(length(digest)=64),
 config jsonb NOT NULL CHECK(jsonb_typeof(config)='object'),
 inputs jsonb NOT NULL CHECK(jsonb_typeof(inputs)='object'),
 results jsonb NOT NULL CHECK(jsonb_typeof(results)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id),
 UNIQUE(owner_id,local_day,version,digest)
);
CREATE TABLE health.energy_selections (
 owner_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 source text NOT NULL CHECK(source IN ('health','garmin')),
 version text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id)
);
CREATE INDEX energy_latest ON health.energy_selections(owner_id,created_at DESC);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['energy_runs','energy_selections'] LOOP
  EXECUTE format('ALTER TABLE health.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE health.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY owner_only ON health.%I USING(owner_id=nullif(current_setting(''health.owner'',true),'''')::uuid) WITH CHECK(owner_id=nullif(current_setting(''health.owner'',true),'''')::uuid)',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT ON health.energy_runs,health.energy_selections TO health_app;
COMMIT;
