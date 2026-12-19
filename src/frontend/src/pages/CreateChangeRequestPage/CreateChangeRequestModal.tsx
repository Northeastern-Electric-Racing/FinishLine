import { FormInput } from './CreateChangeRequestView';
import CreateChangeRequestsView from './CreateChangeRequestView';
import NERModal from '../../components/NERModal';
import { ChangeRequestFormReturn } from './CreateChangeRequestView';

interface CreateChangeRequestModalProps {
  onConfirm: (data: FormInput) => Promise<void>;
  onHide: () => void;
  wbsNum: string;
  open: boolean;
  changeRequestFormReturn: ChangeRequestFormReturn;
  showUnmarkedBlockerCheckbox?: boolean;
  // resubmitting doesn't take a reviewer: the backend re-pings the original ones
  hideRequestedReviewer?: boolean;
}

const CreateChangeRequestModal: React.FC<CreateChangeRequestModalProps> = ({
  onConfirm,
  onHide,
  wbsNum,
  open,
  changeRequestFormReturn,
  showUnmarkedBlockerCheckbox,
  hideRequestedReviewer
}) => {
  return (
    <NERModal open={open} onHide={onHide} title="" hideFormButtons showCloseButton>
      <CreateChangeRequestsView
        wbsNum={wbsNum}
        setWbsNum={() => {}}
        onSubmit={onConfirm}
        modalView
        handleCancel={onHide}
        changeRequestFormReturn={changeRequestFormReturn}
        showUnmarkedBlockerCheckbox={showUnmarkedBlockerCheckbox}
        hideRequestedReviewer={hideRequestedReviewer}
      />
    </NERModal>
  );
};

export default CreateChangeRequestModal;
