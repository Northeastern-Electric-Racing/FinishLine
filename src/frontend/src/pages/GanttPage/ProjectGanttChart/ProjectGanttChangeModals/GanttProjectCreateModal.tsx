import { Box, Typography } from '@mui/material';
import { dateToMidnightUTC, ProjectGanttItem } from 'shared';
import dayjs from 'dayjs';
import LoadingIndicator from '../../../../components/LoadingIndicator';
import { useToast } from '../../../../hooks/toasts.hooks';
import { NERDraggableFormModal } from '../../../../components/NERDraggableFormModal';
import { getProjectStartDate, getProjectEndDate } from '../../../../utils/gantt.utils';
import { useCreateSingleProject } from '../../../../hooks/projects.hooks';
import { CreateSingleProjectPayload } from '../../../../utils/types';
import { WorkPackageApiInputs } from '../../../../apis/work-packages.api';
import { useCreateSingleWorkPackage } from '../../../../hooks/work-packages.hooks';
import { GanttRequestChangeModalProps } from './GanttRequestChangeModal';
import { useCreateTask } from '../../../../hooks/tasks.hooks';

interface GanttProjectCreateModalProps extends GanttRequestChangeModalProps {}

export const GanttProjectCreateModal = ({ change, handleClose, open }: GanttProjectCreateModalProps) => {
  const toast = useToast();
  const { isLoading, mutateAsync: createProject } = useCreateSingleProject();
  const { isLoading: workPackageIsLoading, mutateAsync: createWorkPackage } = useCreateSingleWorkPackage();
  const { isLoading: isLoadingTaskCreate, mutateAsync: createSingleTask } = useCreateTask();
  const project = change.element as ProjectGanttItem;
  const startDate = getProjectStartDate(project);
  const latestEndDate = getProjectEndDate(project);

  if (isLoading || workPackageIsLoading || isLoadingTaskCreate) return <LoadingIndicator />;

  const changeInTimeline = `${dayjs(startDate).format('MMMM D, YYYY')} - ${dayjs(latestEndDate).format('MMMM D, YYYY')}`;

  const handleSubmit = async () => {
    const [selectedTeam] = project.teams;

    const teamIds: string[] = selectedTeam ? [selectedTeam.teamId] : [];

    const payload: CreateSingleProjectPayload = {
      name: project.name,
      budget: 0,
      summary: `New Project for ${project.name}`,
      descriptionBullets: [],
      leadId: undefined,
      managerId: undefined,
      links: [],
      teamIds,
      carNumber: project.wbsNum.carNumber
    };

    const workPackagePayloads: WorkPackageApiInputs[] = project.workPackages.map((workPackage) => ({
      name: workPackage.name,
      startDate: dateToMidnightUTC(workPackage.startDate).toISOString(),
      duration: dayjs(workPackage.endDate).diff(dayjs(workPackage.startDate), 'week'),
      // work packages added on the chart start with no dependencies or bullets
      blockedBy: [],
      descriptionBullets: [],
      stage: workPackage.stage ?? 'NONE'
    }));

    try {
      const createdProject = await createProject(payload);
      toast.success('Project Created Successfully!');

      // the project exists now, so a failure from here on only skips that item; stopping would leave the modal open,
      // and saving again would create a second project
      // tasks added under a new wp carry its placeholder number, so record the number the server assigns
      const savedWorkPackageNumbers = new Map<number, number>();
      const failedWorkPackageNumbers = new Set<number>();
      let createdWorkPackageCount = 0;
      for (const [index, workPackage] of workPackagePayloads.entries()) {
        const placeholderNumber = project.workPackages[index].wbsNum.workPackageNumber;
        try {
          const created = await createWorkPackage({ ...workPackage, projectWbsNum: createdProject.wbsNum });
          savedWorkPackageNumbers.set(placeholderNumber, created.wbsNum.workPackageNumber);
          createdWorkPackageCount++;
        } catch (error) {
          failedWorkPackageNumbers.add(placeholderNumber);
          toast.error(
            `Failed to create work package ${workPackage.name}: ${error instanceof Error ? error.message : error}`
          );
        }
      }
      if (createdWorkPackageCount > 0) toast.success(`Successfully created ${createdWorkPackageCount} work package(s)`);

      let createdTaskCount = 0;
      for (const task of project.tasks) {
        const placeholderNumber = task.wbsNum.workPackageNumber;
        if (failedWorkPackageNumbers.has(placeholderNumber)) {
          toast.error(`Skipped task ${task.title}: its work package wasn't created`);
          continue;
        }
        try {
          await createSingleTask({
            // the task was added under the chart's placeholder project and work package numbers
            wbsNum: {
              ...task.wbsNum,
              projectNumber: createdProject.wbsNum.projectNumber,
              workPackageNumber: savedWorkPackageNumbers.get(placeholderNumber) ?? placeholderNumber
            },
            title: task.title,
            priority: task.priority,
            status: task.status,
            assignees: task.assignees.map((user) => user.userId),
            notes: task.notes || '',
            labelIds: task.labels.map((l) => l.taskLabelId),
            blockedByIds: task.blockedBy.map((b) => b.taskId),
            deadline: task.deadline ? dateToMidnightUTC(task.deadline).toISOString() : undefined,
            startDate: task.startDate ? dateToMidnightUTC(task.startDate).toISOString() : undefined
          });
          createdTaskCount++;
        } catch (error) {
          console.error('Error creating task:', error);
          toast.error(`Failed to create task: ${task.title}`);
        }
      }
      if (createdTaskCount > 0) toast.success(`Successfully created ${createdTaskCount} task(s)`);

      handleClose(false);
    } catch (e) {
      if (e instanceof Error) {
        toast.error(e.message);
      }
    }
  };

  return (
    <NERDraggableFormModal
      open={open}
      title={'New Project: ' + project.name}
      handleSubmit={handleSubmit}
      onHide={() => handleClose(true)}
    >
      <Box sx={{ padding: 2, borderRadius: '10px 0 10px 0' }}>
        <Typography sx={{ fontSize: '1em' }}>{`New: ${changeInTimeline}`}</Typography>
        <Typography>
          Are you sure you want to create this project with the existing timeline and its work packages? Changing this will
          not require a change request
        </Typography>
      </Box>
    </NERDraggableFormModal>
  );
};
