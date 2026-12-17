-- Synthetic only. Execute in one session on a disposable Free project.
BEGIN;
CREATE TEMP TABLE poc_samples(
  owner_id uuid NOT NULL, source smallint NOT NULL, ts timestamptz NOT NULL,
  bpm smallint NOT NULL CHECK (bpm>0), quality smallint NOT NULL,
  PRIMARY KEY(owner_id,source,ts)
);
INSERT INTO poc_samples
SELECT '00000000-0000-4000-8000-000000000001',1,
  '2000-01-01 00:00:00+00'::timestamptz + i*interval '1 second',60+i%40,1
FROM generate_series(0,86399) i;
SELECT count(*) AS samples,
       pg_total_relation_size('pg_temp.poc_samples') AS total_bytes,
       pg_indexes_size('pg_temp.poc_samples') AS index_bytes,
       round(pg_total_relation_size('pg_temp.poc_samples')::numeric/count(*),2) AS bytes_per_row,
       EXISTS (SELECT FROM pg_available_extensions WHERE name='pg_cron') AS cron_listed,
       EXISTS (SELECT FROM pg_extension WHERE extname='pg_cron') AS cron_installed
FROM pg_temp.poc_samples;
ROLLBACK;
