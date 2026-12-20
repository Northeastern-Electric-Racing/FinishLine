import prisma from '../prisma/prisma.js';
import { SCHEDULED_JOBS, ScheduledJob, mostRecentScheduledTime } from '../utils/scheduled-jobs.utils.js';

export interface ClaimedScheduledJob {
  job: ScheduledJob;
  scheduledFor: Date;
  startedAt: Date;
}

export interface ScheduledJobsTickResult {
  /** jobs this tick claimed; the caller runs them with runClaimedJob */
  claimed: ClaimedScheduledJob[];
  /** names of jobs whose latest scheduled time passed its grace window without a tick, so it was skipped */
  missed: string[];
}

export default class ScheduledJobsService {
  /**
   * Called once a minute by bay-cron. Works out which registry jobs are due and claims each due scheduled time
   * exactly once, even if ticks arrive twice or on several backend instances at once. Does not run the jobs.
   *
   * A job seen for the first time is baselined at its latest scheduled time instead of run, so deploying a new
   * job (or cutting over from the old per-job endpoints) never re-sends something that already went out.
   * @param now the tick time
   * @param jobs the registry, overridable for tests
   * @returns the claimed jobs and the names of any that were skipped for being too late
   */
  static async claimDueJobs(
    now: Date = new Date(),
    jobs: ScheduledJob[] = SCHEDULED_JOBS
  ): Promise<ScheduledJobsTickResult> {
    const due = jobs.flatMap((job) => {
      const scheduledFor = mostRecentScheduledTime(job.schedule, now);
      return scheduledFor ? [{ job, scheduledFor }] : [];
    });

    await prisma.scheduled_Job.createMany({
      data: due.map(({ job, scheduledFor }) => ({ name: job.name, lastScheduledFor: scheduledFor })),
      skipDuplicates: true
    });

    const claimed: ClaimedScheduledJob[] = [];
    const missed: string[] = [];

    // Each claim commits on its own, so one job's failure must not throw away claims already committed for
    // others: those jobs' scheduled times are now taken and no later tick would run them. A job that fails before
    // its claim commits keeps its old lastScheduledFor, so the next tick retries it within its grace window.
    for (const { job, scheduledFor } of due) {
      try {
        const isNewerThanLastClaim = { OR: [{ lastScheduledFor: null }, { lastScheduledFor: { lt: scheduledFor } }] };

        if (now.getTime() - scheduledFor.getTime() > job.graceMs) {
          // record the skip so it is logged once, not on every tick until the next scheduled time
          const { count } = await prisma.scheduled_Job.updateMany({
            where: { name: job.name, ...isNewerThanLastClaim },
            data: { lastScheduledFor: scheduledFor }
          });
          if (count > 0) missed.push(job.name);
          continue;
        }

        const staleBefore = new Date(now.getTime() - job.timeoutMs);
        const { count } = await prisma.scheduled_Job.updateMany({
          where: {
            name: job.name,
            AND: [isNewerThanLastClaim, { OR: [{ runningSince: null }, { runningSince: { lt: staleBefore } }] }]
          },
          data: { lastScheduledFor: scheduledFor, runningSince: now, lastStartedAt: now }
        });
        if (count > 0) claimed.push({ job, scheduledFor, startedAt: now });
      } catch (error: unknown) {
        console.error(`Failed to claim scheduled job ${job.name} (${scheduledFor.toISOString()}):`, error);
      }
    }

    return { claimed, missed };
  }

  /**
   * Runs a claimed job and records the outcome on its Scheduled_Job row. Never throws.
   * The outcome is only written if this run still holds the job, so a run that outlived its timeout and was
   * taken over cannot overwrite the newer run's state.
   */
  static async runClaimedJob({ job, scheduledFor, startedAt }: ClaimedScheduledJob): Promise<void> {
    let lastError: string | null = null;
    try {
      await job.run();
    } catch (error: unknown) {
      lastError = error instanceof Error ? error.message : String(error);
      console.error(`Scheduled job ${job.name} (${scheduledFor.toISOString()}) failed:`, error);
    }

    try {
      await prisma.scheduled_Job.updateMany({
        where: { name: job.name, runningSince: startedAt },
        data: { runningSince: null, lastFinishedAt: new Date(), lastSucceeded: lastError === null, lastError }
      });
    } catch (error: unknown) {
      console.error(`Failed to record the result of scheduled job ${job.name}:`, error);
    }
  }
}
