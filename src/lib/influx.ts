import { InfluxDB, QueryApi } from '@influxdata/influxdb-client';

const INFLUX_URL    = process.env.INFLUXDB_URL    ?? 'http://localhost:8086';
const INFLUX_TOKEN  = process.env.INFLUXDB_TOKEN  ?? '';
const INFLUX_ORG    = process.env.INFLUXDB_ORG    ?? 'my-org';
const INFLUX_BUCKET = process.env.INFLUXDB_BUCKET ?? 'vitals';
const MEASUREMENT   = process.env.INFLUXDB_VITALS_MEASUREMENT ?? 'vitals';

let _queryApi: QueryApi | null = null;

function getQueryApi(): QueryApi {
  if (!_queryApi) {
    _queryApi = new InfluxDB({ url: INFLUX_URL, token: INFLUX_TOKEN }).getQueryApi(INFLUX_ORG);
  }
  return _queryApi;
}

export interface VitalPoint {
  timestamp: number; // epoch ms
  deviceId: string;
  pulse: number | null;
  bloodOxygen: number | null;
  temperature: number | null;
  isFalling: boolean;
  isMoving: boolean;
  hrStatus: string | null;
  spo2Status: string | null;
  tempStatus: string | null;
  overallStatus: string | null;
  riskScore: number | null;
}

function rowToVitalPoint(row: Record<string, unknown>, deviceId: string): VitalPoint {
  return {
    timestamp:     new Date(row['_time'] as string).getTime(),
    deviceId,
    pulse:         row['pulse']         != null ? Number(row['pulse'])         : null,
    bloodOxygen:   row['blood_oxygen']  != null ? Number(row['blood_oxygen'])  : null,
    temperature:   row['temperature']   != null ? Number(row['temperature'])   : null,
    isFalling:     Boolean(row['is_falling']),
    isMoving:      Boolean(row['is_moving']),
    hrStatus:      (row['hr_status']    as string | null) ?? null,
    spo2Status:    (row['spo2_status']  as string | null) ?? null,
    tempStatus:    (row['temp_status']  as string | null) ?? null,
    overallStatus: (row['overall_status'] as string | null) ?? null,
    riskScore:     row['risk_score']    != null ? Number(row['risk_score'])    : null,
  };
}

/**
 * Query the most recent vital point for a device.
 * Returns null if InfluxDB has no data for this device.
 */
export async function queryLatestVital(deviceId: string): Promise<VitalPoint | null> {
  // Try a short 30-second window first for minimal latency.
  // Fall back to 5 minutes if nothing is found (device may publish less frequently).
  const safeId = deviceId.replace(/"/g, '');

  const buildFlux = (window: string) => `
    from(bucket: "${INFLUX_BUCKET}")
      |> range(start: ${window})
      |> filter(fn: (r) => r._measurement == "${MEASUREMENT}" and r.device_id == "${safeId}")
      |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
      |> tail(n: 1)
  `;

  // Helper that runs a Flux query and resolves with the first (only) row or null
  const runQuery = (flux: string): Promise<VitalPoint | null> =>
    new Promise((resolve, reject) => {
      const rows: VitalPoint[] = [];
      getQueryApi().queryRows(flux, {
        next(row, tableMeta) {
          rows.push(rowToVitalPoint(tableMeta.toObject(row) as Record<string, unknown>, deviceId));
        },
        error(err) { reject(err); },
        complete() { resolve(rows[0] ?? null); },
      });
    });

  // Try a 10-second window first for minimal latency.
  const fast = await runQuery(buildFlux('-10s'));
  if (fast) return fast;
  // Widen to 30 s (covers devices with slight write delay)
  const medium = await runQuery(buildFlux('-30s'));
  if (medium) return medium;
  // Nothing in the last 30 s — widen to 5 min (covers slow-publishing devices)
  return runQuery(buildFlux('-5m'));
}

/**
 * Query vital history for a device.
 * @param deviceId  InfluxDB tag value
 * @param start     Flux duration or RFC3339 string, e.g. "-1h" or "2024-01-01T00:00:00Z"
 * @param limit     Max rows to return (default 300)
 * @param stop      Optional RFC3339 end timestamp, e.g. "2024-01-08T23:59:59Z"
 */
export async function queryVitalHistory(
  deviceId: string,
  start = '-1h',
  limit = 300,
  stop?: string,
): Promise<VitalPoint[]> {
  const rangeArgs = stop ? `start: ${start}, stop: ${stop}` : `start: ${start}`;
  const flux = `
    from(bucket: "${INFLUX_BUCKET}")
      |> range(${rangeArgs})
      |> filter(fn: (r) => r._measurement == "${MEASUREMENT}" and r.device_id == "${deviceId.replace(/"/g, '')}")
      |> pivot(rowKey: ["_time"], columnKey: ["_field"], valueColumn: "_value")
      |> sort(columns: ["_time"], desc: false)
      |> limit(n: ${Number(limit)})
  `;

  return new Promise((resolve, reject) => {
    const rows: VitalPoint[] = [];
    getQueryApi().queryRows(flux, {
      next(row, tableMeta) {
        const obj = tableMeta.toObject(row) as Record<string, unknown>;
        rows.push(rowToVitalPoint(obj, deviceId));
      },
      error(err) { reject(err); },
      complete() { resolve(rows); },
    });
  });
}
