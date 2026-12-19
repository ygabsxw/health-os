import type { Daily } from "../engines/overview.ts";
import type { Query } from "./connection.ts";

// Keep incompatible methods and devices separate. Never add daily totals from two wearables.
export async function monitor(
	q: Query,
	from: string,
	to: string,
	asOf: string,
	days: Daily[],
) {
	const values = await q<{
		day: string;
		metric: string;
		value: number;
		latest: number;
	}>(
		`
 WITH current AS (
 SELECT DISTINCT s.local_day, s.metric,s.observed_at,s.ended_at,s.value,r.source
 FROM health.samples s JOIN health.raw_records r ON (r.owner_id,r.id)=(s.owner_id,s.raw_id)
 WHERE s.local_day BETWEEN $1 AND $2 AND s.ended_at<=$3 AND s.created_at<=$3
 AND r.source LIKE 'apple:%' AND s.quality='reported'
 AND NOT EXISTS(SELECT 1 FROM health.raw_records n WHERE n.owner_id=r.owner_id AND n.source=r.source AND n.kind=r.kind AND n.external_id=r.external_id AND n.revision>r.revision AND n.created_at<=$3)
 ), grouped AS (
 SELECT local_day,metric,source,count(*) AS n,
 CASE WHEN metric IN ('steps','activeEnergy') THEN sum(value) ELSE avg(value) END AS value,
 (array_agg(value ORDER BY observed_at DESC))[1] AS latest
 FROM current GROUP BY local_day,metric,source)
 SELECT DISTINCT ON (local_day,metric) local_day::text AS day,metric,value,latest FROM grouped ORDER BY local_day,metric,n DESC,source`,
		[from, to, asOf],
	);
	const groups = Map.groupBy(values, (r) => r.day);
	for (const d of days) {
		const readings: Record<string, number> = {};
		for (const r of groups.get(d.day) ?? []) {
			readings[r.metric] = Number(r.value);
			if (r.metric === "heartRate") readings.lastHr = Number(r.latest);
		}
		d.readings = readings;
	}
	const last = days.at(-1);
	if (last?.sleep.start && last.sleep.wake) {
		const rows = await q<{ at: string; bpm: number }>(
			`SELECT date_bin('5 minutes',s.observed_at,TIMESTAMPTZ '2000-01-01')::text AS at,min(s.value) AS bpm
 FROM health.samples s JOIN health.raw_records r ON (r.owner_id,r.id)=(s.owner_id,s.raw_id)
 WHERE s.metric='heartRate' AND s.observed_at >=$1 AND s.ended_at <=$2 AND s.quality='reported' AND r.source LIKE 'apple:%' AND s.created_at<=$3
 AND NOT EXISTS(SELECT 1 FROM health.raw_records n WHERE n.owner_id=r.owner_id AND n.source=r.source AND n.kind=r.kind AND n.external_id=r.external_id AND n.revision>r.revision AND n.created_at<=$3)
 GROUP BY 1 ORDER BY 1`,
			[last.sleep.start, last.sleep.wake, asOf],
		);
		last.nightHeart = rows.map((r) => ({
			at: new Date(r.at).toISOString(),
			bpm: Number(r.bpm),
		}));
	}
}
