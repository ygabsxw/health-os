-- Additive, after 001. Retain both tables when rolling the application back.
BEGIN;
CREATE TABLE health.algorithm_runs (
 owner_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 local_day date NOT NULL,
 as_of timestamptz NOT NULL,
 version text NOT NULL,
 config_hash text NOT NULL CHECK(config_hash ~ '^[a-f0-9]{64}$'),
 input_hash text NOT NULL CHECK(input_hash ~ '^[a-f0-9]{64}$'),
 config jsonb NOT NULL,
 inputs jsonb NOT NULL,
 results jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id),
 UNIQUE(owner_id,local_day,version,config_hash,input_hash)
);
CREATE INDEX lab_history ON health.algorithm_runs(owner_id,local_day,created_at DESC);
CREATE TABLE health.model_selections (
 owner_id uuid NOT NULL,
 id uuid NOT NULL DEFAULT gen_random_uuid(),
 version text NOT NULL,
 recovery text NOT NULL CHECK(recovery IN ('A','B','C')),
 load text NOT NULL CHECK(load IN ('edwards','exponential','banister')),
 sleep text NOT NULL CHECK(sleep IN ('fixed','dynamic')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id)
);
CREATE INDEX recent_selection ON health.model_selections(owner_id,version,created_at DESC);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['algorithm_runs','model_selections'] LOOP
  EXECUTE format('ALTER TABLE health.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE health.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY owner_only ON health.%I USING (owner_id = nullif(current_setting(''health.owner'',true),'''')::uuid) WITH CHECK (owner_id = nullif(current_setting(''health.owner'',true),'''')::uuid)', t);
  EXECUTE format('GRANT SELECT,INSERT ON health.%I TO health_app', t);
 END LOOP;
END $$;
COMMIT;
