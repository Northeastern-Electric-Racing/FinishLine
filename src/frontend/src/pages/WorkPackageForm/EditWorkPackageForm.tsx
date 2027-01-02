import { WbsNumber, wbsPipe } from 'shared';
import WorkPackageForm from './WorkPackageForm';
import { useEditWorkPackage } from '../../hooks/work-packages.hooks';
import { useHistory } from 'react-router-dom';
import LoadingIndicator from '../../components/LoadingIndicator';
import * as yup from 'yup';
import {
  CreateStandardChangeRequestPayload,
  useCreateStandardChangeRequest,
  useResubmitChangeRequest
} from '../../hooks/change-requests.hooks';
import { routes } from '../../utils/routes';

interface EditWorkPackageFormProps {
  wbsNum: WbsNumber;
  workPackageName: string;
  setPageMode: (value: React.SetStateAction<boolean>) => void;
  // the declined change request being edited and resubmitted, if the form was opened from one
  resubmitCrId?: string;
}

const EditWorkPackageForm: React.FC<EditWorkPackageFormProps> = ({ wbsNum, workPackageName, setPageMode, resubmitCrId }) => {
  const history = useHistory();

  const { mutateAsync: editWorkPackage, isLoading } = useEditWorkPackage(wbsNum);
  const { mutateAsync: createWorkPackageScopeCR, isLoading: createStandardChangeRequestIsLoading } =
    useCreateStandardChangeRequest();
  // the form stays mounted while resubmitting, so a failed resubmit keeps the edits and the why text for a retry
  const { mutateAsync: resubmitChangeRequest } = useResubmitChangeRequest(resubmitCrId ?? '');

  if (isLoading || createStandardChangeRequestIsLoading) return <LoadingIndicator />;

  const schema = yup.object().shape({
    name: yup.string().required('Name is required!'),
    startDate: yup.date().required('Start Date is required!'),
    duration: yup.number().required()
  });

  const breadcrumbs = [
    {
      name: 'Projects',
      route: `${routes.PROJECTS}`
    },
    {
      name: `${wbsPipe(wbsNum)} - ${workPackageName}`,
      route: `${routes.PROJECTS}/${wbsNum.carNumber}.${wbsNum.projectNumber}.${wbsNum.workPackageNumber}`
    }
  ];

  // when resubmitting, the why step resubmits the declined change request instead of creating a new one
  const submitChangeRequest = resubmitCrId
    ? ({ why, workPackageProposedChanges }: CreateStandardChangeRequestPayload) =>
        resubmitChangeRequest({ why, workPackageProposedChanges })
    : createWorkPackageScopeCR;

  return (
    <WorkPackageForm
      wbsNum={wbsNum}
      workPackageMutateAsync={editWorkPackage}
      createWorkPackageScopeCR={submitChangeRequest}
      exitActiveMode={() => {
        setPageMode(false);
        history.push(`${history.location.pathname}`);
      }}
      schema={schema}
      breadcrumbs={breadcrumbs}
      resubmitCrId={resubmitCrId}
    />
  );
};

export default EditWorkPackageForm;
