import { NextFunction, Request, Response } from 'express';
import TeamsService from '../services/teams.services.js';
import { broadcastBayDashboardUpdate } from '../utils/bay-dashboard-events.utils.js';
import { HttpException } from '../utils/errors.utils.js';

export default class TeamsController {
  static async getAllTeamPreviews(req: Request, res: Response, next: NextFunction) {
    try {
      const teams = await TeamsService.getAllTeamPreviews(req.organization);

      res.status(200).json(teams);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getAllTeams(req: Request, res: Response, next: NextFunction) {
    try {
      const teams = await TeamsService.getAllTeams(req.organization);

      res.status(200).json(teams);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getAllTeamsDropdown(req: Request, res: Response, next: NextFunction) {
    try {
      const teams = await TeamsService.getAllTeamsDropdown(req.organization);

      res.status(200).json(teams);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getAllArchivedTeams(req: Request, res: Response, next: NextFunction) {
    try {
      const teams = await TeamsService.getAllArchivedTeams(req.organization);

      res.status(200).json(teams);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getAllTeamsWithProjects(req: Request, res: Response, next: NextFunction) {
    try {
      const teams = await TeamsService.getAllTeamsWithProjects(req.organization);

      res.status(200).json(teams);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getSingleTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamId } = req.params as Record<string, string>;

      const team = await TeamsService.getSingleTeam(teamId, req.organization);

      res.status(200).json(team);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getUsersTeams(req: Request, res: Response, next: NextFunction) {
    try {
      const teams = await TeamsService.getUsersTeams(req.currentUser, req.organization);

      res.status(200).json(teams);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setTeamMembers(req: Request, res: Response, next: NextFunction) {
    try {
      const { userIds } = req.body;
      const { teamId } = req.params as Record<string, string>;
      // update the team with the input fields
      const updateTeam = await TeamsService.setTeamMembers(req.currentUser, teamId, userIds, req.organization);

      //  the updated team
      res.status(200).json(updateTeam);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async editDescription(req: Request, res: Response, next: NextFunction) {
    try {
      const { newDescription } = req.body;

      const team = await TeamsService.editDescription(
        req.currentUser,
        req.params.teamId as string,
        newDescription,
        req.organization
      );
      res.status(200).json(team);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async editSlackId(req: Request, res: Response, next: NextFunction) {
    try {
      const { slackId } = req.body;

      const team = await TeamsService.editSlackId(req.currentUser, req.organization, req.params.teamId as string, slackId);
      res.status(200).json(team);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setTeamHead(req: Request, res: Response, next: NextFunction) {
    try {
      const { userId } = req.body;
      const { teamId } = req.params as Record<string, string>;

      const team = await TeamsService.setTeamHead(req.currentUser, teamId, userId, req.organization);
      broadcastBayDashboardUpdate(req.organization.slug);

      res.status(200).json(team);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async createTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamName, headId, slackId, description, isFinanceTeam, isOperationsTeam } = req.body;

      const team = await TeamsService.createTeam(
        req.currentUser,
        teamName,
        headId,
        slackId,
        description,
        isFinanceTeam,
        isOperationsTeam,
        req.organization
      );
      broadcastBayDashboardUpdate(req.organization.slug);

      res.status(200).json(team);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setTeamLeads(req: Request, res: Response, next: NextFunction) {
    try {
      const { userIds } = req.body;
      const { teamId } = req.params as Record<string, string>;

      const team = await TeamsService.setTeamLeads(req.currentUser, teamId, userIds, req.organization);
      res.status(200).json(team);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async createTeamJoinRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamId } = req.params as Record<string, string>;

      const request = await TeamsService.createTeamJoinRequest(req.currentUser, teamId, req.organization);
      res.status(200).json(request);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getMyTeamJoinRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const requests = await TeamsService.getMyTeamJoinRequests(req.currentUser, req.organization);
      res.status(200).json(requests);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getPendingTeamJoinRequests(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamId } = req.params as Record<string, string>;

      const requests = await TeamsService.getPendingTeamJoinRequests(teamId, req.currentUser, req.organization);
      res.status(200).json(requests);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async reviewTeamJoinRequest(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamJoinRequestId } = req.params as Record<string, string>;
      const { approved, denialReason } = req.body;

      const request = await TeamsService.reviewTeamJoinRequest(
        req.currentUser,
        teamJoinRequestId,
        approved,
        denialReason,
        req.organization
      );
      res.status(200).json(request);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async deleteTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamId } = req.params as Record<string, string>;

      await TeamsService.deleteTeam(req.currentUser, teamId, req.organization);
      broadcastBayDashboardUpdate(req.organization.slug);

      res.status(204).json({ message: `Successfully deleted team with id ${teamId}` });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async archiveTeam(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamId } = req.params as Record<string, string>;

      const archivedTeam = await TeamsService.archiveTeam(req.currentUser, teamId, req.organization);
      broadcastBayDashboardUpdate(req.organization.slug);

      res.status(200).json(archivedTeam);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setTeamType(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamTypeId } = req.body;
      const { teamId } = req.params as Record<string, string>;

      const updatedTeam = await TeamsService.setTeamType(req.currentUser, teamId, teamTypeId, req.organization);

      res.status(200).json(updatedTeam);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setOnboardingUser(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamTypeId } = req.params as Record<string, string>;

      const updatedTeamType = await TeamsService.setOnboardingUser(req.currentUser, teamTypeId, req.organization);

      res.status(200).json(updatedTeamType);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async completeOnboarding(req: Request, res: Response, next: NextFunction) {
    try {
      await TeamsService.completeOnboarding(req.currentUser);

      res.status(200).json({ message: 'Successfully completed onboarding' });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getSingleTeamType(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamTypeId } = req.params as Record<string, string>;

      const teamType = await TeamsService.getSingleTeamType(teamTypeId, req.organization);

      res.status(200).json(teamType);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getAllTeamTypes(req: Request, res: Response, next: NextFunction) {
    try {
      const teamTypes = await TeamsService.getAllTeamTypes(req.organization);
      res.status(200).json(teamTypes);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async createTeamType(req: Request, res: Response, next: NextFunction) {
    try {
      const { name, iconName, description } = req.body;

      const createdTeamType = await TeamsService.createTeamType(
        req.currentUser,
        name,
        iconName,
        description,
        req.organization
      );
      res.status(200).json(createdTeamType);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async editTeamType(req: Request, res: Response, next: NextFunction) {
    try {
      const { name, iconName, description } = req.body;

      const teamType = await TeamsService.editTeamType(
        req.currentUser,
        req.params.teamTypeId as string,
        name,
        iconName,
        description,
        req.organization
      );
      res.status(200).json(teamType);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async deleteTeamType(req: Request, res: Response, next: NextFunction) {
    try {
      const { teamTypeId } = req.params as Record<string, string>;
      const deleter = req.currentUser;
      await TeamsService.deleteTeamType(deleter, teamTypeId, req.organization);
      res.status(200).json({ message: `Successfully deleted team type ${req.params.teamTypeId}` });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setTeamTypeImage(req: Request, res: Response, next: NextFunction) {
    try {
      const { file } = req;
      if (!file) throw new HttpException(400, 'Invalid or undefined image data');
      const teamType = await TeamsService.setTeamTypeImage(
        req.currentUser,
        req.params.teamTypeId as string,
        file,
        req.organization
      );
      res.status(200).json(teamType);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getMyTeamAsHead(req: Request, res: Response, next: NextFunction) {
    try {
      const team = await TeamsService.getMyTeamAsHead(req.currentUser, req.organization);
      res.json(team);
    } catch (error) {
      next(error);
    }
  }
}
