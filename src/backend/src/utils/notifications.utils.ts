import { Task as Prisma_Task, WBS_Element, Event, Work_Package, Team, Event_Type } from '@prisma/client';
import { UserWithSettings } from './auth.utils.js';
import { ScheduleSlot } from 'shared';

export type TaskWithAssignees = Prisma_Task & {
  assignees: UserWithSettings[] | null;
  wbsElement: WBS_Element;
};

export type EventWithAttendees = Event & {
  attendees: UserWithSettings[];
  scheduledTimes: ScheduleSlot[];
  teams: Team[];
  eventType: Event_Type;
  workPackages: (Work_Package & {
    wbsElement: WBS_Element;
  })[];
};

/**
 * Collects the unique Slack channels an event should notify: its standalone notification
 * channels, the teams directly on the event, and the teams of its work packages' projects.
 * Lead calendar events only notify their standalone channels, since team channels reach members below leadership.
 */
export const getEventChannelIds = (
  event: {
    notificationChannelIds: string[];
    teams: { slackId: string }[];
    workPackages: { project: { teams: { slackId: string }[] } }[];
  },
  isLeadEvent = false
): Set<string> => {
  const channelIds = new Set<string>();
  event.notificationChannelIds.forEach((id) => {
    if (id) channelIds.add(id);
  });
  if (isLeadEvent) return channelIds;
  event.teams.forEach((team) => {
    if (team.slackId) channelIds.add(team.slackId);
  });
  event.workPackages.forEach((wp) => {
    wp.project.teams.forEach((team) => {
      if (team.slackId) channelIds.add(team.slackId);
    });
  });
  return channelIds;
};

export const usersToSlackPings = (users: { userSettings: { slackId: string } | null }[]) => {
  // https://api.slack.com/reference/surfaces/formatting#mentioning-users
  return users.map(userToSlackPing).join(' ');
};

export const userToSlackPing = (user: { userSettings: { slackId: string } | null }) => {
  return `<@${user.userSettings?.slackId}>`;
};

/**
 * Gets the beginning of the day tomorrow
 * @returns the beginning of the day tomorrow (at 12am)
 */
export const startOfDayTomorrow = () => {
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  tomorrow.setUTCHours(0, 0, 0, 0);
  return tomorrow;
};

/**
 * Gets the end of the day tomorrow
 * @returns the end of the day tomorrow (i.e. 12am of the following day)
 */
export const endOfDayTomorrow = () => {
  const startOfDay = startOfDayTomorrow();
  const endOfDay = new Date(startOfDay);
  endOfDay.setUTCDate(startOfDay.getUTCDate() + 1);
  return endOfDay;
};

const EST_OFFSET_MS = 5 * 60 * 60 * 1000;

/**
 * Given a UTC Date, returns the start of that calendar day in EST (UTC-5), expressed as a UTC Date.
 * EST is always treated as UTC-5 (no DST adjustment).
 * @returns midnight EST of the given date as a UTC Date
 */
export const startOfDateEST = (date: Date): Date => {
  const dateInEST = new Date(date.getTime() - EST_OFFSET_MS);
  return new Date(Date.UTC(dateInEST.getUTCFullYear(), dateInEST.getUTCMonth(), dateInEST.getUTCDate(), 5, 0, 0, 0));
};

/**
 * Gets the start of today in EST (UTC-5), expressed as a UTC Date.
 * EST is always treated as UTC-5 (no DST adjustment).
 * @returns midnight EST today as a UTC Date
 */
export const startOfTodayEST = (): Date => startOfDateEST(new Date());

/**
 * Gets the start of tomorrow in EST (UTC-5), expressed as a UTC Date.
 * EST is always treated as UTC-5 (no DST adjustment).
 * @returns midnight EST tomorrow as a UTC Date
 */
export const startOfTomorrowEST = (): Date => {
  const start = startOfTodayEST();
  start.setUTCDate(start.getUTCDate() + 1);
  return start;
};
