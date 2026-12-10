import { PublicBayDashboardMbtaTrains } from 'shared';
import { getMbtaTrains } from '../utils/mbta.utils.js';

export default class MbtaService {
  /**
   * Gets minutes until the next Green Line train at Northeastern and Orange Line train at Ruggles for the TV's MBTA widget.
   * The same for every organization, so it takes no organization.
   * @returns the next trains in each direction, with null minutes when MBTA has no prediction or can't be reached
   */
  static async getNextTrains(): Promise<PublicBayDashboardMbtaTrains> {
    return getMbtaTrains();
  }
}
