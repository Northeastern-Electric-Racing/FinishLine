import { Alert, Box, FormControl, InputLabel, TextField, Typography } from '@mui/material';
import {
  dateToMidnightUTC,
  ProjectDetail,
  ProjectGanttItem,
  GanttProjectTask,
  BaseWbsElement,
  GanttWorkPackage
} from 'shared';
import { useRef, useState } from 'react';
import dayjs from 'dayjs';
import LoadingIndicator from '../../../../components/LoadingIndicator';
import { useCreateStandardChangeRequest } from '../../../../hooks/change-requests.hooks';
import { useSingleProject } from '../../../../hooks/projects.hooks';
import { useCreateSingleWorkPackage } from '../../../../hooks/work-packages.hooks';
import { useCreateTask, useEditTask, CreateTaskPayload, TaskPayload } from '../../../../hooks/tasks.hooks';
import { useToast } from '../../../../hooks/toasts.hooks';
import { NERDraggableFormModal } from '../../../../components/NERDraggableFormModal';
import { GanttRequestChangeModalProps } from './GanttRequestChangeModal';

interface GanttTimeLineChangeModalProps extends GanttRequestChangeModalProps {
  // the project as the server sent it, to tell what was edited on the chart; undefined if it was added on the chart
  originalProject?: ProjectGanttItem;
}

export const GanttTimeLineChangeModal = ({ change, handleClose, open, originalProject }: GanttTimeLineChangeModalProps) => {
  const toast = useToast();
  const [explanationForChange, setExplanationForChange] = useState('');
  // keep track of changes that have already saved so that pressing Save again after a failure only retries what failed
  const saved = useRef({
    changeRequests: new Set<string>(), // moved WPs ids
    workPackages: new Set<string>(), // new WPs placeholder ids
    workPackageNumbers: new Map<number, number>(), // new WP placeholder number -> number the server assigned
    createdTasks: new Set<string>(),
    editedTasks: new Set<string>()
  });
  const { isLoading: isLoadingWorkPackageCreate, mutateAsync: createSingleWorkPackage } = useCreateSingleWorkPackage();
  const { isLoading: isLoadingTaskCreate, mutateAsync: createTask } = useCreateTask();
  const { isLoading: isLoadingTaskEdit, mutateAsync: editTask } = useEditTask();
  const { isLoading: isLoadingChangeRequest, mutateAsync: createStandardChangeRequest } = useCreateStandardChangeRequest();

  const project = change.element as ProjectGanttItem;

  const editedWorkPackages: GanttWorkPackage[] = [];
  const createdWorkPackages: GanttWorkPackage[] = [];
  project.workPackages.forEach((workPackage) => {
    if (workPackage.wbsElementId === '-1') {
      createdWorkPackages.push(workPackage);
    } else {
      const existingWorkPackage = originalProject?.workPackages.find((wp) => workPackage.id === wp.id);
      if (
        existingWorkPackage &&
        (existingWorkPackage.startDate.getTime() !== workPackage.startDate.getTime() ||
          existingWorkPackage.endDate.getTime() !== workPackage.endDate.getTime())
      ) {
        editedWorkPackages.push(workPackage);
      }
    }
  });

  // a moved WP becomes a CR, and approving it overwrites every field from the request, so the
  // fields the chart doesn't change come from the full project as it is now
  const {
    data: projectDetail,
    isLoading: isLoadingProjectDetail,
    isError: projectDetailIsError,
    error: projectDetailError,
    isFetching: isFetchingProjectDetail,
    refetch: refetchProjectDetail
  } = useSingleProject(editedWorkPackages.length > 0 ? project.wbsNum : undefined);

  // display a failed load inside the modal rather than an error page to keep Cancel button accessible
  if (projectDetailIsError) {
    return (
      <NERDraggableFormModal
        open={open}
        title={project.name}
        disableSuccessButton
        handleSubmit={() => {}}
        onHide={() => handleClose(true)}
      >
        <Box sx={{ padding: 2 }}>
          <Alert severity="error">
            Couldn't load the project, so moved work packages can't be saved: {projectDetailError?.message}
          </Alert>
        </Box>
      </NERDraggableFormModal>
    );
  }
  if (
    isLoadingWorkPackageCreate ||
    isLoadingTaskCreate ||
    isLoadingTaskEdit ||
    isLoadingChangeRequest ||
    isLoadingProjectDetail ||
    (editedWorkPackages.length > 0 && !projectDetail)
  )
    return <LoadingIndicator />;

  const handleExplanationChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setExplanationForChange(event.target.value);
  };

  const changeInTimeline = (startDate: Date, endDate: Date) => {
    return `${dayjs(startDate).format('MMMM D, YYYY')} - ${dayjs(endDate).format('MMMM D, YYYY')}`;
  };

  const editedTasks: GanttProjectTask[] = [];
  const createdTasks: GanttProjectTask[] = [];
  project.tasks.forEach((task) => {
    const existingTask = originalProject?.tasks.find((t) => t.taskId === task.taskId);
    if (!existingTask) {
      createdTasks.push(task);
    } else {
      const hasChanges =
        existingTask.title !== task.title ||
        existingTask.notes !== task.notes ||
        existingTask.priority !== task.priority ||
        existingTask.status !== task.status ||
        existingTask.startDate?.getTime() !== task.startDate?.getTime() ||
        existingTask.deadline?.getTime() !== task.deadline?.getTime() ||
        existingTask.assignees.length !== task.assignees.length ||
        existingTask.assignees.some((assignee, index) => assignee.userId !== task.assignees[index]?.userId);

      if (hasChanges) {
        editedTasks.push(task);
      }
    }
  });

  const handleSubmit = async () => {
    if (editedWorkPackages.length > 0 && !explanationForChange.trim()) return;

    // fetched again now rather than trusting the copy from when the modal opened
    // the old copy can be cached/out of date and approving a CR rewrites all its fields which would undo newer edits
    const workPackagesToRequest = editedWorkPackages.filter((wp) => !saved.current.changeRequests.has(wp.id));
    let currentProject: ProjectDetail | undefined;
    if (workPackagesToRequest.length > 0) {
      const { data, isError } = await refetchProjectDetail();
      // a failed fetch re-renders the modal with its load error
      if (isError) return;
      if (!data) {
        toast.error(`Couldn't load the project, so moved work packages can't be saved`);
        return;
      }
      currentProject = data;
    }

    let failedCount = 0;
    try {
      // one change request per moved work package, scoped to it like the work package edit form's, so approving it
      // edits that work package. Only the dates come from the chart
      let createdChangeRequestCount = 0;
      for (const workPackage of workPackagesToRequest) {
        const current = currentProject?.workPackages.find((wp) => wp.id === workPackage.id);
        if (!current) {
          failedCount++;
          toast.error(`Failed to request a change for ${workPackage.name}: it's no longer on the project`);
          continue;
        }
        try {
          await createStandardChangeRequest({
            wbsNum: current.wbsNum,
            why: explanationForChange.trim(),
            workPackageProposedChanges: {
              name: current.name,
              stage: current.stage,
              startDate: dateToMidnightUTC(workPackage.startDate).toISOString(),
              duration: dayjs(workPackage.endDate).diff(dayjs(workPackage.startDate), 'week'),
              blockedBy: current.blockedBy.map((blocker) => blocker.wbsNum),
              descriptionBullets: current.descriptionBullets.map(({ id, detail, type }) => ({ id, detail, type })),
              leadId: current.lead?.userId,
              managerId: current.manager?.userId,
              links: [],
              // a Gantt move has no unmarked blocker checkbox
              timelineChangeFromUnmarkedBlocker: false
            }
          });
          saved.current.changeRequests.add(workPackage.id);
          createdChangeRequestCount++;
        } catch (error) {
          failedCount++;
          toast.error(`Failed to request a change for ${current.name}: ${error instanceof Error ? error.message : error}`);
        }
      }
      if (createdChangeRequestCount > 0)
        toast.success(`Successfully created ${createdChangeRequestCount} change request(s)`);

      // one at a time, so each new wp gets the next number and the toasts reflect what actually happened
      // tasks added under a new wp carry its placeholder number, so record the number the server assigns
      const failedWorkPackageNumbers = new Set<number>();
      let createdWorkPackageCount = 0;
      for (const workPackage of createdWorkPackages) {
        if (saved.current.workPackages.has(workPackage.id)) continue;
        try {
          const created = await createSingleWorkPackage({
            projectWbsNum: project.wbsNum,
            name: workPackage.name,
            startDate: dateToMidnightUTC(workPackage.startDate).toISOString(),
            duration: dayjs(workPackage.endDate).diff(dayjs(workPackage.startDate), 'week'),
            stage: workPackage.stage ?? 'NONE',
            blockedBy: [],
            descriptionBullets: []
          });
          saved.current.workPackages.add(workPackage.id);
          saved.current.workPackageNumbers.set(workPackage.wbsNum.workPackageNumber, created.wbsNum.workPackageNumber);
          createdWorkPackageCount++;
        } catch (error) {
          failedCount++;
          failedWorkPackageNumbers.add(workPackage.wbsNum.workPackageNumber);
          toast.error(
            `Failed to create work package ${workPackage.name}: ${error instanceof Error ? error.message : error}`
          );
        }
      }
      if (createdWorkPackageCount > 0) toast.success(`Successfully created ${createdWorkPackageCount} work package(s)`);

      let createdTaskCount = 0;
      for (const task of createdTasks) {
        if (saved.current.createdTasks.has(task.taskId)) continue;
        const placeholderNumber = task.wbsNum.workPackageNumber;
        if (failedWorkPackageNumbers.has(placeholderNumber)) {
          failedCount++;
          toast.error(`Skipped task ${task.title}: its work package wasn't created`);
          continue;
        }
        const taskPayload: CreateTaskPayload = {
          wbsNum: {
            ...task.wbsNum,
            workPackageNumber: saved.current.workPackageNumbers.get(placeholderNumber) ?? placeholderNumber
          },
          title: task.title,
          priority: task.priority,
          status: task.status,
          assignees: task.assignees?.map((user) => user.userId) || [],
          notes: task.notes || '',
          labelIds: task.labels.map((l) => l.taskLabelId),
          blockedByIds: task.blockedBy.map((b) => b.taskId),
          deadline: task.deadline ? dateToMidnightUTC(task.deadline).toISOString() : undefined,
          startDate: task.startDate ? dateToMidnightUTC(task.startDate).toISOString() : undefined
        };

        try {
          await createTask(taskPayload);
          saved.current.createdTasks.add(task.taskId);
          createdTaskCount++;
        } catch (error) {
          failedCount++;
          console.error('Error creating task:', error);
          toast.error(`Failed to create task: ${task.title}`);
        }
      }
      if (createdTaskCount > 0) toast.success(`Successfully created ${createdTaskCount} task(s)`);

      let editedTaskCount = 0;
      for (const task of editedTasks) {
        if (saved.current.editedTasks.has(task.taskId)) continue;
        const taskPayload: TaskPayload = {
          wbsNum: task.wbsNum,
          taskId: task.taskId,
          title: task.title,
          priority: task.priority,
          notes: task.notes || '',
          labelIds: task.labels.map((l) => l.taskLabelId),
          blockedByIds: task.blockedBy.map((b) => b.taskId),
          deadline: task.deadline,
          startDate: task.startDate
        };

        try {
          await editTask(taskPayload);
          saved.current.editedTasks.add(task.taskId);
          editedTaskCount++;
        } catch (error) {
          failedCount++;
          console.error('Error editing task:', error);
          toast.error(`Failed to edit task: ${task.title}`);
        }
      }
      if (editedTaskCount > 0) toast.success(`Successfully updated ${editedTaskCount} task(s)`);

      // stay open until everything has saved so that a failure doesn't throw away any edits
      if (failedCount > 0) {
        toast.error(`${failedCount} change(s) didn't save. Save again to retry them, or Cancel to discard them`);
        return;
      }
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
      title={(change.element as BaseWbsElement).name ?? (change.element as GanttProjectTask).title}
      // also while the project is being fetched, so a second click can't send the change requests twice
      disableSuccessButton={(editedWorkPackages.length > 0 && !explanationForChange.trim()) || isFetchingProjectDetail}
      handleSubmit={handleSubmit}
      onHide={() => handleClose(true)}
    >
      <Box sx={{ padding: 2, borderRadius: '10px 0 10px 0' }}>
        <Typography sx={{ fontSize: '1em', mb: 0.5 }}>
          {`Edit ${editedWorkPackages.length} Work Packages and Create ${createdWorkPackages.length} Work Packages`}
        </Typography>
        <Typography sx={{ fontSize: '1em', mb: 0.5 }}>
          {`Edit ${editedTasks.length} Tasks and Create ${createdTasks.length} Tasks`}
        </Typography>
        <Typography sx={{ fontSize: '1em' }}>{`New: ${changeInTimeline(change.newStart, change.newEnd)}`}</Typography>
        {editedWorkPackages.length > 0 && (
          <Box sx={{ mt: 2 }}>
            <FormControl fullWidth>
              <InputLabel>Reason for Change</InputLabel>
            </FormControl>
            <TextField
              fullWidth
              label="Explanation for Change"
              sx={{ mt: 2 }}
              value={explanationForChange}
              onChange={handleExplanationChange}
              multiline
            />
          </Box>
        )}
      </Box>
    </NERDraggableFormModal>
  );
};
