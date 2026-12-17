import {
  Prisma,
  Bay_Dashboard_Widget_Size as PrismaBayDashboardWidgetSize,
  Bay_Dashboard_Widget_Type as PrismaBayDashboardWidgetType
} from '@prisma/client';
import {
  BayDashboardConfig,
  BayDashboardCountdown,
  BayDashboardRotation,
  BayDashboardSlot,
  BayDashboardWidget,
  BayDashboardWidgetSize,
  BayDashboardWidgetType,
  calculateEndDate,
  daysBetween,
  DEFAULT_ROTATION_SECONDS,
  PublicBayDashboardCalendarEvent,
  PublicBayDashboardConfig,
  PublicBayDashboardOverdueWorkPackage,
  PublicBayDashboardSlackMention,
  PublicBayDashboardTierListEntry,
  RotationSecondsBySize
} from 'shared';
import {
  BayDashboardCalendarEventQueryArgs,
  BayDashboardConfigQueryArgs,
  BayDashboardCountdownQueryArgs,
  BayDashboardOverdueWorkPackageQueryArgs,
  BayDashboardRotationQueryArgs,
  BayDashboardSlotQueryArgs,
  BayDashboardTierListTeamQueryArgs,
  BayDashboardWidgetQueryArgs,
  PublicBayDashboardConfigQueryArgs,
  PublicBayDashboardSlackMentionQueryArgs
} from '../prisma-query-args/bay-dashboard.query-args.js';
import { baseWorkPackageTransformer } from './work-packages.transformer.js';
import { wbsNumOf } from '../utils/utils.js';
import { getTier } from '../utils/bay-dashboard.utils.js';

export const bayDashboardWidgetSizeTransformer = (size: PrismaBayDashboardWidgetSize): BayDashboardWidgetSize => {
  const mapping: Record<PrismaBayDashboardWidgetSize, BayDashboardWidgetSize> = {
    SMALL: BayDashboardWidgetSize.SMALL,
    MEDIUM: BayDashboardWidgetSize.MEDIUM,
    LARGE: BayDashboardWidgetSize.LARGE
  };
  return mapping[size];
};

export const bayDashboardWidgetTypeTransformer = (type: PrismaBayDashboardWidgetType): BayDashboardWidgetType => {
  const mapping: Record<PrismaBayDashboardWidgetType, BayDashboardWidgetType> = {
    CALENDAR: BayDashboardWidgetType.CALENDAR,
    OVERDUE_WORK_PACKAGES: BayDashboardWidgetType.OVERDUE_WORK_PACKAGES,
    TEXT_FIELD: BayDashboardWidgetType.TEXT_FIELD,
    TIER_LIST: BayDashboardWidgetType.TIER_LIST,
    MBTA_TRACKER: BayDashboardWidgetType.MBTA_TRACKER,
    SLACK_APPRECIATIONS: BayDashboardWidgetType.SLACK_APPRECIATIONS,
    SLACK_MENTIONS: BayDashboardWidgetType.SLACK_MENTIONS
  };
  return mapping[type];
};

export const bayDashboardWidgetTransformer = (
  widget: Prisma.Bay_Dashboard_WidgetGetPayload<BayDashboardWidgetQueryArgs>
): BayDashboardWidget => {
  return {
    bayDashboardWidgetId: widget.bayDashboardWidgetId,
    type: bayDashboardWidgetTypeTransformer(widget.type),
    order: widget.order,
    text: widget.text ?? undefined
  };
};

export const rotationSecondsFor = (size: BayDashboardWidgetSize, rotations: RotationSecondsBySize): number =>
  rotations[size] ?? DEFAULT_ROTATION_SECONDS;

export const bayDashboardSlotTransformer = (
  slot: Prisma.Bay_Dashboard_SlotGetPayload<BayDashboardSlotQueryArgs>,
  rotations: RotationSecondsBySize
): BayDashboardSlot => {
  return {
    bayDashboardSlotId: slot.bayDashboardSlotId,
    size: bayDashboardWidgetSizeTransformer(slot.size),
    position: slot.position,
    rotationSeconds: rotationSecondsFor(bayDashboardWidgetSizeTransformer(slot.size), rotations),
    widgets: slot.widgets.map(bayDashboardWidgetTransformer)
  };
};

export const bayDashboardConfigTransformer = (
  config: Prisma.Bay_Dashboard_ConfigGetPayload<BayDashboardConfigQueryArgs>,
  rotations: RotationSecondsBySize
): BayDashboardConfig => {
  return {
    bayDashboardConfigId: config.bayDashboardConfigId,
    dateCreated: config.dateCreated,
    slots: config.slots.map((slot) => bayDashboardSlotTransformer(slot, rotations))
  };
};

export const publicBayDashboardConfigTransformer = (
  config: Prisma.Bay_Dashboard_ConfigGetPayload<PublicBayDashboardConfigQueryArgs>,
  rotations: RotationSecondsBySize
): PublicBayDashboardConfig => {
  return {
    slots: config.slots.map((slot) => ({
      size: bayDashboardWidgetSizeTransformer(slot.size),
      position: slot.position,
      rotationSeconds: rotationSecondsFor(bayDashboardWidgetSizeTransformer(slot.size), rotations),
      widgets: slot.widgets.map((widget) => ({
        type: bayDashboardWidgetTypeTransformer(widget.type),
        order: widget.order,
        text: widget.text ?? undefined
      }))
    }))
  };
};

export const bayDashboardCountdownTransformer = (
  countdown: Prisma.Bay_Dashboard_CountdownGetPayload<BayDashboardCountdownQueryArgs>
): BayDashboardCountdown => {
  return {
    bayDashboardCountdownId: countdown.bayDashboardCountdownId,
    name: countdown.name,
    startDate: countdown.startDate,
    endDate: countdown.endDate ?? undefined,
    isPrimary: countdown.isPrimary
  };
};

export const bayDashboardRotationTransformer = (
  rotation: Prisma.Bay_Dashboard_RotationGetPayload<BayDashboardRotationQueryArgs>
): BayDashboardRotation => {
  return {
    rotationSeconds: rotation.rotationSeconds,
    size: bayDashboardWidgetSizeTransformer(rotation.size)
  };
};

/**
 * Turns an event into one public calendar event per schedule slot.
 */
export const publicBayDashboardCalendarEventsTransformer = (
  event: Prisma.EventGetPayload<BayDashboardCalendarEventQueryArgs>
): PublicBayDashboardCalendarEvent[] => {
  const [calendar] = event.eventType.calendars;
  if (!calendar) return [];

  return event.scheduledTimes.map((slot) => ({
    title: event.title,
    startTime: slot.startTime,
    endTime: slot.endTime,
    allDay: slot.allDay,
    location: event.location ?? undefined,
    colorHexCode: calendar.colorHexCode
  }));
};

/**
 * Transforms an overdue work package into what the public TV's overdue widget displays.
 * @param workPackage the work package, with its blockers that are not deleted and not complete
 * @param now the time the overdue calculation is made against
 */
export const publicBayDashboardOverdueWorkPackageTransformer = (
  workPackage: Prisma.Work_PackageGetPayload<BayDashboardOverdueWorkPackageQueryArgs>,
  now: Date
): PublicBayDashboardOverdueWorkPackage => {
  const base = baseWorkPackageTransformer(workPackage);

  return {
    wbsNum: base.wbsNum,
    name: base.name,
    projectWbsNum: { ...base.wbsNum, workPackageNumber: 0 },
    projectName: base.projectName,
    lead: base.lead && { firstName: base.lead.firstName, lastName: base.lead.lastName },
    manager: base.manager && { firstName: base.manager.firstName, lastName: base.manager.lastName },
    endDate: base.endDate,
    daysOverdue: daysBetween(now, base.endDate),
    blockedBy: workPackage.blockedBy.map((blocker) => ({ wbsNum: wbsNumOf(blocker), name: blocker.name }))
  };
};

/**
 * Transforms a Slack mention into what the public TV's @bay-dashboard widget displays.
 * @param mention the mention, with its sender's name
 */
export const publicBayDashboardSlackMentionTransformer = (
  mention: Prisma.Bay_Dashboard_Slack_MentionGetPayload<PublicBayDashboardSlackMentionQueryArgs>
): PublicBayDashboardSlackMention => ({
  message: mention.message,
  sender: { firstName: mention.userCreated.firstName, lastName: mention.userCreated.lastName },
  createdAt: mention.createdAt
});

/**
 * Transforms a team into its row on the public TV's tier list, counting the work packages across all of its
 * projects whose end date has passed. A work package on a project shared by several teams counts for each of them.
 * @param team the team, with its head and the incomplete, non-deleted, already started work packages of its projects
 * @param now the time the overdue calculation is made against
 * @param headPhotoUrl the head's Slack profile photo url, if one was found
 */
export const publicBayDashboardTierListEntryTransformer = (
  team: Prisma.TeamGetPayload<BayDashboardTierListTeamQueryArgs>,
  now: Date,
  headPhotoUrl?: string
): PublicBayDashboardTierListEntry => {
  const overdueCount = team.projects
    .flatMap((project) => project.workPackages)
    .filter((workPackage) => calculateEndDate(workPackage.startDate, workPackage.duration) < now).length;

  return {
    teamName: team.teamName,
    head: { firstName: team.head.firstName, lastName: team.head.lastName, photoUrl: headPhotoUrl },
    overdueCount,
    tier: getTier(overdueCount)
  };
};
