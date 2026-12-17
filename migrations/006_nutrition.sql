BEGIN;
CREATE TABLE health.nutrition_history (
 owner_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('food','meal')),
 id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision > 0),
 day date,
 body jsonb NOT NULL CHECK(jsonb_typeof(body)='object'),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(owner_id,kind,id,revision),
 CHECK ((kind='meal') = (day IS NOT NULL))
);
CREATE INDEX nutrition_meal_days ON health.nutrition_history(owner_id,day) WHERE kind='meal';
ALTER TABLE health.nutrition_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE health.nutrition_history FORCE ROW LEVEL SECURITY;
CREATE POLICY owner_only ON health.nutrition_history
 USING(owner_id=nullif(current_setting('health.owner',true),'')::uuid)
 WITH CHECK(owner_id=nullif(current_setting('health.owner',true),'')::uuid);
GRANT SELECT,INSERT ON health.nutrition_history TO health_app;
COMMIT;
