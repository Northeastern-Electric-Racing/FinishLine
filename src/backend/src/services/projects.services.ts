import { Organization, Prisma } from '@prisma/client';
import {
  BaseProject,
  DescriptionBulletPreview,
  isAdmin,
  isGuest,
  isProjectWbs,
  LinkCreateArgs,
  LinkType,
  ProjectDetail,
  ProjectGanttItem,
  ProjectListItem,
  ProjectOverviewCard,
  ProjectDropdownItem,
  WbsNumber,
  wbsPipe,
  User,
  projectEditNeedsReview
} from 'shared';
import prisma, { PrismaTransactionClient } from '../prisma/prisma.js';
import { getProjectDropdownQueryArgs } from '../prisma-query-args/dropdown.query-args.js';
import { projectDropdownTransformer } from '../transformers/dropdown.transformer.js';
import {
  baseProjectTransformer,
  designReviewMarkerTransformer,
  projectListItemTransformer,
  projectOverviewCardTransformer
} from '../transformers/projects.transformer.js';
import {
  createNonMeaningfulChangeRequest,
  PENDING_CHANGE_REQUEST_ID,
  validateChangeRequestAccepted
} from '../utils/change-requests.utils.js';
import {
  AccessDeniedAdminOnlyException,
  AccessDeniedGuestException,
  HttpException,
  NotFoundException,
  DeletedException,
  AccessDeniedException,
  InvalidOrganizationException
} from '../utils/errors.utils.js';
import {
  applyProjectChanges,
  getHighestProjectNumber,
  getProjectChanges,
  updateProjectAndCreateChanges
} from '../utils/projects.utils.js';
import { wbsNumOf } from '../utils/utils.js';
import WorkPackagesService from './work-packages.services.js';
import { userHasPermission } from '../utils/users.utils.js';
import {
  getBaseProjectQueryArgs,
  getDesignReviewMarkerQueryArgs,
  getProjectListItemQueryArgs,
  getProjectOverviewCardQueryArgs,
  notCompleteProjectWhere
} from '../prisma-query-args/projects.query-args.js';
import { getBaseWorkPackageQueryArgs } from '../prisma-query-args/work-packages.query-args.js';
import { getBaseTaskQueryArgs } from '../prisma-query-args/tasks.query-args.js';
import { getBaseUserQueryArgs } from '../prisma-query-args/user.query-args.js';
import { getBaseDescriptionBulletQueryArgs } from '../prisma-query-args/description-bullets.query-args.js';
import { baseWorkPackageTransformer } from '../transformers/work-packages.transformer.js';
import { baseTaskTransformer } from '../transformers/tasks.transformer.js';
import { baseUserTransformer } from '../transformers/user.transformer.js';
import { baseDescriptionBulletTransformer } from '../transformers/description-bullets.transformer.js';

export default class ProjectsService {
  /**
   * Get all the non deleted projects in the database for the given organization
   * @param organization the organization the user is currently in
   * @param carId optional car id to filter projects by
   * @returns the projects the gantt chart shows (complete ones are left out), with their work packages and tasks
   */
  static async getAllProjectsGantt(organization: Organization, carId?: string): Promise<ProjectGanttItem[]> {
    const projects = await prisma.project.findMany({
      where: {
        wbsElement: { dateDeleted: null, organizationId: organization.organizationId },
        ...notCompleteProjectWhere,
        ...(carId && { carId })
      },
      select: {
        ...getBaseProjectQueryArgs().select,
        workPackages: {
          where: { wbsElement: { dateDeleted: null } },
          orderBy: { wbsElement: { workPackageNumber: 'asc' } },
          select: {
            ...getBaseWorkPackageQueryArgs().select,
            wbsElement: {
              select: {
                ...getBaseWorkPackageQueryArgs().select.wbsElement.select,
                // the dependency arrows, and what moves along when a work package is dragged
                blocking: {
                  where: { wbsElement: { dateDeleted: null } },
                  select: { wbsElement: { select: { carNumber: true, projectNumber: true, workPackageNumber: true } } }
                }
              }
            },
            events: { where: { dateDeleted: null }, ...getDesignReviewMarkerQueryArgs() }
          }
        },
        wbsElement: {
          select: {
            ...getBaseProjectQueryArgs().select.wbsElement.select,
            tasks: {
              where: { dateDeleted: null },
              select: {
                ...getBaseTaskQueryArgs().select,
                startDate: true,
                createdBy: getBaseUserQueryArgs(),
                blockedBy: { where: { dateDeleted: null }, select: { taskId: true } }
              }
            }
          }
        }
      }
    });

    return projects.map((project) => ({
      ...baseProjectTransformer(project),
      workPackages: project.workPackages.map((wp) => ({
        ...baseWorkPackageTransformer(wp),
        blocking: wp.wbsElement.blocking.map(({ wbsElement }) => wbsNumOf(wbsElement)),
        events: wp.events.map((event) =>
          designReviewMarkerTransformer(event, `${project.wbsElement.name} - ${wp.wbsElement.name}`)
        )
      })),
      tasks: project.wbsElement.tasks.map((task) => ({
        ...baseTaskTransformer(task),
        startDate: task.startDate ?? undefined,
        createdBy: baseUserTransformer(task.createdBy),
        blockedBy: task.blockedBy
      }))
    }));
  }

  /**
   * Get all projects for given organization
   * @param organization the organization the user is in
   * @param carId optional car id to filter projects by
   * @returns all the projects, newest first
   */
  static async getAllProjects(organization: Organization, carId?: string): Promise<ProjectListItem[]> {
    const projects = await prisma.project.findMany({
      where: { wbsElement: { dateDeleted: null, organizationId: organization.organizationId }, ...(carId && { carId }) },
      orderBy: { wbsElement: { dateCreated: 'desc' } },
      ...getProjectListItemQueryArgs()
    });

    return projects.map(projectListItemTransformer);
  }

  /**
   * Gets a minimal list of projects for use in dropdowns (id + name + wbsNum + carNumber only).
   * @param organization the organization the user is in
   * @returns the projects for a dropdown
   */
  static async getAllProjectsDropdown(organization: Organization): Promise<ProjectDropdownItem[]> {
    const projects = await prisma.project.findMany({
      where: { wbsElement: { dateDeleted: null, organizationId: organization.organizationId } },
      orderBy: { wbsElement: { carNumber: 'desc' } },
      ...getProjectDropdownQueryArgs()
    });

    return projects.map(projectDropdownTransformer);
  }

  /**
   * Get all projects that the user is the lead or manager of
   * @param user the user making the request
   * @param organization the oranization the user is in
   * @param carId optional car id to filter projects by
   * @returns the projects the user is a lead or manager of, as overview cards
   */
  static async getUsersLeadingProjects(
    user: User,
    organization: Organization,
    carId?: string
  ): Promise<ProjectOverviewCard[]> {
    const projects = await prisma.project.findMany({
      where: {
        wbsElement: {
          organizationId: organization.organizationId,
          dateDeleted: null,
          OR: [{ leadId: user.userId }, { managerId: user.userId }]
        },
        ...(carId && { carId })
      },
      ...getProjectOverviewCardQueryArgs()
    });

    return projects.map(projectOverviewCardTransformer);
  }

  /**
   * Get all projects related to teams the user is on
   * @param user the user making the request
   * @param organization the organization the user is in
   * @param carId optional car id to filter projects by
   * @returns all projects associated with teams the user is on with overview card query args
   */
  static async getUsersTeamsProjects(
    user: User,
    organization: Organization,
    carId?: string
  ): Promise<ProjectOverviewCard[]> {
    const projects = await prisma.project.findMany({
      where: {
        wbsElement: {
          organizationId: organization.organizationId,
          dateDeleted: null
        },
        teams: {
          some: {
            OR: [
              {
                headId: user.userId
              },
              {
                leads: {
                  some: {
                    userId: user.userId
                  }
                }
              },
              {
                members: {
                  some: {
                    userId: user.userId
                  }
                }
              }
            ]
          }
        },
        ...(carId && { carId })
      },
      ...getProjectOverviewCardQueryArgs()
    });

    return projects.map(projectOverviewCardTransformer);
  }

  /**
   * Get the projects for a given team
   * @param organization
   * @param teamId
   * @param carId optional car id to filter projects by
   * @returns all the projects for the given team
   */
  static async getTeamsProjects(organization: Organization, teamId: string, carId?: string): Promise<BaseProject[]> {
    const projects = await prisma.project.findMany({
      where: {
        wbsElement: {
          organizationId: organization.organizationId,
          dateDeleted: null
        },
        teams: {
          some: {
            teamId
          }
        },
        ...(carId && { carId })
      },
      ...getBaseProjectQueryArgs()
    });

    return projects.map(baseProjectTransformer);
  }

  /**
   * Get a single project for its detail page
   * @param wbsNumber the wbsNumber of the project to get
   * @param user the user viewing it, for whether they've favorited it and are on one of its teams
   * @param organization the organization the user is currently in
   * @returns the requested project
   * @throws if the wbsNumber is invalid, the project is not found, or the project is deleted
   */
  static async getSingleProject(wbsNumber: WbsNumber, user: User, organization: Organization): Promise<ProjectDetail> {
    if (!isProjectWbs(wbsNumber)) throw new HttpException(400, `${wbsPipe(wbsNumber)} is not a valid project WBS #!`);
    const { carNumber, projectNumber, workPackageNumber } = wbsNumber;
    const { userId } = user;

    const project = await prisma.project.findFirst({
      where: {
        wbsElement: {
          carNumber,
          projectNumber,
          workPackageNumber,
          organizationId: organization.organizationId,
          dateDeleted: null
        }
      },
      select: {
        ...getBaseProjectQueryArgs().select,
        wbsElement: {
          select: {
            ...getBaseProjectQueryArgs().select.wbsElement.select,
            links: {
              where: { dateDeleted: null },
              select: { linkId: true, url: true, linkType: { select: { name: true, iconName: true } } }
            },
            descriptionBullets: { where: { dateDeleted: null }, ...getBaseDescriptionBulletQueryArgs() },
            changes: {
              where: { changeRequest: { dateDeleted: null } },
              select: {
                changeId: true,
                changeRequestId: true,
                detail: true,
                dateImplemented: true,
                changeRequest: { select: { identifier: true } },
                implementer: getBaseUserQueryArgs()
              },
              orderBy: { dateImplemented: 'asc' }
            }
          }
        },
        workPackages: {
          where: { wbsElement: { dateDeleted: null } },
          orderBy: { wbsElement: { workPackageNumber: 'asc' } },
          select: {
            ...getBaseWorkPackageQueryArgs().select,
            wbsElement: {
              select: {
                ...getBaseWorkPackageQueryArgs().select.wbsElement.select,
                blocking: {
                  where: { wbsElement: { dateDeleted: null } },
                  select: { wbsElement: { select: { carNumber: true, projectNumber: true, workPackageNumber: true } } }
                },
                // the summary accordions and change request diffs read these
                descriptionBullets: {
                  where: { dateDeleted: null },
                  select: { descriptionId: true, detail: true, descriptionBulletType: { select: { name: true } } }
                }
              }
            },
            // named so the overview tab can list dependencies without fetching each one
            blockedBy: {
              where: { dateDeleted: null },
              select: { carNumber: true, projectNumber: true, workPackageNumber: true, name: true }
            },
            events: { where: { dateDeleted: null }, ...getDesignReviewMarkerQueryArgs() }
          }
        },
        // empty unless the current user has favorited it
        favoritedBy: { where: { userId }, select: { userId: true } },
        // empty unless the current user heads, leads, or is a member of one of the project's teams
        teams: {
          select: {
            teamId: true,
            teamName: true,
            headId: true,
            leads: { where: { userId }, select: { userId: true } },
            members: { where: { userId }, select: { userId: true } }
          }
        }
      }
    });

    if (!project) throw new NotFoundException('Project', wbsPipe(wbsNumber));

    return {
      ...baseProjectTransformer(project),
      links: project.wbsElement.links,
      descriptionBullets: project.wbsElement.descriptionBullets.map(baseDescriptionBulletTransformer),
      changes: project.wbsElement.changes.map((change) => ({
        changeId: change.changeId,
        changeRequestId: change.changeRequestId,
        changeRequestIdentifier: change.changeRequest.identifier,
        detail: change.detail,
        dateImplemented: change.dateImplemented,
        implementer: baseUserTransformer(change.implementer)
      })),
      workPackages: project.workPackages.map((wp) => ({
        ...baseWorkPackageTransformer(wp),
        blocking: wp.wbsElement.blocking.map(({ wbsElement }) => wbsNumOf(wbsElement)),
        events: wp.events.map((event) =>
          designReviewMarkerTransformer(event, `${project.wbsElement.name} - ${wp.wbsElement.name}`)
        ),
        blockedBy: wp.blockedBy.map((blocker) => ({ wbsNum: wbsNumOf(blocker), name: blocker.name })),
        descriptionBullets: wp.wbsElement.descriptionBullets.map((bullet) => ({
          id: bullet.descriptionId,
          detail: bullet.detail,
          type: bullet.descriptionBulletType.name
        }))
      })),
      isFavorited: project.favoritedBy.length > 0,
      isOnProjectTeam: project.teams.some(
        (team) => team.headId === userId || team.leads.length > 0 || team.members.length > 0
      )
    };
  }

  /**
   * Looks up a project for validation: it must be a project wbs number, exist in the organization, and not be deleted
   * @param wbsNumber the wbs number of the project
   * @param organization the organization the user is currently in
   * @returns the project's ids, its organization, and its teams' members, for permission checks
   */
  static async getSingleProjectWithQueryArgs(wbsNumber: WbsNumber, organization: Organization) {
    if (!isProjectWbs(wbsNumber)) throw new HttpException(400, `${wbsPipe(wbsNumber)} is not a valid project WBS #!`);

    const { carNumber, projectNumber, workPackageNumber } = wbsNumber;

    const wbsElement = await prisma.wBS_Element.findUnique({
      where: {
        wbsNumber: {
          carNumber,
          projectNumber,
          workPackageNumber,
          organizationId: organization.organizationId
        }
      },
      select: {
        dateDeleted: true,
        project: {
          select: {
            projectId: true,
            wbsElementId: true,
            // permission checks run against the organization the project is in, not the one the request names
            wbsElement: { select: { organizationId: true, organization: true } },
            teams: {
              select: {
                teamId: true,
                headId: true,
                leads: { select: { userId: true } },
                members: { select: { userId: true } }
              }
            }
          }
        }
      }
    });

    const project = wbsElement?.project;

    if (!project) throw new NotFoundException('Project', wbsPipe(wbsNumber));
    if (wbsElement.dateDeleted) throw new DeletedException('Project', project.projectId);

    return project;
  }

  /**
   * Create a new project with the given information.
   * @param user the user creating the project
   * @param crId the change request id being used to create the project
   * @param carNumber the car number of the new project
   * @param name the name of the new project
   * @param summary the summary of the new project
   * @param teamIds the ids of the teams that the new project will be assigned to
   * @param budget the new budget of the project
   * @param linkCreateArgs the link create args
   * @param summary the new summary of the project
   * @param descriptionBullets the new description bullets of the project
   * @param leadId the new lead of the project
   * @param managerId the new manager of the project
   * @param organizationId the id of the organization the user is currently in
   * @param tx the transaction to run in when applying a change request; a direct create starts its own
   * @returns the created project; the create form reads its wbs number to add the work packages
   * @throws if the user doesn't have permission or if the change request is invalid
   */
  static async createProject(
    user: User,
    crId: string | null,
    carNumber: number,
    name: string,
    summary: string,
    teamIds: string[],
    budget: number | null,
    linkCreateArgs: LinkCreateArgs[] | null,
    descriptionBullets: DescriptionBulletPreview[],
    leadId: string | null,
    managerId: string | null,
    organization: Organization,
    tx?: PrismaTransactionClient
  ): Promise<BaseProject> {
    // a direct create gets its own transaction, so the project and everything set on it save together
    if (!tx) {
      return prisma.$transaction((newTx) =>
        ProjectsService.createProject(
          user,
          crId,
          carNumber,
          name,
          summary,
          teamIds,
          budget,
          linkCreateArgs,
          descriptionBullets,
          leadId,
          managerId,
          organization,
          newTx
        )
      );
    }
    const { userId } = user;
    if (await userHasPermission(userId, organization.organizationId, isGuest))
      throw new AccessDeniedGuestException('create projects');

    if (crId) {
      await validateChangeRequestAccepted(crId, tx);
    }

    if (teamIds.length > 0) {
      for (const teamId of teamIds) {
        const team = await prisma.team.findUnique({ where: { teamId } });
        if (!team) throw new NotFoundException('Team', teamId);
        if (team.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team');
      }
    }

    const carWbs = await tx.wBS_Element.findUnique({
      where: {
        wbsNumber: { carNumber, projectNumber: 0, workPackageNumber: 0, organizationId: organization.organizationId }
      },
      include: { car: true }
    });
    if (!carWbs?.car) throw new NotFoundException('Car', carNumber);

    const maxProjectNumber: number = await getHighestProjectNumber(carNumber);

    const changes: Prisma.ChangeCreateManyWbsElementInput[] = crId
      ? [
          {
            changeRequestId: crId,
            implementerId: user.userId,
            detail: 'New Project Created'
          }
        ]
      : [];

    // create the wbs element and project as well as the associated change
    const createdWbsElement = await tx.wBS_Element.create({
      data: {
        carNumber,
        projectNumber: maxProjectNumber + 1,
        workPackageNumber: 0,
        name,
        project: {
          create: {
            summary,
            teams: {
              connect: teamIds.map((teamId) => ({ teamId }))
            },
            carId: carWbs.car.carId
          }
        },
        changes: { createMany: { data: changes } },
        organizationId: carWbs.organizationId
      },
      select: { wbsElementId: true, project: { select: { projectId: true } } }
    });

    const { wbsElementId, project: createdProject } = createdWbsElement;
    if (!createdProject) {
      throw new NotFoundException('Project', wbsElementId);
    }

    // Project has been created, so create the changes and add other details (like budget, project manager id, etc)
    await updateProjectAndCreateChanges(
      createdProject.projectId,
      crId,
      userId,
      name,
      budget,
      summary,
      descriptionBullets,
      linkCreateArgs,
      leadId,
      managerId,
      organization.organizationId,
      tx
    );

    // read back after the lead, manager, and budget are set
    const project = await tx.project.findUniqueOrThrow({
      where: { projectId: createdProject.projectId },
      ...getBaseProjectQueryArgs()
    });
    return baseProjectTransformer(project);
  }

  /**
   * Edits the given project with the given information.
   * @param user the user editing the project
   * @param projectId the id of the project to edit
   * @param crId the id of the approved change request being applied, or null for a direct edit
   * @param name the new name of the project
   * @param budget the new budget of the project
   * @param summary the new summary of the project
   * @param newDescriptionBullets the new description bullets of the project
   * @param linkCreateArgs the new links of the project
   * @param leadId the new lead of the project
   * @param managerId the new manager of the project
   * @param organizationId the id of the organization the user is currently in
   * @param tx the transaction to run in when applying a change request; a direct edit starts its own
   */
  static async editProject(
    user: User,
    projectId: string,
    crId: string | null,
    name: string,
    budget: number,
    summary: string,
    newDescriptionBullets: DescriptionBulletPreview[],
    linkCreateArgs: LinkCreateArgs[],
    leadId: string | null,
    managerId: string | null,
    organization: Organization,
    tx?: PrismaTransactionClient
  ): Promise<void> {
    // a direct edit gets its own transaction, so the minor-edit CR, the edit, and its changes save together
    if (!tx) {
      return prisma.$transaction((newTx) =>
        ProjectsService.editProject(
          user,
          projectId,
          crId,
          name,
          budget,
          summary,
          newDescriptionBullets,
          linkCreateArgs,
          leadId,
          managerId,
          organization,
          newTx
        )
      );
    }
    const { userId } = user;
    if (await userHasPermission(userId, organization.organizationId, isGuest))
      throw new AccessDeniedGuestException('edit projects');

    // get the original project so we can compare things
    const originalProject = await tx.project.findUnique({
      where: { projectId },
      select: {
        projectId: true,
        wbsElementId: true,
        budget: true,
        wbsElement: {
          select: {
            dateDeleted: true,
            organizationId: true,
            descriptionBullets: {
              where: { dateDeleted: null },
              select: { descriptionId: true, detail: true }
            }
          }
        }
      }
    });

    // if it doesn't exist we error
    if (!originalProject) throw new NotFoundException('Project', projectId);
    if (originalProject.wbsElement.dateDeleted) throw new DeletedException('Project', projectId);
    if (originalProject.wbsElement.organizationId !== organization.organizationId)
      throw new InvalidOrganizationException('Project');

    // only budget and description bullet changes require a change request
    const needsReview = projectEditNeedsReview(
      originalProject.budget,
      budget,
      originalProject.wbsElement.descriptionBullets.map((bullet) => ({
        id: bullet.descriptionId,
        detail: bullet.detail
      })),
      newDescriptionBullets.map((bullet) => ({ id: bullet.id, detail: bullet.detail }))
    );

    if (needsReview) {
      if (!crId) throw new HttpException(400, 'This edit requires an accepted change request');
      await validateChangeRequestAccepted(crId, tx);
    }

    // work out the changes before creating a minor-edit CR, so an edit that changes nothing doesn't create one
    const projectChanges = await getProjectChanges(
      originalProject.projectId,
      crId ?? PENDING_CHANGE_REQUEST_ID,
      userId,
      name,
      budget,
      summary,
      newDescriptionBullets,
      linkCreateArgs,
      leadId,
      managerId,
      organization.organizationId,
      tx
    );

    // a direct edit that changes nothing has nothing to save or record
    if (!crId && projectChanges.changes.length === 0) return;

    // CR approval passes the approved CR's id; a direct edit gets its own auto-approved change request
    // so it still shows up in change history
    const changeRequestId =
      crId ?? (await createNonMeaningfulChangeRequest(user, originalProject.wbsElementId, organization.organizationId, tx));

    await applyProjectChanges(
      projectChanges,
      changeRequestId,
      userId,
      name,
      budget,
      summary,
      leadId,
      managerId,
      organization.organizationId,
      tx
    );
  }

  /**
   * Replaces the project's teams with the given list of teams.
   *
   * @param user the user editing the teams
   * @param wbsNumber the wbsNumber of the project
   * @param teamIds the ids of the teams the project should be assigned to
   * @param organization the organization the user is currently in
   * @throws if the project isn't found, any team isn't found or is in another organization, or the user doesn't have access
   */
  static async editProjectTeams(
    user: User,
    wbsNumber: WbsNumber,
    teamIds: string[],
    organization: Organization
  ): Promise<void> {
    if (!(await userHasPermission(user.userId, organization.organizationId, isAdmin))) {
      throw new AccessDeniedAdminOnlyException('edit project teams');
    }

    if (!isProjectWbs(wbsNumber)) throw new HttpException(400, `${wbsPipe(wbsNumber)} is not a valid project WBS #!`);

    const { carNumber, projectNumber, workPackageNumber } = wbsNumber;

    const wbsElement = await prisma.wBS_Element.findUnique({
      where: {
        wbsNumber: { carNumber, projectNumber, workPackageNumber, organizationId: organization.organizationId }
      },
      select: {
        dateDeleted: true,
        project: {
          select: {
            projectId: true
          }
        }
      }
    });

    const project = wbsElement?.project;
    if (!project) throw new NotFoundException('Project', wbsPipe(wbsNumber));
    if (wbsElement.dateDeleted) throw new DeletedException('Project', project.projectId);

    const uniqueTeamIds = [...new Set(teamIds)];

    const teams = await prisma.team.findMany({
      where: { teamId: { in: uniqueTeamIds }, organizationId: organization.organizationId },
      select: { teamId: true }
    });

    const missingTeamId = uniqueTeamIds.find((teamId) => !teams.some((team) => team.teamId === teamId));
    if (missingTeamId) throw new NotFoundException('Team', missingTeamId);

    await prisma.project.update({
      where: { projectId: project.projectId },
      data: { teams: { set: uniqueTeamIds.map((teamId) => ({ teamId })) } },
      select: { projectId: true }
    });
  }
  /**
   * Adds or removes the given team to the projects teams depending if it is already assigned to the project or not.
   *
   * @param user the user doing the setting
   * @param wbsNumber the wbsNumber of the project
   * @param teamId the teamId to assign the project to
   * @param organizationId the id of the organization the user is currently in
   * @throws if the project isn't found, the team isn't found, or the user doesn't have access
   */
  static async setProjectTeam(user: User, wbsNumber: WbsNumber, teamId: string, organization: Organization): Promise<void> {
    if (!isProjectWbs(wbsNumber)) throw new HttpException(400, `${wbsPipe(wbsNumber)} is not a valid project WBS #!`);

    // find the associated project
    const project = await ProjectsService.getSingleProjectWithQueryArgs(wbsNumber, organization);

    const team = await prisma.team.findUnique({ where: { teamId } });
    if (!team) throw new NotFoundException('Team', teamId);
    if (team.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team');

    // check for user and user permission (admin, app admin, or leader of the team)
    if (!(await userHasPermission(user.userId, organization.organizationId, isAdmin)) && user.userId !== team.headId) {
      throw new AccessDeniedAdminOnlyException('set project teams');
    }

    // check if the team is already assigned to the project if it is we remove it, otherwise we add it. We do this to toggle the team
    if (project.teams.some((currTeam) => currTeam.teamId === teamId)) {
      await prisma.project.update({
        where: { projectId: project.projectId },
        data: {
          teams: {
            disconnect: {
              teamId
            }
          }
        }
      });
    } else {
      await prisma.project.update({
        where: { projectId: project.projectId },
        data: {
          teams: {
            connect: {
              teamId
            }
          }
        }
      });
    }
  }

  /**
   * Delete the the project in the database along with all its dependencies.
   * @param user the user who is trying to delete the project
   * @param wbsNumber the wbsNumber of the project
   * @param organizationId the id of the organization the user is currently in
   * @throws if the wbs number does not correspond to a project, the user trying to
   * delete the project is not admin/app-admin, or the project is not found.
   */
  static async deleteProject(user: User, wbsNumber: WbsNumber, organization: Organization): Promise<void> {
    if (!(await userHasPermission(user.userId, organization.organizationId, isAdmin))) {
      throw new AccessDeniedAdminOnlyException('delete projects');
    }

    const project = await ProjectsService.getSingleProjectWithQueryArgs(wbsNumber, organization);

    const { projectId, wbsElementId } = project;

    const dateDeleted: Date = new Date();
    const deletedByUserId = user.userId;

    await prisma.project.update({
      where: {
        projectId
      },
      data: {
        wbsElement: {
          update: {
            dateDeleted,
            deletedByUserId,
            changeRequests: {
              updateMany: {
                where: { wbsElementId },
                data: { dateDeleted, deletedByUserId }
              }
            },
            descriptionBullets: {
              updateMany: {
                where: {
                  wbsElementId
                },
                data: {
                  dateDeleted
                }
              }
            }
          }
        }
      },
      select: { projectId: true }
    });

    // need to delete each of the project's work packages as well
    const workPackages = await prisma.work_Package.findMany({
      where: { projectId },
      select: { wbsElement: { select: { carNumber: true, projectNumber: true, workPackageNumber: true } } }
    });

    await Promise.all(
      workPackages.map(
        async (workPackage) =>
          await WorkPackagesService.deleteWorkPackage(user, wbsNumOf(workPackage.wbsElement), organization)
      )
    );
  }

  /**
   * Toggles a user's favorite status on a projects
   * @param wbsNumber the project wbs number to be favorited/unfavorited
   * @param user the user who is favoriting/unfavoriting the project
   * @param organizationId the id of the organization the user is currently in
   * @throws if the project wbs doesn't exist or is not corresponding to a project
   */
  static async toggleFavorite(wbsNumber: WbsNumber, user: User, organization: Organization): Promise<void> {
    const project = await ProjectsService.getSingleProjectWithQueryArgs(wbsNumber, organization);

    const favorited =
      (await prisma.project.count({
        where: { projectId: project.projectId, favoritedBy: { some: { userId: user.userId } } }
      })) > 0;

    favorited
      ? await prisma.user.update({
          where: { userId: user.userId },
          data: {
            favoriteProjects: {
              disconnect: {
                projectId: project.projectId
              }
            }
          }
        })
      : await prisma.user.update({
          where: { userId: user.userId },
          data: {
            favoriteProjects: {
              connect: {
                projectId: project.projectId
              }
            }
          }
        });
  }

  /**
   * Gets all the link types in the users organization
   * @param organizationId The organization the user is currently in
   * @returns all the link types in the users organization
   */
  static async getAllLinkTypes(organization: Organization): Promise<LinkType[]> {
    return await prisma.link_Type.findMany({
      where: {
        organizationId: organization.organizationId
      }
    });
  }

  /**
   * Creates a new LinkType with the given information
   *
   * @param name the name of the new LinkType
   * @param iconName the name of the icon for the new LinkType
   * @param required is the new LinkType required
   * @param user the user who is creating the new LinkType
   * @param orgainzationId the organization the link type is being created for
   * @param isOnGuestHomePage whether the LinkType shows on the guest home page
   * @param isOnNewMemberDashboard whether the LinkType shows on the new member dashboard
   * @param isOnOnboardingDashboard whether the LinkType shows on the onboarding checklist page
   * @throws AccessDeniedException if the submitter of the request is not an admin
   * @throws HttpException if a LinkType of the given name already exists
   * @returns the created LinkType
   */
  static async createLinkType(
    user: User,
    name: string,
    iconName: string,
    required: boolean,
    organization: Organization,
    isOnGuestHomePage: boolean,
    isOnNewMemberDashboard: boolean,
    isOnOnboardingDashboard: boolean
  ): Promise<LinkType> {
    if (!(await userHasPermission(user.userId, organization.organizationId, isAdmin)))
      throw new AccessDeniedException('Only admins can create link types');

    const existingLinkType = await prisma.link_Type.findUnique({
      where: { uniqueLinkType: { name, organizationId: organization.organizationId } }
    });

    if (existingLinkType) throw new HttpException(400, 'LinkType with that name already exists in this organization.');

    const linkType = await prisma.link_Type.create({
      data: {
        name,
        creatorId: user.userId,
        iconName,
        required,
        organizationId: organization.organizationId,
        isOnGuestHomePage,
        isOnNewMemberDashboard,
        isOnOnboardingDashboard
      }
    });

    return linkType;
  }

  /**
   * Updates the linkType's name, iconName, or required.
   * @param linkName the name of the linkType being editted
   * @param iconName the new iconName
   * @param required the new required status
   * @param submitter user requesting the edit
   * @param organizationId the organization the user is currently in
   * @param isOnGuestHomePage whether the LinkType shows on the guest home page
   * @param isOnNewMemberDashboard whether the LinkType shows on the new member dashboard
   * @param isOnOnboardingDashboard whether the LinkType shows on the onboarding checklist page
   * @param newName the new name of the linkType, if being renamed
   * @returns the updated linkType
   */
  static async editLinkType(
    linkName: string,
    iconName: string,
    required: boolean,
    submitter: User,
    organization: Organization,
    isOnGuestHomePage: boolean,
    isOnNewMemberDashboard: boolean,
    isOnOnboardingDashboard: boolean,
    newName?: string
  ): Promise<LinkType> {
    if (!(await userHasPermission(submitter.userId, organization.organizationId, isAdmin)))
      throw new AccessDeniedException('Only an admin can update the linkType');

    // check if the linkType we are trying to update exists
    const linkType = await prisma.link_Type.findUnique({
      where: {
        uniqueLinkType: {
          name: linkName,
          organizationId: organization.organizationId
        }
      }
    });

    if (!linkType) throw new NotFoundException('Link Type', linkName);

    // If attempting to rename, ensure new name does not conflict with an existing LinkType
    if (newName && newName !== linkName) {
      const existingWithNewName = await prisma.link_Type.findUnique({
        where: {
          uniqueLinkType: {
            name: newName,
            organizationId: organization.organizationId
          }
        }
      });

      if (existingWithNewName) throw new HttpException(400, 'LinkType with that name already exists in this organization.');
    }

    // update the LinkType
    const linkTypeUpdated = await prisma.link_Type.update({
      where: { id: linkType.id },
      data: {
        name: newName && newName ? newName : linkName,
        iconName,
        required,
        isOnGuestHomePage,
        isOnNewMemberDashboard,
        isOnOnboardingDashboard
      }
    });
    return linkTypeUpdated;
  }
  /**
   * Sets an abbreviation for this project
   * @param wbsNum the project
   * @param user the user making the change
   * @param organization the organization
   * @param abbreviation the new abbreviation
   */
  static async setAbbreviation(
    wbsNum: WbsNumber,
    user: User,
    organization: Organization,
    abbreviation: string
  ): Promise<void> {
    const project = await ProjectsService.getSingleProjectWithQueryArgs(wbsNum, organization);

    if (!project) throw new NotFoundException('Project', wbsPipe(wbsNum));

    if (!(await userHasPermission(user.userId, organization.organizationId, isAdmin))) {
      throw new AccessDeniedAdminOnlyException('set abbreviation');
    }

    await prisma.project.update({
      where: { projectId: project.projectId },
      data: { abbreviation },
      select: { projectId: true }
    });
  }

  /**
   * Removes the abbreviation from a given project
   * @param wbsNum the project
   * @param user the user making the change
   * @param organization the organization
   */
  static async deleteAbbreviation(wbsNum: WbsNumber, user: User, organization: Organization): Promise<void> {
    const project = await ProjectsService.getSingleProjectWithQueryArgs(wbsNum, organization);

    if (!project) throw new NotFoundException('Project', wbsPipe(wbsNum));

    if (!(await userHasPermission(user.userId, organization.organizationId, isAdmin))) {
      throw new AccessDeniedAdminOnlyException('delete abbreviation');
    }

    await prisma.project.update({
      where: { projectId: project.projectId },
      data: {
        abbreviation: null
      }
    });
  }
}
