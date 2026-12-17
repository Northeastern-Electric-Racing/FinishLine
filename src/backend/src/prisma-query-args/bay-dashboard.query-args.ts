import { Prisma, WBS_Element_Status } from '@prisma/client';
import { getBaseWorkPackageQueryArgs } from './work-packages.query-args.js';
import { getBaseTeamQueryArgs } from './teams.query-args.js';
import { getBaseUserQueryArgs } from './user.query-args.js';

export type BayDashboardWidgetQueryArgs = ReturnType<typeof getBayDashboardWidgetQueryArgs>;

export type BayDashboardSlotQueryArgs = ReturnType<typeof getBayDashboardSlotQueryArgs>;

export type BayDashboardConfigQueryArgs = ReturnType<typeof getBayDashboardConfigQueryArgs>;

export type PublicBayDashboardConfigQueryArgs = ReturnType<typeof getPublicBayDashboardConfigQueryArgs>;

export type BayDashboardCountdownQueryArgs = ReturnType<typeof getBayDashboardCountdownQueryArgs>;

export type BayDashboardRotationQueryArgs = ReturnType<typeof getBayDashboardRotationQueryArgs>;

export type BayDashboardCalendarEventQueryArgs = ReturnType<typeof getBayDashboardCalendarEventQueryArgs>;

export type BayDashboardOverdueWorkPackageQueryArgs = ReturnType<typeof getBayDashboardOverdueWorkPackageQueryArgs>;

export type PublicBayDashboardSlackMentionQueryArgs = ReturnType<typeof getPublicBayDashboardSlackMentionQueryArgs>;
export type BayDashboardTierListTeamQueryArgs = ReturnType<typeof getBayDashboardTierListTeamQueryArgs>;

export const getBayDashboardWidgetQueryArgs = () =>
  Prisma.validator<Prisma.Bay_Dashboard_WidgetDefaultArgs>()({
    select: {
      bayDashboardWidgetId: true,
      type: true,
      order: true,
      text: true
    }
  });

export const getBayDashboardSlotQueryArgs = () =>
  Prisma.validator<Prisma.Bay_Dashboard_SlotDefaultArgs>()({
    select: {
      bayDashboardSlotId: true,
      size: true,
      position: true,
      widgets: { orderBy: { order: 'asc' }, ...getBayDashboardWidgetQueryArgs() }
    }
  });

export const getBayDashboardConfigQueryArgs = () =>
  Prisma.validator<Prisma.Bay_Dashboard_ConfigDefaultArgs>()({
    select: {
      bayDashboardConfigId: true,
      dateCreated: true,
      slots: { orderBy: { position: 'asc' }, ...getBayDashboardSlotQueryArgs() }
    }
  });

/**
 * Selects only what the unauthenticated TV needs to render
 */
export const getPublicBayDashboardConfigQueryArgs = () =>
  Prisma.validator<Prisma.Bay_Dashboard_ConfigDefaultArgs>()({
    select: {
      slots: {
        orderBy: { position: 'asc' },
        select: {
          size: true,
          position: true,
          widgets: { orderBy: { order: 'asc' }, select: { type: true, order: true, text: true } }
        }
      }
    }
  });

export const getBayDashboardCountdownQueryArgs = () =>
  Prisma.validator<Prisma.Bay_Dashboard_CountdownDefaultArgs>()({
    select: {
      bayDashboardCountdownId: true,
      name: true,
      startDate: true,
      endDate: true,
      isPrimary: true
    }
  });

export const getBayDashboardRotationQueryArgs = () =>
  Prisma.validator<Prisma.Bay_Dashboard_RotationDefaultArgs>()({
    select: {
      size: true,
      rotationSeconds: true
    }
  });

/**
 * Only calendar information that the public TV shows.
 * @param scheduledTimeFilter limits the schedule slots that are loaded
 */
export const getBayDashboardCalendarEventQueryArgs = (scheduledTimeFilter: Prisma.Schedule_SlotWhereInput) =>
  Prisma.validator<Prisma.EventDefaultArgs>()({
    select: {
      title: true,
      location: true,
      scheduledTimes: {
        where: scheduledTimeFilter,
        select: { startTime: true, endTime: true, allDay: true }
      },
      eventType: {
        select: {
          calendars: {
            where: { dateDeleted: null },
            orderBy: { dateCreated: 'asc' },
            take: 1,
            select: { colorHexCode: true }
          }
        }
      }
    }
  });

/**
 * Only the work package information the public TV's overdue widget shows.
 */
export const getBayDashboardOverdueWorkPackageQueryArgs = () =>
  Prisma.validator<Prisma.Work_PackageDefaultArgs>()({
    select: {
      ...getBaseWorkPackageQueryArgs().select,
      blockedBy: {
        where: { dateDeleted: null, status: { not: WBS_Element_Status.COMPLETE } },
        select: { carNumber: true, projectNumber: true, workPackageNumber: true, name: true }
      }
    }
  });

// only the sender's name goes to the TV, matching the public overdue work packages endpoint
export const getPublicBayDashboardSlackMentionQueryArgs = () =>
  Prisma.validator<Prisma.Bay_Dashboard_Slack_MentionDefaultArgs>()({
    select: {
      message: true,
      createdAt: true,
      userCreated: { select: { firstName: true, lastName: true } }
    }
  });

/**
 * A base team plus what the public TV's tier list needs: its head's name and slack id (to grab their photo), and
 * enough about each of its work packages that could be overdue to work out whether it is. The end date isn't stored,
 * so whether a work package has actually passed it is checked after the query, the same way the overdue widget does it.
 * @param organizationId the organization the projects and work packages must belong to
 * @param now the time the overdue calculation is made against
 */
export const getBayDashboardTierListTeamQueryArgs = (organizationId: string, now: Date) =>
  Prisma.validator<Prisma.TeamDefaultArgs>()({
    select: {
      ...getBaseTeamQueryArgs().select,
      head: {
        select: { ...getBaseUserQueryArgs().select, userSettings: { select: { slackId: true } } }
      },
      projects: {
        where: { wbsElement: { organizationId, dateDeleted: null } },
        select: {
          workPackages: {
            where: {
              startDate: { lt: now },
              wbsElement: { organizationId, dateDeleted: null, status: { not: WBS_Element_Status.COMPLETE } }
            },
            select: { startDate: true, duration: true }
          }
        }
      }
    }
  });
