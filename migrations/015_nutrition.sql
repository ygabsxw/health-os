BEGIN;
ALTER TABLE health.nutrition_history
 DROP CONSTRAINT nutrition_history_kind_check,
 DROP CONSTRAINT nutrition_history_day_check,
 ADD CONSTRAINT nutrition_history_kind_check CHECK(kind IN ('food','meal','recipe','water','creatine','waterGoal','favorite','supplement','sweat')),
 ADD CONSTRAINT nutrition_history_day_check CHECK ((kind IN ('meal','water','creatine','supplement','sweat')) = (day IS NOT NULL));
CREATE INDEX nutrition_activity_days ON health.nutrition_history(owner_id,day)
 WHERE kind IN ('supplement','sweat');
COMMIT;
