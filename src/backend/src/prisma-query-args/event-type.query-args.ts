import { Prisma } from '@prisma/client';
import { getUserQueryArgs } from './user.query-args.js';

export type EventTypeQueryArgs = ReturnType<typeof getEventTypeQueryArgs>;

export const getEventTypeQueryArgs = (organizationId: string) =>
  Prisma.validator<Prisma.Event_TypeDefaultArgs>()({
    include: {
      userCreated: getUserQueryArgs(organizationId),
      calendars: {
        select: {
          calendarId: true,
          isLeadCalendar: true
        }
      }
    }
  });
