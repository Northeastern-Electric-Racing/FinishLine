import { StandardChangeRequest, WbsNumber, isGuest, isWorkPackageWbs, wbsPipe } from 'shared';
import WorkPackageFormView, { WorkPackageFormViewPayload } from './WorkPackageFormView';
import { bulletsToObject } from '../../utils/form';
import { useSingleWorkPackage } from '../../hooks/work-packages.hooks';
import { useWorkPackagesDropdown } from '../../hooks/dropdowns.hooks';
import LoadingIndicator from '../../components/LoadingIndicator';
import ErrorPage from '../ErrorPage';
import { useAllMembers } from '../../hooks/users.hooks';
import { useSingleProject } from '../../hooks/projects.hooks';
import { WorkPackageApiInputs } from '../../apis/work-packages.api';
import { ObjectSchema } from 'yup';
import { CreateStandardChangeRequestPayload, useSingleChangeRequest } from '../../hooks/change-requests.hooks';

interface WorkPackageFormProps {
  wbsNum: WbsNumber;
  exitActiveMode: () => void;
  workPackageMutateAsync: (data: WorkPackageApiInputs) => void;
  createWorkPackageScopeCR: (data: CreateStandardChangeRequestPayload) => void;
  schema: ObjectSchema<any>;
  breadcrumbs: { name: string; route: string }[];
  // the declined change request being edited and resubmitted, if the form was opened from one
  resubmitCrId?: string;
}

const WorkPackageForm: React.FC<WorkPackageFormProps> = ({
  wbsNum,
  workPackageMutateAsync,
  createWorkPackageScopeCR,
  exitActiveMode,
  schema,
  breadcrumbs,
  resubmitCrId
}) => {
  const { data: users, isLoading: usersIsLoading, isError: usersIsError, error: usersError } = useAllMembers();
  const {
    data: project,
    isLoading: projectIsLoading,
    isError: projectIsError,
    error: projectError
  } = useSingleProject({ ...wbsNum, workPackageNumber: 0 });
  // creating hands in the project's wbs number, so there's only a work package to load when editing
  const isEdit = isWorkPackageWbs(wbsNum);
  const {
    data: workPackage,
    isLoading: wpIsLoading,
    isError: wpIsError,
    error: wpError
  } = useSingleWorkPackage(wbsNum, isEdit);
  // a work package can be blocked by work packages in any project on the same car. this list isn't limited by the
  // global car filter, so it's narrowed to the edited work package's car below
  const {
    data: allWorkPackages,
    isLoading: allWorkPackagesIsLoading,
    isError: allWorkPackagesIsError,
    error: allWorkPackagesError
  } = useWorkPackagesDropdown();
  // the declined change request whose proposed changes pre-fill the form when resubmitting
  const {
    data: resubmitCR,
    isLoading: resubmitCRIsLoading,
    isError: resubmitCRIsError,
    error: resubmitCRError
  } = useSingleChangeRequest(resubmitCrId ?? '', !!resubmitCrId);

  if (usersIsError) return <ErrorPage message={usersError.message} />;
  if (projectIsError) return <ErrorPage message={projectError.message} />;
  if (isEdit && wpIsError) return <ErrorPage message={wpError.message} />;
  if (allWorkPackagesIsError) return <ErrorPage message={allWorkPackagesError.message} />;
  if (resubmitCrId && resubmitCRIsError) return <ErrorPage message={resubmitCRError.message} />;
  if (
    (isEdit && (wpIsLoading || !workPackage)) ||
    usersIsLoading ||
    !users ||
    projectIsLoading ||
    !project ||
    allWorkPackagesIsLoading ||
    !allWorkPackages ||
    (resubmitCrId && (resubmitCRIsLoading || !resubmitCR))
  )
    return <LoadingIndicator />;

  const proposedChanges = (resubmitCR as StandardChangeRequest | undefined)?.workPackageProposedChanges;

  const defaultValues: WorkPackageFormViewPayload | undefined = workPackage
    ? {
        ...workPackage,
        workPackageId: workPackage.id,
        stage: workPackage.stage ?? 'NONE',
        blockedBy: workPackage.blockedBy.map((blocker) => wbsPipe(blocker.wbsNum)),
        descriptionBullets: bulletsToObject(workPackage.descriptionBullets),
        // when resubmitting, start from what the declined change request proposed
        ...(proposedChanges && {
          name: proposedChanges.name,
          startDate: proposedChanges.startDate,
          duration: proposedChanges.duration,
          stage: proposedChanges.stage ?? 'NONE',
          blockedBy: proposedChanges.blockedBy.map(wbsPipe),
          descriptionBullets: bulletsToObject(proposedChanges.descriptionBullets)
        })
      }
    : undefined;

  const blockedByToAutocompleteOption = (workPackage: { wbsNum: WbsNumber; name: string }) => {
    return { id: wbsPipe(workPackage.wbsNum), label: `${wbsPipe(workPackage.wbsNum)} - ${workPackage.name}` };
  };

  // when resubmitting, the lead and manager are exactly what the declined change request proposed, including a lead or
  // manager it cleared, rather than falling back to the work package's current ones
  const wbsElement =
    isEdit && workPackage
      ? proposedChanges
        ? {
            ...workPackage,
            lead: proposedChanges.lead,
            manager: proposedChanges.manager
          }
        : workPackage
      : project;

  const leadOrManagerOptions = users.filter((user) => !isGuest(user.role));

  // the declined proposal's blockers are pre-filled, so they need options too, even if one was deleted since or isn't
  // in the list anymore. they go first so a real work package with the same wbs number replaces the placeholder
  const proposedBlockers = (proposedChanges?.blockedBy ?? []).map((blockerWbsNum) => ({
    wbsNum: blockerWbsNum,
    name: '(no longer available)'
  }));

  // the current project's work packages and the existing blockers are always included, so a selection never goes
  // missing from the picker
  const sameCarWorkPackages = [
    ...proposedBlockers,
    ...project.workPackages,
    ...allWorkPackages.filter((wp) => wp.wbsNum.carNumber === wbsNum.carNumber),
    ...(workPackage?.blockedBy ?? [])
  ];
  const blockedByOptions = Array.from(
    new Map(
      sameCarWorkPackages
        .filter((wp) => !isEdit || wbsPipe(wp.wbsNum) !== wbsPipe(wbsNum)) // a work package can't block itself
        .map((wp) => [wbsPipe(wp.wbsNum), wp])
    ).values()
  )
    .sort(
      (a, b) => a.wbsNum.projectNumber - b.wbsNum.projectNumber || a.wbsNum.workPackageNumber - b.wbsNum.workPackageNumber
    )
    .map(blockedByToAutocompleteOption);

  return (
    <WorkPackageFormView
      exitActiveMode={exitActiveMode}
      workPackageMutateAsync={workPackageMutateAsync}
      createWorkPackageScopeCR={createWorkPackageScopeCR}
      defaultValues={defaultValues}
      wbsElement={wbsElement}
      leadOrManagerOptions={leadOrManagerOptions}
      blockedByOptions={blockedByOptions}
      schema={schema}
      breadcrumbs={breadcrumbs}
      isResubmit={!!resubmitCrId}
      defaultTimelineChangeFromUnmarkedBlocker={proposedChanges?.timelineChangeFromUnmarkedBlocker}
    />
  );
};

export default WorkPackageForm;
