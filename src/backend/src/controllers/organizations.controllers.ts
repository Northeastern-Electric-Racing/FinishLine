import { NextFunction, Request, Response } from 'express';
import OrganizationsService from '../services/organizations.services.js';
import ApiTokenService from '../services/api-tokens.services.js';
import { HttpException } from '../utils/errors.utils.js';
import { broadcastBayDashboardUpdate } from '../utils/bay-dashboard-events.utils.js';

export default class OrganizationsController {
  static async getCurrentOrganization(req: Request, res: Response, next: NextFunction) {
    try {
      const organization = await OrganizationsService.getCurrentOrganization(req.organization.organizationId);
      res.status(200).json(organization);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async hasOrganizationApiToken(req: Request, res: Response, next: NextFunction) {
    try {
      const hasApiToken = await ApiTokenService.hasOrganizationApiToken(req.currentUser, req.organization);
      res.status(200).json(hasApiToken);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async generateOrganizationApiToken(req: Request, res: Response, next: NextFunction) {
    try {
      const token = await ApiTokenService.generateOrganizationApiToken(req.currentUser, req.organization);
      res.status(200).json({ token });
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setUsefulLinks(req: Request, res: Response, next: NextFunction) {
    try {
      const { links } = req.body;
      const newLinks = await OrganizationsService.setUsefulLinks(req.currentUser, req.organization.organizationId, links);
      res.status(200).json(newLinks);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getAllUsefulLinks(req: Request, res: Response, next: NextFunction) {
    try {
      const links = await OrganizationsService.getAllUsefulLinks(req.organization.organizationId);
      res.status(200).json(links);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async updateApplicationLink(req: Request, res: Response, next: NextFunction) {
    try {
      const { applicationLink } = req.body;
      const updatedOrganization = await OrganizationsService.updateApplicationLink(
        req.currentUser,
        applicationLink,
        req.organization
      );
      res.status(200).json(updatedOrganization);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setOnboardingText(req: Request, res: Response, next: NextFunction) {
    try {
      const { onboardingText } = req.body;
      const updatedOrganization = await OrganizationsService.setOnboardingText(
        req.currentUser,
        req.organization,
        onboardingText
      );
      res.status(200).json(updatedOrganization);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async updateOrganizationContacts(req: Request, res: Response, next: NextFunction) {
    try {
      const { contacts } = req.body;

      const updatedOrganization = await OrganizationsService.updateOrganizationContacts(
        req.currentUser,
        req.organization,
        contacts
      );

      res.status(200).json(updatedOrganization);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setOrganizationFeaturedProjects(req: Request, res: Response, next: NextFunction) {
    try {
      const { projectIds } = req.body;
      const featuredProjects = await OrganizationsService.setFeaturedProjects(projectIds, req.organization, req.currentUser);

      res.status(200).json(featuredProjects);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setLogoImage(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.file) {
        throw new HttpException(400, 'Invalid or undefined image data');
      }

      const updatedOrg = await OrganizationsService.setLogoImage(req.file, req.currentUser, req.organization);

      res.status(200).json(updatedOrg);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getOrganizationLogoImage(req: Request, res: Response, next: NextFunction) {
    try {
      const { organization } = req;

      const logoImageId = await OrganizationsService.getLogoImage(organization.organizationId);
      res.status(200).json(logoImageId);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setPlatformLogoImage(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.file) {
        throw new HttpException(400, 'Invalid or undefined image data');
      }

      const updatedOrg = await OrganizationsService.setPlatformLogoImage(req.file, req.currentUser, req.organization);

      res.status(200).json(updatedOrg);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setOrganizationDescription(req: Request, res: Response, next: NextFunction) {
    try {
      const updatedOrg = await OrganizationsService.setOrganizationDescription(
        req.body.description,
        req.currentUser,
        req.organization
      );

      res.status(200).json(updatedOrg);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setPlatformDescription(req: Request, res: Response, next: NextFunction) {
    try {
      const updatedOrg = await OrganizationsService.setPlatformDescription(
        req.body.platformDescription,
        req.currentUser,
        req.organization
      );

      res.status(200).json(updatedOrg);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getOrganizationFeaturedProjects(req: Request, res: Response, next: NextFunction) {
    try {
      const featuredProjects = await OrganizationsService.getOrganizationFeaturedProjects(req.organization.organizationId);
      res.status(200).json(featuredProjects);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setSlackWorkspaceId(req: Request, res: Response, next: NextFunction) {
    try {
      const { workspaceId } = req.body;

      const updatedOrg = await OrganizationsService.setSlackWorkspaceId(
        workspaceId,
        req.currentUser,
        req.organization.organizationId
      );
      res.status(200).json(updatedOrg);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getPartReviewGuideLink(req: Request, res: Response, next: NextFunction) {
    try {
      const guideLink = await OrganizationsService.getPartReviewGuideLink(req.organization.organizationId, req.currentUser);
      res.status(200).json(guideLink);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setPartReviewGuideLink(req: Request, res: Response, next: NextFunction) {
    try {
      const { guideLink } = req.body;
      const organization = await OrganizationsService.setPartReviewGuideLink(
        req.currentUser,
        req.organization.organizationId,
        guideLink
      );
      res.status(200).json(organization);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setSlackSponsorshipNotificationsSlackId(req: Request, res: Response, next: NextFunction) {
    try {
      const { channelId } = req.body;

      const updatedOrg = await OrganizationsService.setSlackSponsorshipNotificationSlackChannelId(
        channelId,
        req.currentUser,
        req.organization.organizationId
      );
      res.status(200).json(updatedOrg);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setAppreciationsSlackChannelId(req: Request, res: Response, next: NextFunction) {
    try {
      const { channelId } = req.body;

      const updatedOrg = await OrganizationsService.setAppreciationsSlackChannelId(
        channelId,
        req.currentUser,
        req.organization.organizationId
      );
      // the TV's appreciations widget switches to the new channel without a refresh
      broadcastBayDashboardUpdate(updatedOrg.slug);
      res.status(200).json(updatedOrg);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getNotificationChannels(req: Request, res: Response, next: NextFunction) {
    try {
      const notificationChannels = await OrganizationsService.getAvailableNotificationChannelsForUser(
        req.currentUser.userId
      );
      res.status(200).json(notificationChannels);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async getFinanceDelegates(req: Request, res: Response, next: NextFunction) {
    try {
      const financeDelegates = await OrganizationsService.getFinanceDelegates(req.organization.organizationId);
      res.status(200).json(financeDelegates);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setFinanceDelegates(req: Request, res: Response, next: NextFunction) {
    try {
      const { userIds } = req.body;
      const updatedDelegates = await OrganizationsService.setFinanceDelegates(
        req.currentUser,
        req.organization.organizationId,
        userIds
      );
      res.status(200).json(updatedDelegates);
    } catch (error: unknown) {
      next(error);
    }
  }

  static async setActivationBufferDays(req: Request, res: Response, next: NextFunction) {
    try {
      const { activationBufferDays } = req.body;
      const updatedOrganization = await OrganizationsService.setActivationBufferDays(
        req.currentUser,
        req.organization,
        activationBufferDays
      );
      res.status(200).json(updatedOrganization);
    } catch (error: unknown) {
      next(error);
    }
  }
}
