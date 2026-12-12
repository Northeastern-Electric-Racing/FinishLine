import { LRUCache } from 'lru-cache';
import { PublicBayDashboardWeather } from 'shared';
import { HttpException } from './errors.utils.js';

const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';
const WEATHER_FETCH_TIMEOUT_MS = 10000;
const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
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
  };
}

/**
 * Fetches the current temp and feels-like temp from Open-Meteo.
 */
const fetchWeather = async (): Promise<PublicBayDashboardWeather> => {
  const params = new URLSearchParams({
    latitude: String(BAY_LATITUDE),
    longitude: String(BAY_LONGITUDE),
    current: 'temperature_2m,apparent_temperature',
    temperature_unit: 'fahrenheit'
  });

  // throws if Open-Meteo responds with an error status or the request takes longer than 10 seconds
  const res = await fetch(`${OPEN_METEO_URL}?${params}`, { signal: AbortSignal.timeout(WEATHER_FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Open-Meteo responded with status ${res.status}`);

  const { current }: OpenMeteoForecast = await res.json();

  // round to the nearest whole number for display
  return {
    temperature: Math.round(current.temperature_2m),
    feelsLike: Math.round(current.apparent_temperature)
  };
};

/**
 * Holds the latest weather for 10 minutes, so every TV shares one Open-Meteo call.
 */
const weatherCache = new LRUCache<string, PublicBayDashboardWeather>({
  max: 1,
  ttl: WEATHER_CACHE_TTL_MS,
  allowStaleOnFetchRejection: true,
  fetchMethod: fetchWeather
});

/**
 * Current temp and feels-like temp at the bay.
 * Throws if Open-Meteo can't be reached and there's no earlier weather to fall back on.
 */
export const getBayWeather = async (): Promise<PublicBayDashboardWeather> => {
  let weather: PublicBayDashboardWeather | undefined;
  try {
    weather = await weatherCache.fetch(WEATHER_CACHE_KEY);
  } catch (error) {
    console.error('Failed to fetch weather:', error);
  }

  if (!weather) throw new HttpException(502, 'Weather is unavailable');
  return weather;
};
