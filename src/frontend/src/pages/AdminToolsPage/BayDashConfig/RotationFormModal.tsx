/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { FormControl, FormHelperText, Typography } from '@mui/material';
import { useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import { BayDashboardRotation } from 'shared';
import NERFormModal from '../../../components/NERFormModal';
import ReactHookTextField from '../../../components/ReactHookTextField';
import { useEditBayDashboardRotation } from '../../../hooks/bay-dashboard.hooks';

interface RotationFormValues {
  rotationSeconds: number;
}

const schema = yup.object().shape({
  rotationSeconds: yup
    .number()
    .typeError('Rotation time must be a number')
    .required('Rotation time is required')
    .integer('Rotation time must be a whole number of seconds')
    .min(1, 'Rotation time must be at least 1 second')
});

interface RotationFormModalProps {
  showModal: boolean;
  handleClose: () => void;
  rotation: BayDashboardRotation;
}

/**
 * Modal form for editing how long a widget size stays on the bay dashboard before rotating
 */
const RotationFormModal: React.FC<RotationFormModalProps> = ({ showModal, handleClose, rotation }) => {
  const { mutate: editRotation } = useEditBayDashboardRotation();
  const {
    handleSubmit,
    control,
    reset,
    formState: { errors }
  } = useForm<RotationFormValues>({
    resolver: yupResolver(schema),
    defaultValues: { rotationSeconds: rotation.rotationSeconds }
  });

  const onFormSubmit = (data: RotationFormValues) => {
    editRotation({ size: rotation.size, rotationSeconds: data.rotationSeconds }, { onSuccess: handleClose });
  };

  return (
    <NERFormModal
      open={showModal}
      onHide={handleClose}
      title={`Edit ${rotation.size.charAt(0) + rotation.size.slice(1).toLowerCase()} Rotation Time`}
      reset={() => reset({ rotationSeconds: rotation.rotationSeconds })}
      handleUseFormSubmit={handleSubmit}
      onFormSubmit={onFormSubmit}
      formId="edit-bay-dashboard-rotation-form"
      paperProps={{ width: '500px' }}
      showCloseButton
    >
      <FormControl fullWidth>
        <Typography color="#EF4345" variant="h5" sx={{ fontWeight: 'bold', fontSize: 20, mb: 2 }}>
          Rotation Time (seconds):
        </Typography>
        <ReactHookTextField name="rotationSeconds" control={control} type="number" fullWidth />
        <FormHelperText error>{errors.rotationSeconds?.message}</FormHelperText>
      </FormControl>
    </NERFormModal>
  );
};

export default RotationFormModal;
