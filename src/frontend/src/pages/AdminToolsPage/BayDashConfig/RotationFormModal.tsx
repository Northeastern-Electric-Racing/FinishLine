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

const MAX_ROTATION_SECONDS = 24 * 60 * 60; // 24 hours

const schema = yup.object().shape({
  rotationSeconds: yup
    .number()
    .typeError('Rotation time must be a number')
    .required('Rotation time is required')
    .integer('Rotation time must be a whole number of seconds')
    .min(1, 'Rotation time must be at least 1 second')
    .max(MAX_ROTATION_SECONDS, `Rotation time must be at most 1 day (${MAX_ROTATION_SECONDS} seconds)`)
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
  const { mutateAsync: editRotation, isLoading, isError, error } = useEditBayDashboardRotation();
  const {
    handleSubmit,
    control,
    reset,
    formState: { errors }
  } = useForm<RotationFormValues>({
    resolver: yupResolver(schema),
    defaultValues: { rotationSeconds: rotation.rotationSeconds }
  });

  const onFormSubmit = async (data: RotationFormValues) => {
    try {
      await editRotation({ size: rotation.size, rotationSeconds: data.rotationSeconds });
      handleClose();
    } catch {}
  };

  return (
    <NERFormModal
      open={showModal}
      onHide={handleClose}
      title={`Edit ${rotation.size.charAt(0) + rotation.size.slice(1).toLowerCase()} Rotation Duration`}
      reset={() => reset({ rotationSeconds: rotation.rotationSeconds })}
      handleUseFormSubmit={handleSubmit}
      onFormSubmit={onFormSubmit}
      formId="edit-bay-dashboard-rotation-form"
      paperProps={{ width: '500px' }}
      disabled={isLoading}
      showCloseButton
    >
      <FormControl fullWidth>
        <Typography color="#EF4345" variant="h5" sx={{ fontWeight: 'bold', fontSize: 20, mb: 2 }}>
          Rotation Time (seconds):
        </Typography>
        <ReactHookTextField name="rotationSeconds" control={control} type="number" fullWidth />
        <FormHelperText error>{errors.rotationSeconds?.message ?? (isError ? error?.message : undefined)}</FormHelperText>
      </FormControl>
    </NERFormModal>
  );
};

export default RotationFormModal;
