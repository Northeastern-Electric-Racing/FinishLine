/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { useMutation, useQuery, useQueryClient } from 'react-query';
import {
  Link,
  LinkCreateArgs,
  LinkType,
  LinkTypeCreatePayload,
  BaseProject,
  ProjectDetail,
  ProjectGanttItem,
  ProjectListItem,
  ProjectOverviewCard,
  WbsNumber,
  WorkPackageTemplate
} from 'shared';
import {
  editSingleProject,
  createSingleProject,
  getAllProjectsGantt,
  getSingleProject,
  setProjectTeam,
  deleteProject,
  toggleProjectFavorite,
  getAllLinkTypes,
  createLinkType,
  getAllWorkPackageTemplates,
  editLinkType,
  getAllUsefulLinks,
  setUsefulLinks,
  getUsersTeamsProjects,
  getUsersLeadingProjects,
  setAbbreviation,
  deleteAbbreviation,
  getTeamsProjects,
  getAllProjects,
  getAllProjectsCopyBOM,
  editProjectTeams
} from '../apis/projects.api';
import { CreateSingleProjectPayload, EditSingleProjectPayload } from '../utils/types';
import { useCurrentUser } from './users.hooks';
import { useGlobalCarFilter } from '../app/AppGlobalCarFilterContext';

/**
 * Custom React Hook to supply all projects with Gantt querry args
 */
export const useAllProjectsGantt = () => {
  return useQuery<ProjectGanttItem[], Error>(['projects', 'gantt-all'], async () => {
    const { data } = await getAllProjectsGantt();
    return data;
  });
};

/**
 * Custom React Hook to supply all projects
 */
export const useAllProjects = () => {
  const { selectedCar } = useGlobalCarFilter();
  return useQuery<ProjectListItem[], Error>(
    ['projects', 'previews', selectedCar === 'all-cars' ? 'all-cars' : selectedCar.id],
    async () => {
      const { data } = await getAllProjects();
      return data;
    }
  );
};

/**
 * Custom React Hook to supply all projects, bypassing the global car filter.
 * Used by Copy BOM, which lets the user pick any past car regardless of the
 * globally selected car and does its own frontend filtering by car.
 */
export const useAllProjectsCopyBOM = () => {
  return useQuery<ProjectListItem[], Error>(['projects', 'previews', 'all-cars'], async () => {
    const { data } = await getAllProjectsCopyBOM();
    return data;
  });
};

/**
 * Custom React Hook to supply all of the projects that are on the users teams
 */
export const useGetUsersTeamsProjects = () => {
  const { selectedCar } = useGlobalCarFilter();
  return useQuery<ProjectOverviewCard[], Error>(
    ['projects', 'teams', selectedCar === 'all-cars' ? 'all-cars' : selectedCar.id],
    async () => {
      const { data } = await getUsersTeamsProjects();
      return data;
    }
  );
};

/**
 * Custom React Hook to supply all of the projects that the user is the manager or lead of
 */
export const useGetUsersLeadingProjects = () => {
  const { selectedCar } = useGlobalCarFilter();
  return useQuery<ProjectOverviewCard[], Error>(
    ['projects', 'leading', selectedCar === 'all-cars' ? 'all-cars' : selectedCar.id],
    async () => {
      const { data } = await getUsersLeadingProjects();
      return data;
    }
  );
};

/**
 * Custom React Hook to supply all of the projects for a given team
 */
export const useGetTeamsProjects = (teamId: string) => {
  const { selectedCar } = useGlobalCarFilter();
  return useQuery<BaseProject[], Error>(
    ['projects', 'teams', teamId, selectedCar === 'all-cars' ? 'all-cars' : selectedCar.id],
    async () => {
      const { data } = await getTeamsProjects(teamId);
      return data;
    }
  );
};

/**
 * Custom React Hook to supply a single project.
 *
 * @param wbsNum WBS number of the requested project; nothing is fetched until there is one, e.g. until a project is picked
 */
export const useSingleProject = (wbsNum: WbsNumber | undefined) => {
  return useQuery<ProjectDetail, Error>(
    ['projects', wbsNum],
    async () => {
      if (!wbsNum) throw new Error('Cannot get a project without a WBS number');
      const { data } = await getSingleProject(wbsNum);
      return data;
    },
    { enabled: !!wbsNum }
  );
};

/**
 * Custom React Hook to create a new project.
 *
 */
export const useCreateSingleProject = () => {
  const queryClient = useQueryClient();
  return useMutation<BaseProject, Error, CreateSingleProjectPayload>(
    ['projects', 'create'],
    async (projectPayload: CreateSingleProjectPayload) => {
      const { data } = await createSingleProject(projectPayload);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['teams', false]); //invalidations for gantt chart
        queryClient.invalidateQueries(['projects']);
      }
    }
  );
};

/**
 * Custom React Hook to edit a project
 */
export const useEditSingleProject = (wbsNum: WbsNumber) => {
  const queryClient = useQueryClient();
  return useMutation<void, Error, EditSingleProjectPayload>(
    ['projects', 'edit'],
    async (projectPayload: EditSingleProjectPayload) => {
      await editSingleProject(projectPayload);
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['projects', wbsNum]);
      }
    }
  );
};

/**
 * Custom React Hook to set the team for a project
 * @param wbsNum the project to set the team for
 * @param teamId the id of the team to set the project to
 */
export const useSetProjectTeam = (wbsNum: WbsNumber) => {
  const queryClient = useQueryClient();
  return useMutation<void, Error, string>(
    ['projects', 'edit', 'teams'],
    async (teamId: string) => {
      await setProjectTeam(wbsNum, teamId);
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['teams']);
        queryClient.invalidateQueries(['projects', wbsNum]);
      }
    }
  );
};

/**
 * Custom React Hook to delete a work package.
 */
export const useDeleteProject = () => {
  const queryClient = useQueryClient();
  return useMutation<void, Error, WbsNumber>(
    ['projects', 'delete'],
    async (wbsNumber: WbsNumber) => {
      await deleteProject(wbsNumber);
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['projects']);
      }
    }
  );
};

/**
 * Custom React Hook to toggle a user's favorite status on a project.
 */
export const useToggleProjectFavorite = (wbsNumber: WbsNumber) => {
  const queryClient = useQueryClient();
  const user = useCurrentUser();

  return useMutation<void, Error>(
    ['projects', 'edit', 'favorite'],
    async () => {
      await toggleProjectFavorite(wbsNumber);
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['projects', wbsNumber]);
        queryClient.invalidateQueries(['users', user.userId, 'favorite projects']);
      }
    }
  );
};

/**
 * custom react hook to get all of the link types
 * @returns gets all the link types from the database
 */
export const useAllLinkTypes = () => {
  return useQuery<LinkType[], Error>(['linkTypes'], async () => {
    const { data } = await getAllLinkTypes();
    return data;
  });
};

/**
 * Custom React Hook to create a link type
 */
export const useCreateLinkType = () => {
  const queryClient = useQueryClient();
  return useMutation<LinkType, Error, LinkTypeCreatePayload>(
    ['linkTypes', 'create'],
    async (linkTypeData: LinkTypeCreatePayload) => {
      const { data } = await createLinkType(linkTypeData);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['linkTypes']);
      }
    }
  );
};

/**
 * Custom React Hook to get all workpackage templates
 */
export const useAllWorkPackageTemplates = () => {
  return useQuery<WorkPackageTemplate[], Error>(['work package templates'], async () => {
    const { data } = await getAllWorkPackageTemplates();
    return data;
  });
};

/**
 * Custom React Hook to edit a LinkType.
 *
 * @param linkTypeName The name of the LinkType to edit (unique)
 * @returns the edited linkType
 */
export const useEditLinkType = (linkTypeName: string) => {
  const queryClient = useQueryClient();
  return useMutation<LinkType, Error, LinkTypeCreatePayload>(
    ['linkTypes', 'edit'],
    async (formData: LinkTypeCreatePayload) => {
      const { data } = await editLinkType(linkTypeName, formData);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['linkTypes']);
      }
    }
  );
};

/**
 * Custom React Hook to edit a LinkType, given the name of the LinkType at call time rather than
 * hook-mount time. Used when the LinkType being edited isn't known until a form is submitted,
 * e.g. flipping a dashboard placement flag on whichever LinkType was picked from a dropdown.
 */
export const useEditLinkTypeByName = () => {
  const queryClient = useQueryClient();
  return useMutation<LinkType, Error, { name: string; data: LinkTypeCreatePayload }>(
    ['linkTypes', 'edit'],
    async ({ name, data }) => {
      const { data: updatedLinkType } = await editLinkType(name, data);
      return updatedLinkType;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['linkTypes']);
      }
    }
  );
};

/**
 * Custom React Hook to get all useful links
 */
export const useAllUsefulLinks = () => {
  return useQuery<Link[], Error>(['useful links'], async () => {
    const { data } = await getAllUsefulLinks();
    return data;
  });
};

/**
 * Custom React Hook to set all useful links.
 *
 * @param links All the links to be set
 * @returns all the links
 */
export const useSetUsefulLinks = () => {
  const queryClient = useQueryClient();
  return useMutation<Link[], Error, LinkCreateArgs[]>(
    ['useful links'],
    async (links: LinkCreateArgs[]) => {
      const { data } = await setUsefulLinks({ links });
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['useful links']);
      }
    }
  );
};

/**
 * Custom react hook to set the abbreviation of a project
 */
export const useSetProjectAbbreviation = () => {
  const queryClient = useQueryClient();
  return useMutation<void, Error, { wbsNum: string; abbreviation: string }>(
    ['projects', 'abbreviation', 'set'],
    async (payload: { wbsNum: string; abbreviation: string }) => {
      await setAbbreviation(payload);
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['projects']);
      }
    }
  );
};

/**
 * Custom react hook to delete the abbreviation of a project
 */
export const useDeleteProjectAbbreviation = () => {
  const queryClient = useQueryClient();
  return useMutation<void, Error, string>(
    ['projects', 'abbreviation', 'delete'],
    async (wbsNumber: string) => {
      await deleteAbbreviation(wbsNumber);
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['projects']);
      }
    }
  );
};

export const useEditProjectTeams = (wbsNum: WbsNumber) => {
  const queryClient = useQueryClient();
  return useMutation<{ message: string }, Error, string[]>(
    ['projects', 'edit-teams'],
    async (teamIds: string[]) => {
      const { data } = await editProjectTeams(wbsNum, teamIds);
      return data;
    },
    {
      onSuccess: () => {
        queryClient.invalidateQueries(['projects', wbsNum]);
        queryClient.invalidateQueries(['teams']);
      }
    }
  );
};
