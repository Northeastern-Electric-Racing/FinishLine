import { LRUCache } from 'lru-cache';
import { MbtaAlert, MbtaLineStatus, PublicBayDashboardMbtaTrains } from 'shared';

const { MBTA_API_KEY } = process.env;

const MBTA_BASE_URL = 'https://api-v3.mbta.com';
const MBTA_FETCH_TIMEOUT_MS = 10000;
const MBTA_CACHE_TTL_MS = 10000;
const MBTA_CACHE_KEY = 'next-trains';

const NORTHEASTERN_STOP = 'place-nuniv';
const RUGGLES_STOP = 'place-rugg';

const GREEN_E_ROUTE = 'Green-E';
const ORANGE_ROUTE = 'Orange';

const INBOUND_DIRECTION = 1; // toward Medford/Tufts (Green-E) or Oak Grove (Orange)
const OUTBOUND_DIRECTION = 0; // toward Heath Street (Green-E) or Forest Hills (Orange)

const DISRUPTIVE_EFFECTS = new Set(['SUSPENSION', 'SHUTTLE', 'NO_SERVICE', 'STATION_CLOSURE']);
const SKIPPED_SCHEDULE_RELATIONSHIPS = new Set(['CANCELLED', 'SKIPPED']);

type MbtaRoute = typeof GREEN_E_ROUTE | typeof ORANGE_ROUTE;

/**
 * Parts of the MBTA /predictions row we need for the dash
 */
interface MbtaPredictionResource {
  attributes: {
    arrival_time: string | null;
    departure_time: string | null;
    direction_id: number;
    schedule_relationship: string | null;
  };
  relationships: {
    route: { data: { id: string } | null };
  };
}

/**
 * Parts of the MBTA /alerts row we need for the dash
 */
interface MbtaAlertResource {
  attributes: {
    effect: string;
    header: string;
    short_header: string | null;
    severity: number;
    informed_entity: { route?: string }[];
  };
}

/**
 * Upcoming departure timestamps (ms), sorted soonest first, per direction
 */
interface LineDepartures {
  inbound: number[];
  outbound: number[];
}

/**
 * Cached departure timestamps and alerts for each line
 */
interface MbtaSnapshot {
  departures: Record<MbtaRoute, LineDepartures>;
  alerts: Record<MbtaRoute, MbtaAlert | null>;
}

// Ensure that a route ID is only either Green-E or Orange, skip the rest
const isMbtaTVRoute = (routeId: string | undefined): routeId is MbtaRoute =>
  routeId === GREEN_E_ROUTE || routeId === ORANGE_ROUTE;

/**
 * Calls an MBTA API endpoint (e.g. /predictions) with our API key.
 * Throws if the key isn't set, MBTA responds with an error status, or the request takes longer than 10 seconds.
 * @param path the endpoint path and query string, appended to the MBTA base URL
 */
const fetchMbtaJson = async <T>(path: string): Promise<T[]> => {
  if (!MBTA_API_KEY) throw new Error('MBTA_API_KEY is not set');

  const res = await fetch(`${MBTA_BASE_URL}${path}`, {
    headers: { accept: 'application/vnd.api+json', 'x-api-key': MBTA_API_KEY },
    signal: AbortSignal.timeout(MBTA_FETCH_TIMEOUT_MS)
  });

  if (!res.ok) throw new Error(`MBTA responded with status ${res.status}`);

  const body: { data: T[] } = await res.json();
  return body.data;
};

/**
 * Group MBTA predictions into sorted departure timestamps per line and direction,
 * skipping cancelled/skipped stops and rows with no time.
 */
const groupDepartures = (predictions: MbtaPredictionResource[]): Record<MbtaRoute, LineDepartures> => {
  const departures: Record<MbtaRoute, LineDepartures> = {
    [GREEN_E_ROUTE]: { inbound: [], outbound: [] },
    [ORANGE_ROUTE]: { inbound: [], outbound: [] }
  };

  for (const { attributes, relationships } of predictions) {
    // relationships include info such as routes, stops, and trips
    // the bay dashboard only needs the Green-E and Orange routes
    const routeId = relationships.route.data?.id;
    if (!isMbtaTVRoute(routeId)) continue;
    if (attributes.schedule_relationship && SKIPPED_SCHEDULE_RELATIONSHIPS.has(attributes.schedule_relationship)) continue;

    // departure is when a rider should be on the platform; arrival covers rows with no departure
    const time = attributes.departure_time ?? attributes.arrival_time;
    if (!time) continue;
    const timestamp = new Date(time).getTime();
    if (Number.isNaN(timestamp)) continue;

    if (attributes.direction_id === INBOUND_DIRECTION) departures[routeId].inbound.push(timestamp);
    else if (attributes.direction_id === OUTBOUND_DIRECTION) departures[routeId].outbound.push(timestamp);
  }

  // sort each direction's departures soonest first
  for (const line of Object.values(departures)) {
    line.inbound.sort((a, b) => a - b);
    line.outbound.sort((a, b) => a - b);
  }

  return departures;
};

/**
 * Picks the most severe disruptive alert (suspension, shuttle, no service, station closure) for each line,
 * to determine what to display on the bay dashboard widget.
 */
const pickLineAlerts = (alerts: MbtaAlertResource[]): Record<MbtaRoute, MbtaAlert | null> => {
  const mostSevere: Record<MbtaRoute, MbtaAlertResource | null> = { [GREEN_E_ROUTE]: null, [ORANGE_ROUTE]: null };

  for (const alert of alerts) {
    if (!DISRUPTIVE_EFFECTS.has(alert.attributes.effect)) continue;

    for (const { route } of alert.attributes.informed_entity) {
      if (!isMbtaTVRoute(route)) continue;
      if (alert.attributes.severity > (mostSevere[route]?.attributes.severity ?? -1)) mostSevere[route] = alert;
    }
  }

  const toMbtaAlert = (alert: MbtaAlertResource | null): MbtaAlert | null =>
    alert ? { message: alert.attributes.short_header || alert.attributes.header } : null;

  return { [GREEN_E_ROUTE]: toMbtaAlert(mostSevere[GREEN_E_ROUTE]), [ORANGE_ROUTE]: toMbtaAlert(mostSevere[ORANGE_ROUTE]) };
};

/**
 * Cache fetch for upcoming predictions and active alerts for Green-E and Orange line stops.
 * Returns sorted departure times and one alert per line, and runs at most once every 10 seconds.
 */
const fetchMbtaSnapshot = async (): Promise<MbtaSnapshot> => {
  const stops = `${NORTHEASTERN_STOP},${RUGGLES_STOP}`;
  const routes = `${GREEN_E_ROUTE},${ORANGE_ROUTE}`;

  // requests are independent, so if alerts fail the TV still shows train times,
  // and if predictions fail the TV still shows alerts
  const [predictions, alerts] = await Promise.all([
    fetchMbtaJson<MbtaPredictionResource>(
      `/predictions?filter[stop]=${stops}&filter[route]=${routes}&sort=departure_time`
    ).catch((error) => {
      console.error('Failed to fetch MBTA predictions:', error);
      return [];
    }),
    fetchMbtaJson<MbtaAlertResource>(`/alerts?filter[stop]=${stops}&filter[route]=${routes}&filter[datetime]=NOW`).catch(
      (error) => {
        console.error('Failed to fetch MBTA alerts:', error);
        return [];
      }
    )
  ]);

  return { departures: groupDepartures(predictions), alerts: pickLineAlerts(alerts) };
};

/**
 * Holds the latest MBTA snapshot for 10s
 */
const mbtaCache = new LRUCache<string, MbtaSnapshot>({
  max: 1,
  ttl: MBTA_CACHE_TTL_MS,
  fetchMethod: fetchMbtaSnapshot
});

const secondsUntilNext = (departures: number[], now: number): number | null => {
  const next = departures.find((timestamp) => timestamp > now);
  return next === undefined ? null : Math.floor((next - now) / 1000);
};

/**
 * Turns a cached snapshot into seconds until the next train, relative to now.
 */
const snapshotToTrains = (snapshot: MbtaSnapshot, now: Date): PublicBayDashboardMbtaTrains => {
  const toLineStatus = (route: MbtaRoute): MbtaLineStatus => ({
    inbound: { seconds: secondsUntilNext(snapshot.departures[route].inbound, now.getTime()) },
    outbound: { seconds: secondsUntilNext(snapshot.departures[route].outbound, now.getTime()) },
    alert: snapshot.alerts[route]
  });

  return { greenLine: toLineStatus(GREEN_E_ROUTE), orangeLine: toLineStatus(ORANGE_ROUTE) };
};

const EMPTY_LINE_STATUS: MbtaLineStatus = { inbound: { seconds: null }, outbound: { seconds: null }, alert: null };
const NO_TRAINS: PublicBayDashboardMbtaTrains = { greenLine: EMPTY_LINE_STATUS, orangeLine: EMPTY_LINE_STATUS };

/**
 * Seconds until the next Green Line (E) train at Northeastern University and Orange Line train at Ruggles, in both directions.
 * If MBTA_API_KEY isn't set or MBTA can't be reached, every line comes back with null seconds.
 */
export const getMbtaTrains = async (): Promise<PublicBayDashboardMbtaTrains> => {
  if (!MBTA_API_KEY) return NO_TRAINS;

  try {
    const snapshot = await mbtaCache.fetch(MBTA_CACHE_KEY);
    if (!snapshot) return NO_TRAINS;
    return snapshotToTrains(snapshot, new Date());
  } catch (error) {
    console.error('Failed to get MBTA trains:', error);
    return NO_TRAINS;
  }
};
