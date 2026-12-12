import { Prisma } from '@prisma/client';
import { BaseTeam, Team, TeamPreview, TeamBase, TeamJoinRequest, TeamWithProjects } from 'shared';
import {
  BaseTeamQueryArgs,
  getTeamBaseQueryArgs,
  TeamJoinRequestQueryArgs,
  TeamPreviewQueryArgs,
  TeamQueryArgs,
  TeamWithProjectsQueryArgs
} from '../prisma-query-args/teams.query-args.js';
import { userTransformer } from './user.transformer.js';
import { projectListItemTransformer } from './projects.transformer.js';
import { teamTypeTransformer } from './team-types.transformer.js';
import { wbsNumOf } from '../utils/utils.js';

const teamTransformer = (team: Prisma.TeamGetPayload<TeamQueryArgs>): Team => {
  return {
    teamId: team.teamId,
    teamName: team.teamName,
    slackId: team.slackId,
    description: team.description,
    head: userTransformer(team.head),
    members: team.members.map(userTransformer),
    projects: team.projects.map(projectListItemTransformer),
    leads: team.leads.map(userTransformer),
    userArchived: team.userArchived ? userTransformer(team.userArchived) : undefined,
    dateArchived: team.dateArchived ?? undefined,
    teamType: team.teamType ?? undefined
  };
};

export const baseTeamTransformer = (team: Prisma.TeamGetPayload<BaseTeamQueryArgs>): BaseTeam => ({
  teamId: team.teamId,
  teamName: team.teamName,
  slackId: team.slackId,
  description: team.description,
  dateArchived: team.dateArchived ?? undefined,
  financeTeam: team.financeTeam,
  operationsTeam: team.operationsTeam,
  teamTypeId: team.teamTypeId ?? undefined,
  headId: team.headId
});

/** @deprecated Use baseTeamTransformer. Still used by teams.services.ts (getAllTeamPreviews) until teams is refactored */
export const teamBaseTransformer = (team: Prisma.TeamGetPayload<ReturnType<typeof getTeamBaseQueryArgs>>): TeamBase => {
  return {
    teamId: team.teamId,
    teamName: team.teamName,
    slackId: team.slackId,
    description: team.description,
    dateArchived: team.dateArchived ?? undefined,
    teamType: team.teamType ?? undefined
  };
};

export const teamPreviewTransformer = (team: Prisma.TeamGetPayload<TeamPreviewQueryArgs>): TeamPreview => {
  return {
    ...team,
    leads: team.leads.map(userTransformer),
    members: team.members.map(userTransformer),
    head: userTransformer(team.head),
    dateArchived: team.dateArchived ?? undefined,
    teamType: team.teamType ? teamTypeTransformer(team.teamType) : undefined
  };
};

export const teamWithProjectsTransformer = (team: Prisma.TeamGetPayload<TeamWithProjectsQueryArgs>): TeamWithProjects => {
  return {
    teamId: team.teamId,
    teamName: team.teamName,
    dateArchived: team.dateArchived ?? undefined,
    head: team.head,
    memberCount: team._count.members,
    leadCount: team._count.leads,
    projects: team.projects.map(({ wbsElement }) => ({ name: wbsElement.name, wbsNum: wbsNumOf(wbsElement) }))
  };
};

export const teamJoinRequestTransformer = (
  teamJoinRequest: Prisma.Team_Join_RequestGetPayload<TeamJoinRequestQueryArgs>
): TeamJoinRequest => {
  return {
    teamJoinRequestId: teamJoinRequest.teamJoinRequestId,
    user: userTransformer(teamJoinRequest.user),
    team: teamPreviewTransformer(teamJoinRequest.team),
    status: teamJoinRequest.status,
    dateRequested: teamJoinRequest.dateRequested,
    denialReason: teamJoinRequest.denialReason ?? undefined,
    reviewedBy: teamJoinRequest.reviewedBy ? userTransformer(teamJoinRequest.reviewedBy) : undefined,
    dateReviewed: teamJoinRequest.dateReviewed ?? undefined
  };
};

export default teamTransformer;
