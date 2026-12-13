import {
  isAdmin,
  isHead,
  TeamDropdownItem,
  Team,
  TeamPreview,
  TeamType,
  TeamJoinRequest,
  TeamWithProjects,
  TeamNamePreview,
  User,
  WbsElementStatus,
  RoleEnum
} from 'shared';
import { Organization } from '@prisma/client';
import prisma from '../prisma/prisma.js';
import { getTeamDropdownQueryArgs } from '../prisma-query-args/dropdown.query-args.js';
import { teamDropdownTransformer } from '../transformers/dropdown.transformer.js';
import { calculateProjectStatus } from '../utils/projects.utils.js';
import teamTransformer, {
  teamBaseTransformer,
  teamPreviewTransformer,
  teamJoinRequestTransformer,
  teamWithProjectsTransformer
} from '../transformers/teams.transformer.js';
import {
  NotFoundException,
  AccessDeniedException,
  HttpException,
  DeletedException,
  AccessDeniedAdminOnlyException,
  InvalidOrganizationException
} from '../utils/errors.utils.js';
import { getPrismaQueryUserIds, getUsers, userHasPermission } from '../utils/users.utils.js';
import { sendTeamJoinRequestNotification, sendTeamJoinRequestReviewedNotification } from '../utils/slack.utils.js';
import { isUnderWordCount } from 'shared';
import { removeUsersFromList } from '../utils/teams.utils.js';
import {
  getTeamBaseQueryArgs,
  getTeamJoinRequestQueryArgs,
  getTeamPreviewQueryArgs,
  getTeamQueryArgs,
  getTeamWithProjectsQueryArgs
} from '../prisma-query-args/teams.query-args.js';
import { uploadFile } from '../utils/google-integration.utils.js';
import { teamTypeTransformer } from '../transformers/team-types.transformer.js';
import { TeamBase } from '../../../shared/src/types/team-types.js';

export default class TeamsService {
  static async getAllTeamPreviews(organization: Organization): Promise<TeamBase[]> {
    const teams = await prisma.team.findMany({
      where: { dateArchived: null, organizationId: organization.organizationId },
      ...getTeamBaseQueryArgs()
    });
    return teams.map(teamBaseTransformer);
  }

  /**
   * Gets a minimal list of teams for use in dropdowns (id + name only).
   * @param organization the organization the user is in
   * @returns the teams for a dropdown
   */
  static async getAllTeamsDropdown(organization: Organization): Promise<TeamDropdownItem[]> {
    const teams = await prisma.team.findMany({
      where: { dateArchived: null, organizationId: organization.organizationId },
      orderBy: { teamName: 'asc' },
      ...getTeamDropdownQueryArgs()
    });
    return teams.map(teamDropdownTransformer);
  }

  /**
   * Gets all teams (archived teams are not included)
   * @param organizationId The organization the user is currently in
   * @returns a list of teams
   */
  static async getAllTeams(organization: Organization): Promise<TeamPreview[]> {
    const teams = await prisma.team.findMany({
      where: { dateArchived: null, organizationId: organization.organizationId },
      ...getTeamPreviewQueryArgs(organization.organizationId)
    });
    return teams.map(teamPreviewTransformer);
  }

  /**
   * Gets all archived teams
   * @param organizationId The organization the user is currently in
   * @returns a list of teams
   */
  static async getAllArchivedTeams(organization: Organization): Promise<TeamPreview[]> {
    const teams = await prisma.team.findMany({
      where: { dateArchived: { not: null }, organizationId: organization.organizationId },
      ...getTeamPreviewQueryArgs(organization.organizationId)
    });
    return teams.map(teamPreviewTransformer);
  }

  /**
   * Gets all active or archived teams along with the name and wbs number of each of their projects
   * @param organization The organization the user is currently in
   * @param archived whether to get archived teams instead of active teams
   * @returns a list of teams with their project previews
   */
  static async getAllTeamsWithProjects(organization: Organization): Promise<TeamWithProjects[]> {
    const teams = await prisma.team.findMany({
      where: { organizationId: organization.organizationId },
      ...getTeamWithProjectsQueryArgs()
    });
    return teams.map(teamWithProjectsTransformer);
  }

  /**
   * Gets a team with the given id
   * @param teamId - id of team to retrieve
   * @param organizationId The organization the user is currently in
   * @returns a team
   * @throws if the team is not found in the db
   */
  static async getSingleTeam(teamId: string, organization: Organization): Promise<Team> {
    const team = await prisma.team.findUnique({
      where: { teamId },
      ...getTeamQueryArgs(organization.organizationId)
    });

    if (!team) {
      throw new NotFoundException('Team', teamId);
    }
    if (team.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team');

    return teamTransformer(team);
  }

  static async getUsersTeams(user: User, organization: Organization): Promise<TeamNamePreview[]> {
    return prisma.team.findMany({
      where: {
        organizationId: organization.organizationId,
        dateArchived: null,
        OR: [
          { headId: user.userId },
          { leads: { some: { userId: user.userId } } },
          { members: { some: { userId: user.userId } } }
        ]
      },
      ...getTeamDropdownQueryArgs()
    });
  }

  /**
   * Update the given teamId's team's members
   * @param submitter a user who's making this request
   * @param teamId a id of team to be updated
   * @param userIds a array of user Ids that replaces team's old members
   * @param organizationId The organization the user is currently in
   * @returns a updated team
   * @throws if the team is not found, the submitter has no priviledge, the team is archived, or any user from the given userIds does not exist
   */
  static async setTeamMembers(
    submitter: User,
    teamId: string,
    userIds: string[],
    organization: Organization
  ): Promise<Team> {
    // find and verify the given teamId exist
    const team = await TeamsService.getSingleTeam(teamId, organization);
    if (team.dateArchived) throw new HttpException(400, 'Cannot edit the members of an archived team');

    const isTeamLead = team.leads.some((lead) => lead.userId === submitter.userId);

    if (
      !(await userHasPermission(submitter.userId, organization.organizationId, isAdmin)) &&
      submitter.userId !== team.head.userId &&
      !isTeamLead
    )
      throw new AccessDeniedException('you must be an admin, the team head, or a team lead to update the members!');

    // this throws if any of the users aren't found
    const users = await getUsers(userIds);

    if (users.map((user) => user.userId).includes(team.head.userId))
      throw new HttpException(400, 'team head cannot be a member!');

    // if the new members array includes a current lead on that team, that member will be deleted as a lead of that team
    const newTeamLeads = removeUsersFromList(team.leads, users);

    const updateTeam = await prisma.team.update({
      where: {
        teamId
      },
      data: {
        members: {
          set: getPrismaQueryUserIds(users)
        },
        leads: {
          set: getPrismaQueryUserIds(newTeamLeads)
        }
      },
      ...getTeamQueryArgs(organization.organizationId)
    });

    return teamTransformer(updateTeam);
  }

  /**
   * Changes the description of the given team to be the new description
   * @param user The user who is editing the description
   * @param teamId The id for the team that is being edited
   * @param newDescription the new description for the team
   * @param organizationId The organization the user is currently in
   * @returns The team with the new description
   */
  static async editDescription(
    user: User,
    teamId: string,
    newDescription: string,
    organization: Organization
  ): Promise<Team> {
    if (!isUnderWordCount(newDescription, 300)) throw new HttpException(400, 'Description must be less than 300 words');

    const team = await TeamsService.getSingleTeam(teamId, organization);
    if (team.dateArchived) throw new HttpException(400, 'Cannot edit the description of an archived team');

    if (!((await userHasPermission(user.userId, organization.organizationId, isAdmin)) || user.userId === team.head.userId))
      throw new AccessDeniedException('you must be an admin or the team head to update the members!');

    const updateTeam = await prisma.team.update({
      where: { teamId },
      data: {
        description: newDescription
      },
      ...getTeamQueryArgs(organization.organizationId)
    });

    return teamTransformer(updateTeam);
  }

  /**
   * Updates the slack id of a given team
   * @param updater the user updating
   * @param organization the organizaiton
   * @param teamId the id of the team
   * @param slackId the new slack id
   * @returns a preview of the updated team
   */
  static async editSlackId(updater: User, organization: Organization, teamId: string, slackId: string) {
    const team = await TeamsService.getSingleTeam(teamId, organization);
    if (team.dateArchived) throw new HttpException(400, 'Cannot edit the slack id of an archived team');

    if (
      !(
        (await userHasPermission(updater.userId, organization.organizationId, isAdmin)) ||
        updater.userId === team.head.userId
      )
    )
      throw new AccessDeniedException('you must be an admin or the team head to update the slack id!');

    const updatedTeam = await prisma.team.update({
      where: { teamId },
      data: {
        slackId
      },
      ...getTeamPreviewQueryArgs(organization.organizationId)
    });

    return teamPreviewTransformer(updatedTeam);
  }

  /**
   * Update the team's head of the given team to the given user
   * @param submitter The submitter of this request
   * @param teamId The id for the team that is being edited
   * @param userId The user to be the new team's head
   * @param organizationId The organization the user is currently in
   * @returns The team with the new head
   * @throws if the team is not found, the submitter has no privilege, the team is archived, or any user from the given userIds does not exist
   */
  static async setTeamHead(submitter: User, teamId: string, userId: string, organization: Organization): Promise<Team> {
    const team = await TeamsService.getSingleTeam(teamId, organization);
    if (team.dateArchived) throw new HttpException(400, 'Cannot edit the head of an archived team');

    if (
      !(await userHasPermission(submitter.userId, organization.organizationId, isAdmin)) &&
      submitter.userId !== team.head.userId
    )
      throw new AccessDeniedException('You must be an admin or the head to update the head!');

    const newHead = await prisma.user.findUnique({
      where: { userId }
    });

    if (!newHead) throw new NotFoundException('User', userId);

    // If the new head is a current member on the team, remove them as a member
    const newTeamMembers = removeUsersFromList(team.members, [newHead]);

    // If the new head is a current lead on the team, remove them as a lead
    const newTeamLeads = removeUsersFromList(team.leads, [newHead]);

    if (!newHead) throw new NotFoundException('User', userId);
    if (!(await userHasPermission(newHead.userId, organization.organizationId, isHead)))
      throw new AccessDeniedException('The team head must be at least a head');

    const updateTeam = await prisma.team.update({
      where: { teamId },
      data: {
        head: {
          connect: { userId }
        },
        members: {
          set: getPrismaQueryUserIds(newTeamMembers)
        },
        leads: {
          set: getPrismaQueryUserIds(newTeamLeads)
        }
      },
      ...getTeamQueryArgs(organization.organizationId)
    });
    return teamTransformer(updateTeam);
  }

  /**
   * Hard deletes the team with the given teamId
   * @param deleter the user submitting this request
   * @param teamId the id of the team to be deleted
   * @param organizationId The organization the user is currently in
   */
  static async deleteTeam(deleter: User, teamId: string, organization: Organization): Promise<void> {
    if (!(await userHasPermission(deleter.userId, organization.organizationId, isAdmin)))
      throw new AccessDeniedAdminOnlyException('delete teams');

    const team = await prisma.team.findUnique({ where: { teamId }, ...getTeamQueryArgs(organization.organizationId) });

    if (!team) throw new NotFoundException('Team', teamId);

    const hasJoinRequests = await prisma.team_Join_Request.findFirst({ where: { teamId } });
    if (hasJoinRequests) {
      throw new HttpException(400, 'Cannot delete a team with existing join requests');
    }

    await prisma.team.delete({ where: { teamId } });
  }

  /**
   * Creates a new team in the database
   * @param submitter The submitter who is trying to create a new team
   * @param teamName the name of the new team
   * @param headId the id of the user who will be the head on the new team
   * @param slackId the slack id for the slack channel for the team
   * @param description a short description of the team (must be less than 300 words)
   * @param isFinanceTeam whether the team is the finance team
   * @param isOperationsTeam whether the team is the operations team
   * @param organizationId The organization the user is currently in
   * @returns The newly created team
   */
  static async createTeam(
    submitter: User,
    teamName: string,
    headId: string,
    slackId: string,
    description: string,
    isFinanceTeam: boolean,
    isOperationsTeam: boolean,
    organization: Organization
  ): Promise<Team> {
    if (!(await userHasPermission(submitter.userId, organization.organizationId, isAdmin))) {
      throw new AccessDeniedException('You must be an admin or higher to create a new team!');
    }

    if (!isUnderWordCount(description, 300)) throw new HttpException(400, 'Description must be less than 300 words');

    const newHead = await prisma.user.findUnique({
      where: { userId: headId }
    });

    if (!newHead) throw new NotFoundException('User', headId);
    if (!(await userHasPermission(newHead.userId, organization.organizationId, isHead)))
      throw new HttpException(400, 'The team head must be at least a head');

    const duplicateName = await prisma.team.findFirst({
      where: { teamName, organizationId: organization.organizationId }
    });

    if (duplicateName) throw new HttpException(400, 'The new team name must not be the name of another team');

    const financeTeam = await prisma.team.findFirst({
      where: { financeTeam: true, organizationId: organization.organizationId }
    });

    if (isFinanceTeam && financeTeam) throw new HttpException(400, 'There can only be one finance team in an organization');

    if (isOperationsTeam) {
      const operationsTeam = await prisma.team.findFirst({
        where: { operationsTeam: true, organizationId: organization.organizationId }
      });

      if (isOperationsTeam && operationsTeam)
        throw new HttpException(400, 'There can only be one operations team in an organization');
    }

    const createdTeam = await prisma.team.create({
      data: {
        teamName,
        slackId,
        description,
        head: { connect: { userId: headId } },
        organization: { connect: { organizationId: organization.organizationId } },
        financeTeam: isFinanceTeam,
        operationsTeam: isOperationsTeam
      },
      ...getTeamQueryArgs(organization.organizationId)
    });

    return teamTransformer(createdTeam);
  }

  /**
   * Update the given teamId's team's leads
   * @param submitter a user who's making this request
   * @param teamId a id of team to be updated
   * @param userIds a array of user Ids that replaces team's old leads
   * @param organizationId The organization the user is currently in
   * @returns an updated team
   * @throws if the team is not found, the submitter has no privilege, the team is archived, or any user from the given userIds does not exist
   */
  static async setTeamLeads(submitter: User, teamId: string, userIds: string[], organization: Organization): Promise<Team> {
    const team = await TeamsService.getSingleTeam(teamId, organization);
    if (team.dateArchived) throw new HttpException(400, 'Cannot edit the leads of an archived team');

    if (
      !(await userHasPermission(submitter.userId, organization.organizationId, isAdmin)) &&
      submitter.userId !== team.head.userId
    ) {
      throw new AccessDeniedException('You must be an admin or the head to update the lead!');
    }

    const newLeads = await getUsers(userIds);

    if (newLeads.map((lead) => lead.userId).includes(team.head.userId)) {
      throw new HttpException(400, 'A lead cannot be the head of the team!');
    }

    // removes the new leads as current members of the given team (if they are current members of that team)
    const newTeamMembers = removeUsersFromList(team.members, newLeads);

    const updateTeam = await prisma.team.update({
      where: { teamId },
      data: {
        leads: {
          set: getPrismaQueryUserIds(newLeads)
        },
        members: {
          set: getPrismaQueryUserIds(newTeamMembers)
        }
      },
      ...getTeamQueryArgs(organization.organizationId)
    });

    return teamTransformer(updateTeam);
  }

  /**
   * Creates a request for the submitter to join the given team
   * @param submitter the user requesting to join the team
   * @param teamId the id of the team to request to join
   * @param organization the organization the team belongs to
   * @throws DeletedException if the team is archived
   * @throws HttpException if the submitter is already part of the team, or already has a pending request for it
   * @returns the created team join request
   */
  static async createTeamJoinRequest(submitter: User, teamId: string, organization: Organization): Promise<TeamJoinRequest> {
    const team = await TeamsService.getSingleTeam(teamId, organization);
    if (team.dateArchived) throw new DeletedException('Team', teamId);

    const isAlreadyOnTeam =
      team.head.userId === submitter.userId ||
      team.leads.some((lead) => lead.userId === submitter.userId) ||
      team.members.some((member) => member.userId === submitter.userId);
    if (isAlreadyOnTeam) throw new HttpException(400, 'You are already part of this team');

    const created = await prisma.$transaction(async (tx) => {
      // Serialize concurrent join-request submissions for this exact user+team pair so two
      // near-simultaneous requests (e.g. a double-click) can't both pass the "no existing
      // pending request" check before either has committed.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`team-join-request:${submitter.userId}:${teamId}`}))`;

      const existingPendingRequest = await tx.team_Join_Request.findFirst({
        where: { userId: submitter.userId, teamId, status: 'PENDING' }
      });
      if (existingPendingRequest) throw new HttpException(400, 'You already have a pending request to join this team');

      return tx.team_Join_Request.create({
        data: { userId: submitter.userId, teamId },
        ...getTeamJoinRequestQueryArgs(organization.organizationId)
      });
    });

    const transformed = teamJoinRequestTransformer(created);

    // best-effort: a Slack outage/rate-limit shouldn't make request creation look like it failed
    // when the request itself was already saved successfully
    try {
      await sendTeamJoinRequestNotification(transformed, team, organization);
    } catch (error: unknown) {
      console.error('Error sending team join request Slack notification:', error);
    }

    return transformed;
  }

  /**
   * Gets every team join request made by the given user, across all teams and statuses
   * @param user the user to get join requests for
   * @param organization the organization the user is in
   * @returns the user's team join requests, most recently requested first
   */
  static async getMyTeamJoinRequests(user: User, organization: Organization): Promise<TeamJoinRequest[]> {
    const requests = await prisma.team_Join_Request.findMany({
      where: { userId: user.userId, team: { organizationId: organization.organizationId } },
      ...getTeamJoinRequestQueryArgs(organization.organizationId),
      orderBy: { dateRequested: 'desc' }
    });

    return requests.map(teamJoinRequestTransformer);
  }

  /**
   * Gets the pending team join requests for a given team
   * @param teamId the id of the team to get pending join requests for
   * @param reviewer the user requesting to view the pending requests
   * @param organization the organization the team belongs to
   * @throws AccessDeniedException if the reviewer isn't an admin or the team head
   * @returns the team's pending join requests, oldest first
   */
  static async getPendingTeamJoinRequests(
    teamId: string,
    reviewer: User,
    organization: Organization
  ): Promise<TeamJoinRequest[]> {
    const team = await TeamsService.getSingleTeam(teamId, organization);
    await TeamsService.validateJoinRequestReviewer(reviewer, team, organization);

    const requests = await prisma.team_Join_Request.findMany({
      where: { teamId, status: 'PENDING' },
      ...getTeamJoinRequestQueryArgs(organization.organizationId),
      orderBy: { dateRequested: 'asc' }
    });

    return requests.map(teamJoinRequestTransformer);
  }

  /**
   * Approves or denies a pending team join request. Approving adds the requester to the team's members.
   * @param reviewer the user reviewing the request
   * @param teamJoinRequestId the id of the request being reviewed
   * @param approved whether the request is being approved or denied
   * @param denialReason an optional reason for denial, ignored if approved
   * @param organization the organization the request's team belongs to
   * @throws NotFoundException if the request doesn't exist
   * @throws InvalidOrganizationException if the request's team isn't in the given organization
   * @throws HttpException if the request has already been reviewed
   * @throws AccessDeniedException if the reviewer isn't an admin or the team head
   * @returns the updated team join request
   */
  static async reviewTeamJoinRequest(
    reviewer: User,
    teamJoinRequestId: string,
    approved: boolean,
    denialReason: string | undefined,
    organization: Organization
  ): Promise<TeamJoinRequest> {
    const request = await prisma.team_Join_Request.findUnique({
      where: { teamJoinRequestId },
      include: { team: true }
    });
    if (!request) throw new NotFoundException('Team Join Request', teamJoinRequestId);
    if (request.team.organizationId !== organization.organizationId) {
      throw new InvalidOrganizationException('Team Join Request');
    }
    if (request.status !== 'PENDING') throw new HttpException(400, 'This request has already been reviewed');

    const team = await TeamsService.getSingleTeam(request.teamId, organization);
    await TeamsService.validateJoinRequestReviewer(reviewer, team, organization);

    const updated = await prisma.$transaction(async (tx) => {
      // Re-check PENDING status atomically as part of the update to avoid a race where
      // two reviews are submitted concurrently and both pass the earlier status check.
      const updateResult = await tx.team_Join_Request.updateMany({
        where: { teamJoinRequestId, status: 'PENDING' },
        data: {
          status: approved ? 'APPROVED' : 'DENIED',
          reviewedByUserId: reviewer.userId,
          dateReviewed: new Date(),
          denialReason: approved ? null : denialReason
        }
      });

      if (updateResult.count === 0) {
        throw new HttpException(400, 'This request has already been reviewed');
      }

      if (approved) {
        await tx.team.update({
          where: { teamId: request.teamId },
          data: { members: { connect: { userId: request.userId } } }
        });

        // approval makes a guest a full member -- existing members/leadership/etc. keep their rank
        const requesterRole = await tx.role.findFirst({
          where: { userId: request.userId, organizationId: organization.organizationId }
        });
        if (!requesterRole || requesterRole.roleType === RoleEnum.GUEST) {
          await tx.role.upsert({
            where: { uniqueRole: { userId: request.userId, organizationId: organization.organizationId } },
            update: { roleType: RoleEnum.MEMBER },
            create: { userId: request.userId, organizationId: organization.organizationId, roleType: RoleEnum.MEMBER }
          });
        }
      }

      return tx.team_Join_Request.findUniqueOrThrow({
        where: { teamJoinRequestId },
        ...getTeamJoinRequestQueryArgs(organization.organizationId)
      });
    });

    const transformed = teamJoinRequestTransformer(updated);

    try {
      await sendTeamJoinRequestReviewedNotification(transformed, team, approved);
    } catch (error: unknown) {
      console.error('Error sending team join request reviewed Slack notification:', error);
    }

    return transformed;
  }

  /**
   * Validates that the given user is allowed to review join requests for the given team.
   * Only admins and the team head can review -- team leads cannot.
   * @param reviewer the user attempting to review a join request
   * @param team the team the join request is for
   * @param organization the organization the team belongs to
   * @throws AccessDeniedException if the reviewer isn't an admin or the team head
   */
  private static async validateJoinRequestReviewer(
    reviewer: User,
    team: { head: { userId: string } },
    organization: Organization
  ): Promise<void> {
    if (
      !(await userHasPermission(reviewer.userId, organization.organizationId, isAdmin)) &&
      reviewer.userId !== team.head.userId
    ) {
      throw new AccessDeniedException('you must be an admin or the team head to review join requests for this team');
    }
  }

  /**
   * Archives/unarchives a given team
   * @param submitter a user who's archiving the team
   * @param teamId a id of team to be updated
   * @param organizationId The organization the user is currently in
   * @returns the archived team
   * @throws if the team is not found, the submitter has no privilege, the team has any projects that are not complete
   */
  static async archiveTeam(submitter: User, teamId: string, organization: Organization): Promise<Team> {
    const team = await prisma.team.findUnique({
      where: { teamId },
      ...getTeamQueryArgs(organization.organizationId)
    });

    if (!team) throw new NotFoundException('Team', teamId);
    if (team.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team');

    if (!(await userHasPermission(submitter.userId, organization.organizationId, isAdmin)))
      throw new AccessDeniedException('You must be an admin or above to archive a team');

    if (team.projects.some((project) => calculateProjectStatus(project) !== WbsElementStatus.Complete))
      throw new HttpException(400, 'A team is not archivable if it has any active projects, or incomplete projects');

    const updateData = {
      dateArchived: team.dateArchived === null ? new Date() : null,
      userArchived: team.userArchivedId === null ? { connect: { userId: submitter.userId } } : { disconnect: true }
    };

    const updatedTeam = await prisma.team.update({
      where: { teamId },
      data: updateData,
      ...getTeamQueryArgs(organization.organizationId)
    });

    return teamTransformer(updatedTeam);
  }

  static async getMyTeamAsHead(user: User, organization: Organization): Promise<string | undefined> {
    const team = await prisma.team.findFirst({
      where: { headId: user.userId, organizationId: organization.organizationId },
      select: { teamId: true }
    });

    return team?.teamId;
  }

  /**
   * Creates a team type
   * @param submitter the user who is creating the team type
   * @param name the name of the team type
   * @param iconName the name of the icon
   * @param organizationId The organization the user is currently in
   * @returns the created team
   */
  static async createTeamType(
    submitter: User,
    name: string,
    iconName: string,
    description: string,
    organization: Organization
  ): Promise<TeamType> {
    if (!(await userHasPermission(submitter.userId, organization.organizationId, isAdmin))) {
      throw new AccessDeniedAdminOnlyException('create a team type');
    }

    const duplicateName = await prisma.team_Type.findUnique({
      where: { uniqueTeamType: { name, organizationId: organization.organizationId } }
    });

    if (duplicateName) {
      throw new HttpException(400, 'Cannot create a teamType with a name that already exists');
    }

    // const teamTypeCalendarId = await createCalendar(name); TODO Fix unauthorized_client error this is throwing
    const teamType = await prisma.team_Type.create({
      data: {
        name,
        iconName,
        description,
        organizationId: organization.organizationId,
        calendarId: null
      }
    });

    return teamTypeTransformer(teamType);
  }

  /**
   * Gets a team with the given id
   * @param teamTypeId - id of teamType to retrieve
   * @param organizationId The organization the user is currently in
   * @returns a teamType
   * @throws if the team is not found in the db
   */
  static async getSingleTeamType(teamTypeId: string, organization: Organization): Promise<TeamType> {
    const teamType = await prisma.team_Type.findUnique({
      where: { teamTypeId }
    });

    if (!teamType) throw new NotFoundException('Team Type', teamTypeId);
    if (teamType.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team Type');

    return teamTypeTransformer(teamType);
  }

  /**
   * Gets all the team types for the given organization
   * @param organizationId The organization the user is currently in
   * @returns all the team types for the given organization
   */
  static async getAllTeamTypes(organization: Organization): Promise<TeamType[]> {
    const teamTypes = await prisma.team_Type.findMany({
      where: { organizationId: organization.organizationId }
    });

    return teamTypes.map(teamTypeTransformer);
  }

  /**
   * Changes the description of the given teamType to be the new description
   * @param user The user who is editing the description
   * @param teamTypeId The id for the teamType that is being edited
   * @param name the new name for the team
   * @param iconName the new icon name for the team
   * @param description the new description for the team
   * @param imageFileId the new image for the team
   * @param organizationId The organization the user is currently in
   * @returns The team with the new description
   */
  static async editTeamType(
    user: User,
    teamTypeId: string,
    name: string,
    iconName: string,
    description: string,
    organization: Organization
  ): Promise<TeamType> {
    if (!isUnderWordCount(description, 300)) throw new HttpException(400, 'Description must be less than 300 words');

    if (!(await userHasPermission(user.userId, organization.organizationId, isAdmin)))
      throw new AccessDeniedException('you must be an admin to edit the team types description');

    const currentTeamType = await prisma.team_Type.findUnique({
      where: { teamTypeId }
    });

    if (!currentTeamType) {
      throw new NotFoundException('Team Type', teamTypeId);
    }

    const updatedTeamType = await prisma.team_Type.update({
      where: { teamTypeId },
      data: {
        name,
        iconName,
        description
      }
    });

    return teamTypeTransformer(updatedTeamType);
  }

  /**
   * Sets the teamType for a team
   * @param submitter the user who is setting the team type
   * @param teamId id of the team
   * @param teamTypeId id of the teamType
   * @param organizationId The organization the user is currently in
   * @returns the updated team with teamType
   */
  static async setTeamType(submitter: User, teamId: string, teamTypeId: string, organization: Organization): Promise<Team> {
    if (!(await userHasPermission(submitter.userId, organization.organizationId, isAdmin))) {
      throw new AccessDeniedAdminOnlyException('set a team type');
    }

    const teamType = await prisma.team_Type.findFirst({
      where: { teamTypeId }
    });

    if (!teamType) throw new NotFoundException('Team Type', teamTypeId);
    if (teamType.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team Type');

    const team = await prisma.team.findUnique({
      where: { teamId },
      ...getTeamQueryArgs(organization.organizationId)
    });

    if (!team) throw new NotFoundException('Team', teamId);
    if (team.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team');

    const updatedTeam = await prisma.team.update({
      where: { teamId },
      data: {
        teamType: {
          connect: { teamTypeId }
        }
      },
      ...getTeamQueryArgs(organization.organizationId)
    });

    return teamTransformer(updatedTeam);
  }

  /**
   * Deletes the Team Type with the given organization Id and Team_Type id
   * @param deleter a user who is making this request
   * @param teamTypeId the id of the Team Type to be deleted
   * @param organizationId the organization Id of the Team Type
   */
  static async deleteTeamType(deleter: User, teamTypeId: string, organization: Organization) {
    if (!(await userHasPermission(deleter.userId, organization.organizationId, isAdmin)))
      throw new AccessDeniedAdminOnlyException('only admins can delete team types');

    const teamType = await prisma.team_Type.findUnique({
      where: { teamTypeId }
    });

    if (!teamType) throw new NotFoundException('Team Type', teamTypeId);
    if (teamType.dateDeleted) throw new DeletedException('Team Type', teamTypeId);
    if (teamType.organizationId !== organization.organizationId) throw new InvalidOrganizationException('Team Type');

    await prisma.team_Type.update({
      where: { teamTypeId },
      data: { dateDeleted: new Date(), deletedById: deleter.userId }
    });

    return teamType;
  }

  /**
   * Adds the user to the team types onboarding list
   * @param submitter the user who is setting the onboarding team type
   * @param teamTypeId the id of the team type
   * @param organization the organization the user is currently in
   * @returns the updated team type
   */
  static async setOnboardingUser(submitter: User, teamTypeId: string, organization: Organization): Promise<TeamType> {
    const teamType = await prisma.team_Type.findUnique({
      where: { teamTypeId, organizationId: organization.organizationId },
      include: { usersOnboarding: true }
    });

    if (!teamType) throw new NotFoundException('Team Type', teamTypeId);

    // if the user is in any onboarding team type, remove them
    await prisma.user.update({
      where: { userId: submitter.userId },
      data: {
        onboardingTeamTypes: {
          set: []
        }
      }
    });

    const updatedTeamType = await prisma.team_Type.update({
      where: { teamTypeId },
      data: {
        usersOnboarding: { connect: { userId: submitter.userId } }
      }
    });

    return teamTypeTransformer(updatedTeamType);
  }

  static async completeOnboarding(submitter: User) {
    const onboardingTeamTypes = await prisma.team_Type.findMany({
      where: { usersOnboarding: { some: { userId: submitter.userId } } }
    });

    const teamTypeIds = onboardingTeamTypes.map((teamType) => ({ teamTypeId: teamType.teamTypeId }));

    // remove the user from any onboardingTeamTypes they are a part of and add them to the onboardedTeamTypes
    await prisma.user.update({
      where: { userId: submitter.userId },
      data: {
        onboardedTeamTypes: {
          set: teamTypeIds
        },
        onboardingTeamTypes: {
          set: []
        }
      }
    });
  }

  static async setTeamTypeImage(
    submitter: User,
    teamTypeId: string,
    image: Express.Multer.File,
    organization: Organization
  ) {
    if (!(await userHasPermission(submitter.userId, organization.organizationId, isAdmin))) {
      throw new AccessDeniedAdminOnlyException('set a team types image');
    }

    const teamType = await prisma.team_Type.findUnique({
      where: {
        teamTypeId
      }
    });

    if (!teamType) throw new NotFoundException('Team Type', teamTypeId);

    const imageData = await uploadFile(image);

    const updatedTeamType = await prisma.team_Type.update({
      where: {
        teamTypeId
      },
      data: {
        imageFileId: imageData.id
      }
    });

    return updatedTeamType;
  }
}
