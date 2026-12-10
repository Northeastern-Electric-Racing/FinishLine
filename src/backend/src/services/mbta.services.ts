import { PublicBayDashboardMbtaTrains } from 'shared';
import { getMbtaTrains } from '../utils/mbta.utils.js';

export default class MbtaService {
  /**
   * Returns seconds until the next Green Line train at Northeastern University and
   * Orange Line train at Ruggles for the TV's MBTA widget, constant for every organization.
   * @returns the next trains in each direction, with null seconds when MBTA has no prediction or can't be reached
   */
  static async getNextTrains(): Promise<PublicBayDashboardMbtaTrains> {
    return getMbtaTrains();
  }
}
