import axios from '../utils/axios';
import { NotificationChannelPreview, Organization, OrganizationPreview, ProjectListItem } from 'shared';
import { baseProjectTransformer } from './transformers/projects.transformers';
import { apiUrls } from '../utils/urls';
import {
  ApplicationLinkPayload,
  OnboardingTextPayload,
  UpdateContactsPayload,
  ChannelIdPayload
} from '../hooks/organizations.hooks';

/**
 * Create a design review
 * @param payload all info needed to create a design review
 */
export const getCurrentOrganization = async () => {
  return axios.get<Organization>(apiUrls.currentOrganization(), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Checks whether the organization has a Slack bot API key. Admin only.
 */
export const hasOrganizationApiToken = () => {
  return axios.get<boolean>(apiUrls.organizationApiToken());
};

/**
 * Generates a new Slack bot API key for the organization, replacing the old one. Admin only.
 */
export const generateOrganizationApiToken = () => {
  return axios.post<{ token: string }>(apiUrls.generateOrganizationApiToken());
};

export const getFeaturedProjects = async () => {
  return axios.get<ProjectListItem[]>(apiUrls.organizationsFeaturedProjects(), {
    transformResponse: (data) => JSON.parse(data).map(baseProjectTransformer)
  });
};

export const getPartReviewGuideLink = async () => {
  return axios.get<string>(apiUrls.organizationsGetPartReviewGuideLink(), {
    transformResponse: (data) => JSON.parse(data)
  });
};

export const setPartReviewGuideLink = async (guideLink: string) => {
  return axios.post<Organization>(apiUrls.organizationsSetPartReviewGuideLink(), {
    guideLink
  });
};

export const setOrganizationDescription = async (description: string) => {
  return axios.post<Organization>(apiUrls.organizationsSetDescription(), {
    description
  });
};

export const setPlatformDescription = async (platformDescription: string) => {
  return axios.post<Organization>(apiUrls.organizationsSetPlatformDescription(), {
    platformDescription
  });
};

export const getOrganizationLogo = async () => {
  return axios.get<string>(apiUrls.organizationsLogoImage(), {
    transformResponse: (data) => JSON.parse(data)
  });
};

export const setOrganizationLogo = async (file: File) => {
  const formData = new FormData();
  formData.append('logo', file);
  return axios.post(apiUrls.organizationsSetLogoImage(), formData);
};

export const setOrganizationPlatformLogoImage = async (file: File) => {
  const formData = new FormData();
  formData.append('platformLogo', file);
  return axios.post<Organization>(apiUrls.organizationsSetPlatformLogoImage(), formData);
};

export const setOrganizationFeaturedProjects = async (featuredProjectIds: string[]) => {
  return axios.post<Organization>(apiUrls.organizationsSetFeaturedProjects(), {
    projectIds: featuredProjectIds
  });
};

export const setOrganizationWorkspaceId = async (workspaceId: string) => {
  return axios.post<Organization>(apiUrls.organizationsSetWorkspaceId(), {
    workspaceId
  });
};

/**
 * Downloads a given fileId from google drive into a blob
 *
 * @param fileId the google id of the file to download
 * @returns the downloaded file as a Blob
 */
export const downloadGoogleImage = async (fileId: string): Promise<Blob> => {
  const response = await axios.get(apiUrls.imageById(fileId), {
    responseType: 'arraybuffer' // Set the response type to 'arraybuffer' to receive the image as a Buffer
  });
  const imageBuffer = new Uint8Array(response.data);
  const imageBlob = new Blob([imageBuffer], { type: response.headers['content-type'] });
  return imageBlob;
};

/**
 * Sets the contacts for an organization
 * @param contacts all the contact information that is being set
 */
export const updateOrganizationContacts = async (payload: UpdateContactsPayload) => {
  return axios.post<Organization>(apiUrls.organizationsUpdateContacts(), {
    ...payload
  });
};

/**
 * Sets onboarding text field
 * @param payload all info needed to set the onboardingText
 */
export const setOnboardingText = (payload: OnboardingTextPayload) => {
  return axios.post(apiUrls.organizationsSetOnboardingText(), {
    ...payload
  });
};

/**
 *
 * @param payload all info needed to update the applicationLink
 */
export const updateApplicationLink = (payload: ApplicationLinkPayload) => {
  return axios.post(apiUrls.organizationsUpdateApplicationLink(), {
    ...payload
  });
};

/**
 * Sets the channel id to which to send sponsorship notifications
 * @param payload contains the channel id
 */
export const setSlackSponsorshipNotificationSlackChannelId = (payload: ChannelIdPayload) => {
  return axios.post(apiUrls.organizationsSetSlackSponsorshipNotificationChannelId(), {
    ...payload
  });
};

/**
 * Sets the Slack channel whose newest message the bay dashboard's appreciations widget shows
 * @param payload contains the channel id
 */
export const setAppreciationsSlackChannelId = (payload: ChannelIdPayload) => {
  return axios.post<OrganizationPreview>(apiUrls.organizationsSetAppreciationsSlackChannelId(), {
    ...payload
  });
};

/**
 * Gets the finance delegates for an organization
 */
export const getFinanceDelegates = async () => {
  return axios.get(apiUrls.organizationsFinanceDelegates(), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Sets the finance delegates for an organization
 * @param userIds the user IDs to set as finance delegates
 */
export const setFinanceDelegates = async (userIds: string[]) => {
  return axios.post(apiUrls.organizationsSetFinanceDelegates(), {
    userIds
  });
};

/**
 * Gets the Slack channels events can notify that the current user can see: every channel the
 * Slack bot is in, each annotated with whether the current user is also a member of it
 */
export const getNotificationChannels = async () => {
  return axios.get<NotificationChannelPreview[]>(apiUrls.organizationsNotificationChannels(), {
    transformResponse: (data) => JSON.parse(data)
  });
};

/**
 * Sets the number of days a work package's activation start date can drift from its scheduled date
 * @param activationBufferDays the new buffer in days
 */
export const setActivationBufferDays = async (activationBufferDays: number) => {
  return axios.post<Organization>(apiUrls.organizationsSetActivationBufferDays(), {
    activationBufferDays
  });
};
