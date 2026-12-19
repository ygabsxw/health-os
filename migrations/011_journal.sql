-- Append only. On application rollback, leave the history in place.
BEGIN;
CREATE TABLE health.journal_revisions (
 owner_id uuid NOT NULL,
 id uuid NOT NULL,
 revision integer NOT NULL CHECK (revision > 0),
 day date NOT NULL,
 occurred_at timestamptz NOT NULL,
 zone text NOT NULL,
 body jsonb NOT NULL CHECK (jsonb_typeof(body)='object' AND body ? 'kind'
  AND body->>'kind' IN ('definition','event','checkin')),
 deleted boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id,revision),
 CHECK(day=(occurred_at AT TIME ZONE zone)::date)
);
CREATE INDEX journal_dates ON health.journal_revisions(owner_id,day,occurred_at);
ALTER TABLE health.journal_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE health.journal_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_only ON health.journal_revisions
 USING(owner_id=nullif(current_setting('health.owner',true),'')::uuid)
 WITH CHECK(owner_id=nullif(current_setting('health.owner',true),'')::uuid);
GRANT SELECT,INSERT ON health.journal_revisions TO health_app;
COMMIT;
