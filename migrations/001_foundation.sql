-- Execute once as the migration owner on a clean database, never as the app.
BEGIN;
CREATE ROLE health_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
CREATE SCHEMA health;
REVOKE ALL ON SCHEMA health FROM PUBLIC;
GRANT USAGE ON SCHEMA health TO health_app;

CREATE TABLE health.tokens (
 owner_id uuid NOT NULL,
 id uuid DEFAULT gen_random_uuid(),
 scope text NOT NULL CHECK (scope IN ('apple','garmin')),
 digest text NOT NULL CHECK(digest ~ '^[a-f0-9]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+interval '90 days'),
 revoked_at timestamptz,
 PRIMARY KEY(owner_id,id), UNIQUE(owner_id,digest)
);
CREATE UNIQUE INDEX one_active_token ON health.tokens(owner_id,scope) WHERE revoked_at IS NULL;
CREATE TABLE health.sync_jobs (
 owner_id uuid NOT NULL,
 id uuid NOT NULL,
 provider text NOT NULL CHECK(provider IN ('apple','garmin')),
 batch_id text NOT NULL CHECK(length(batch_id) BETWEEN 1 AND 100),
 digest text NOT NULL CHECK(length(digest)=64),
 state text NOT NULL CHECK(state IN ('done','failed')),
 accepted int NOT NULL CHECK(accepted>=0),
 duplicates int NOT NULL CHECK(duplicates>=0),
 error_code text CHECK(error_code IN ('upstream','rate_limit','invalid_response')),
 retry_at timestamptz,
 cursor_day date,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id),
 CHECK((state='done')=(error_code IS NULL))
);
CREATE UNIQUE INDEX replay ON health.sync_jobs(owner_id,provider,batch_id) WHERE state='done';
CREATE INDEX recent_jobs ON health.sync_jobs(owner_id,provider,created_at DESC);
CREATE TABLE health.raw_records (
 owner_id uuid NOT NULL,
 id uuid NOT NULL,
 job_id uuid NOT NULL,
 source text NOT NULL,
 kind text NOT NULL,
 external_id text NOT NULL,
 revision int NOT NULL CHECK(revision>0),
 digest text NOT NULL CHECK(length(digest)=64),
 payload jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,id),
 FOREIGN KEY(owner_id,job_id) REFERENCES health.sync_jobs(owner_id,id) DEFERRABLE INITIALLY DEFERRED,
 UNIQUE(owner_id,source,kind,external_id,revision),
 UNIQUE(owner_id,source,kind,external_id,digest)
);
CREATE TABLE health.samples (
 owner_id uuid NOT NULL,
 raw_id uuid NOT NULL,
 metric text NOT NULL,
 observed_at timestamptz NOT NULL,
 ended_at timestamptz NOT NULL CHECK(ended_at>=observed_at),
 local_day date NOT NULL,
 unit text NOT NULL,
 value double precision NOT NULL,
 quality text NOT NULL DEFAULT 'reported' CHECK(quality IN ('reported','estimated')),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,raw_id,metric),
 FOREIGN KEY(owner_id,raw_id) REFERENCES health.raw_records(owner_id,id),
 CHECK((metric IN ('heartRate','restingHeartRate') AND unit='count/min' AND value>0 AND value<=300)
 OR (metric='hrvSDNN' AND unit='ms' AND value>0 AND value<=5000)
 OR (metric='steps' AND unit='count' AND value BETWEEN 0 AND 1000000 AND value=trunc(value))
 OR (metric='activeEnergy' AND unit='kcal' AND value BETWEEN 0 AND 100000)
 OR (metric='spo2' AND unit='%' AND value>0 AND value<=100))
);
CREATE INDEX metric_time ON health.samples(owner_id,metric,observed_at);
CREATE TABLE health.daily_metrics (
 owner_id uuid NOT NULL,
 raw_id uuid NOT NULL,
 local_day date NOT NULL,
 metric text NOT NULL CHECK(metric IN ('sleepTimeSeconds','deepSleepSeconds','lightSleepSeconds','remSleepSeconds','awakeSleepSeconds')),
 value integer NOT NULL CHECK(value BETWEEN 0 AND 86400),
 unit text NOT NULL CHECK(unit='s'),
 quality text NOT NULL DEFAULT 'estimated',
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,raw_id,metric),
 FOREIGN KEY(owner_id,raw_id) REFERENCES health.raw_records(owner_id,id)
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['tokens','sync_jobs','raw_records','samples','daily_metrics'] LOOP
  EXECUTE format('ALTER TABLE health.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE health.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY owner_only ON health.%I USING (owner_id = nullif(current_setting(''health.owner'',true),'''')::uuid) WITH CHECK (owner_id = nullif(current_setting(''health.owner'',true),'''')::uuid)', t);
 END LOOP;
END $$;
GRANT SELECT ON health.tokens TO health_app;
GRANT SELECT,INSERT ON health.sync_jobs, health.raw_records, health.samples, health.daily_metrics TO health_app;
COMMIT;
