BEGIN;
-- New kinds of immutable revisions under the existing owner-only policies.
ALTER TABLE health.training_history DROP CONSTRAINT training_history_category_check;
ALTER TABLE health.training_history ADD CONSTRAINT training_history_category_check
 CHECK(category IN ('edit','template','import','link','plan','settings','classification','draft'));
CREATE INDEX training_plans ON health.training_history(owner_id,(body->>'day'),entity,id DESC) WHERE category='plan';
COMMIT;
