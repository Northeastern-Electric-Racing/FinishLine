import * as z from 'zod/v4';
import { Task_Priority, Task_Status } from '@prisma/client';
import { validateWBS } from 'shared';
import TasksService from '../services/tasks.services.js';
import SlackServices from '../services/slack.services.js';
import { HttpException } from '../utils/errors.utils.js';
import { withToolErrors } from './errors.js';
import {
  dateSchema,
  LIST_PROJECTS_HINT,
  offsetSchema,
  registerReadOnlyTool,
  registerWriteTool,
  ToolRegistrar,
  wbsNumSchema
} from './tools.utils.js';

export const registerTaskTools: ToolRegistrar = (server, { organization }) => {
  registerReadOnlyTool(
    server,
    'finishline_get_tasks',
    {
      title: 'Get tasks',
      description:
        'List the tasks for a project. Tasks are smaller items of work than work packages, with a ' +
        'status (IN_BACKLOG, IN_PROGRESS, DONE), a priority, an optional deadline, and assignees. ' +
        'This includes tasks attached directly to the project and tasks attached to any of its work ' +
        "packages; each task's wbsNum and wbsName say which. Use this to answer questions about how a " +
        'team is keeping up with its work. Tasks come back soonest deadline first, a page at a time, and ' +
        'nextOffset is present only while more remain. Pass status to only see one status, and page ' +
        'through them all before answering a question that counts or totals tasks.',
      inputSchema: z.object({
        wbsNum: wbsNumSchema,
        status: z.enum(Task_Status).optional().describe('Only return tasks with this status. Omit this for every status.'),
        offset: offsetSchema('tasks')
      })
    },
    async ({ wbsNum, status, offset = 0 }) =>
      withToolErrors(LIST_PROJECTS_HINT, async () =>
        TasksService.getFilteredTasksPage({ wbsNum: validateWBS(wbsNum) }, status, offset, organization)
      )
  );

  registerWriteTool(
    server,
    'finishline_propose_task',
    {
      title: 'Propose a task',
      description:
        'Propose creating a task, for a person to review in Slack. This does NOT create the task: it posts ' +
        'a form with these details in the Slack thread the request came from, where anyone can edit the ' +
        'details and submit, and the task is only created when someone submits it. After calling this, ' +
        'tell the user the proposal is in the thread for them to review. Use it whenever someone asks you ' +
        'to create a task. If you do not have the Slack channel and thread the request came from, do not ' +
        'call this; tell the user the proposal needs to be requested from Slack. A task belongs to a ' +
        'project or to one of its work packages; get valid WBS numbers from finishline_list_projects and ' +
        'finishline_get_project.',
      inputSchema: z.object({
        channelId: z
          .string()
          .regex(/^[CG][A-Z0-9]{8,}$/, 'channelId must be a Slack channel id, such as C0123456789')
          .describe(
            'The id of the Slack channel the request came from, such as C0123456789. Copy it from the ' +
              'Slack message the request came from; never guess it or reuse the example.'
          ),
        threadTs: z
          .string()
          .regex(/^\d+\.\d+$/, 'threadTs must be a Slack message timestamp, such as 1767225600.123456')
          .describe(
            'The ts of the thread to post the proposal in, such as 1767225600.123456. If the request was ' +
              "itself a reply in a thread, use that thread's ts, not the ts of the reply. Copy it from the " +
              'Slack message the request came from; never guess it or reuse the example.'
          ),
        wbsNum: wbsNumSchema.describe(
          'The WBS number of the project or work package the task belongs to, formatted ' +
            '"car.project.work_package", such as "1.2.0" for project 2 itself or "1.2.3" for its work package 3.'
        ),
        title: z.string().trim().min(1).describe('A short title for the task, under 15 words.'),
        notes: z
          .string()
          .optional()
          .describe('Longer details about the task, under 250 words. Omit this if there are none.'),
        priority: z.enum(Task_Priority).optional().describe('How urgent the task is. Omit this for MEDIUM.'),
        status: z
          .enum(Task_Status)
          .optional()
          .describe('Omit this for IN_BACKLOG. A task IN_PROGRESS must have a deadline and at least one assignee.'),
        assigneeIds: z
          .array(z.string().min(1))
          .optional()
          .describe('The userIds of the people to assign, as returned by other FinishLine tools. Omit this for none.'),
        startDate: dateSchema('When work on the task starts, such as "2026-09-01".').optional(),
        deadline: dateSchema('When the task is due, such as "2026-09-15". Must not be before startDate.').optional()
      })
    },
    { destructive: false },
    async ({
      channelId,
      threadTs,
      wbsNum,
      title,
      notes = '',
      priority = 'MEDIUM',
      status = 'IN_BACKLOG',
      assigneeIds = [],
      startDate,
      deadline
    }) =>
      withToolErrors(LIST_PROJECTS_HINT, async () => {
        const start = startDate ? new Date(startDate) : undefined;
        const end = deadline ? new Date(deadline) : undefined;
        if (start && end && start > end) throw new HttpException(400, 'deadline must not be before startDate');

        await SlackServices.proposeTaskCreation(
          channelId,
          threadTs,
          { wbsNum: validateWBS(wbsNum), title, notes, priority, status, assigneeIds, startDate: start, deadline: end },
          organization
        );

        return {
          proposed: true,
          created: false,
          message: 'The proposal was posted in the Slack thread. The task is created only once someone submits it there.'
        };
      })
  );
};
