BEGIN;
CREATE TABLE health.user_settings (
 owner_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 body jsonb NOT NULL CHECK(jsonb_typeof(body)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,revision)
);
CREATE TABLE health.body_measurements (
 owner_id uuid NOT NULL,
 id uuid NOT NULL,
 measured_at date NOT NULL,
 body jsonb NOT NULL CHECK(jsonb_typeof(body)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id)
);
CREATE INDEX body_measurements_owner_day ON health.body_measurements(owner_id,measured_at DESC);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['user_settings','body_measurements'] LOOP
  EXECUTE format('ALTER TABLE health.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE health.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY owner_only ON health.%I USING(owner_id=nullif(current_setting(''health.owner'',true),'''')::uuid) WITH CHECK(owner_id=nullif(current_setting(''health.owner'',true),'''')::uuid)',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT ON health.user_settings, health.body_measurements TO health_app;
COMMIT;
