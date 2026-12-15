/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { useState } from 'react';
import { isAdmin, isGuest, WbsNumber } from 'shared';
import { useSingleWorkPackage } from '../../hooks/work-packages.hooks';
import { useAuth } from '../../hooks/auth.hooks';
import LoadingIndicator from '../../components/LoadingIndicator';
import ErrorPage from '../ErrorPage';
import WorkPackageViewContainer from './WorkPackageViewContainer/WorkPackageViewContainer';
import { useQuery } from '../../hooks/utils.hooks';
import EditWorkPackageForm from '../WorkPackageForm/EditWorkPackageForm';

interface WorkPackagePageProps {
  wbsNum: WbsNumber;
}

const WorkPackagePage: React.FC<WorkPackagePageProps> = ({ wbsNum }) => {
  const query = useQuery();
  const { isLoading, isError, data, error } = useSingleWorkPackage(wbsNum);
  const [editMode, setEditMode] = useState<boolean>(query.get('edit') === 'true');
  // set when the edit form was opened from a declined change request, to edit and resubmit it
  const resubmitCrId = query.get('resubmitCrId') ?? undefined;
  const auth = useAuth();

  if (isError) return <ErrorPage message={error?.message} />;
  if (isLoading || !auth.user || !data) return <LoadingIndicator />;

  if (editMode) {
    return (
      <EditWorkPackageForm
        wbsNum={wbsNum}
        workPackageName={data?.name}
        setPageMode={setEditMode}
        resubmitCrId={resubmitCrId}
      />
    );
  }

  return (
    <WorkPackageViewContainer
      workPackage={data}
      enterEditMode={() => setEditMode(true)}
      allowEdit={!isGuest(auth.user.role)}
      allowActivate={!isGuest(auth.user.role)}
      allowStageGate={!isGuest(auth.user.role)}
      allowDelete={isAdmin(auth.user.role)}
    />
  );
};

export default WorkPackagePage;
