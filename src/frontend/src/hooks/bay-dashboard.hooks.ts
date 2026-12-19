/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import {
  AvailableBayDashboardWidgets,
  BayDashboardConfig,
  BayDashboardCountdown,
  BayDashboardRotation,
  BayDashboardCountdownCreateArgs,
  BayDashboardSlotCreateArgs,
  PublicBayDashboardAppreciation,
  BayDashboardWidgetSize,
  DEFAULT_ROTATION_SECONDS,
  MAX_ROTATION_SECONDS,
  PublicBayDashboardCalendarEvent,
  PublicBayDashboardConfig,
  PublicBayDashboardMbtaTrains,
  PublicBayDashboardOverdueWorkPackage,
  PublicBayDashboardSlackMention,
  PublicBayDashboardWeather,
  PublicBayDashboardTierListEntry,
  PublicBayDashboardSlot
} from 'shared';
import { ActiveWidgetIndexBySize } from '../utils/bay-dashboard.utils';
import { apiUrls } from '../utils/urls';
import {
  createBayDashboardCountdown,
  deleteBayDashboardCountdown,
  editBayDashboardCountdown,
  editBayDashboardRotation,
  getAvailableBayDashboardWidgets,
  getBayDashboardAppreciation,
  getBayDashboardCalendarEvents,
  getBayDashboardConfig,
  getBayDashboardCountdowns,
  getBayDashboardRotations,
  getBayDashboardOverdueWorkPackages,
  getBayDashboardSlackMention,
  getBayDashboardTierList,
  getCurrentBayDashboardConfig,
  getMbtaNextTrains,
  getBayWeather,
  saveBayDashboardConfig
} from '../apis/bay-dashboard.api';
import { useToast } from './toasts.hooks';

/**
 * Custom React Hook to get the bay dashboard config currently displayed on the TV, for the Admin Tools preview.
 * Resolves to null if the organization has never saved a config.
 */
export const useGetCurrentBayDashboardConfig = () => {
  return useQuery<BayDashboardConfig | null, Error>(['bay-dashboard', 'admin', 'config'], async () => {
    const { data } = await getCurrentBayDashboardConfig();
    return data;
  });
};

/**
 * Custom React Hook to get the bay dashboard config the public TV display shows.
 * Null if the organization has never saved a config.
 * The key sits under ['bay-dashboard', slug] so the server's update events refetch it.
 * @param slug the organization slug from the /bay-dashboard/:slug route
 */
export const useGetBayDashboardConfig = (slug: string) => {
  return useQuery<PublicBayDashboardConfig | null, Error>(['bay-dashboard', slug, 'config'], async () => {
    const { data } = await getBayDashboardConfig(slug);
    return data;
  });
};

/**
 * Custom React Hook to get the upcoming calendar events the public TV display shows.
 * Server's update events refetch it ['bay-dashboard', slug] and also refetches every few minutes.
 * @param slug the organization slug (example: ner)
 */
export const useGetBayDashboardCalendarEvents = (slug?: string) => {
  return useQuery<PublicBayDashboardCalendarEvent[], Error>(
    ['bay-dashboard', slug, 'calendar'],
    async () => {
      if (!slug) throw new Error('Cannot get calendar events without an organization');
      const { data } = await getBayDashboardCalendarEvents(slug);
      return data;
    },
    { enabled: !!slug, refetchInterval: 5 * 60 * 1000 }
  );
};

/**
 * Custom React Hook to get the overdue work packages the public TV display shows.
 * Server's update events refetch it and it refetches every few minutes
 * @param slug the organization slug from the /bay-dashboard/:slug route
 */
export const useGetBayDashboardOverdueWorkPackages = (slug?: string) => {
  return useQuery<PublicBayDashboardOverdueWorkPackage[], Error>(
    ['bay-dashboard', slug, 'overdue-work-packages'],
    async () => {
      if (!slug) throw new Error('Cannot get overdue work packages without an organization');
      const { data } = await getBayDashboardOverdueWorkPackages(slug);
      return data;
    },
    { enabled: !!slug, refetchInterval: 5 * 60 * 1000 }
  );
};

/**
 * Custom React Hook to get the newest Slack message the public TV's @bay-dashboard widget shows.
 * Null if nobody has posted one. The server's update events refetch it as soon as a new message is posted.
 * @param slug the organization slug from the /bay-dashboard/:slug route
 */
export const useGetBayDashboardSlackMention = (slug?: string) => {
  return useQuery<PublicBayDashboardSlackMention | null, Error>(
    ['bay-dashboard', slug, 'slack-mention'],
    async () => {
      if (!slug) throw new Error('Cannot get the bay dashboard Slack message without an organization');
      const { data } = await getBayDashboardSlackMention(slug);
      return data;
    },
    { enabled: !!slug, refetchInterval: 5 * 60 * 1000 }
  );
};

/**
 * Custom React Hook to get the next Green and Orange Line trains for the public TV display.
 */
export const useGetMbtaNextTrains = () => {
  return useQuery<PublicBayDashboardMbtaTrains, Error>(
    ['mbta', 'next-trains'],
    async () => {
      const { data } = await getMbtaNextTrains();
      return data;
    },
    { refetchInterval: 10 * 1000 } // refetches every 10 seconds
  );
};

/**
 * Custom React Hook to get the newest appreciations channel message the public TV's appreciations widget shows.
 * Null if the organization has no appreciations channel or nobody has posted in it recently.
 * The server's update events refetch it as soon as a new message is posted.
 * @param slug the organization slug from the /bay-dashboard/:slug route
 */
export const useGetBayDashboardAppreciation = (slug?: string) => {
  return useQuery<PublicBayDashboardAppreciation | null, Error>(
    ['bay-dashboard', slug, 'appreciation'],
    async () => {
      if (!slug) throw new Error('Cannot get the bay dashboard appreciation without an organization');
      const { data } = await getBayDashboardAppreciation(slug);
      return data;
    },
    { enabled: !!slug, refetchInterval: 5 * 60 * 1000 }
  );
};

/**
 * Custom React Hook to get the current weather at the bay for the public TV header.
 */
export const useGetBayWeather = () => {
  return useQuery<PublicBayDashboardWeather, Error>(
    ['weather'],
    async () => {
      const { data } = await getBayWeather();
      return data;
    },
    // every 5 minutes; with the backend's 10 minute cache the weather is at most ~15 minutes old
    { refetchInterval: 5 * 60 * 1000 }
  );
};

/**
 * Custom React Hook to get the tier list the public TV display shows, ranking each team's head by overdue work packages.
 * @param slug the organization slug from /bay-dashboard/:slug route
 */
export const useGetBayDashboardTierList = (slug?: string) => {
  return useQuery<PublicBayDashboardTierListEntry[], Error>(
    ['bay-dashboard', slug, 'tier-list'],
    async () => {
      if (!slug) throw new Error('Cannot get the tier list without an organization');
      const { data } = await getBayDashboardTierList(slug);
      return data;
    },
    { enabled: !!slug, refetchInterval: 5 * 60 * 1000 }
  );
};

/**
 * Custom React Hook to get an organization's bay dashboard countdowns, for the TV, the Admin Tools preview and the countdown table.
 * The key sits under ['bay-dashboard', slug] so the server's update events refetch it on the TV.
 * @param slug the organization slug
 */
export const useGetBayDashboardCountdowns = (slug: string) => {
  return useQuery<BayDashboardCountdown[], Error>(['bay-dashboard', slug, 'countdowns'], async () => {
    const { data } = await getBayDashboardCountdowns(slug);
    return data;
  });
};

/**
 * Custom React Hook to get the rotation time for each widget size, for the Admin Tools rotation table (not the TV).
 * Sizes the organization hasn't set yet come back with the default rotation time.
 */
export const useGetBayDashboardRotations = () => {
  return useQuery<BayDashboardRotation[], Error>(['bay-dashboard', 'admin', 'rotations'], async () => {
    const { data } = await getBayDashboardRotations();
    return data;
  });
};

/**
 * Custom React Hook to edit how long a widget size stays on the TV before rotating.
 * Errors are left to the caller; the edit modal's form submit toasts them.
 */
export const useEditBayDashboardRotation = () => {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<BayDashboardRotation, Error, BayDashboardRotation>(
    ['bay-dashboard', 'admin', 'rotation', 'edit'],
    async ({ size, rotationSeconds }) => {
      const { data } = await editBayDashboardRotation(size, rotationSeconds);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['bay-dashboard', 'admin', 'rotations']);
        toast.success('Successfully updated rotation duration. The TV display has been updated.');
      }
    }
  );
};

/**
 * Custom React Hook to create a bay dashboard countdown.
 * Errors are left to the caller, the create modal's form submit toasts them.
 * @param slug the organization slug, whose countdowns are refetched after creating
 */
export const useCreateBayDashboardCountdown = (slug: string) => {
  const queryClient = useQueryClient();
  return useMutation<BayDashboardCountdown, Error, BayDashboardCountdownCreateArgs>(
    ['bay-dashboard', 'admin', 'countdown', 'create'],
    async (countdown: BayDashboardCountdownCreateArgs) => {
      const { data } = await createBayDashboardCountdown(countdown);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['bay-dashboard', slug, 'countdowns']);
      }
    }
  );
};

/**
 * Custom React Hook to delete a bay dashboard countdown.
 * @param slug the organization slug, whose countdowns are refetched after deleting
 */
export const useDeleteBayDashboardCountdown = (slug: string) => {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<BayDashboardCountdown, Error, string>(
    ['bay-dashboard', 'admin', 'countdown', 'delete'],
    async (countdownId: string) => {
      const { data } = await deleteBayDashboardCountdown(countdownId);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['bay-dashboard', slug, 'countdowns']);
        toast.success('Successfully deleted countdown. The TV display has been updated.');
      },
      onError: (error) => {
        toast.error(error.message);
      }
    }
  );
};

/**
 * Custom React Hook to get every widget type that can be placed on the bay dashboard
 */
export const useAvailableBayDashboardWidgets = () => {
  return useQuery<AvailableBayDashboardWidgets, Error>(['bay-dashboard', 'admin', 'widgets'], async () => {
    const { data } = await getAvailableBayDashboardWidgets();
    return data;
  });
};

/**
 * Custom React Hook to save a new bay dashboard config, replacing the one the TV is showing.
 */
export const useSaveBayDashboardConfig = () => {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<BayDashboardConfig, Error, BayDashboardSlotCreateArgs[]>(
    ['bay-dashboard', 'admin', 'save'],
    async (slots: BayDashboardSlotCreateArgs[]) => {
      const { data } = await saveBayDashboardConfig(slots);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['bay-dashboard', 'admin', 'config']);
        toast.success('Successfully saved widget selections. The TV display has been updated.');
      },
      onError: (error) => {
        toast.error(error.message);
      }
    }
  );
};

/**
 * Custom React Hook to edit a bay dashboard countdown, changing the one the TV is showing.
 * @param slug the organization slug, whose countdowns are refetched after editing
 */
export const useEditBayDashboardCountdown = (slug: string) => {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<BayDashboardCountdown, Error, { countdownId: string; countdown: BayDashboardCountdownCreateArgs }>(
    ['bay-dashboard', 'admin', 'countdown', 'edit'],
    async ({ countdownId, countdown }) => {
      const { data } = await editBayDashboardCountdown(countdownId, countdown);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['bay-dashboard', slug, 'countdowns']);
        toast.success('Countdown updated successfully!');
      }
    }
  );
};

/**
 * Subscribes the public bay dashboard to config changes for one organization. Server sends an empty
 * event whenever an admin saves, then everything under that organization's bay-dashboard query key is refetched.
 *
 * @param slug the organization slug from the /bay-dashboard/:slug route
 */
export const useBayDashboardEvents = (slug: string) => {
  const queryClient = useQueryClient();

  useEffect(() => {
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout>;

    const connect = () => {
      const es = new EventSource(apiUrls.bayDashboardEvents(slug));
      source = es;

      // prefix match - this covers every bay dashboard query for this organization
      es.addEventListener('update', () => queryClient.invalidateQueries(['bay-dashboard', slug]));

      // refetch on every (re)connect, in case updates missed while connection was down
      es.onopen = () => queryClient.invalidateQueries(['bay-dashboard', slug]);

      es.onerror = () => {
        // a non-200 response closes the connection permanently, so retry after a delay
        if (es.readyState === EventSource.CLOSED) {
          es.close();
          retry = setTimeout(connect, 10_000);
        }
      };
    };

    connect();

    return () => {
      clearTimeout(retry);
      source.close();
    };
  }, [queryClient, slug]);
};

/**
 * Rotates through a single size's widget stack, advancing every rotationSeconds.
 * Timer only restarts when this stack's count or rotationSeconds changes.
 * @param count the number of widgets in the stack
 * @param rotationSeconds how long each widget is shown
 */
const useWidgetStackRotation = (count: number, rotationSeconds: number): number => {
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    setActiveIndex(0);
    // a stack with one or zero widgets does not rotate
    if (count <= 1) return;

    const interval = setInterval(
      () => setActiveIndex((previous) => (previous + 1) % count),
      // setInterval takes milliseconds
      Math.min(rotationSeconds, MAX_ROTATION_SECONDS) * 1000
    );
    return () => clearInterval(interval);
  }, [count, rotationSeconds]);

  return activeIndex;
};

/**
 * Determines which widget to show in each size's stack. Each size keeps its own timer, using the
 * rotationSeconds from the config the TV's update events refetch.
 * @param slots the slots the TV is currently showing
 */
export const useBayDashboardWidgetRotation = (slots: PublicBayDashboardSlot[]): ActiveWidgetIndexBySize => {
  const stackFor = (size: BayDashboardWidgetSize): [number, number] => {
    const slot = slots.find((s) => s.size === size);
    return [slot?.widgets.length ?? 0, slot?.rotationSeconds ?? DEFAULT_ROTATION_SECONDS];
  };

  const largeIndex = useWidgetStackRotation(...stackFor(BayDashboardWidgetSize.LARGE));
  const mediumIndex = useWidgetStackRotation(...stackFor(BayDashboardWidgetSize.MEDIUM));
  const smallIndex = useWidgetStackRotation(...stackFor(BayDashboardWidgetSize.SMALL));

  return {
    [BayDashboardWidgetSize.LARGE]: largeIndex,
    [BayDashboardWidgetSize.MEDIUM]: mediumIndex,
    [BayDashboardWidgetSize.SMALL]: smallIndex
  };
};
