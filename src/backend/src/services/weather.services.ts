import { PublicBayDashboardWeather } from 'shared';
import { getBayWeather } from '../integrations/weather.js';

export default class WeatherService {
  /**
   * Returns the current temp and feels-like temp at the bay for the TV header, same for every organization.
   * @returns the weather, cached for 10 minutes
   */
  static async getBayWeather(): Promise<PublicBayDashboardWeather> {
    return getBayWeather();
  }
}
