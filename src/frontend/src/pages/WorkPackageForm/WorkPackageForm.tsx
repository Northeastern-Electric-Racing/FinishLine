import { WbsNumber, isGuest, isWorkPackageWbs, wbsPipe } from 'shared';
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
import { CreateStandardChangeRequestPayload } from '../../hooks/change-requests.hooks';

interface WorkPackageFormProps {
  wbsNum: WbsNumber;
  exitActiveMode: () => void;
  workPackageMutateAsync: (data: WorkPackageApiInputs) => void;
  createWorkPackageScopeCR: (data: CreateStandardChangeRequestPayload) => void;
  schema: ObjectSchema<any>;
  breadcrumbs: { name: string; route: string }[];
}

const WorkPackageForm: React.FC<WorkPackageFormProps> = ({
  wbsNum,
  workPackageMutateAsync,
  createWorkPackageScopeCR,
  exitActiveMode,
  schema,
  breadcrumbs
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

  if (usersIsError) return <ErrorPage message={usersError.message} />;
  if (projectIsError) return <ErrorPage message={projectError.message} />;
  if (isEdit && wpIsError) return <ErrorPage message={wpError.message} />;
  if (allWorkPackagesIsError) return <ErrorPage message={allWorkPackagesError.message} />;
  if (
    (isEdit && (wpIsLoading || !workPackage)) ||
    usersIsLoading ||
    !users ||
    projectIsLoading ||
    !project ||
    allWorkPackagesIsLoading ||
    !allWorkPackages
  )
    return <LoadingIndicator />;

  const defaultValues: WorkPackageFormViewPayload | undefined = workPackage
    ? {
        ...workPackage,
        workPackageId: workPackage.id,
        stage: workPackage.stage ?? 'NONE',
        blockedBy: workPackage.blockedBy.map((blocker) => wbsPipe(blocker.wbsNum)),
        descriptionBullets: bulletsToObject(workPackage.descriptionBullets)
      }
    : undefined;

  const blockedByToAutocompleteOption = (workPackage: { wbsNum: WbsNumber; name: string }) => {
    return { id: wbsPipe(workPackage.wbsNum), label: `${wbsPipe(workPackage.wbsNum)} - ${workPackage.name}` };
  };

  const wbsElement = isEdit && workPackage ? workPackage : project;

  const leadOrManagerOptions = users.filter((user) => !isGuest(user.role));

  // the current project's work packages and the existing blockers are always included, so a selection never goes
  // missing from the picker
  const sameCarWorkPackages = [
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
    />
  );
};

export default WorkPackageForm;
