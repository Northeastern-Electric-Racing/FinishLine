import { useContext, useState } from 'react';
import { OrganizationContext } from '../app/AppOrganizationContext';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { NotificationChannelPreview, Organization, OrganizationPreview, ProjectListItem, User } from 'shared';
import {
  getFeaturedProjects,
  getCurrentOrganization,
  hasOrganizationApiToken,
  generateOrganizationApiToken,
  setOrganizationDescription,
  setPlatformDescription,
  setOrganizationFeaturedProjects,
  setOrganizationWorkspaceId,
  setOrganizationLogo,
  getOrganizationLogo,
  updateApplicationLink,
  setOnboardingText,
  updateOrganizationContacts,
  getPartReviewGuideLink,
  setPartReviewGuideLink,
  setSlackSponsorshipNotificationSlackChannelId,
  setAppreciationsSlackChannelId,
  getFinanceDelegates,
  setFinanceDelegates,
  setOrganizationPlatformLogoImage,
  getNotificationChannels,
  setActivationBufferDays
} from '../apis/organizations.api';
import { downloadGoogleImage } from '../apis/organizations.api';
import { useToast } from './toasts.hooks';

interface OrganizationProvider {
  organizationId: string;
  selectOrganization: (organizationId: string) => void;
}

export interface UpdateContactsPayload {
  contacts: { userId: string; title: string }[];
}

export interface OnboardingTextPayload {
  onboardingText: string;
}

export interface ApplicationLinkPayload {
  applicationLink: string;
}

export interface ChannelIdPayload {
  channelId: string;
}

export const useCurrentOrganization = () => {
  return useQuery<Organization, Error>(['organizations'], async () => {
    const { data } = await getCurrentOrganization();
    return data;
  });
};

/**
 * Checks whether the organization has a Slack bot API key. Admin only.
 */
export const useHasOrganizationApiToken = () => {
  return useQuery<boolean, Error>(['organizations', 'api-token'], async () => {
    const { data } = await hasOrganizationApiToken();
    return data;
  });
};

/**
 * Generates a new Slack bot API key for the organization, replacing the old one. Admin only.
 * @returns the raw key, which is only ever visible here
 */
export const useGenerateOrganizationApiToken = () => {
  const queryClient = useQueryClient();
  return useMutation<string, Error, void>(
    ['organizations', 'api-token', 'generate'],
    async () => {
      const { data } = await generateOrganizationApiToken();
      return data.token;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations', 'api-token']);
      }
    }
  );
};

export const useProvideOrganization = (): OrganizationProvider => {
  const [organizationId, setOrganizationId] = useState<string>('');

  const selectOrganization = (organizationId: string) => {
    setOrganizationId(organizationId);
    localStorage.setItem('organizationId', organizationId);
  };

  return {
    organizationId,
    selectOrganization
  };
};

export const useFeaturedProjects = () => {
  return useQuery<ProjectListItem[], Error>(['organizations', 'featured-projects'], async () => {
    const { data } = await getFeaturedProjects();
    return data;
  });
};

// Hook for child components to get the auth object
export const useOrganization = () => {
  const context = useContext(OrganizationContext);
  if (context === undefined) throw Error('Organization must be used inside of an organizational context.');
  return context;
};

export const useUpdateOrganizationContacts = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, UpdateContactsPayload>(
    ['organizations'],
    async (payload: UpdateContactsPayload) => {
      const { data } = await updateOrganizationContacts(payload);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
      }
    }
  );
};

export const useSetOnboardingText = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, OnboardingTextPayload>(
    ['organizations', 'edit'],
    async (payload) => {
      const { data } = await setOnboardingText(payload);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
      }
    }
  );
};

export const useUpdateApplicationLink = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, ApplicationLinkPayload>(
    ['organizations', 'edit'],
    async (payload) => {
      const { data } = await updateApplicationLink(payload);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
      }
    }
  );
};

/**
 * Custom React Hook to set the description of an organization
 * @returns the updated organization
 */
export const useSetOrganizationDescription = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, string>(
    ['organizations', 'description'],
    async (description: string) => {
      const { data } = await setOrganizationDescription(description);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
      }
    }
  );
};

export const useSetPlatformDescription = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, string>(
    ['organizations', 'platform-description'],
    async (platformDescription: string) => {
      const { data } = await setPlatformDescription(platformDescription);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
      }
    }
  );
};

export const useSetFeaturedProjects = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, Pick<ProjectListItem, 'id'>[]>(
    ['organizations', 'featured-projects'],
    async (featuredProjects: Pick<ProjectListItem, 'id'>[]) => {
      const { data } = await setOrganizationFeaturedProjects(featuredProjects.map((project) => project.id));
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
      }
    }
  );
};

export const useSetWorkspaceId = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, string>(
    ['organizations', 'workspace-id'],
    async (workspaceId: string) => {
      const { data } = await setOrganizationWorkspaceId(workspaceId);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
      }
    }
  );
};

export const useSetOrganizationLogo = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, File>(['reimbursement-requsts', 'edit'], async (file: File) => {
    const { data } = await setOrganizationLogo(file);
    queryClient.invalidateQueries(['organizations']);
    return data;
  });
};

export const useOrganizationLogo = () => {
  return useQuery<Blob | undefined, Error>(['organizations', 'logo'], async () => {
    const { data: fileId } = await getOrganizationLogo();
    if (!fileId) {
      return;
    }
    return await downloadGoogleImage(fileId);
  });
};

export const useSetOrganizationPlatformLogoImage = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, File>(['organizations', 'platform-logo'], async (file: File) => {
    const { data } = await setOrganizationPlatformLogoImage(file);
    queryClient.invalidateQueries(['organizations']);
    return data;
  });
};

/*
 * Custom React Hook to fetch confluence guide for current
 * organization in backend
 *
 */

export const useGetPartReviewGuideLink = () => {
  return useQuery<string, Error>(['organizations', 'part-review-guide-link'], async () => {
    const { data } = await getPartReviewGuideLink();
    return data;
  });
};
/*
 * Custom React Hook to set part review guide confluence
 * guide link
 *
 */
export const useSetPartReviewGuideLink = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, string>(
    ['organizations', 'part-review-guide-link'],
    async (guideLink: string) => {
      const { data } = await setPartReviewGuideLink(guideLink);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations', 'part-review-guide-link']);
      }
    }
  );
};

export const useSetSlackSponsorshipNotificationChannelId = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, string>(
    ['organizations', 'sponsorship-channel'],
    async (channelId: string) => {
      const { data } = await setSlackSponsorshipNotificationSlackChannelId({ channelId });
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
      }
    }
  );
};

/**
 * Custom React Hook to set the Slack channel the bay dashboard's appreciations widget reads.
 * Toasts whether it worked, so callers can use mutate.
 */
export const useSetAppreciationsSlackChannelId = () => {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<OrganizationPreview, Error, string>(
    ['organizations', 'appreciations-channel'],
    async (channelId: string) => {
      const { data } = await setAppreciationsSlackChannelId({ channelId });
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
        // the Admin Tools preview's appreciations widget reads the new channel
        queryClient.invalidateQueries(['bay-dashboard']);
        toast.success('Successfully updated the appreciations channel ID. The TV display has been updated.');
      },
      onError: (error) => {
        toast.error(error.message);
      }
    }
  );
};

export const useNotificationChannels = () => {
  return useQuery<NotificationChannelPreview[], Error>(['organizations', 'notification-channels'], async () => {
    const { data } = await getNotificationChannels();
    return data;
  });
};

export const useGetFinanceDelegates = () => {
  return useQuery<User[], Error>(['organizations', 'finance-delegates'], async () => {
    const { data } = await getFinanceDelegates();
    return data;
  });
};

export const useSetFinanceDelegates = () => {
  const queryClient = useQueryClient();
  return useMutation<User[], Error, string[]>(
    ['organizations', 'finance-delegates'],
    async (userIds: string[]) => {
      const { data } = await setFinanceDelegates(userIds);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations', 'finance-delegates']);
      }
    }
  );
};

export const useSetActivationBufferDays = () => {
  const queryClient = useQueryClient();
  return useMutation<Organization, Error, number>(
    ['organizations', 'activation-buffer-days'],
    async (activationBufferDays: number) => {
      const { data } = await setActivationBufferDays(activationBufferDays);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['organizations']);
      }
    }
  );
};
