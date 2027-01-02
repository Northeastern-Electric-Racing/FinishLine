import { Cron } from 'croner';
import NotificationsService from '../services/notifications.services.js';
import AttendanceService from '../services/attendance.services.js';
import { HOUR_MS, MINUTE_MS, SECOND_MS } from './time.utils.js';

/** Every schedule in the registry is evaluated in this timezone, so `0 9 * * *` is 9:00 AM local year-round. */
export const SCHEDULED_JOBS_TIMEZONE = 'America/New_York';

export interface ScheduledJob {
  /** unique name; it is the primary key of the job's Scheduled_Job row, so renaming a job resets its history */
  name: string;
  /** cron expression, evaluated in SCHEDULED_JOBS_TIMEZONE */
  schedule: string;
  /**
   * How late after its scheduled time the job may still start. If no tick arrives within this window (the bay
   * server was down, say), that run is skipped rather than sent late, so a 9 AM reminder never goes out at 4 PM.
   */
  graceMs: number;
  /**
   * How long a run may go before it is presumed crashed. Until then, a newer scheduled time is not started
   * while the previous run is still going.
   */
  timeoutMs: number;
  run: () => Promise<void>;
}

/**
 * Every scheduled job the backend runs. bay-cron only sends POST /notifications/tick once a minute; adding,
 * removing, or rescheduling a job is a change to this list and nothing else.
 */
export const SCHEDULED_JOBS: ScheduledJob[] = [
  {
    name: 'meeting-attendance',
    schedule: '*/5 * * * *',
    graceMs: 5 * MINUTE_MS,
    timeoutMs: 15 * MINUTE_MS,
    run: AttendanceService.updateScheduledAttendances
  },
  {
    name: 'daily-notifications',
    schedule: '0 9 * * *',
    graceMs: HOUR_MS,
    // slow Slack days
    timeoutMs: 30 * MINUTE_MS,
    run: NotificationsService.sendDailySlackNotifications
  },
  {
    name: 'work-package-deadlines',
    schedule: '0 17 * * *',
    graceMs: HOUR_MS,
    timeoutMs: 30 * MINUTE_MS,
    run: NotificationsService.sendDailyWorkPackageDeadlineNotifications
  }
];

/**
 * The most recent time the given schedule fired at or before `now`, or null if it never has.
 * croner's previousRuns excludes its reference time and drops milliseconds, so look from one second ahead to
 * include a tick that lands exactly on the scheduled minute.
 */
export const mostRecentScheduledTime = (schedule: string, now: Date): Date | null => {
  const cron = new Cron(schedule, { timezone: SCHEDULED_JOBS_TIMEZONE, paused: true });
  const [latest] = cron.previousRuns(1, new Date(now.getTime() + SECOND_MS));
  return latest ?? null;
};

/** Throws if any job in the list has a duplicate name or an invalid schedule. */
export const validateScheduledJobs = (jobs: ScheduledJob[]): void => {
  const names = new Set<string>();
  for (const job of jobs) {
    if (names.has(job.name)) throw new Error(`Duplicate scheduled job name "${job.name}"`);
    names.add(job.name);
    // the Cron constructor throws on an invalid pattern
    new Cron(job.schedule, { timezone: SCHEDULED_JOBS_TIMEZONE, paused: true });
  }
};
