BEGIN;
CREATE TABLE health.training_history (
 owner_id uuid NOT NULL,
 id bigint NOT NULL,
 category text NOT NULL CHECK(category IN ('edit','template','import','link')),
 entity text NOT NULL,
 body jsonb NOT NULL CHECK(jsonb_typeof(body)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,id)
);
CREATE INDEX training_latest ON health.training_history(owner_id,category,entity,id DESC);
ALTER TABLE health.training_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE health.training_history FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_only ON health.training_history
 USING(owner_id=nullif(current_setting('health.owner',true),'')::uuid)
 WITH CHECK(owner_id=nullif(current_setting('health.owner',true),'')::uuid);
GRANT SELECT,INSERT ON health.training_history TO health_app;
COMMIT;
