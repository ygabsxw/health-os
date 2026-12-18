BEGIN;
CREATE TABLE health.ai_consents (
 owner_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0),
 body jsonb NOT NULL CHECK(jsonb_typeof(body)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,revision)
);
CREATE TABLE health.ai_events (
 owner_id uuid NOT NULL,
 id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('consent','briefing','coach','nutrition_photo')),
 provider text NOT NULL,
 model text NOT NULL,
 categories text[] NOT NULL,
 tools text[] NOT NULL,
 status text NOT NULL CHECK(status IN ('ok','fallback','denied','error','rate_limited')),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id)
);
CREATE INDEX ai_events_owner_day ON health.ai_events(owner_id,created_at DESC);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['ai_consents','ai_events'] LOOP
  EXECUTE format('ALTER TABLE health.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE health.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY owner_only ON health.%I USING(owner_id=nullif(current_setting(''health.owner'',true),'''')::uuid) WITH CHECK(owner_id=nullif(current_setting(''health.owner'',true),'''')::uuid)',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT ON health.ai_consents, health.ai_events TO health_app;
COMMIT;
