import { NextFunction, Request, Response } from 'express';
import MbtaService from '../services/mbta.services.js';

export default class MbtaController {
  /**
   * Returns minutes until the next Green and Orange Line trains for the TV's MBTA widget.
   */
  static async getNextTrains(_req: Request, res: Response, next: NextFunction) {
    try {
      const trains = await MbtaService.getNextTrains();

      res.status(200).json(trains);
    } catch (error: unknown) {
      next(error);
    }
  }
}
