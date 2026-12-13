import { LRUCache } from 'lru-cache';
import { BayDashboardWeatherCondition, PublicBayDashboardWeather } from 'shared';
import { HttpException } from './errors.utils.js';

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const WEATHER_FETCH_TIMEOUT_MS = 10000;
const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
const WEATHER_MAX_AGE_MS = 30 * 60 * 1000; // 30 min max age for failed refreshes
const WEATHER_CACHE_KEY = 'bay-weather';

// Northeastern Richards geolocation
const BAY_LATITUDE = 42.34;
const BAY_LONGITUDE = -71.09;

/**
 * Parts of the Open-Meteo /forecast response we need for the dash
 */
interface OpenMeteoForecast {
  current: {
    temperature_2m: number;
    apparent_temperature: number;
    weather_code: number; // Open-Meteo weather interpretation codes
    is_day: number; // daytime is 1, nighttime is 0
  };
}

/**
 * Groups a WMO weather code into a TV header icon.
 * See https://open-meteo.com/en/docs#weather_variable_documentation
 * @param code the WMO weather interpretation code (WW) Open-Meteo reports
 * @param isDay whether it's daytime, so clear and partly cloudy skies show a sun or a moon
 */
export const toWeatherCondition = (code: number, isDay: boolean): BayDashboardWeatherCondition => {
  if (code === 0) return isDay ? BayDashboardWeatherCondition.SUNNY : BayDashboardWeatherCondition.CLEAR_NIGHT;
  if (code === 1 || code === 2) {
    return isDay ? BayDashboardWeatherCondition.PARTLY_CLOUDY : BayDashboardWeatherCondition.PARTLY_CLOUDY_NIGHT;
  }
  // drizzle, rain, and rain showers
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return BayDashboardWeatherCondition.RAIN;
  // snow, snow grains and snow showers
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return BayDashboardWeatherCondition.SNOW;
  if (code >= 95 && code <= 99) return BayDashboardWeatherCondition.THUNDERSTORM;
  // overcast (3), fog (45, 48) and any code we don't know
  return BayDashboardWeatherCondition.CLOUDY;
};

/**
 * Fetches the current temp and feels-like temp from Open-Meteo.
 */
const fetchWeather = async (): Promise<PublicBayDashboardWeather> => {
  const params = new URLSearchParams({
    latitude: String(BAY_LATITUDE),
    longitude: String(BAY_LONGITUDE),
    current: 'temperature_2m,apparent_temperature,weather_code,is_day',
    temperature_unit: 'fahrenheit'
  });

  // throws if Open-Meteo responds with an error status or the request takes longer than 10 seconds
  const res = await fetch(`${OPEN_METEO_URL}?${params}`, { signal: AbortSignal.timeout(WEATHER_FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Open-Meteo responded with status ${res.status}`);

  const { current }: OpenMeteoForecast = await res.json();

  // ensure null values are not displayed as 0° by throwing an error instead
  if (!Number.isFinite(current?.temperature_2m) || !Number.isFinite(current?.apparent_temperature)) {
    throw new Error('Open-Meteo response temperature error');
  }

  // round to the nearest whole number for display
  return {
    temperature: Math.round(current.temperature_2m),
    feelsLike: Math.round(current.apparent_temperature),
    condition: toWeatherCondition(current.weather_code, current.is_day === 1)
  };
};

/**
 * Cached weather plus fetchedAt from Open-Meteo time
 */
interface CachedWeather {
  weather: PublicBayDashboardWeather;
  fetchedAt: number;
}

/**
 * Holds the latest weather for 10 minutes, so every TV shares one Open-Meteo call.
 * If a refresh fails, the previous weather keeps being served until it's WEATHER_MAX_AGE_MS old.
 */
const weatherCache = new LRUCache<string, CachedWeather>({
  max: 1,
  ttl: WEATHER_CACHE_TTL_MS,
  allowStaleOnFetchRejection: true,
  fetchMethod: async () => {
    try {
      // serves the old weather, or undefined if there's none yet
      return { weather: await fetchWeather(), fetchedAt: Date.now() };
    } catch (error) {
      console.error('Failed to fetch weather from Open-Meteo:', error);
      throw error;
    }
  }
});

/**
 * Current temp and feels-like temp at the bay.
 * Throws if Open-Meteo can't be reached and there's no weather from the last 30 minutes to fall back on.
 */
export const getBayWeather = async (): Promise<PublicBayDashboardWeather> => {
  let cached: CachedWeather | undefined;
  try {
    cached = await weatherCache.fetch(WEATHER_CACHE_KEY);
  } catch (error) {
    console.error('Failed to fetch weather:', error);
  }

  // too old to show as the current weather, +30 minutes
  if (!cached || Date.now() - cached.fetchedAt > WEATHER_MAX_AGE_MS) {
    throw new HttpException(502, 'Weather is unavailable');
  }
  return cached.weather;
};
