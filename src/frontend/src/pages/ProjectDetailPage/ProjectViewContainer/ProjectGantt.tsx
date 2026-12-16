/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { GanttWorkPackage } from 'shared';
import { Box } from '@mui/material';
import GanttChart from '../../GanttPage/GanttChart/GanttChart';
import { GanttCollection, getGanttDateBounds, transformWorkPackageToGanttTask } from '../../../utils/gantt.utils';
import { useAllDateMarkers } from '../../../hooks/date-markers.hooks';
import LoadingIndicator from '../../../components/LoadingIndicator';
import ErrorPage from '../../ErrorPage';

interface ProjectGanttProps {
  workPackages: GanttWorkPackage[];
}

const ProjectGantt: React.FC<ProjectGanttProps> = ({ workPackages }) => {
  const {
    isLoading: dateMarkersIsLoading,
    isError: dateMarkersIsError,
    data: dateMarkers,
    error: dateMarkersError
  } = useAllDateMarkers();

  if (dateMarkersIsError) return <ErrorPage message={dateMarkersError.message} />;
  if (dateMarkersIsLoading || !dateMarkers) return <LoadingIndicator />;
  if (workPackages.length === 0) return <Box sx={{ my: 2 }} />;

  const { start: startDate, end: endDate } = getGanttDateBounds(workPackages);

  const collection: GanttCollection<string, GanttWorkPackage> = {
    id: 'project-gantt',
    element: 'Work Packages',
    title: 'Work Packages',
    tasks: workPackages.map((wp) => transformWorkPackageToGanttTask(wp, workPackages))
  };

  return (
    <Box sx={{ my: 2 }}>
      <GanttChart collections={[collection]} startDate={startDate} endDate={endDate} dateMarkers={dateMarkers} />
    </Box>
  );
};

export default ProjectGantt;
