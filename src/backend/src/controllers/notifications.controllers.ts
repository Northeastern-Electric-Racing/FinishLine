import { NextFunction, Request, Response } from 'express';
import NotificationsService from '../services/notifications.services.js';
import AttendanceService from '../services/attendance.services.js';
import ScheduledJobsService from '../services/scheduled-jobs.services.js';

export default class NotificationsController {
  static async sendDailySlackNotifications(_req: Request, res: Response, next: NextFunction) {
    try {
      await NotificationsService.sendDailySlackNotifications();

      res.status(200).json({ message: 'Successfully sent task deadline notifications!' });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async sendWorkPackageDeadlineNotifications(_req: Request, res: Response, next: NextFunction) {
    try {
      await NotificationsService.sendDailyWorkPackageDeadlineNotifications();

      res.status(200).json({ message: 'Successfully sent work package deadline notifications!' });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async updateScheduledAttendances(_req: Request, res: Response, next: NextFunction) {
    try {
      await AttendanceService.updateScheduledAttendances();

      res.status(200).json({ message: 'Successfully updated scheduled attendances!' });
    } catch (error: unknown) {
      next(error);
    }
  }

  /**
   * Called once a minute by bay-cron. Claims the registry jobs that are due, responds right away, and runs them
   * in the background so a slow job (Slack can take minutes) doesn't hold the request open.
   */
  static async tick(_req: Request, res: Response, next: NextFunction) {
    try {
      const { claimed, missed } = await ScheduledJobsService.claimDueJobs();

      missed.forEach((name) => console.warn(`Scheduled job ${name} skipped: no tick arrived within its grace window`));

      res.status(202).json({ started: claimed.map(({ job }) => job.name), missed });

      void Promise.allSettled(claimed.map(ScheduledJobsService.runClaimedJob));
    } catch (error: unknown) {
      next(error);
    }
  }
}
