/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import axios from '../utils/axios';
import { apiUrls } from '../utils/urls';
import {
  AvailableBayDashboardWidgets,
  BayDashboardConfig,
  BayDashboardCountdown,
  BayDashboardRotation,
  BayDashboardCountdownCreateArgs,
  BayDashboardSlotCreateArgs,
  BayDashboardWidgetSize,
  dateToMidnightUTC,
  PublicBayDashboardAppreciation,
  PublicBayDashboardCalendarEvent,
  PublicBayDashboardConfig,
  PublicBayDashboardMbtaTrains,
  PublicBayDashboardOverdueWorkPackage,
  PublicBayDashboardSlackMention,
  PublicBayDashboardWeather,
  PublicBayDashboardTierListEntry
} from 'shared';
import {
  bayDashboardConfigTransformer,
  bayDashboardCountdownTransformer,
  publicBayDashboardCalendarEventTransformer,
  publicBayDashboardOverdueWorkPackageTransformer,
  publicBayDashboardSlackMentionTransformer
} from './transformers/bay-dashboard.transformers';

/**
 * Gets the bay dashboard config currently displayed on the TV for the current organization
 */
export const getCurrentBayDashboardConfig = () => {
  return axios.get<BayDashboardConfig | null>(apiUrls.bayDashboardAdmin(), {
    transformResponse: (data) => {
      const config: BayDashboardConfig | null = JSON.parse(data);
      return config ? bayDashboardConfigTransformer(config) : null;
    }
  });
};

/**
 * Gets the bay dashboard config the TV is displaying for an organization
 * @param slug the organization's slug
 */
export const getBayDashboardConfig = (slug: string) => {
  return axios.get<PublicBayDashboardConfig | null>(apiUrls.bayDashboardConfig(slug), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Gets the upcoming calendar events the TV is displaying for an organization
 * @param slug the organization's slug
 */
export const getBayDashboardCalendarEvents = (slug: string) => {
  return axios.get<PublicBayDashboardCalendarEvent[]>(apiUrls.bayDashboardCalendar(slug), {
    transformResponse: (data) => JSON.parse(data).map(publicBayDashboardCalendarEventTransformer)
  });
};

/**
 * Gets the overdue work packages the TV's overdue widget shows for an organization
 * @param slug the organization's slug
 */
export const getBayDashboardOverdueWorkPackages = (slug: string) => {
  return axios.get<PublicBayDashboardOverdueWorkPackage[]>(apiUrls.bayDashboardOverdueWorkPackages(slug), {
    transformResponse: (data) => JSON.parse(data).map(publicBayDashboardOverdueWorkPackageTransformer)
  });
};

/**
 * Gets the newest Slack message the TV's @bay-dashboard widget shows for an organization
 * @param slug the organization's slug
 */
export const getBayDashboardSlackMention = (slug: string) => {
  return axios.get<PublicBayDashboardSlackMention | null>(apiUrls.bayDashboardSlackMention(slug), {
    transformResponse: (data) => {
      const mention: PublicBayDashboardSlackMention | null = JSON.parse(data);
      return mention ? publicBayDashboardSlackMentionTransformer(mention) : null;
    }
  });
};

/**
 * Fetches seconds until the next Green Line train at Northeastern University and Orange Line train at Ruggles,
 * for the TV's MBTA widget. Consistent data for every organization.
 */
export const getMbtaNextTrains = () => {
  return axios.get<PublicBayDashboardMbtaTrains>(apiUrls.mbtaNextTrains(), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Gets the newest message in the appreciations Slack channel that the TV's appreciations widget shows for an organization
 * @param slug the organization's slug
 */
export const getBayDashboardAppreciation = (slug: string) => {
  return axios.get<PublicBayDashboardAppreciation | null>(apiUrls.bayDashboardAppreciation(slug), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Gets the current temp and feels-like temp for the TV header. Same for every organization.
 */
export const getBayWeather = () => {
  return axios.get<PublicBayDashboardWeather>(apiUrls.bayWeather(), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Gets each active team's head ranked by their team's overdue work package count, for the TV's tier list widget
 * @param slug the organization's slug
 */
export const getBayDashboardTierList = (slug: string) => {
  return axios.get<PublicBayDashboardTierListEntry[]>(apiUrls.bayDashboardTierList(slug), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Gets every widget type that can be placed on the bay dashboard, along with the sizes each supports
 */
export const getAvailableBayDashboardWidgets = () => {
  return axios.get<AvailableBayDashboardWidgets>(apiUrls.bayDashboardAdminWidgets(), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Saves a new bay dashboard config for the current organization, replacing the one the TV is showing
 * @param slots the slots to display, any position left out or without widgets is saved with its default widget
 */
export const saveBayDashboardConfig = (slots: BayDashboardSlotCreateArgs[]) => {
  return axios.post<BayDashboardConfig>(
    apiUrls.bayDashboardAdminSave(),
    { slots },
    { transformResponse: (data) => bayDashboardConfigTransformer(JSON.parse(data)) }
  );
};

/**
 * Gets the non-deleted countdowns for an organization's bay dashboard
 * @param slug the organization's slug
 */
export const getBayDashboardCountdowns = (slug: string) => {
  return axios.get<BayDashboardCountdown[]>(apiUrls.bayDashboardCountdowns(slug), {
    transformResponse: (data) => JSON.parse(data).map(bayDashboardCountdownTransformer)
  });
};

/**
 * Gets the rotation time for each widget size on the organizations bay dashboard
 */
export const getBayDashboardRotations = () => {
  return axios.get<BayDashboardRotation[]>(apiUrls.bayDashboardRotationSettings(), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Edits the rotation duration for a single widget size
 * @param size the widget size to edit
 * @param rotationSeconds the new rotation time in seconds
 */
export const editBayDashboardRotation = (size: BayDashboardWidgetSize, rotationSeconds: number) => {
  return axios.post<BayDashboardRotation>(apiUrls.bayDashboardAdminRotationEdit(size), { rotationSeconds });
};

/**
 * Creates a countdown for the current organization's bay dashboard
 * @param countdown the countdown to create, marking it primary unsets any other primary countdown
 */
export const createBayDashboardCountdown = (countdown: BayDashboardCountdownCreateArgs) => {
  const payload = {
    ...countdown,
    // countdown dates are calendar days, so send the picked day at midnight UTC rather than the local time
    startDate: dateToMidnightUTC(countdown.startDate),
    endDate: countdown.endDate && dateToMidnightUTC(countdown.endDate)
  };
  return axios.post<BayDashboardCountdown>(apiUrls.bayDashboardAdminCountdownCreate(), payload, {
    transformResponse: (data) => bayDashboardCountdownTransformer(JSON.parse(data))
  });
};

/**
 * Soft deletes a countdown from the current organization's bay dashboard
 * @param countdownId the id of the countdown to delete
 */
export const deleteBayDashboardCountdown = (countdownId: string) => {
  return axios.post<BayDashboardCountdown>(apiUrls.bayDashboardAdminCountdownDelete(countdownId), undefined, {
    transformResponse: (data) => bayDashboardCountdownTransformer(JSON.parse(data))
  });
};

/**
 * Edits a countdown on the bay dashboard.
 *@param countdownId the id of the countdown being edited
 *@param countdown the countdown data to update.
 *@returns this returns something that is resolved to the update of the countdown object
 */
export const editBayDashboardCountdown = (countdownId: string, countdown: BayDashboardCountdownCreateArgs) => {
  const payload = {
    ...countdown,
    startDate: dateToMidnightUTC(countdown.startDate),
    endDate: countdown.endDate && dateToMidnightUTC(countdown.endDate)
  };
  return axios.post<BayDashboardCountdown>(apiUrls.bayDashboardCountdownEdit(countdownId), payload, {
    transformResponse: (data) => bayDashboardCountdownTransformer(JSON.parse(data))
  });
};
