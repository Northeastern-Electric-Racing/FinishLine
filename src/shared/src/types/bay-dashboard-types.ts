import { UserPreview } from './user-types.js';
import { WbsNumber } from './project-types.js';

export enum BayDashboardWidgetSize {
  SMALL = 'SMALL',
  MEDIUM = 'MEDIUM',
  LARGE = 'LARGE'
}

export enum BayDashboardWidgetType {
  CALENDAR = 'CALENDAR',
  OVERDUE_WORK_PACKAGES = 'OVERDUE_WORK_PACKAGES',
  TEXT_FIELD = 'TEXT_FIELD',
  TIER_LIST = 'TIER_LIST',
  MBTA_TRACKER = 'MBTA_TRACKER',
  SLACK_APPRECIATIONS = 'SLACK_APPRECIATIONS',
  SLACK_MENTIONS = 'SLACK_MENTIONS'
}

// the most characters a text field widget can display, by the size it's shown at
export const TEXT_FIELD_MAX_LENGTH: Partial<Record<BayDashboardWidgetSize, number>> = {
  [BayDashboardWidgetSize.SMALL]: 90,
  [BayDashboardWidgetSize.MEDIUM]: 160
};

export const DEFAULT_ROTATION_SECONDS = 30;

export const MAX_ROTATION_SECONDS = 24 * 60 * 60;

export type RotationSecondsBySize = Partial<Record<BayDashboardWidgetSize, number>>;

/**
 * Only what the TV needs to render a widget
 */
export interface PublicBayDashboardWidget {
  type: BayDashboardWidgetType;
  order: number;
  text?: string;
}

export interface BayDashboardWidget extends PublicBayDashboardWidget {
  bayDashboardWidgetId: string;
}

export interface PublicBayDashboardSlot {
  size: BayDashboardWidgetSize;
  // 0 = left large, 1 = right medium, 2 = right small
  position: number;
  rotationSeconds: number;
  widgets: PublicBayDashboardWidget[];
}

export interface BayDashboardSlot extends PublicBayDashboardSlot {
  bayDashboardSlotId: string;
  widgets: BayDashboardWidget[];
}

export interface BayDashboardWidgetCreateArgs {
  type: BayDashboardWidgetType;
  text?: string;
}

export interface BayDashboardSlotCreateArgs {
  size: BayDashboardWidgetSize;
  position: number;
  widgets?: BayDashboardWidgetCreateArgs[];
}

export interface BayDashboardConfig {
  bayDashboardConfigId: string;
  dateCreated: Date;
  slots: BayDashboardSlot[];
}

/**
 * The config the unauthenticated TV loads
 */
export interface PublicBayDashboardConfig {
  slots: PublicBayDashboardSlot[];
}

export interface BayDashboardCountdown {
  bayDashboardCountdownId: string;
  name: string;
  startDate: Date;
  endDate?: Date;
  isPrimary: boolean;
}

export interface BayDashboardCountdownCreateArgs {
  name: string;
  startDate: Date;
  endDate?: Date;
  isPrimary: boolean;
}

export interface BayDashboardRotation {
  size: BayDashboardWidgetSize;
  rotationSeconds: number;
}

/**
 * A widget type that can be placed on a bay dashboard, along with the sizes it supports.
 */
export interface AvailableBayDashboardWidget {
  type: BayDashboardWidgetType;
  displayName: string;
  sizes: BayDashboardWidgetSize[];
}

export interface AvailableBayDashboardWidgets {
  widgets: AvailableBayDashboardWidget[];
}

/**
 * How many days after today the calendar widgets look ahead, so on a Tuesday they show through next Tuesday
 */
export const BAY_DASHBOARD_CALENDAR_DAYS_AHEAD = 7;

/**
 * A scheduled event the unauthenticated TV can show.
 * An event with several schedule slots is returned once per slot.
 */
export interface PublicBayDashboardCalendarEvent {
  title: string;
  startTime: Date;
  endTime: Date;
  allDay: boolean;
  location?: string;
  colorHexCode: string;
}

/**
 * An overdue work package the unauthenticated TV can show.
 */
export interface PublicBayDashboardOverdueWorkPackage {
  wbsNum: WbsNumber;
  name: string;
  projectWbsNum: WbsNumber;
  projectName: string;
  lead?: Pick<UserPreview, 'firstName' | 'lastName'>;
  manager?: Pick<UserPreview, 'firstName' | 'lastName'>;
  endDate: Date;
  daysOverdue: number;
  blockedBy: { wbsNum: WbsNumber; name: string }[];
}

/**
 * The Slack slash command that posts a message to the bay dashboard, e.g. "/bay-dashboard Pizza in the bay at 6!"
 */
export const BAY_DASHBOARD_SLACK_COMMAND = '/bay-dashboard';

/**
 * The most characters a Slack message posted to the @bay-dashboard widget can have, so it fits in the small widget
 */
export const BAY_DASHBOARD_SLACK_MENTION_MAX_LENGTH = 90;

/**
 * The newest message posted from Slack, which the unauthenticated TV's @bay-dashboard widget shows.
 */
export interface PublicBayDashboardSlackMention {
  message: string;
  sender: Pick<UserPreview, 'firstName' | 'lastName'>;
  createdAt: Date;
}

/**
 * The newest message in the organization's appreciations Slack channel, which the unauthenticated TV's appreciations widget shows.
 * Only messages from members who have linked their Slack account are shown, so the sender's name is their FinishLine name.
 */
export interface PublicBayDashboardAppreciation {
  message: string;
  senderName: string;
}

export enum BayDashboardTier {
  S = 'S',
  A = 'A',
  B = 'B',
  D = 'D',
  F = 'F'
}

/**
 * The tiers in order from best to worst, each with the most overdue work packages a team can have and still be in it.
 * A team gets the first tier its overdue count fits in; anything above every tier is F.
 */
export const BAY_DASHBOARD_TIER_THRESHOLDS: { tier: BayDashboardTier; maxOverdueCount: number }[] = [
  { tier: BayDashboardTier.S, maxOverdueCount: 5 },
  { tier: BayDashboardTier.A, maxOverdueCount: 10 },
  { tier: BayDashboardTier.B, maxOverdueCount: 15 },
  { tier: BayDashboardTier.D, maxOverdueCount: 25 }
];

/**
 * A team's row on the unauthenticated TV's tier list, ranked by how many overdue work packages the team has.
 */
export interface PublicBayDashboardTierListEntry {
  teamName: string;
  head: Pick<UserPreview, 'firstName' | 'lastName'> & { photoUrl?: string }; // photoUrl is the head's Slack profile photo
  overdueCount: number;
  tier: BayDashboardTier;
}

/**
 * An MBTA service alert (suspension, shuttle, etc.) affecting a line at our stop.
 */
export interface MbtaAlert {
  message: string;
}

/**
 * Seconds until the next train in each direction, as of when the response was sent, or null when there's no upcoming prediction.
 * Inbound is toward Medford/Tufts (Green-E) or Oak Grove (Orange)
 * Outbound toward Heath Street (Green-E) or Forest Hills (Orange)
 */
export interface MbtaLineStatus {
  inbound: { seconds: number | null };
  outbound: { seconds: number | null };
  alert: MbtaAlert | null;
}

/**
 * Next Green Line train at Northeastern University and next Orange Line train at Ruggles, for the bay dashboard MBTA widget.
 */
export interface PublicBayDashboardMbtaTrains {
  greenLine: MbtaLineStatus;
  orangeLine: MbtaLineStatus;
  fetchAgeMs: number | null; // how long ago the backend last received train times from MBTA; null if it never has
}

/**
 * The weather conditions at the bay, grouped from Open-Meteo's weather codes into TV header icons.
 */
export enum BayDashboardWeatherCondition {
  SUNNY = 'SUNNY',
  CLEAR_NIGHT = 'CLEAR_NIGHT',
  PARTLY_CLOUDY = 'PARTLY_CLOUDY',
  PARTLY_CLOUDY_NIGHT = 'PARTLY_CLOUDY_NIGHT',
  CLOUDY = 'CLOUDY',
  RAIN = 'RAIN',
  SNOW = 'SNOW',
  THUNDERSTORM = 'THUNDERSTORM'
}

/**
 * Current weather at the bay, for the TV header.
 * Temperatures are in Fahrenheit, rounded.
 */
export interface PublicBayDashboardWeather {
  temperature: number;
  feelsLike: number;
  condition: BayDashboardWeatherCondition;
}
