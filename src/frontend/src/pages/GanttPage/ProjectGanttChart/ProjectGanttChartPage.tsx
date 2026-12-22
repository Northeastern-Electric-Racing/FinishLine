/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import React, { ChangeEvent, FC, useEffect, useState } from 'react';
import LoadingIndicator from '../../../components/LoadingIndicator';
import { useAllProjectsGantt } from '../../../hooks/projects.hooks';
import ErrorPage from '../../ErrorPage';
import { useHistory } from 'react-router-dom';
import {
  applyChangesToWBSElement,
  constructCollectionsFromTeamPreviewAndProjects,
  constructFinalizedChanges,
  DEFAULT_GANTT_TIME_WINDOW,
  GanttChange,
  GanttCollection,
  GanttFilters,
  GanttTask,
  GanttTimeWindow,
  GANTT_TIME_WINDOWS,
  getGanttDateBounds,
  getTaskDateRanges,
  isGanttChartEmpty,
  isProjectPreview,
  reviveProjectGanttItem,
  reviveRetrospectiveProject,
  RequestEventChange,
  RetroGanttFilters,
  transformProjectToGanttTask,
  transformRetrospectiveProjectToGanttTask,
  useGanttFilters
} from '../../../utils/gantt.utils';
import { routes } from '../../../utils/routes';
import { Alert, Box, useTheme } from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers';
import PageLayout from '../../../components/PageLayout';
import { SearchBar } from '../../../components/SearchBar';
import GanttChartColorLegend from './GanttChartColorLegend';
import GanttChartFiltersButton from './GanttChartFiltersButton';
import GanttTimeWindowDropdown from './GanttTimeWindowDropdown';
import { NERButton } from '../../../components/NERButton';
import GanttChart from '../GanttChart/GanttChart';
import GanttChartEmptyState, { GanttActiveFilter } from '../GanttChart/GanttChartEmptyState';
import {
  ProjectGanttItem,
  GanttProjectTask,
  TaskLabel,
  TaskPriority,
  TaskStatus,
  TeamPreview,
  TeamType,
  BaseWbsElement,
  WbsElementStatus,
  wbsPipe,
  GanttWorkPackage,
  WorkPackageStage,
  WbsNumber,
  RetrospectiveProject,
  addWeeksToDate
} from 'shared';
import { useAllTeams } from '../../../hooks/teams.hooks';
import { useAllTeamTypes } from '../../../hooks/team-types.hooks';
import { useGlobalCarFilter } from '../../../app/AppGlobalCarFilterContext';
import AddGanttProjectModal from './AddGanttProjectModal';
import AddGanttWorkPackageModal from './AddGanttWorkPackageModal';
import AddGanttSelectionModal from './AddGanttSelectionModal';
import AddGanttTaskModal from './AddGanttTaskModal';
import { GanttRequestChangeModal } from './ProjectGanttChangeModals/GanttRequestChangeModal';
import { useToast } from '../../../hooks/toasts.hooks';
import { v4 as uuidv4 } from 'uuid';
import { projectWbsPipe } from '../../../utils/pipes';
import { useCurrentUser } from '../../../hooks/users.hooks';
import { useGetRetrospectiveTimelines } from '../../../hooks/retrospective.hooks';
import { useRetrospectiveMode } from '../../../hooks/gantt.hooks';
import RetrospectiveToggle from './RetrospectiveToggle';
import { useAllDateMarkers } from '../../../hooks/date-markers.hooks';

// how long to wait after the last keystroke before rebuilding the chart for a search
const SEARCH_DEBOUNCE_MS = 300;

const getElementId = (element: BaseWbsElement | GanttProjectTask) => {
  return (element as BaseWbsElement).id ?? (element as GanttProjectTask).taskId;
};

const ProjectGanttChartPage: FC = () => {
  const history = useHistory();
  const toast = useToast();
  const theme = useTheme();
  const [isRetro, setIsRetro] = useRetrospectiveMode();

  const {
    isLoading: projectsIsLoading,
    isError: projectsIsError,
    data: projects,
    error: projectsError
  } = useAllProjectsGantt();

  const {
    isLoading: teamTypesIsLoading,
    isError: teamTypesIsError,
    data: teamTypes,
    error: teamTypesError
  } = useAllTeamTypes();

  const { selectedCar, allCars, isLoading: carFilterLoading } = useGlobalCarFilter();
  const { isLoading: teamsIsLoading, isError: teamsIsError, data: teams, error: teamsError } = useAllTeams();
  const {
    isLoading: dateMarkersIsLoading,
    isError: dateMarkersIsError,
    data: dateMarkers,
    error: dateMarkersError
  } = useAllDateMarkers();
  const [searchText, setSearchText] = useState<string>('');
  // the chart scrolls back to today each time it changes
  const [todayClickCount, setTodayClickCount] = useState(0);
  const [timeWindow, setTimeWindow] = useState<GanttTimeWindow>(DEFAULT_GANTT_TIME_WINDOW);
  // some view windows (Year) never show tasks, regardless of the filter
  const windowShowsTasks = GANTT_TIME_WINDOWS[timeWindow].showTasks;
  const [debouncedSearchText, setDebouncedSearchText] = useState(searchText);
  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearchText(searchText), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timeout);
  }, [searchText]);
  const [addedProjects, setAddedProjects] = useState<ProjectGanttItem[]>([]);
  const [showAddProjectModal, setShowAddProjectModal] = useState(false);
  const [showAddWorkPackageModal, setShowAddWorkPackageModal] = useState(false);
  const [showAddTaskModal, setShowAddTaskModal] = useState(false);
  const [showSelectionModal, setShowSelectionModal] = useState(false);
  const [ganttChanges, setGanttChanges] = useState<GanttChange<BaseWbsElement | GanttProjectTask>[]>([]);
  const [requestEventChanges, setRequestEventChanges] = useState<RequestEventChange<BaseWbsElement | GanttProjectTask>[]>(
    []
  );
  const [selectedProject, setSelectedProject] = useState<ProjectGanttItem | undefined>(undefined);
  const [selectedTeam, setSelectedTeam] = useState<TeamPreview | undefined>(undefined);
  const [collections, setCollections] = useState<GanttCollection<TeamPreview, BaseWbsElement | GanttProjectTask>[]>([]);
  const [allProjects, setAllProjects] = useState<ProjectGanttItem[]>([]);
  const [editedProjects, setEditedProjects] = useState<ProjectGanttItem[]>([]);
  const [cascadedProjectIds, setCascadedProjectIds] = useState<Set<string>>(new Set());
  const user = useCurrentUser();
  /******************** Filters ***************************/
  const { filters, setFilters } = useGanttFilters('project-gantt');

  // only fetched while the retrospective view is on
  const {
    isLoading: retroProjectsIsLoading,
    isError: retroProjectsIsError,
    data: retroProjects,
    error: retroProjectsError
  } = useGetRetrospectiveTimelines(filters.startDate, filters.endDate, isRetro);

  // Local car filter state — resets to global selection whenever global car filter changes,
  // unless the link we arrived from specified cars (e.g. the executive summary), which take priority
  const [showCars, setShowCars] = useState<number[]>([]);
  const urlCarsKey = filters.showCars.filter((car) => !isNaN(car)).join(',');
  useEffect(() => {
    if (carFilterLoading) return;
    if (urlCarsKey) {
      setShowCars(urlCarsKey.split(',').map(Number));
      return;
    }
    setShowCars(selectedCar === 'all-cars' ? allCars.map((car) => car.wbsNum.carNumber) : [selectedCar.wbsNum.carNumber]);
  }, [carFilterLoading, selectedCar, allCars, urlCarsKey]);

  useEffect(() => {
    const requestRefresh = (
      projects: ProjectGanttItem[],
      teams: TeamPreview[],
      editedProjects: ProjectGanttItem[],
      addedProjects: ProjectGanttItem[],
      filters: GanttFilters,
      searchText: string
    ) => {
      let allProjects: ProjectGanttItem[] = JSON.parse(JSON.stringify(projects.concat(addedProjects))).map(
        reviveProjectGanttItem
      );

      allProjects = allProjects.map((project) => {
        const editedProject = editedProjects.find((proj) => proj.id === project.id);
        return editedProject ? editedProject : project;
      }); // I dont like how inefficient this is
      setAllProjects(allProjects);
      setCollections(
        constructCollectionsFromTeamPreviewAndProjects(
          teams,
          allProjects,
          filters,
          searchText,
          transformProjectToGanttTask,
          reviveProjectGanttItem
        )
      );
    };

    // the retrospective view is read-only, so it shows the fetched projects without any in-progress edits
    const requestRetrospectiveRefresh = (
      retroProjects: RetrospectiveProject[],
      teams: TeamPreview[],
      filters: GanttFilters,
      searchText: string
    ) => {
      setCollections(
        constructCollectionsFromTeamPreviewAndProjects(
          teams,
          retroProjects,
          filters,
          searchText,
          transformRetrospectiveProjectToGanttTask,
          reviveRetrospectiveProject
        )
      );
    };

    // the view window's task rule applies in both views, so retro filters the same way as standard
    const ganttFilters = { ...filters, showCars, hideTasks: (filters.hideTasks ?? false) || !windowShowsTasks };

    if (isRetro) {
      if (retroProjects && teams) {
        requestRetrospectiveRefresh(retroProjects, teams, ganttFilters, debouncedSearchText);
      }
    } else if (projects && teams) {
      requestRefresh(projects, teams, editedProjects, addedProjects, ganttFilters, debouncedSearchText);
    }
  }, [
    isRetro,
    retroProjects,
    teams,
    projects,
    addedProjects,
    setAllProjects,
    setCollections,
    editedProjects,
    filters,
    showCars,
    debouncedSearchText,
    history,
    windowShowsTasks
  ]);

  const handleSetGanttFilters = (newFilters: RetroGanttFilters) => {
    setFilters(newFilters);
  };

  // errors first: a failed query has no data, so checking for missing data first would leave the page loading forever
  if (projectsIsError) return <ErrorPage message={projectsError.message} />;
  if (teamTypesIsError) return <ErrorPage message={teamTypesError.message} />;
  if (teamsIsError) return <ErrorPage message={teamsError.message} />;
  if (dateMarkersIsError) return <ErrorPage message={dateMarkersError.message} />;
  if (
    projectsIsLoading ||
    teamTypesIsLoading ||
    teamsIsLoading ||
    carFilterLoading ||
    dateMarkersIsLoading ||
    !teams ||
    !projects ||
    !teamTypes
  )
    return <LoadingIndicator />;
  // failed retro is shown inside page rather than as an error page, so the toggle stays there to turn it off
  const retroFailed = isRetro && retroProjectsIsError;
  if (isRetro && !retroFailed && (retroProjectsIsLoading || !retroProjects)) return <LoadingIndicator />;

  const carFilterHandler = (car: number) => {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setShowCars((prev) => (event.target.checked ? Array.from(new Set([...prev, car])) : prev.filter((c) => c !== car)));
    };
  };

  const teamTypeFilterHandler = (teamType: TeamType) => {
    return (event: ChangeEvent<HTMLInputElement>) => {
      handleSetGanttFilters(
        event.target.checked
          ? {
              ...filters,
              showTeamTypes: Array.from(new Set([...filters.showTeamTypes, teamType.name]))
            }
          : { ...filters, showTeamTypes: filters.showTeamTypes.filter((t) => t !== teamType.name) }
      );
    };
  };

  const teamFilterHandler = (team: TeamPreview) => {
    return (event: ChangeEvent<HTMLInputElement>) => {
      handleSetGanttFilters(
        event.target.checked
          ? { ...filters, showTeams: Array.from(new Set([...filters.showTeams, team.teamName])) }
          : { ...filters, showTeams: filters.showTeams.filter((t) => t !== team.teamName) }
      );
    };
  };

  // Checked = show tasks, so hideTasks is the inverse of the checkbox state
  const showTasksHandler = (event: ChangeEvent<HTMLInputElement>) => {
    handleSetGanttFilters({ ...filters, hideTasks: !event.target.checked });
  };

  const teamTypeHandlers: {
    filterLabel: string;
    handler: (event: ChangeEvent<HTMLInputElement>) => void;
    defaultChecked: boolean;
  }[] = teamTypes.map((teamType) => {
    return {
      filterLabel: teamType.name,
      handler: teamTypeFilterHandler(teamType),
      defaultChecked: filters.showTeamTypes.includes(teamType.name)
    };
  });

  const teamHandlers: {
    filterLabel: string;
    handler: (event: ChangeEvent<HTMLInputElement>) => void;
    defaultChecked: boolean;
  }[] = teams.map((team) => {
    return {
      filterLabel: team.teamName,
      handler: teamFilterHandler(team),
      defaultChecked: filters.showTeams.includes(team.teamName)
    };
  });

  const carHandlers: {
    filterLabel: string;
    handler: (event: ChangeEvent<HTMLInputElement>) => void;
    defaultChecked: boolean;
  }[] = [...allCars]
    .sort((a, b) => b.wbsNum.carNumber - a.wbsNum.carNumber)
    .map((car) => {
      const carNum = car.wbsNum.carNumber;
      return {
        filterLabel: car.name,
        handler: carFilterHandler(carNum),
        defaultChecked: showCars.includes(carNum)
      };
    });

  // the cars the global car selector shows, which is where reset puts the local car filter back to
  const globalCarNumbers =
    selectedCar === 'all-cars' ? allCars.map((car) => car.wbsNum.carNumber) : [selectedCar.wbsNum.carNumber];

  const resetHandler = () => {
    history.push(routes.GANTT);
    localStorage.removeItem('project-gantt');
    setShowCars(globalCarNumbers);
  };

  // only a car selection that differs from the global selector counts as a filter, since reset can't clear the global one
  const carsDifferFromGlobal =
    showCars.length !== globalCarNumbers.length || globalCarNumbers.some((car) => !showCars.includes(car));

  const activeFilters: GanttActiveFilter[] = [
    ...(carsDifferFromGlobal
      ? allCars.filter((car) => showCars.includes(car.wbsNum.carNumber)).map((car) => ({ label: 'Car', value: car.name }))
      : []),
    ...filters.showTeamTypes.map((teamType) => ({ label: 'Division', value: teamType })),
    ...filters.showTeams.map((team) => ({ label: 'Team', value: team })),
    ...(filters.showOnlyOverdue ? [{ label: 'Overdue', value: 'only' }] : []),
    ...(searchText ? [{ label: 'Search', value: searchText }] : [])
  ];

  const resetAllFilters = () => {
    resetHandler();
    setSearchText('');
  };

  /* **************************************************** */
  /* ****************** Editability ********************* */

  // with a collection, only that team's edits are thrown away
  // without one, everything is cleared after saving
  const handleCancel = (collection?: GanttCollection<TeamPreview, BaseWbsElement | GanttProjectTask>) => {
    // a move that shifted work packages in other projects can't be undone one team at a time, so everything goes
    if (collection && cascadedProjectIds.size === 0) {
      const isTeamProject = (project: ProjectGanttItem) =>
        project.teams.some((team) => team.teamId === collection.element.teamId);
      const teamProjectWbsNums = projects
        .concat(addedProjects)
        .filter(isTeamProject)
        .map((project) => wbsPipe(project.wbsNum));

      setAddedProjects((prev) => prev.filter((project) => !isTeamProject(project)));
      setEditedProjects((prev) => prev.filter((project) => !isTeamProject(project)));
      setGanttChanges((prev) =>
        prev.filter((change) => !teamProjectWbsNums.includes(projectWbsPipe(change.element.wbsNum)))
      );
    } else {
      setAddedProjects([]);
      setEditedProjects([]);
      setGanttChanges([]);
      setCascadedProjectIds(new Set());
    }
    setSelectedTeam(undefined);
    setSelectedProject(undefined);
  };

  const onAddNewSubtask = (parent: GanttTask<BaseWbsElement | GanttProjectTask>) => {
    if (isProjectPreview(parent.element)) {
      setSelectedProject(parent.element);
      setShowSelectionModal(true);
    }
  };

  const onAddNewTask = (collection: GanttCollection<TeamPreview, BaseWbsElement | GanttProjectTask>) => {
    setSelectedTeam(collection.element);
    setShowAddProjectModal(true);
  };

  const handleAddWorkPackageInfo = (
    workPackageInfo: { name: string; stage?: WorkPackageStage },
    parentProject: ProjectGanttItem
  ) => {
    // a placeholder until it's saved
    // greater than every number on the chart, so tasks added under it can't be confused with an existing wp's
    // saving swaps in the number the server actually assigns
    const newWorkPackageNumber = Math.max(0, ...parentProject.workPackages.map((wp) => wp.wbsNum.workPackageNumber)) + 1;
    const id = uuidv4();
    const workPackage: GanttWorkPackage = {
      id,
      projectId: parentProject.id,
      name: workPackageInfo.name,
      startDate: new Date(),
      endDate: new Date(Date.now() + 1000 * 60 * 60 * 24 * 7),
      wbsNum: {
        carNumber: parentProject.wbsNum.carNumber,
        projectNumber: parentProject.wbsNum.projectNumber,
        workPackageNumber: newWorkPackageNumber
      },
      stage: workPackageInfo.stage,
      projectName: parentProject.name,
      status: WbsElementStatus.Inactive,
      orderInProject: newWorkPackageNumber,
      duration: 1,
      blocking: [],
      wbsElementId: '-1',
      events: []
    };

    addNewWorkPackageHandler(workPackage);

    createChange({
      id,
      type: 'create-sub-task',
      element: workPackage
    });
    setSelectedProject(undefined);
  };

  // a placeholder until the project is created: the chart leaves complete projects out, so counting them would reuse a
  // number already on the chart. The backend assigns the real one
  const getNewProjectNumber = (carNumber: number) => {
    const carProjectNumbers = allProjects
      .filter((project) => project.wbsNum.carNumber === carNumber)
      .map((project) => project.wbsNum.projectNumber);

    return Math.max(0, ...carProjectNumbers) + 1;
  };

  const handleWorkPackageSelected = () => {
    setShowAddWorkPackageModal(true);
  };

  const handleTaskSelected = () => {
    setShowAddTaskModal(true);
  };

  const handleAddTaskInfo = (
    taskInfo: {
      title: string;
      priority: TaskPriority;
      status: TaskStatus;
      assignees: string[];
      labels: TaskLabel[];
      notes: string;
      startDate: Date | null;
      deadline: Date | null;
      wpWbsNum?: WbsNumber;
    },
    parentProject: ProjectGanttItem
  ) => {
    const taskId = uuidv4();

    // Calculate deadline: use provided deadline or default to 1 week from now
    const deadline = taskInfo.deadline || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const startDate = taskInfo.startDate || new Date();

    const newTask: GanttProjectTask = {
      taskId,
      wbsNum: taskInfo.wpWbsNum ?? parentProject.wbsNum,
      title: taskInfo.title,
      notes: taskInfo.notes,
      createdBy: { userId: user.userId, firstName: user.firstName, lastName: user.lastName },
      assignees: [],
      labels: taskInfo.labels,
      blockedBy: [],
      deadline,
      startDate,
      priority: taskInfo.priority,
      status: taskInfo.status
    };

    addNewTaskHandler(newTask, parentProject.id);

    createChange({
      id: taskId,
      type: 'create-sub-task',
      element: newTask
    });
    setSelectedProject(undefined);
  };

  const handleAddProjectInfo = async (
    projectInfo: { name: string; carNumber: number },
    selectedTeam: { teamId: string; teamName: string }
  ) => {
    const mockProject: ProjectGanttItem = {
      id: uuidv4(),
      name: projectInfo.name,
      wbsNum: {
        carNumber: projectInfo.carNumber,
        projectNumber: getNewProjectNumber(projectInfo.carNumber),
        workPackageNumber: 0
      },
      status: WbsElementStatus.Inactive,
      workPackages: [],
      tasks: [],
      budget: 0,
      summary: '',
      teams: [selectedTeam],
      duration: 1,
      wbsElementId: '-1'
    };

    // Add to local state and create change request event
    addNewProjectHandler(mockProject);

    // Create a RequestEventChange for the modal system
    const requestChange: RequestEventChange<ProjectGanttItem> = {
      changeId: uuidv4(),
      element: mockProject,
      newStart: new Date(),
      newEnd: new Date(),
      type: 'create-task' // Projects use 'create-task' type in the modal system
    };

    setRequestEventChanges((prev) => [...prev, requestChange]);
    setSelectedTeam(undefined);
  };

  const createChange = (change: GanttChange<BaseWbsElement | GanttProjectTask>) => {
    setGanttChanges([...ganttChanges, change]);
  };

  const createChangeHandler = (change: GanttChange<BaseWbsElement | GanttProjectTask>) => {
    const parentProject = allProjects.find((project) => wbsPipe(project.wbsNum) === projectWbsPipe(change.element.wbsNum)); // Find the project that either the change is on, or the changes work package is a part of
    if (!parentProject) return;

    // work packages in other projects that depend on the moved one move with it
    const { updatedProject, otherUpdatedProjects } = applyChangesToWBSElement(
      [change],
      change.element,
      parentProject,
      allProjects
    );

    [updatedProject, ...otherUpdatedProjects].forEach((project) => {
      if (addedProjects.some((addedProject) => addedProject.id === project.id)) {
        setAddedProjects((prev) => [...prev.filter((prevProject) => prevProject.id !== project.id), project]);
      } else {
        setEditedProjects((prev) => [...prev.filter((prevProject) => prevProject.id !== project.id), project]);
      }
    });

    if (otherUpdatedProjects.length > 0) {
      setCascadedProjectIds((prev) => new Set([...prev, ...otherUpdatedProjects.map((project) => project.id)]));
    }

    createChange(change);
  };

  const saveChanges = async () => {
    try {
      if (ganttChanges.length > 0) {
        const requestEventChanges = constructFinalizedChanges(projects, addedProjects.concat(editedProjects), ganttChanges);
        setRequestEventChanges(requestEventChanges);
      } else {
        toast.success('Changes saved successfully!');
        handleCancel();
      }
    } catch (error) {
      if (error instanceof Error) {
        toast.error(error.message);
      }
    }
  };

  const AddProjectModal = () => {
    return (
      <AddGanttProjectModal
        showModal={showAddProjectModal}
        handleClose={() => setShowAddProjectModal(false)}
        addProject={(projectInfo) => {
          if (selectedTeam) {
            handleAddProjectInfo(projectInfo, selectedTeam);
          } else {
            toast.error('No Team Selected');
          }
        }}
        cars={allCars}
      />
    );
  };

  const AddWorkPackageModal = () => {
    return (
      <AddGanttWorkPackageModal
        showModal={showAddWorkPackageModal}
        handleClose={() => setShowAddWorkPackageModal(false)}
        addWorkPackage={(wpInfo) => {
          if (selectedProject) {
            handleAddWorkPackageInfo(wpInfo, selectedProject);
          } else {
            toast.error('No Parent Project Selected');
          }
        }}
      />
    );
  };

  const AddTaskModal = () => {
    return (
      <AddGanttTaskModal
        showModal={showAddTaskModal}
        handleClose={() => setShowAddTaskModal(false)}
        addTask={(taskInfo) => {
          if (selectedProject) {
            handleAddTaskInfo(taskInfo, selectedProject);
          } else {
            toast.error('No Parent Project Selected');
          }
        }}
        workPackages={selectedProject?.workPackages ?? []}
      />
    );
  };

  const SelectionModal = () => {
    return (
      <AddGanttSelectionModal
        showModal={showSelectionModal}
        handleClose={() => setShowSelectionModal(false)}
        onWorkPackageSelected={handleWorkPackageSelected}
        onTaskSelected={handleTaskSelected}
        projectName={selectedProject?.name || 'Project'}
      />
    );
  };

  const reverseEventChange = (change: RequestEventChange<BaseWbsElement | GanttProjectTask>) => {
    const { element } = change;
    switch (change.type) {
      case 'create-task':
        setAddedProjects((prev) => prev.filter((project) => project.id !== getElementId(element)));
        break;
      case 'edit-task':
        setEditedProjects((prev) => prev.filter((project) => project.id !== getElementId(element)));
    }
  };

  const removeActiveModal = (change: RequestEventChange<BaseWbsElement | GanttProjectTask>, cancelled: boolean) => {
    const newChanges = requestEventChanges.filter((newChange) => newChange.changeId !== change.changeId);
    setRequestEventChanges(newChanges);
    if (newChanges.length === 0) {
      handleCancel();
    }

    if (cancelled) {
      reverseEventChange(change);
    }
  };

  const addNewProjectHandler = (project: ProjectGanttItem) => {
    setAddedProjects((prev) => [...prev, project]);
  };

  const addNewWorkPackageHandler = (workPackage: GanttWorkPackage) => {
    const editedParentProject = editedProjects.find((project) => project.id === workPackage.projectId); // check for an already edited project
    if (editedParentProject) {
      editedParentProject.workPackages.push(workPackage);
      setEditedProjects((prev) => [...prev.filter((project) => project.id !== editedParentProject.id), editedParentProject]);
    } else {
      const newParentProject = addedProjects.find((project) => project.id === workPackage.projectId); // Check for a newly created project
      if (newParentProject) {
        newParentProject.workPackages.push(workPackage);
        setAddedProjects((prev) => [...prev.filter((project) => project.id !== newParentProject.id), newParentProject]);
      } else {
        const originalProject = projects.find((project) => project.id === workPackage.projectId); // Check for an unedited original project

        if (originalProject) {
          const copy = reviveProjectGanttItem(JSON.parse(JSON.stringify(originalProject))); // Need to maintain integrity of original projects
          copy.workPackages.push(workPackage);
          setEditedProjects((prev) => [...prev, copy]);
        }
      }
    }
  };

  const addNewTaskHandler = (task: GanttProjectTask, projectId: string) => {
    const editedParentProject = editedProjects.find((project) => project.id === projectId); // check for an already edited project
    if (editedParentProject) {
      editedParentProject.tasks.push(task);
      setEditedProjects((prev) => [...prev.filter((project) => project.id !== editedParentProject.id), editedParentProject]);
    } else {
      const newParentProject = addedProjects.find((project) => project.id === projectId); // Check for a newly created project
      if (newParentProject) {
        newParentProject.tasks.push(task);
        setAddedProjects((prev) => [...prev.filter((project) => project.id !== newParentProject.id), newParentProject]);
      } else {
        const originalProject = projects.find((project) => project.id === projectId); // Check for an unedited original project

        if (originalProject) {
          const copy = reviveProjectGanttItem(JSON.parse(JSON.stringify(originalProject))); // Need to maintain integrity of original projects
          copy.tasks.push(task);
          setEditedProjects((prev) => [...prev, copy]);
        }
      }
    }
  };

  const highlightProjectComparator = (
    highlightedElement: BaseWbsElement | GanttProjectTask,
    wbsElement: BaseWbsElement | GanttProjectTask
  ) => {
    return projectWbsPipe(highlightedElement.wbsNum) === projectWbsPipe(wbsElement.wbsNum);
  };

  const highlightWorkPackageComparator = (
    highlightedElement: BaseWbsElement | GanttProjectTask,
    wbsElement: BaseWbsElement | GanttProjectTask
  ) => {
    return wbsPipe(highlightedElement.wbsNum) === wbsPipe(wbsElement.wbsNum);
  };

  /* **************************************************** */

  // edits that haven't been saved or cancelled yet; switching to the read-only retrospective view would hide them
  const hasUnsavedEdits =
    ganttChanges.length > 0 || editedProjects.length > 0 || addedProjects.length > 0 || requestEventChanges.length > 0;

  // in the retrospective view the chart also has to reach each work package's original dates, so its bracket isn't cut off
  const allWorkPackages: { startDate: Date; endDate: Date }[] =
    isRetro && retroProjects
      ? retroProjects.flatMap((project) =>
          project.workPackages.flatMap((wp) => [
            wp,
            { startDate: wp.originalStartDate, endDate: addWeeksToDate(wp.originalStartDate, wp.originalDuration) }
          ])
        )
      : projects.concat(addedProjects).flatMap((project) => project.workPackages);

  // the chart also has to reach tasks outside their wp's dates
  // counts hidden tasks too, since a project's bar still stretches to its tasks when their rows are hidden
  const projectsOnChart: { tasks: GanttProjectTask[] }[] =
    isRetro && retroProjects ? retroProjects : projects.concat(addedProjects);
  const taskDates = projectsOnChart.flatMap((project) => getTaskDateRanges(project.tasks));

  const { start: startDate, end: endDate } = getGanttDateBounds([...allWorkPackages, ...taskDates]);

  const chips = (
    // pushed to the right, so any room the search bar doesn't use becomes a gap after the title
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', width: '100%', gap: 2, mx: 2 }}>
      {/* width 0 so the search bar fills what's left, otherwise the header creates a second row. In standard mode it's
      never narrower than its placeholder; in retro mode the search bar gives up room for the retro start picker */}
      <Box sx={{ flexGrow: 1, width: 0, minWidth: isRetro ? 80 : 170, maxWidth: 220, '& > div': { width: 'auto', mr: 0 } }}>
        <SearchBar placeholder="Search projects" searchText={searchText} setSearchText={setSearchText} />
      </Box>
      {isRetro && (
        <DatePicker
          value={filters.startDate ?? null}
          label={'Retro Start'}
          onChange={(date) => {
            // incomplete or impossible dates come through as Invalid Date, which can't go in the URL
            if (date && isNaN(date.getTime())) return;
            handleSetGanttFilters({ ...filters, startDate: date ?? undefined });
          }}
          // small, like the search bar and view window dropdown, so the header doesn't grow. It sits before Today and
          // View so those stay put when retro turns on
          slotProps={{ textField: { size: 'small' } }}
          sx={{ width: 150, flexShrink: 0 }}
        />
      )}
      <NERButton
        variant="outlined"
        size="small"
        onClick={() => setTodayClickCount((count) => count + 1)}
        sx={{
          color: 'text.primary',
          borderColor: 'text.primary',
          flexShrink: 0,
          '&:hover': { bgcolor: 'text.primary', borderColor: 'text.primary', color: 'primary.main' }
        }}
      >
        Today
      </NERButton>
      <GanttTimeWindowDropdown timeWindow={timeWindow} onChange={setTimeWindow} />
    </Box>
  );

  const headerRight = (
    <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end', alignItems: 'center' }}>
      <GanttChartColorLegend />
      <GanttChartFiltersButton
        carHandlers={carHandlers}
        teamTypeHandlers={teamTypeHandlers}
        teamHandlers={teamHandlers}
        showTasks={windowShowsTasks && !(filters.hideTasks ?? false)}
        showTasksDisabled={!windowShowsTasks}
        showTasksHandler={showTasksHandler}
        resetHandler={resetHandler}
      />
    </Box>
  );

  return (
    <>
      <AddProjectModal />
      <AddWorkPackageModal />
      <AddTaskModal />
      <SelectionModal />
      {requestEventChanges.map((change) => (
        <GanttRequestChangeModal
          change={change}
          open
          handleClose={(didCancel) => removeActiveModal(change, didCancel)}
          originalProjects={projects ?? []}
        />
      ))}
      <PageLayout
        title={isRetro ? 'Retrospective' : 'Gantt Chart'}
        titleColor={isRetro ? theme.palette.primary.main : undefined}
        titleAdornment={<RetrospectiveToggle checked={isRetro} onChange={setIsRetro} disabled={hasUnsavedEdits} />}
        chips={chips}
        headerRight={headerRight}
        titleColumns="auto"
        // the legend gets room from the search bar until it fits without scrolling
        headerRightGrowsToFit
      >
        {retroFailed ? (
          <Alert severity="error">
            Couldn't load retro: {retroProjectsError?.message}. Turn off Retrospective to go back to the Gantt chart.
          </Alert>
        ) : (
          <Box sx={{ position: 'relative' }}>
            {/* The chart stays mounted under the empty state so its expanded rows and edit mode survive,
              and isolation keeps the chart's own z-index layers beneath the empty state */}
            <Box sx={{ isolation: 'isolate' }}>
              <GanttChart
                collections={collections}
                timeWindow={timeWindow}
                startDate={startDate}
                endDate={endDate}
                dateMarkers={dateMarkers}
                todayClickCount={todayClickCount}
                // retro is read-only
                editability={
                  isRetro
                    ? undefined
                    : {
                        onEditPressed: (collection) => setSelectedTeam(collection.element),
                        onCancelChanges: handleCancel,
                        onCreateChange: createChangeHandler,
                        highlightedChange: requestEventChanges[requestEventChanges.length - 1],
                        onNewTaskPressed: onAddNewTask,
                        onNewSubTaskPressed: onAddNewSubtask,
                        createTaskTitle: 'Create New Project',
                        onSavePressed: saveChanges,
                        highlightSubtaskComparator: highlightWorkPackageComparator,
                        highlightTaskComparator: highlightProjectComparator
                      }
                }
              />
            </Box>
            {isGanttChartEmpty(collections) && (
              <Box sx={{ position: 'absolute', inset: 0, bgcolor: 'background.default' }}>
                <GanttChartEmptyState
                  activeFilters={activeFilters}
                  onReset={resetAllFilters}
                  note={
                    // only show note while the global car filter is what's actually applied
                    selectedCar !== 'all-cars' && !carsDifferFromGlobal
                      ? `Showing ${selectedCar.name} from the global car selector`
                      : undefined
                  }
                />
              </Box>
            )}
          </Box>
        )}
      </PageLayout>
    </>
  );
};

export default ProjectGanttChartPage;
