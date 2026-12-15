import { NextFunction, Request, Response } from 'express';
import WeatherService from '../services/weather.services.js';

export default class WeatherController {
  /**
   * Returns the current temp and feels-like temp at the bay for the TV header.
   */
  static async getBayWeather(_req: Request, res: Response, next: NextFunction) {
    try {
      const weather = await WeatherService.getBayWeather();

      res.status(200).json(weather);
    } catch (error: unknown) {
      next(error);
    }
  }
}
