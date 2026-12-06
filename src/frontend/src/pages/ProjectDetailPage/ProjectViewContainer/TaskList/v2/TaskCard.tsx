import { Draggable } from '@hello-pangea/dnd';
import { Construction, Folder, Delete, Schedule, ContentCopy } from '@mui/icons-material';
import { Box, Card, CardContent, Chip, Grid, Typography, IconButton } from '@mui/material';
import { useState } from 'react';
import { notGuest, TaskBoardItem, TaskStatus, toDateString, WbsNumber } from 'shared';
import { useDeleteTask, useCreateTask, useEditTask, useEditTaskAssignees } from '../../../../../hooks/tasks.hooks';
import { useToast } from '../../../../../hooks/toasts.hooks';
import { useCurrentUser } from '../../../../../hooks/users.hooks';
import { datePipe, fullNamePipe, listPipe } from '../../../../../utils/pipes';
import TaskFormModal, { EditTaskFormInput } from '../TaskFormModal';
import TaskModal from '../TaskModal';
import NERModal from '../../../../../components/NERModal';
import { Link as RouterLink, useHistory, useLocation } from 'react-router-dom';
import { routes } from '../../../../../utils/routes';
import { wbsPipe } from '../../../../../utils/pipes';

const wpColors = [
  { bg: 'rgba(55,138,221,0.15)', color: '#7dbef4' }, // blue
  { bg: 'rgba(127,119,221,0.15)', color: '#AFA9EC' }, // purple
  { bg: 'rgba(255,182,193,0.15)', color: '#F4A7B9' }, // rose
  { bg: 'rgba(79,172,254,0.15)', color: '#63C5DA' }, // cyan
  { bg: 'rgba(100,149,237,0.15)', color: '#93B5E1' }, // greyish blue
  { bg: 'rgba(147,112,219,0.15)', color: '#C9B1FF' }, // lavender
  { bg: 'rgba(176,196,222,0.15)', color: '#A8C0D6' }, // really greyish blue
  { bg: 'rgba(29,158,117,0.15)', color: '#5DCAA5' } // teal
];

export const TaskCard = ({
  task,
  index,
  wbsNum,
  context,
  showProjectName = false,
  onDeleteTask,
  onEditTask,
  onAddTask
}: {
  task: TaskBoardItem;
  index: number;
  wbsNum?: WbsNumber;
  // the board this card lives on, forwarded to the modal so the edit form knows whether it's WP-scoped
  context?: 'global' | 'project' | 'workPackage';
  // shows the owning project's name on the card (used only on the global board, where tasks span projects)
  showProjectName?: boolean;
  onDeleteTask: (taskId: string) => void;
  onEditTask: (task: TaskBoardItem) => void;
  onAddTask: (task: TaskBoardItem) => void;
}) => {
  const { mutateAsync: deleteTask } = useDeleteTask();
  const { mutateAsync: editTask } = useEditTask();
  const { mutateAsync: createTask } = useCreateTask();
  const { mutateAsync: editTaskAssignees } = useEditTaskAssignees();

  const projectName = showProjectName ? task.projectName : undefined;

  const user = useCurrentUser();

  const toast = useToast();
  const history = useHistory();
  const location = useLocation();
  const [showCopyCard, setShowCopyCard] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // the open task is encoded in the url (?task=<taskId>) so a task modal can be linked to and shared directly
  const selectedTaskId = new URLSearchParams(location.search).get('task');
  const showModal = selectedTaskId === task.taskId;

  const openTask = (taskId: string) => {
    const params = new URLSearchParams(location.search);
    params.set('task', taskId);
    history.push(`${location.pathname}?${params.toString()}`);
  };

  const closeTask = () => {
    const params = new URLSearchParams(location.search);
    params.delete('task');
    const search = params.toString();
    history.push(search ? `${location.pathname}?${search}` : location.pathname);
  };

  const closeCopyModal = () => {
    setShowCopyCard(false);
  };

  const openCopyModal = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowCopyCard(true);
  };

  const handleDelete = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowDeleteConfirm(true);
  };

  const handleCopyTask = async ({
    taskId,
    notes,
    title,
    deadline,
    assignees,
    labels,
    blockedBy,
    priority,
    startDate,
    wpWbsNum
  }: EditTaskFormInput) => {
    try {
      const targetWbsNum = wpWbsNum ?? task.wbsNum;
      const formatDeadline = deadline ? toDateString(deadline) : undefined;
      const formatStartDate = startDate ? toDateString(startDate) : undefined;
      const newTask = await createTask({
        wbsNum: targetWbsNum,
        title,
        priority,
        assignees,
        status: task.status,
        notes,
        deadline: formatDeadline,
        startDate: formatStartDate,
        labelIds: labels.map((l) => l.taskLabelId),
        blockedByIds: blockedBy.map((b) => b.taskId)
      });

      onAddTask(newTask);
      toast.success('Task copied successfully!');
      setShowCopyCard(false);
    } catch (error: unknown) {
      if (error instanceof Error) {
        toast.error(error.message);
      }
    }
  };

  const confirmDelete = async () => {
    try {
      await deleteTask({ taskId: task.taskId });
      onDeleteTask(task.taskId);
      toast.success('Task deleted successfully!');
    } catch (error) {
      if (error instanceof Error) {
        toast.error('Failed to delete Task: ' + error.message);
      }
    }
    setShowDeleteConfirm(false);
  };

  const handleEditTask = async ({
    taskId,
    notes,
    title,
    deadline,
    assignees,
    labels,
    blockedBy,
    priority,
    startDate,
    wpWbsNum
  }: EditTaskFormInput) => {
    try {
      const targetWbsNum = wpWbsNum ?? task.wbsNum;

      await editTask({
        taskId,
        notes,
        title,
        deadline,
        startDate,
        priority,
        labelIds: labels.map((l) => l.taskLabelId),
        blockedByIds: blockedBy.map((b) => b.taskId),
        wbsNum: targetWbsNum
      });

      const newTask = await editTaskAssignees({
        taskId,
        assignees
      });

      onEditTask(newTask);
      toast.success('Task edited successfully!');
      closeTask();
    } catch (error: unknown) {
      if (error instanceof Error) {
        toast.error(error.message);
      }
    }
  };

  const priorityColor = task.priority === 'HIGH' ? '#ef4345' : task.priority === 'LOW' ? '#00ab41' : '#FFA500';
  const isOverdue = task.deadline != null && new Date(task.deadline) < new Date() && task.status !== 'DONE';
  const isWpTask = task.wbsNum.workPackageNumber !== 0;
  // on the global board there's no board-level wbs, so treat it like the project view (show the WP chip)
  const isProjectContext = !wbsNum || wbsNum.workPackageNumber === 0;
  const wpColor = wpColors[(task.wbsNum.workPackageNumber - 1) % wpColors.length];
  const activeBlockers = task.blockedBy.filter((blocker) => blocker.status !== TaskStatus.DONE);

  return (
    <>
      <TaskModal
        modalShow={showModal}
        task={task}
        onHide={closeTask}
        onSubmit={handleEditTask}
        hasEditPermissions={notGuest(user.role)}
        wbsNum={wbsNum ?? task.wbsNum}
        context={context}
        onOpenTask={openTask}
      />
      <TaskFormModal
        modalShow={showCopyCard}
        task={task}
        onHide={closeCopyModal}
        onSubmit={handleCopyTask}
        wbsNum={wbsNum ?? task.wbsNum}
        context={context}
        isCopy={true}
        status={task.status}
      />
      <NERModal
        open={showDeleteConfirm}
        onHide={() => setShowDeleteConfirm(false)}
        title="Warning!"
        cancelText="No"
        submitText="Yes"
        onSubmit={confirmDelete}
      >
        <Typography>Are you sure you want to delete the task "{task.title}"?</Typography>
        <Typography sx={{ fontWeight: 'bold', mt: 1 }}>This action cannot be undone!</Typography>
      </NERModal>
      <Draggable draggableId={String(task.taskId)} index={index}>
        {(provided, snapshot) => (
          <Box sx={{ marginBottom: 1 }} {...provided.draggableProps} {...provided.dragHandleProps} ref={provided.innerRef}>
            <div onClick={() => openTask(task.taskId)}>
              <Card
                sx={{
                  opacity: snapshot.isDragging ? 0.9 : 1,
                  transform: snapshot.isDragging ? 'rotate(-2deg)' : '',
                  borderRadius: '5px',
                  ...(isOverdue && { border: '2px solid #ef4345' })
                }}
                elevation={snapshot.isDragging ? 3 : 1}
              >
                <CardContent>
                  {projectName && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      sx={{ display: 'block', fontWeight: 600, mb: 0.5, textTransform: 'uppercase', letterSpacing: 0.4 }}
                    >
                      {projectName}
                    </Typography>
                  )}
                  <Grid container>
                    <Grid item xs={10}>
                      <Typography variant="h5" component="div">
                        {task.title}
                      </Typography>
                    </Grid>
                    {notGuest(user.role) && (
                      <Grid item xs={1}>
                        <IconButton onClick={openCopyModal} size="small">
                          <ContentCopy />
                        </IconButton>
                      </Grid>
                    )}
                    <Grid item xs={1}>
                      <IconButton onClick={handleDelete} size="small">
                        <Delete />
                      </IconButton>
                    </Grid>
                    <Grid item xs={12}>
                      <Typography variant="body1" color={priorityColor}>
                        {task.priority}
                      </Typography>
                    </Grid>
                    <Grid item xs={12} lg={8}>
                      <Chip
                        sx={{ marginTop: 1, marginRight: 2, backgroundColor: 'rgba(255,255,255,0.08)' }}
                        icon={<Construction />}
                        label={
                          task.assignees.length === 0
                            ? 'No Assignees'
                            : task.assignees.map((assignee) => fullNamePipe(assignee)).join(', ')
                        }
                        size="medium"
                      />
                      {isWpTask && // render iff task does have associated wp
                        isProjectContext && ( // and if on project's task page, not wp's
                          <Chip
                            icon={<Folder sx={{ color: `${wpColor.color} !important` }} />}
                            label={task.wbsName}
                            size="medium"
                            component={RouterLink}
                            to={`${routes.PROJECTS}/${wbsPipe(task.wbsNum)}`}
                            clickable
                            sx={{
                              marginTop: 1,
                              backgroundColor: wpColor.bg,
                              color: wpColor.color,
                              fontWeight: 500,
                              maxWidth: 275 // truncates wtih ellipses if it gets too long
                            }}
                          />
                        )}
                      {task.labels.map((label) => (
                        <Chip
                          key={label.taskLabelId}
                          label={label.name}
                          size="medium"
                          sx={{
                            marginTop: 1,
                            marginRight: 1,
                            backgroundColor: label.colorHexCode,
                            color: 'white',
                            fontWeight: 500
                          }}
                        />
                      ))}
                    </Grid>
                    <Grid item xs={12} lg={4} justifyContent={'right'}>
                      <Box alignItems={'center'} mt={1} justifyContent={'right'} display={'flex'} flexDirection={'column'}>
                        {task.startDate && (
                          <Box alignItems={'center'} justifyContent={'right'} display={'flex'} mb={0.5}>
                            <Schedule sx={{ fontSize: 16, mr: 0.5 }} />
                            <Typography variant="body2" sx={{ fontSize: '0.875rem' }}>
                              Start: {datePipe(task.startDate)}
                            </Typography>
                          </Box>
                        )}
                        {task.deadline && (
                          <Box alignItems={'center'} justifyContent={'right'} display={'flex'}>
                            <Schedule sx={{ fontSize: 16, mr: 0.5, ...(isOverdue && { color: '#ef4345' }) }} />
                            <Typography
                              variant="body2"
                              sx={{ fontSize: '0.875rem', ...(isOverdue && { color: '#ef4345', fontWeight: 'bold' }) }}
                            >
                              Due: {datePipe(task.deadline)}
                            </Typography>
                          </Box>
                        )}
                      </Box>
                    </Grid>
                    {(activeBlockers.length > 0 || task.blockedByWorkPackages.length > 0) && (
                      <Grid item xs={12}>
                        <Typography variant="body2" sx={{ color: '#ef4345', fontWeight: 500, mt: 1 }}>
                          Blocked by:{' '}
                          {listPipe([...activeBlockers, ...task.blockedByWorkPackages], (blocker) =>
                            'wbsNum' in blocker ? `${blocker.name} (WP)` : blocker.title
                          )}
                        </Typography>
                      </Grid>
                    )}
                  </Grid>
                </CardContent>
              </Card>
            </div>
          </Box>
        )}
      </Draggable>
    </>
  );
};
