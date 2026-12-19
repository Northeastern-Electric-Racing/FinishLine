/* eslint-disable prefer-destructuring */
import {
  Organization,
  Part,
  Part_Review,
  Part_Submission,
  Part_Review_Popup,
  Project,
  Schedule_Settings,
  Task_Priority,
  Task_Status,
  User,
  User_Secure_Settings,
  User_Settings,
  WBS_Element_Status
} from '@prisma/client';
import prisma from '../src/prisma/prisma.js';
import TeamsService from '../src/services/teams.services.js';
import ReimbursementRequestService from '../src/services/reimbursement-requests.services.js';
import { RoleEnum, TaskPriority, TaskStatus, Competition, Term } from 'shared';
import {
  batmanAppAdmin,
  batmanScheduleSettings,
  batmanSecureSettings,
  batmanSettings,
  supermanAdmin
} from './test-data/users.test-data.js';
import {
  getProjectTemplateQueryArgs,
  getWorkPackageTemplateQueryArgs
} from '../src/prisma-query-args/wbs-element-template.query-args.js';
import TasksService from '../src/services/tasks.services.js';
import ProjectsService from '../src/services/projects.services.js';
import { SlackMessage } from '../src/services/slack.services.js';
import CalendarService from '../src/services/calendar.services.js';

export interface CreateTestUserParams {
  firstName: string;
  lastName: string;
  email: string;
  emailId?: string | null;
  googleAuthId: string;
  role: RoleEnum;
  permissions?: string[];
}

export const createTestUser = async (
  { firstName, lastName, email, emailId, googleAuthId, role, permissions }: CreateTestUserParams,
  organizationId: string,
  userSettings?: User_Settings,
  userSecureSettings?: User_Secure_Settings,
  scheduleSettings?: Schedule_Settings
): Promise<User> => {
  const createdUser = await prisma.user.create({
    data: {
      firstName,
      lastName,
      email,
      emailId,
      googleAuthId,
      roles: {
        create: {
          roleType: role,
          organizationId
        }
      },
      additionalPermissions: permissions,
      organizations: { connect: { organizationId } }
    }
  });

  if (userSettings) {
    await prisma.user_Settings.create({
      data: {
        ...userSettings,
        userId: createdUser.userId
      }
    });
  }

  if (userSecureSettings) {
    await prisma.user_Secure_Settings.create({
      data: {
        ...userSecureSettings,
        userId: createdUser.userId
      }
    });
  }

  if (scheduleSettings) {
    await prisma.schedule_Settings.create({
      data: {
        ...scheduleSettings,
        userId: createdUser.userId
      }
    });
  }

  return createdUser;
};

export const resetUsers = async () => {
  await prisma.user_API_Token.deleteMany();
  await prisma.guest_Definition.deleteMany();
  await prisma.part_Review_Popup.deleteMany();
  await prisma.part_Review_Request.deleteMany();
  await prisma.part_Review.deleteMany();
  await prisma.part_Submission.deleteMany();
  await prisma.part_Review_Common_Mistake.deleteMany();
  await prisma.part_Tag.deleteMany();
  await prisma.part.deleteMany();
  await prisma.work_Package.deleteMany();
  await prisma.part_Review_Common_Mistake.deleteMany();
  await prisma.part_Tag.deleteMany();
  await prisma.part_Review_Popup.deleteMany();
  await prisma.part_Review.deleteMany();
  await prisma.part_Submission.deleteMany();
  await prisma.part.deleteMany();
  await prisma.rule_Status_History.deleteMany();
  await prisma.project_Rule.deleteMany();
  await prisma.rule.deleteMany();
  await prisma.ruleset.deleteMany();
  await prisma.ruleset_Type.deleteMany();
  await prisma.project.deleteMany();
  await prisma.frequentlyAskedQuestion.deleteMany();
  await prisma.material.deleteMany();
  await prisma.manufacturer.deleteMany();
  await prisma.material_Type.deleteMany();
  await prisma.assembly.deleteMany();
  await prisma.meeting_Attendance.deleteMany();
  await prisma.team_Join_Request.deleteMany();
  await prisma.team.deleteMany();
  await prisma.user_Secure_Settings.deleteMany();
  await prisma.receipt.deleteMany();
  await prisma.reimbursement_Product.deleteMany();
  await prisma.reimbursement_Product_Reason.deleteMany();
  await prisma.reimbursement_Status.deleteMany();
  await prisma.reimbursement_Request_Comment.deleteMany();
  await prisma.reimbursement_Request.deleteMany();
  await prisma.reimbursement.deleteMany();
  await prisma.vendor.deleteMany();
  await prisma.account_Code.deleteMany();
  await prisma.rule.deleteMany();
  await prisma.ruleset.deleteMany();
  await prisma.ruleset_Type.deleteMany();
  await prisma.recruitment_Division_Count.deleteMany();
  await prisma.recruitment_Cycle.deleteMany();
  await prisma.competition_Performance.deleteMany();
  await prisma.competition_Documents_Summary.deleteMany();
  await prisma.executive_Summary.deleteMany();
  await prisma.car.deleteMany();
  await prisma.task_Label.deleteMany();
  await prisma.task.deleteMany();
  await prisma.stage_Gate_CR.deleteMany();
  await prisma.activation_CR.deleteMany();
  await prisma.change.deleteMany();
  await prisma.budget_CR.deleteMany();
  await prisma.change_Request.deleteMany();
  await prisma.link.deleteMany();
  await prisma.link_Type.deleteMany();
  await prisma.work_Package_Template.deleteMany();
  await prisma.project_Template.deleteMany();
  await prisma.wBS_Element_Template.deleteMany();
  await prisma.user_Settings.deleteMany();
  await prisma.session.deleteMany();
  await prisma.availability.deleteMany();
  await prisma.user_Secure_Settings.deleteMany();
  await prisma.schedule_Settings.deleteMany();
  await prisma.role.deleteMany();
  await prisma.team_Type.deleteMany();
  await prisma.wBS_Element.deleteMany();
  await prisma.milestone.deleteMany();
  await prisma.date_Marker.deleteMany();
  await prisma.checklist.deleteMany();
  await prisma.contact.deleteMany();
  await prisma.graph.deleteMany();
  await prisma.graph_Collection.deleteMany();
  await prisma.announcement.deleteMany();
  await prisma.popUp.deleteMany();
  await prisma.sponsor_Task.deleteMany();
  await prisma.prospective_Sponsor.deleteMany();
  await prisma.sponsor.deleteMany();
  await prisma.sponsor_Contact.deleteMany();
  await prisma.sponsor_Tier.deleteMany();
  await prisma.reimbursement_Product_Other_Reason.deleteMany();
  await prisma.account_Code.deleteMany();
  await prisma.refund_Source.deleteMany();
  await prisma.index_Code.deleteMany();
  await prisma.document.deleteMany();
  await prisma.schedule_Slot.deleteMany();
  await prisma.event.deleteMany();
  await prisma.event_Type.deleteMany();
  await prisma.calendar.deleteMany();
  await prisma.shop_Machinery.deleteMany();
  await prisma.machinery.deleteMany();
  await prisma.shop.deleteMany();
  await prisma.description_Bullet.deleteMany();
  await prisma.description_Bullet_Type.deleteMany();
  await prisma.unit.deleteMany();
  await prisma.dashboard.deleteMany();
  await prisma.bay_Dashboard_Config.deleteMany();
  await prisma.bay_Dashboard_Countdown.deleteMany();
  await prisma.bay_Dashboard_Rotation.deleteMany();
  await prisma.bay_Dashboard_Slack_Mention.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.user.deleteMany();
};

export const createFinanceTeamAndLead = async (organization?: Organization) => {
  if (!organization) organization = await createTestOrganization();
  const head = await createTestUser(
    { ...batmanAppAdmin, googleAuthId: 'financeHead', role: RoleEnum.APP_ADMIN },
    organization.organizationId,
    batmanSettings,
    batmanSecureSettings,
    batmanScheduleSettings
  );

  const lead = await createTestUser(
    {
      firstName: 'Aang',
      lastName: 'Airbender',
      email: 'aang@avatarBenders.com',
      googleAuthId: 'financeLead',
      role: RoleEnum.LEADERSHIP
    },
    organization.organizationId
  );

  const financeMember = await createTestUser(
    {
      firstName: 'John',
      lastName: 'Boddy',
      email: 'johnboddy@clue.com',
      googleAuthId: 'financeMember',
      role: RoleEnum.MEMBER
    },
    organization.organizationId
  );

  const team = await TeamsService.createTeam(
    head,
    'Finance Team',
    head.userId,
    'Finance Team',
    '',
    true,
    false,
    organization
  );

  await TeamsService.setTeamLeads(head, team.teamId, [lead.userId], organization);

  await TeamsService.setTeamMembers(head, team.teamId, [financeMember.userId], organization);
};

export const createTestFAQ = async (orgId: string, faqId: string) => {
  const user = await prisma.user.create({
    data: {
      firstName: 'ADMIN',
      lastName: 'FAQ',
      email: 'FAQCREATOR@gmail.com',
      googleAuthId: 'FAQCREATOR'
    }
  });

  return await prisma.frequentlyAskedQuestion.create({
    data: {
      faqId,
      question: 'Joe mama',
      answer: 'Joe mama`s organization',
      userCreated: {
        connect: {
          userId: user.userId
        }
      },
      organization: {
        connect: {
          organizationId: orgId
        }
      }
    }
  });
};

export const createTestOrganization = async () => {
  const user = await prisma.user.create({
    data: {
      firstName: 'Admin',
      lastName: 'User',
      email: '',
      googleAuthId: 'organizationCreator'
    }
  });

  return await prisma.organization.create({
    data: {
      name: 'Joe mama',
      slug: 'joe-mama',
      description: 'Joe mama`s organization',
      applicationLink: '',
      userCreated: {
        connect: {
          userId: user.userId
        }
      }
    }
  });
};

export const createTestWorkPackageTemplate = async (user: User, organizationId?: string) => {
  if (!organizationId) organizationId = await createTestOrganization().then((org) => org.organizationId);
  if (!organizationId) throw new Error('Failed to create organization');

  const workPackageTemplate = await prisma.work_Package_Template.create({
    data: {
      wbsElementTemplate: {
        create: {
          templateName: 'Template 1',
          templateNotes: 'This is a new work package template',
          organization: { connect: { organizationId } },
          userCreated: { connect: { userId: user.userId } },
          wbsElementName: 'Work Package 1',
          dateCreated: new Date('03/25/2024')
        }
      }
    },
    ...getWorkPackageTemplateQueryArgs(organizationId)
  });

  return workPackageTemplate;
};

export const createTestProjectTemplate = async (user: User, organizationId?: string) => {
  if (!organizationId) organizationId = await createTestOrganization().then((org) => org.organizationId);
  if (!organizationId) throw new Error('Failed to create organization');

  const projectTemplate = await prisma.project_Template.create({
    data: {
      wbsElementTemplate: {
        create: {
          templateName: 'Template 1',
          templateNotes: 'This is a new project template',
          organization: { connect: { organizationId } },
          userCreated: { connect: { userId: user.userId } }
        }
      }
    },
    ...getProjectTemplateQueryArgs(organizationId)
  });

  return projectTemplate;
};

export const createTestFaq = async (user: User, organizationId: string) => {
  if (!organizationId) organizationId = await createTestOrganization().then((org) => org.organizationId);
  if (!organizationId) throw new Error('Failed to create organization');

  const faq = await prisma.frequentlyAskedQuestion.create({
    data: {
      question: 'Who is Chief Software Engineer of NER?',
      answer: 'Peyton McKee!',
      organizationId,
      userCreatedId: user.userId
    }
  });
  return faq;
};

export const createTestMilestone = async (user: User, organizationId: string) => {
  if (!organizationId) organizationId = await createTestOrganization().then((org) => org.organizationId);
  if (!organizationId) throw new Error('Failed to create organization');

  const milestone = await prisma.milestone.create({
    data: {
      name: 'Milestone 1',
      description: 'Description',
      dateOfEvent: new Date('03/03/2024'),
      organizationId,
      userCreatedId: user.userId
    }
  });
  return milestone;
};

export const createTestChecklist = async (
  user: User,
  organizationId: string,
  content: string,
  teamTypeId?: string,
  teamId?: string,
  parentChecklistId?: string
) => {
  if (!organizationId) organizationId = await createTestOrganization().then((org) => org.organizationId);
  if (!organizationId) throw new Error('Failed to create checklist');

  const checklist = await prisma.checklist.create({
    data: {
      content,
      organizationId,
      userCreatedId: user.userId,
      teamTypeId,
      teamId,
      parentChecklistId
    },
    include: {
      subtasks: true,
      teamType: true,
      usersChecked: true
    }
  });

  return checklist;
};

export const createTestLinkType = async (user: User, organizationId?: string) => {
  if (!organizationId) organizationId = await createTestOrganization().then((org) => org.organizationId);
  if (!organizationId) throw new Error('Failed to create organization');

  const linkType = await prisma.link_Type.create({
    data: {
      name: 'Link type 1',
      dateCreated: new Date('03/25/2024'),
      iconName: 'youtube icon',
      required: true,
      creatorId: user.userId,
      organizationId
    }
  });

  return linkType;
};

export const createTestCar = async (orgId?: string, userIdentification?: string, carNumber: number = 0) => {
  if (!orgId) orgId = (await createTestOrganization()).organizationId;
  if (!userIdentification) userIdentification = (await createTestUser(supermanAdmin, orgId)).userId;

  const car = await prisma.car.create({
    data: {
      wbsElement: {
        create: {
          carNumber,
          projectNumber: 0,
          workPackageNumber: 0,
          dateCreated: new Date('01/01/2023'),
          name: 'Car',
          status: WBS_Element_Status.INACTIVE,
          leadId: userIdentification,
          managerId: userIdentification,
          organizationId: orgId
        }
      }
    }
  });

  return car;
};

export const createTestProject = async (
  user: User,
  organizationId?: string,
  teamId?: string,
  carId?: string,
  carNumber: number = 0,
  projectNumber: number = 1,
  dateDeleted?: Date
): Promise<Project> => {
  if (!organizationId) organizationId = (await createTestOrganization()).organizationId as string;
  if (!carId) carId = (await createTestCar(organizationId, user.userId)).carId;

  const genesisProject = await prisma.project.create({
    data: {
      wbsElement: {
        create: {
          carNumber,
          projectNumber,
          workPackageNumber: 0,
          dateCreated: new Date('01/01/2023'),
          name: 'Genesis',
          status: WBS_Element_Status.INACTIVE,
          leadId: user.userId,
          managerId: user.userId,
          organizationId,
          dateDeleted: dateDeleted ?? null
        }
      },
      car: {
        connect: {
          carId
        }
      },
      summary: 'Initial Car so that we can make change requests and projects and other stuff',
      budget: 1000
    }
  });

  if (teamId) {
    await prisma.project.update({
      where: {
        projectId: genesisProject.projectId
      },
      data: {
        teams: {
          connect: {
            teamId
          }
        }
      }
    });
  }

  return genesisProject;
};

export const createTestWorkPackage = async (
  user: User,
  organizationId: string,
  projectId: string,
  carNumber: number = 0,
  projectNumber: number = 1,
  workPackageNumber: number = 1
) =>
  prisma.work_Package.create({
    data: {
      wbsElement: {
        create: {
          carNumber,
          projectNumber,
          workPackageNumber,
          name: `WP ${carNumber}.${projectNumber}.${workPackageNumber}`,
          status: WBS_Element_Status.ACTIVE,
          leadId: user.userId,
          managerId: user.userId,
          organizationId
        }
      },
      project: { connect: { projectId } },
      startDate: new Date('2024-01-01'),
      duration: 4,
      orderInProject: workPackageNumber
    },
    include: { wbsElement: true }
  });

export const createTestReimbursementRequest = async () => {
  const organization = await createTestOrganization();
  await createFinanceTeamAndLead(organization);
  const user = await prisma.user.findUnique({
    where: {
      googleAuthId: 'financeHead'
    },
    include: {
      userSettings: true,
      userSecureSettings: true
    }
  });

  if (!user || !user.userSecureSettings || !user.userSettings) throw new Error('Failed to find user');

  const project = await createTestProject(user, organization.organizationId);

  const vendor = await ReimbursementRequestService.createVendor(
    user,
    'Tesla',
    organization,
    true,
    [user.userId],
    'Tax exemption status?',
    'nershipping@gmail.com',
    'racecar228!',
    'SAVE50!'
  );

  const indexCode = await ReimbursementRequestService.createIndexCode('CASH', '830667', user, organization);

  const accountCode = await ReimbursementRequestService.createAccountCode(
    user,
    'Equipment',
    123,
    true,
    [indexCode.indexCodeId],
    organization
  );

  const { reimbursementRequestId } = await ReimbursementRequestService.createReimbursementRequest(
    user,
    vendor.vendorId,
    indexCode.indexCodeId,
    [],
    [
      {
        name: 'GLUE',
        reason: {
          carNumber: 0,
          projectNumber: 0,
          workPackageNumber: 0
        },
        cost: 200000,
        refundSources: [
          {
            indexCode,
            amount: 200
          }
        ]
      }
    ],
    accountCode.accountCodeId,
    100,
    organization,
    new Date()
  );

  const rr = await ReimbursementRequestService.getSingleReimbursementRequest(user, reimbursementRequestId, organization);

  return { rr, organization, vendor, indexCode, accountCode, project, user };
};

// Always creates a new design review
export const createTestDesignReviewEvent = async () => {
  const organization = await createTestOrganization();
  const head = await createTestUser(
    { ...batmanAppAdmin, googleAuthId: 'financeHead', role: RoleEnum.APP_ADMIN },
    organization.organizationId
  );
  const lead = await createTestUser(
    {
      firstName: 'Aang',
      lastName: 'Airbender',
      email: 'aang@avatarBenders.com',
      googleAuthId: 'financeLead',
      role: RoleEnum.LEADERSHIP
    },
    organization.organizationId
  );
  if (!head) throw new Error('Failed to find user');
  if (!lead) throw new Error('Failed to find user');
  await createTestProject(head, organization.organizationId);

  const teamType = await TeamsService.createTeamType(head, 'Team1', 'Software', 'Software team', organization);

  const designReviewEventType = await CalendarService.createEventType(
    lead,
    'Design Review',
    [], // No calendar IDs for now
    organization,
    true, // schedule
    true, // requiredMembers
    true, // optionalMembers
    false, // teams
    true, // team type
    true, // location
    true, // zoomLink
    false, // shop
    false, // machinery
    true, // workPackage
    true, // questionDocument
    true, // documents
    false, // description
    true, // onlyHeadsOrAbove
    false, // onlyAdminsOrAbove
    true, // requiresConfirmation
    false // takeAttendance
  );

  const testWorkPackage = await prisma.work_Package.findFirst({
    where: {
      wbsElement: {
        carNumber: 1,
        projectNumber: 1,
        workPackageNumber: 1,
        organizationId: organization.organizationId
      }
    }
  });

  if (!testWorkPackage) {
    throw new Error('Test work package not found');
  }

  const { eventId } = await CalendarService.createEvent(
    lead,
    'Design Review - Impact Attenuator',
    designReviewEventType.eventTypeId,
    organization,
    [lead.userId], // requiredMemberIds
    [], // optionalMemberIds
    [], // teamIds
    [], // shopIds
    [], // machineryIds
    [testWorkPackage.workPackageId], // workPackageIds
    [], // scheduleSlots - empty for confirmation events
    new Date('2027-03-25T10:00:00'), // initialDateScheduled - required for requiresConfirmation events
    [], // notificationChannelIds
    teamType.teamTypeId, // team type id
    'https://docs.google.com/document/d/test-design-review-questions', // questionDocument
    'Campus Center Room 101', // location
    'https://zoom.us/j/123456789', // zoomLink
    undefined // description
  );

  const event = await prisma.event.findUnique({
    where: {
      eventId
    },
    include: {
      userCreated: true
    }
  });

  if (!event) throw new Error('Failed to create design review');

  const orgId = organization.organizationId;
  return { event, organization, orgId };
};

export const createTestTeamType = async (name: string = 'aTeam', organizationId?: string) => {
  let orgId = organizationId;
  if (!organizationId) {
    orgId = (await createTestOrganization()).organizationId;
  }

  return await prisma.team_Type.create({
    data: {
      name,
      description: 'aDescription',
      iconName: 'gear',
      organizationId: orgId!
    }
  });
};

export const createTestTeam = async (headId?: string, divId?: string, orgId?: string) => {
  if (!divId) {
    const division = await createTestTeamType(orgId);
    divId = division.teamTypeId;
    orgId = division.organizationId;
  } else if (!orgId) {
    orgId = (await createTestOrganization()).organizationId;
  }

  if (!headId) {
    headId = (await createTestUser(supermanAdmin, orgId)).userId;
  }

  const team = await prisma.team.create({
    data: {
      teamName: 'aTeamName',
      slackId: 'aSlackId',
      description: 'aDescription',
      financeTeam: false,
      headId: headId!,
      teamTypeId: divId,
      organizationId: orgId
    }
  });

  return team;
};

export const createTestTask = async (
  user: User,
  title: string,
  notes: string,
  assignees: User[],
  priority: Task_Priority,
  status: Task_Status,
  organizationId?: string,
  deadline?: Date
) => {
  if (!organizationId) organizationId = (await createTestOrganization().then((org) => org.organizationId)) as string;
  const task = await prisma.task.create({
    data: {
      taskId: '0000000001',
      title,
      notes,
      deadline,
      assignees: {
        connect: assignees.map((user) => ({ userId: user.userId }))
      },
      priority,
      status,
      dateCreated: new Date(),
      createdBy: {
        connect: { userId: user.userId }
      },
      wbsElement: {
        create: {
          carNumber: 0,
          projectNumber: 0,
          workPackageNumber: 0,
          dateCreated: new Date('01/01/2023'),
          name: 'Car',
          status: WBS_Element_Status.INACTIVE,
          leadId: user.userId,
          managerId: user.userId,
          organizationId
        }
      }
    }
  });
  return task;
};

export const createTestTaskLabel = async (user: User, organizationId: string, name: string, colorHexCode: string) => {
  return await prisma.task_Label.create({
    data: {
      name,
      colorHexCode,
      userCreated: { connect: { userId: user.userId } },
      organization: { connect: { organizationId } }
    }
  });
};

export const createTestTaskWithOrganization = async (user: User, organization?: Organization) => {
  if (!organization) organization = await createTestOrganization();
  const orgId = organization.organizationId;
  const team = await TeamsService.createTeam(user, 'Test team', user.userId, 'Test', '', false, false, organization);
  if (!team) throw new Error('Failed to create team');
  const project = await createTestProject(user, organization.organizationId);
  if (!project) throw new Error('Failed to create project');
  await ProjectsService.setProjectTeam(
    user,
    {
      carNumber: 0,
      projectNumber: 1,
      workPackageNumber: 0
    },
    team.teamId,
    organization
  );

  const task = await TasksService.createTask(
    user,
    {
      carNumber: 0,
      projectNumber: 1,
      workPackageNumber: 0
    },
    'Test task',
    'Test',
    TaskPriority.High,
    TaskStatus.IN_PROGRESS,
    [user.userId],
    organization,
    [],
    [],
    new Date(),
    new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  );

  if (!task) throw new Error('Failed to create task');
  return { task, organization, orgId };
};

export const createSlackMessageEvent = (
  channel: string,
  event_ts: string,
  user: string,
  client_msg_id: string,
  elements: any[]
): SlackMessage => {
  return {
    type: 'message',
    channel,
    event_ts,
    channel_type: 'channel',
    user,
    client_msg_id,
    text: 'sample text',
    blocks: [
      {
        type: 'rich_text',
        block_id: 'block id',
        elements: [
          {
            type: 'rich_text_section',
            elements
          }
        ]
      }
    ]
  };
};

export const createTestPart = async (
  user: User,
  name: string,
  partId: string,
  index: number,
  projectId?: string,
  dateDeleted?: Date
): Promise<Part> => {
  const part = await prisma.part.create({
    data: {
      partId,
      index,
      commonName: name,
      project: {
        connect: { projectId }
      },
      userCreated: {
        connect: { userId: user.userId }
      },
      dateDeleted: dateDeleted ?? null
    }
  });

  return part;
};

export const createTestPartReview = async (
  partReviewId: string,
  fileIds: string[],
  notes: string,
  submission: Part_Submission,
  popUps: Part_Review_Popup[],
  userCreatedId: string
) => {
  const partReview = await prisma.part_Review.create({
    data: {
      partReviewId,
      fileIds,
      notes,
      submission: {
        connect: {
          partSubmissionId: submission.partSubmissionId
        }
      },
      popUps: {
        connect: popUps.map((popup) => ({ partReviewPopupId: popup.partReviewPopupId }))
      },
      userCreated: {
        connect: { userId: userCreatedId }
      }
    }
  });
  return partReview;
};

export const createTestPartSubmission = async (
  id: string,
  fileIds: string[],
  name: string,
  notes: string,
  partId: string,
  userCreatedId: string,
  reviews: Part_Review[]
) => {
  const partSubmission = await prisma.part_Submission.create({
    data: {
      partSubmissionId: id,
      fileIds,
      name,
      notes,
      part: {
        connect: { partId }
      },
      userCreated: {
        connect: { userId: userCreatedId }
      },
      reviews: {
        connect: reviews.map((review) => ({ partReviewId: review.partReviewId }))
      }
    }
  });
  return partSubmission;
};

export const createMinimalPartReview = async (user: User, orgId: string): Promise<Part_Review> => {
  const car = await createTestCar(orgId, user.userId);
  const project = await createTestProject(user, orgId, undefined, car.carId);

  const part = await prisma.part.create({
    data: {
      index: 1,
      commonName: 'Test Part',
      description: 'For testing popups',
      projectId: project.projectId,
      userCreatedId: user.userId
    }
  });

  const submission = await createTestPartSubmission(
    'sub-id',
    [],
    'Submission Name',
    'Some notes',
    part.partId,
    user.userId,
    []
  );

  const review = await createTestPartReview('review-id', [], 'Review notes', submission, [], user.userId);

  return review;
};

export const createMinimalPartReviewForReview = async (
  user: User,
  orgId: string
): Promise<{ review: Part_Review; partId: string }> => {
  const car = await createTestCar(orgId, user.userId);
  const project = await createTestProject(user, orgId, undefined, car.carId);

  const part = await prisma.part.create({
    data: {
      index: 1,
      commonName: 'Test Part',
      description: 'For testing popups',
      projectId: project.projectId,
      userCreatedId: user.userId
    }
  });

  const submission = await createTestPartSubmission(
    'sub-id',
    [],
    'Submission Name',
    'Some notes',
    part.partId,
    user.userId,
    []
  );

  const review = await createTestPartReview('review-id', [], 'Review notes', submission, [], user.userId);

  return { review, partId: part.partId };
};

export const createTestGuestDefinition = async (user: User, organizationId: string) => {
  if (!organizationId) organizationId = await createTestOrganization().then((org) => org.organizationId);
  if (!organizationId) throw new Error('Failed to create organization');

  const def = await prisma.guest_Definition.create({
    data: {
      term: 'Term',
      description: 'Description',
      order: 0,
      type: 'INFO_PAGE',
      organizationId,
      userCreatedId: user.userId
    }
  });

  return def;
};

export const createOpsTeamAndMember = async (organization?: Organization) => {
  if (!organization) organization = await createTestOrganization();
  const head = await createTestUser(
    { ...batmanAppAdmin, googleAuthId: 'opsHead', email: 'opshead@ner.com' },
    organization.organizationId
  );

  const opsMember = await createTestUser(
    {
      firstName: 'John',
      lastName: 'Test',
      email: 'test.j@northeastern.edu',
      googleAuthId: 'opsMember',
      role: RoleEnum.MEMBER
    },
    organization.organizationId
  );

  const team = await TeamsService.createTeam(head, 'Ops Team', head.userId, 'Ops Team', '', false, true, organization);

  await prisma.team.update({
    where: { teamId: team.teamId },
    data: { operationsTeam: true }
  });

  await TeamsService.setTeamMembers(head, team.teamId, [opsMember.userId], organization);

  return opsMember;
};

export const createTestExecutiveSummary = async (organization?: Organization, carId?: string, userCreatedId?: string) => {
  if (!organization) organization = await createTestOrganization();
  if (!userCreatedId) userCreatedId = (await createTestUser(supermanAdmin, organization.organizationId)).userId;
  if (!carId) carId = (await createTestCar(organization.organizationId, userCreatedId)).carId;

  return prisma.executive_Summary.create({
    data: {
      car: { connect: { carId } },
      goals: 'goals',
      winsAndImprovements: 'wins and improvements',
      budgetNotes: 'budget notes',
      recruitmentNotes: 'recruitment notes',
      seasonStartDate: new Date('01/01/2024'),
      seasonEndDate: new Date('06/01/2024'),
      userCreated: { connect: { userId: userCreatedId } }
    }
  });
};

export const createTestCompetitionPerformance = async (
  executiveSummaryId: string,
  competition: Competition = Competition.FSAE
) => {
  return prisma.competition_Performance.create({
    data: {
      executiveSummaryId,
      competition
    }
  });
};

export const createTestRecruitmentCycle = async (executiveSummaryId: string, term: Term = Term.FALL) => {
  return prisma.recruitment_Cycle.create({
    data: {
      executiveSummaryId,
      term
    }
  });
};
