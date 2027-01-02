import { vi } from 'vitest';
import prisma from '../../src/prisma/prisma.js';
import ScheduledJobsService from '../../src/services/scheduled-jobs.services.js';
import {
  SCHEDULED_JOBS,
  ScheduledJob,
  mostRecentScheduledTime,
  validateScheduledJobs
} from '../../src/utils/scheduled-jobs.utils.js';
import { HOUR_MS, MINUTE_MS } from '../../src/utils/time.utils.js';

const makeJob = (overrides: Partial<ScheduledJob> = {}): ScheduledJob => ({
  name: 'daily',
  schedule: '0 9 * * *',
  graceMs: HOUR_MS,
  timeoutMs: 30 * MINUTE_MS,
  run: vi.fn().mockResolvedValue(undefined),
  ...overrides
});

describe('Scheduled jobs', () => {
  describe('mostRecentScheduledTime', () => {
    it('includes a tick that lands exactly on the scheduled minute', () => {
      // 9:00 AM EST
      expect(mostRecentScheduledTime('0 9 * * *', new Date('2026-12-19T14:00:00.000Z'))).toEqual(
        new Date('2026-12-19T14:00:00.000Z')
      );
    });

    it('returns the previous day just before the scheduled minute', () => {
      expect(mostRecentScheduledTime('0 9 * * *', new Date('2026-12-19T13:59:59.999Z'))).toEqual(
        new Date('2026-12-18T14:00:00.000Z')
      );
    });

    it('follows daylight saving time', () => {
      // 9:00 AM EDT is 13:00 UTC
      expect(mostRecentScheduledTime('0 9 * * *', new Date('2026-07-19T13:30:00.000Z'))).toEqual(
        new Date('2026-07-19T13:00:00.000Z')
      );
    });

    it('returns the latest slot of a recurring schedule', () => {
      expect(mostRecentScheduledTime('*/5 * * * *', new Date('2026-12-19T14:07:30.000Z'))).toEqual(
        new Date('2026-12-19T14:05:00.000Z')
      );
    });
  });

  describe('registry', () => {
    it('has unique names and valid schedules', () => {
      expect(() => validateScheduledJobs(SCHEDULED_JOBS)).not.toThrow();
    });

    it('rejects duplicate names', () => {
      expect(() => validateScheduledJobs([makeJob(), makeJob()])).toThrow('Duplicate');
    });

    it('rejects invalid schedules', () => {
      expect(() => validateScheduledJobs([makeJob({ schedule: 'not a cron' })])).toThrow();
    });
  });

  describe('claimDueJobs', () => {
    beforeEach(() => {
      vi.spyOn(prisma.scheduled_Job, 'createMany').mockResolvedValue({ count: 0 });
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('baselines every due job at its latest scheduled time without overwriting existing rows', async () => {
      vi.spyOn(prisma.scheduled_Job, 'updateMany').mockResolvedValue({ count: 0 });
      const now = new Date('2026-12-19T14:00:30.000Z');

      await ScheduledJobsService.claimDueJobs(now, [makeJob()]);

      expect(prisma.scheduled_Job.createMany).toHaveBeenCalledWith({
        data: [{ name: 'daily', lastScheduledFor: new Date('2026-12-19T14:00:00.000Z') }],
        skipDuplicates: true
      });
    });

    it('claims a job inside its grace window', async () => {
      const updateMany = vi.spyOn(prisma.scheduled_Job, 'updateMany').mockResolvedValue({ count: 1 });
      const now = new Date('2026-12-19T14:00:30.000Z');
      const job = makeJob();

      const { claimed, missed } = await ScheduledJobsService.claimDueJobs(now, [job]);

      expect(claimed).toEqual([{ job, scheduledFor: new Date('2026-12-19T14:00:00.000Z'), startedAt: now }]);
      expect(missed).toEqual([]);
      expect(updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { lastScheduledFor: new Date('2026-12-19T14:00:00.000Z'), runningSince: now, lastStartedAt: now }
        })
      );
    });

    it('does not claim when another tick already claimed the scheduled time', async () => {
      vi.spyOn(prisma.scheduled_Job, 'updateMany').mockResolvedValue({ count: 0 });

      const { claimed, missed } = await ScheduledJobsService.claimDueJobs(new Date('2026-12-19T14:00:30.000Z'), [makeJob()]);

      expect(claimed).toEqual([]);
      expect(missed).toEqual([]);
    });

    it('only claims while the previous run is finished or stale', async () => {
      const updateMany = vi.spyOn(prisma.scheduled_Job, 'updateMany').mockResolvedValue({ count: 1 });
      const now = new Date('2026-12-19T14:00:30.000Z');

      await ScheduledJobsService.claimDueJobs(now, [makeJob()]);

      const { where } = updateMany.mock.calls[0][0] as { where: { AND: unknown[] } };
      expect(where.AND).toContainEqual({
        OR: [{ runningSince: null }, { runningSince: { lt: new Date(now.getTime() - 30 * MINUTE_MS) } }]
      });
    });

    it('skips a scheduled time that is past its grace window instead of running it late', async () => {
      const updateMany = vi.spyOn(prisma.scheduled_Job, 'updateMany').mockResolvedValue({ count: 1 });
      // 4 PM EST, seven hours after the 9 AM run
      const now = new Date('2026-12-19T21:00:00.000Z');

      const { claimed, missed } = await ScheduledJobsService.claimDueJobs(now, [makeJob()]);

      expect(claimed).toEqual([]);
      expect(missed).toEqual(['daily']);
      expect(updateMany).toHaveBeenCalledWith(
        expect.objectContaining({ data: { lastScheduledFor: new Date('2026-12-19T14:00:00.000Z') } })
      );
    });

    it('reports a late scheduled time as missed only once', async () => {
      vi.spyOn(prisma.scheduled_Job, 'updateMany').mockResolvedValue({ count: 0 });

      const { missed } = await ScheduledJobsService.claimDueJobs(new Date('2026-12-19T21:00:00.000Z'), [makeJob()]);

      expect(missed).toEqual([]);
    });

    it('still returns committed claims when a later job fails to claim', async () => {
      vi.spyOn(prisma.scheduled_Job, 'updateMany')
        .mockResolvedValueOnce({ count: 1 })
        .mockRejectedValueOnce(new Error('db blip'));
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const now = new Date('2026-12-19T14:00:30.000Z');
      const first = makeJob({ name: 'first' });
      const second = makeJob({ name: 'second' });

      const { claimed } = await ScheduledJobsService.claimDueJobs(now, [first, second]);

      expect(claimed).toEqual([{ job: first, scheduledFor: new Date('2026-12-19T14:00:00.000Z'), startedAt: now }]);
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('second'), expect.any(Error));
    });
  });

  describe('runClaimedJob', () => {
    const startedAt = new Date('2026-12-19T14:00:30.000Z');
    const scheduledFor = new Date('2026-12-19T14:00:00.000Z');

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('records success for the run that still holds the job', async () => {
      const updateMany = vi.spyOn(prisma.scheduled_Job, 'updateMany').mockResolvedValue({ count: 1 });
      const job = makeJob();

      await ScheduledJobsService.runClaimedJob({ job, scheduledFor, startedAt });

      expect(job.run).toHaveBeenCalledTimes(1);
      expect(updateMany).toHaveBeenCalledWith({
        where: { name: 'daily', runningSince: startedAt },
        data: expect.objectContaining({ runningSince: null, lastSucceeded: true, lastError: null })
      });
    });

    it('records the error and does not throw when the job fails', async () => {
      const updateMany = vi.spyOn(prisma.scheduled_Job, 'updateMany').mockResolvedValue({ count: 1 });
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const job = makeJob({ run: vi.fn().mockRejectedValue(new Error('Slack is down')) });

      await expect(ScheduledJobsService.runClaimedJob({ job, scheduledFor, startedAt })).resolves.toBeUndefined();

      expect(updateMany).toHaveBeenCalledWith({
        where: { name: 'daily', runningSince: startedAt },
        data: expect.objectContaining({ runningSince: null, lastSucceeded: false, lastError: 'Slack is down' })
      });
    });

    it('does not throw when recording the result fails', async () => {
      vi.spyOn(prisma.scheduled_Job, 'updateMany').mockRejectedValue(new Error('db down'));
      vi.spyOn(console, 'error').mockImplementation(() => {});

      await expect(ScheduledJobsService.runClaimedJob({ job: makeJob(), scheduledFor, startedAt })).resolves.toBeUndefined();
    });
  });
});
