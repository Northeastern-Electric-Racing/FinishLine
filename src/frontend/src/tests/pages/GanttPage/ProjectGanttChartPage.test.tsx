/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { render, screen, routerWrapperBuilder, fireEvent } from '../../test-support/test-utils';
import { routes } from '../../../utils/routes';
import { mockUseQueryResult } from '../../test-support/test-data/test-utils.stub';
import { exampleAuthenticatedAdminUser } from '../../test-support/test-data/authenticated-user.stub';
import * as projectHooks from '../../../hooks/projects.hooks';
import * as teamHooks from '../../../hooks/teams.hooks';
import * as teamTypeHooks from '../../../hooks/team-types.hooks';
import * as userHooks from '../../../hooks/users.hooks';
import * as retrospectiveHooks from '../../../hooks/retrospective.hooks';
import * as dateMarkerHooks from '../../../hooks/date-markers.hooks';
import { RETROSPECTIVE_MODE_STORAGE_KEY } from '../../../hooks/gantt.hooks';
import ProjectGanttChartPage from '../../../pages/GanttPage/ProjectGanttChart/ProjectGanttChartPage';
import {
  BaseDateMarker,
  ProjectGanttItem,
  RetrospectiveProject,
  RetrospectiveWorkPackage,
  TeamPreview,
  TeamType,
  WbsElementStatus
} from 'shared';
import { ToastContext } from '../../../components/Toast/ToastProvider';
import { datePipe } from '../../../utils/pipes';

// a stable value, like the real context provides; a new object every render would loop the page's car filter effect
vi.mock('../../../app/AppGlobalCarFilterContext', () => {
  const carFilter = {
    selectedCar: 'all-cars',
    allCars: [],
    setSelectedCar: () => {},
    isLoading: false,
    error: null
  };
  return { useGlobalCarFilter: () => carFilter };
});

// fetches its own data and isn't part of what's under test
vi.mock('../../../pages/GanttPage/ProjectGanttChart/AddGanttTaskModal', () => ({
  __esModule: true,
  default: () => null
}));

// the real picker won't produce an Invalid Date in jsdom, so this stand-in hands the page's onChange exact values
vi.mock('@mui/x-date-pickers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@mui/x-date-pickers')>()),
  DatePicker: ({ label, onChange }: { label: string; onChange: (date: Date | null) => void }) => (
    <div aria-label={label}>
      <button onClick={() => onChange(new Date(NaN))}>pick impossible date</button>
      <button onClick={() => onChange(new Date(2026, 2, 15))}>pick Mar 15 2026</button>
    </div>
  )
}));

vi.mock('../../../layouts/PageTitle/PageBreadcrumbs', () => ({
  __esModule: true,
  default: () => <div>page-breadcrumbs</div>
}));

const testProject: ProjectGanttItem = {
  id: 'project-1',
  name: 'Test Project',
  wbsNum: { carNumber: 1, projectNumber: 1, workPackageNumber: 0 },
  status: WbsElementStatus.Active,
  workPackages: [],
  tasks: [],
  budget: 0,
  summary: '',
  teams: [{ teamId: 'team-1', teamName: 'Team 1' }] as ProjectGanttItem['teams'],
  duration: 1,
  wbsElementId: 'wbs-1'
};

// its work package runs 03/01 – 03/08, and the task is due 04/06, so the chart runs through the end of 04/06
const projectWithLateTask = {
  ...testProject,
  workPackages: [
    {
      id: 'wp-1',
      name: 'Bodywork',
      wbsNum: { carNumber: 1, projectNumber: 1, workPackageNumber: 1 },
      startDate: new Date(2027, 2, 1),
      endDate: new Date(2027, 2, 8),
      blocking: [],
      events: []
    }
  ],
  tasks: [
    {
      taskId: 'task-1',
      title: 'Order parts',
      wbsNum: { carNumber: 1, projectNumber: 1, workPackageNumber: 0 },
      startDate: new Date(2027, 3, 5),
      deadline: new Date(2027, 3, 6),
      createdBy: { userId: 'u', firstName: 'A', lastName: 'B' },
      assignees: [],
      blockedBy: []
    }
  ]
} as unknown as ProjectGanttItem;

interface MockGanttChartProps {
  startDate: Date;
  endDate: Date;
  todayClickCount?: number;
  editability?: { onCreateChange: (change: unknown) => void; onCancelChanges: (collection?: unknown) => void };
}

// the chart itself is covered elsewhere; here we only care whether it's editable, plus buttons that drive the page's
// own edit callbacks. testProject is read on click, after this file has finished loading
vi.mock('../../../pages/GanttPage/GanttChart/GanttChart', () => ({
  __esModule: true,
  default: ({ startDate, endDate, editability, todayClickCount }: MockGanttChartProps) => (
    <div>
      {editability ? 'editable chart' : 'read-only chart'}
      <span>{`today clicks ${todayClickCount}`}</span>
      <span>{`chart range ${datePipe(startDate)} to ${datePipe(endDate)}`}</span>
      {editability && (
        <>
          <button
            onClick={() =>
              editability.onCreateChange({ id: 'change-1', element: testProject, type: 'shift-by-days', days: 7 })
            }
          >
            make edit
          </button>
          {/* each team section cancels with its own collection */}
          <button onClick={() => editability.onCancelChanges({ element: { teamId: 'team-1' } })}>cancel Team 1 edits</button>
          <button onClick={() => editability.onCancelChanges({ element: { teamId: 'team-2' } })}>cancel Team 2 edits</button>
        </>
      )}
    </div>
  )
}));

const renderComponent = (search = '') => {
  const RouterWrapper = routerWrapperBuilder({ path: routes.GANTT, route: routes.GANTT + search });
  return render(
    <RouterWrapper>
      <ToastContext.Provider value={{ addToast: vi.fn() }}>
        <ProjectGanttChartPage />
      </ToastContext.Provider>
    </RouterWrapper>
  );
};

describe('ProjectGanttChartPage retrospective toggle', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.spyOn(userHooks, 'useCurrentUser').mockReturnValue(exampleAuthenticatedAdminUser);
    vi.spyOn(projectHooks, 'useAllProjectsGantt').mockReturnValue(
      mockUseQueryResult<ProjectGanttItem[]>(false, false, [testProject])
    );
    vi.spyOn(teamHooks, 'useAllTeams').mockReturnValue(mockUseQueryResult<TeamPreview[]>(false, false, []));
    vi.spyOn(teamTypeHooks, 'useAllTeamTypes').mockReturnValue(mockUseQueryResult<TeamType[]>(false, false, []));
    vi.spyOn(retrospectiveHooks, 'useGetRetrospectiveTimelines').mockReturnValue(
      mockUseQueryResult<RetrospectiveProject[]>(false, false, [])
    );
    vi.spyOn(dateMarkerHooks, 'useAllDateMarkers').mockReturnValue(mockUseQueryResult<BaseDateMarker[]>(false, false, []));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('starts in the standard view', () => {
    renderComponent();

    expect(screen.getByText('Gantt Chart')).toBeInTheDocument();
    expect(screen.queryByText('Retrospective')).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Retrospective' })).not.toBeChecked();
    expect(screen.queryByLabelText('Retro Start')).not.toBeInTheDocument();
    expect(screen.getByText('editable chart')).toBeInTheDocument();
    // the retrospective data isn't fetched until the toggle is on
    expect(retrospectiveHooks.useGetRetrospectiveTimelines).toHaveBeenLastCalledWith(undefined, undefined, false);
  });

  it('switches to the read-only retrospective view when toggled on', () => {
    renderComponent();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Retrospective' }));

    const title = screen.getByRole('heading', { name: 'Retrospective' });
    expect(title).toBeInTheDocument();
    expect(title).toHaveStyle({ color: '#ef4345' });
    expect(screen.queryByText('Gantt Chart')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Retro Start')).toBeInTheDocument();
    expect(screen.getByText('read-only chart')).toBeInTheDocument();
    expect(retrospectiveHooks.useGetRetrospectiveTimelines).toHaveBeenLastCalledWith(undefined, undefined, true);
  });

  it('keeps the setting for the session', () => {
    const { unmount } = renderComponent();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Retrospective' }));
    expect(sessionStorage.getItem(RETROSPECTIVE_MODE_STORAGE_KEY)).toBe('true');
    unmount();

    renderComponent();

    expect(screen.getByRole('checkbox', { name: 'Retrospective' })).toBeChecked();
    expect(screen.getByRole('heading', { name: 'Retrospective' })).toBeInTheDocument();
  });

  it('goes back to the standard view when toggled off', () => {
    sessionStorage.setItem(RETROSPECTIVE_MODE_STORAGE_KEY, 'true');
    renderComponent();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Retrospective' }));

    expect(screen.getByText('Gantt Chart')).toBeInTheDocument();
    expect(screen.getByText('editable chart')).toBeInTheDocument();
    expect(sessionStorage.getItem(RETROSPECTIVE_MODE_STORAGE_KEY)).toBe('false');
  });

  it('disables the toggle while there are unsaved edits', () => {
    renderComponent();

    fireEvent.click(screen.getByRole('button', { name: 'make edit' }));

    expect(screen.getByRole('checkbox', { name: 'Retrospective' })).toBeDisabled();
  });

  it('enables the toggle again once the edits are cancelled', () => {
    renderComponent();
    fireEvent.click(screen.getByRole('button', { name: 'make edit' }));

    fireEvent.click(screen.getByRole('button', { name: 'cancel Team 1 edits' }));

    expect(screen.getByRole('checkbox', { name: 'Retrospective' })).toBeEnabled();
  });

  it("keeps a team's edits when a different team cancels", () => {
    renderComponent();
    fireEvent.click(screen.getByRole('button', { name: 'make edit' }));

    fireEvent.click(screen.getByRole('button', { name: 'cancel Team 2 edits' }));

    // Team 1's edit is still unsaved
    expect(screen.getByRole('checkbox', { name: 'Retrospective' })).toBeDisabled();
  });

  it('asks the chart to scroll back to today each time Today is clicked', () => {
    renderComponent();
    expect(screen.getByText('today clicks 0')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));
    fireEvent.click(screen.getByRole('button', { name: 'Today' }));

    expect(screen.getByText('today clicks 2')).toBeInTheDocument();
  });

  it('shows the Today button in the retrospective view too', () => {
    sessionStorage.setItem(RETROSPECTIVE_MODE_STORAGE_KEY, 'true');
    renderComponent();

    fireEvent.click(screen.getByRole('button', { name: 'Today' }));

    expect(screen.getByText('today clicks 1')).toBeInTheDocument();
  });

  it('shows the error page when the projects fail to load', () => {
    vi.spyOn(projectHooks, 'useAllProjectsGantt').mockReturnValue(
      mockUseQueryResult<ProjectGanttItem[]>(false, true, undefined, new Error('projects broke'))
    );

    renderComponent();

    expect(screen.getByText('projects broke')).toBeInTheDocument();
  });

  it('shows a failed retrospective inside the page, so it can still be turned off', () => {
    sessionStorage.setItem(RETROSPECTIVE_MODE_STORAGE_KEY, 'true');
    vi.spyOn(retrospectiveHooks, 'useGetRetrospectiveTimelines').mockReturnValue(
      mockUseQueryResult<RetrospectiveProject[]>(false, true, undefined, new Error('retro broke'))
    );
    renderComponent();

    expect(screen.getByText(/Couldn't load retro: retro broke/)).toBeInTheDocument();
    expect(screen.queryByText('read-only chart')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Retrospective' }));

    expect(screen.getByText('Gantt Chart')).toBeInTheDocument();
    expect(screen.getByText('editable chart')).toBeInTheDocument();
  });

  it('ignores an impossible retro start date instead of crashing', () => {
    sessionStorage.setItem(RETROSPECTIVE_MODE_STORAGE_KEY, 'true');
    renderComponent();

    fireEvent.click(screen.getByRole('button', { name: 'pick impossible date' }));

    expect(screen.getByRole('heading', { name: 'Retrospective' })).toBeInTheDocument();
    expect(retrospectiveHooks.useGetRetrospectiveTimelines).toHaveBeenLastCalledWith(undefined, undefined, true);
  });

  it('uses a valid retro start date', () => {
    sessionStorage.setItem(RETROSPECTIVE_MODE_STORAGE_KEY, 'true');
    renderComponent();

    fireEvent.click(screen.getByRole('button', { name: 'pick Mar 15 2026' }));

    expect(retrospectiveHooks.useGetRetrospectiveTimelines).toHaveBeenLastCalledWith(new Date(2026, 2, 15), undefined, true);
  });

  it('stretches the chart to fit a task that ends after the work packages', () => {
    vi.spyOn(projectHooks, 'useAllProjectsGantt').mockReturnValue(
      mockUseQueryResult<ProjectGanttItem[]>(false, false, [projectWithLateTask])
    );

    renderComponent();

    expect(screen.getByText('chart range 03/01/2027 to 04/07/2027')).toBeInTheDocument();
  });

  it("still stretches the chart to a hidden task, since the project's bar still reaches it", () => {
    vi.spyOn(projectHooks, 'useAllProjectsGantt').mockReturnValue(
      mockUseQueryResult<ProjectGanttItem[]>(false, false, [projectWithLateTask])
    );

    renderComponent('?hideTasks=true');

    expect(screen.getByText('chart range 03/01/2027 to 04/07/2027')).toBeInTheDocument();
  });

  it('stretches the retro chart to fit original dates outside the actual ones', () => {
    // actually ran 03/02 – 03/16, but was originally planned for 02/02 – 04/13
    const workPackage = {
      id: 'wp-1',
      name: 'Bodywork',
      wbsNum: { carNumber: 1, projectNumber: 1, workPackageNumber: 1 },
      startDate: new Date(2026, 2, 2),
      endDate: new Date(2026, 2, 16),
      duration: 2,
      originalStartDate: new Date(2026, 1, 2),
      originalDuration: 10,
      blockedBy: [],
      events: []
    } as unknown as RetrospectiveWorkPackage;
    vi.spyOn(retrospectiveHooks, 'useGetRetrospectiveTimelines').mockReturnValue(
      mockUseQueryResult<RetrospectiveProject[]>(false, false, [{ ...testProject, workPackages: [workPackage] }])
    );
    sessionStorage.setItem(RETROSPECTIVE_MODE_STORAGE_KEY, 'true');

    renderComponent();

    expect(screen.getByText('chart range 02/02/2026 to 04/13/2026')).toBeInTheDocument();
  });
});
