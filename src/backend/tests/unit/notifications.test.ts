import { Mock, vi } from 'vitest';
import NotificationsService from '../../src/services/notifications.services.js';
import prisma from '../../src/prisma/prisma.js';
import { replyToMessageInThread, sendMessage } from '../../src/integrations/slack.js';
import { getFrontendBaseUrl } from '../../src/utils/urls.utils.js';
import { splitSlackMessage } from '../../src/utils/slack.utils.js';
import { getEventChannelIds } from '../../src/utils/notifications.utils.js';

vi.mock('../../src/integrations/slack.js', () => ({
  sendMessage: vi.fn(),
  replyToMessageInThread: vi.fn()
}));

// builds a member (in the shape the confirmation reminder query returns) with the given slack id
const makeMember = (userId: string, slackId: string | null) => ({
  userId,
  firstName: 'First',
  lastName: userId,
  userSettings: slackId ? { slackId } : null
});

const makeThread = (channelId: string, timestamp: string) => ({
  messageInfoId: `${channelId}-${timestamp}`,
  channelId,
  timestamp,
  changeRequestId: null
});

const makeEvent = (teamSlackIds: string[], wpTeamSlackIds: string[][], notificationChannelIds: string[] = []) => ({
  notificationChannelIds,
  teams: teamSlackIds.map((slackId) => ({ slackId })),
  workPackages: wpTeamSlackIds.map((ids) => ({ project: { teams: ids.map((slackId) => ({ slackId })) } }))
});

const assignee = { userId: 'user-1', firstName: 'Bruce', lastName: 'Wayne', userSettings: { slackId: 'U123' } };

// builds a task (in the shape the deadline query returns) on the given project, owned by the given team channels
const makeTask = (title: string, projectNumber: number, teamSlackIds: string[]) => ({
  title,
  deadline: new Date('2026-10-04T00:00:00Z'),
  assignees: [assignee],
  wbsElement: {
    carNumber: 1,
    projectNumber,
    workPackageNumber: 0,
    name: `Project ${projectNumber}`,
    project: { teams: teamSlackIds.map((slackId) => ({ slackId })) }
  }
});

describe('Notifications Service Tests', () => {
  describe('sendTaskDeadlineSlackNotifications', () => {
    beforeEach(() => {
      // a monday, so the deadline notifications are not skipped for the day
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-10-05T12:00:00Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      (sendMessage as Mock).mockReset();
    });

    it("links each channel's message to the task board filtered by that channel's distinct projects", async () => {
      vi.spyOn(prisma.task, 'findMany').mockResolvedValue([
        makeTask('task a', 2, ['C_SOFTWARE']),
        makeTask('task b', 2, ['C_SOFTWARE']),
        makeTask('task c', 5, ['C_SOFTWARE', 'C_ELECTRICAL'])
      ] as any);

      await NotificationsService.sendTaskDeadlineSlackNotifications();

      expect(sendMessage).toHaveBeenCalledTimes(2);
      expect(sendMessage).toHaveBeenCalledWith(
        'C_SOFTWARE',
        expect.stringContaining('task a'),
        `${getFrontendBaseUrl()}/tasks?projects=1.2.0%2C1.5.0`,
        'View Tasks on Task Board'
      );
      expect(sendMessage).toHaveBeenCalledWith(
        'C_ELECTRICAL',
        expect.stringContaining('task c'),
        `${getFrontendBaseUrl()}/tasks?projects=1.5.0`,
        'View Tasks on Task Board'
      );
    });

    it('splits a long reminder across messages, with the link only on the last one', async () => {
      vi.spyOn(prisma.task, 'findMany').mockResolvedValue(
        Array.from({ length: 40 }, (_, i) => makeTask(`task ${i} ${'x'.repeat(150)}`, 2, ['C_SOFTWARE'])) as any
      );

      await NotificationsService.sendTaskDeadlineSlackNotifications();

      const { calls } = (sendMessage as Mock).mock;
      expect(calls.length).toBeGreaterThan(1);
      calls.forEach(([, message]) => expect(message.length).toBeLessThanOrEqual(3000));
      calls.slice(0, -1).forEach(([, , link, linkText]) => {
        expect(link).toBeUndefined();
        expect(linkText).toBeUndefined();
      });
      expect(calls[calls.length - 1][2]).toBe(`${getFrontendBaseUrl()}/tasks?projects=1.2.0`);
      expect(calls[calls.length - 1][3]).toBe('View Tasks on Task Board');
      // every task is sent
      const sentText = calls.map(([, message]) => message).join('\n\n');
      Array.from({ length: 40 }, (_, i) => expect(sentText).toContain(`task ${i} `));
    });
  });

  describe('sendEventConfirmationReminders', () => {
    beforeEach(() => {
      // thread replies are only sent in production
      vi.stubEnv('NODE_ENV', 'production');
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      (replyToMessageInThread as Mock).mockReset();
    });

    it('only queries unscheduled events created over a day ago whose initial week started less than a week ago', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
      const findMany = vi.spyOn(prisma.event, 'findMany').mockResolvedValue([] as any);

      await NotificationsService.sendEventConfirmationReminders();

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: 'UNCONFIRMED',
            dateCreated: { lte: new Date('2026-12-19T12:00:00Z') },
            initialDateScheduled: { gt: new Date('2026-12-13T12:00:00Z') }
          })
        })
      );
      expect(replyToMessageInThread).not.toHaveBeenCalled();
      vi.useRealTimers();
    });

    it("pings only the required members who haven't confirmed, in only the first thread of the event", async () => {
      vi.spyOn(prisma.event, 'findMany').mockResolvedValue([
        {
          notificationSlackThreads: [makeThread('C1', '111.001'), makeThread('C2', '222.002')],
          requiredMembers: [makeMember('user-1', 'U1'), makeMember('user-2', 'U2'), makeMember('user-3', null)],
          confirmedMembers: [{ userId: 'user-1' }]
        }
      ] as any);

      await NotificationsService.sendEventConfirmationReminders();

      expect(replyToMessageInThread).toHaveBeenCalledTimes(1);
      expect(replyToMessageInThread).toHaveBeenCalledWith('C1', '111.001', expect.stringContaining('<@U2>'));
      (replyToMessageInThread as Mock).mock.calls.forEach(([, , message]) => {
        expect(message).not.toContain('<@U1>');
        // members without a slack id are named instead of pinged
        expect(message).toContain('First user-3');
        expect(message).not.toContain('undefined');
      });
    });

    it('sends nothing when every required member has confirmed', async () => {
      vi.spyOn(prisma.event, 'findMany').mockResolvedValue([
        {
          notificationSlackThreads: [makeThread('C1', '111.001')],
          requiredMembers: [makeMember('user-1', 'U1'), makeMember('user-2', 'U2')],
          confirmedMembers: [{ userId: 'user-1' }, { userId: 'user-2' }]
        }
      ] as any);

      await NotificationsService.sendEventConfirmationReminders();

      expect(replyToMessageInThread).not.toHaveBeenCalled();
    });

    it('splits a long reminder across thread replies that each fit in a slack message', async () => {
      const requiredMembers = Array.from({ length: 300 }, (_, i) => makeMember(`user-${i}`, `U${i}`.padEnd(11, 'X')));
      vi.spyOn(prisma.event, 'findMany').mockResolvedValue([
        { notificationSlackThreads: [makeThread('C1', '111.001')], requiredMembers, confirmedMembers: [] }
      ] as any);

      await NotificationsService.sendEventConfirmationReminders();

      const { calls } = (replyToMessageInThread as Mock).mock;
      expect(calls.length).toBeGreaterThan(1);
      calls.forEach(([channelId, timestamp, message]) => {
        expect(channelId).toBe('C1');
        expect(timestamp).toBe('111.001');
        expect(message.length).toBeLessThanOrEqual(3000);
      });
      // every member is pinged
      const sentText = calls.map(([, , message]) => message).join(' ');
      requiredMembers.forEach((member) => expect(sentText).toContain(`<@${member.userSettings!.slackId}>`));
    });
  });

  describe('splitSlackMessage', () => {
    const header = 'HEADER\n';

    it('keeps a short message as one message', () => {
      expect(splitSlackMessage(header, ['a', 'b'], '\n\n')).toEqual(['HEADER\na\n\nb']);
    });

    it('returns no messages when there are no lines', () => {
      expect(splitSlackMessage(header, [], '\n\n')).toEqual([]);
    });

    it('splits long messages without breaking lines, with the header only on the first', () => {
      const lines = Array.from({ length: 30 }, (_, i) => `${i}`.padEnd(200, 'x'));
      const messages = splitSlackMessage(header, lines, '\n\n');

      expect(messages.length).toBeGreaterThan(1);
      messages.forEach((message) => expect(message.length).toBeLessThanOrEqual(3000));
      expect(messages[0].startsWith(header)).toBe(true);
      messages.slice(1).forEach((message) => expect(message).not.toContain(header));
      expect(messages.join('\n\n')).toBe(header + lines.join('\n\n'));
    });

    it('truncates a single line that is too long on its own', () => {
      const messages = splitSlackMessage(header, ['short', 'y'.repeat(5000)], '\n\n');
      expect(messages).toEqual(['HEADER\nshort', 'y'.repeat(3000)]);
    });

    it('starts every message with the header when repeatHeader is set', () => {
      const lines = Array.from({ length: 30 }, (_, i) => `${i}`.padEnd(200, 'x'));
      const messages = splitSlackMessage(header, lines, ' ', true);

      expect(messages.length).toBeGreaterThan(1);
      messages.forEach((message) => {
        expect(message.startsWith(header)).toBe(true);
        expect(message.length).toBeLessThanOrEqual(3000);
      });
      expect(messages.map((message) => message.slice(header.length)).join(' ')).toBe(lines.join(' '));
    });

    it('leaves room for the repeated header when truncating a long line', () => {
      const messages = splitSlackMessage(header, ['short', 'y'.repeat(5000)], ' ', true);
      expect(messages).toEqual(['HEADER\nshort', header + 'y'.repeat(3000 - header.length)]);
    });
  });

  describe('getEventChannelIds', () => {
    it('collects event teams and work package project teams', () => {
      const ids = getEventChannelIds(makeEvent(['C1'], [['C2'], ['C3']]));
      expect([...ids].sort()).toEqual(['C1', 'C2', 'C3']);
    });

    it('includes standalone notification channels', () => {
      const ids = getEventChannelIds(makeEvent([], [], ['C_NOTIFY']));
      expect([...ids]).toEqual(['C_NOTIFY']);
    });

    it('dedupes a channel that is both a team and a notification channel', () => {
      const ids = getEventChannelIds(makeEvent(['C1'], [['C1', 'C2']], ['C1', 'C3']));
      expect([...ids].sort()).toEqual(['C1', 'C2', 'C3']);
    });

    it('skips empty ids', () => {
      expect(getEventChannelIds(makeEvent([''], [['']], [''])).size).toBe(0);
    });

    it('only uses the standalone notification channels for a lead event', () => {
      const ids = getEventChannelIds(makeEvent(['C1'], [['C2']], ['C_LEADS']), true);
      expect([...ids]).toEqual(['C_LEADS']);
    });
  });
});
