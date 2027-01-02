import React, { useEffect, useRef } from 'react';
import { Box, Checkbox, FormControl, FormControlLabel, FormHelperText, Typography } from '@mui/material';
import NERFormModal from '../../../../components/NERFormModal';
import ReactHookTextField from '../../../../components/ReactHookTextField';
import ColorPickerInput from '../../../../components/ColorPickerInput';
import { useToast } from '../../../../hooks/toasts.hooks';
import { useForm, Controller } from 'react-hook-form';
import * as yup from 'yup';
import { yupResolver } from '@hookform/resolvers/yup';
import type { Calendar } from 'shared';

export interface CalendarFormValues {
  name: string;
  description: string;
  colorHexCode: string;
  isNewMemberCalendar: boolean;
  isLeadCalendar: boolean;
}

const schema = yup.object({
  name: yup.string().required('Calendar Name is required'),
  description: yup.string().required('Description is required'),
  colorHexCode: yup.string().required('Color is required'),
  isNewMemberCalendar: yup.boolean().required(),
  isLeadCalendar: yup.boolean().required()
});

export interface BaseCalendarModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: CalendarFormValues) => Promise<Calendar> | Calendar;
  initialValues?: Partial<CalendarFormValues>;
}

const CalendarModal: React.FC<BaseCalendarModalProps> = ({ open, onClose, onSubmit, initialValues }) => {
  const toast = useToast();

  const {
    handleSubmit,
    control,
    reset,
    watch,
    setValue,
    formState: { errors }
  } = useForm<CalendarFormValues>({
    resolver: yupResolver(schema),
    defaultValues: { name: '', description: '', colorHexCode: '', isNewMemberCalendar: false, isLeadCalendar: false }
  });

  const frozenValuesRef = useRef<CalendarFormValues>({
    name: '',
    description: '',
    colorHexCode: '',
    isNewMemberCalendar: false,
    isLeadCalendar: false
  });

  useEffect(() => {
    if (open) {
      frozenValuesRef.current = {
        name: initialValues?.name ?? '',
        description: initialValues?.description ?? '',
        colorHexCode: initialValues?.colorHexCode ?? '',
        isNewMemberCalendar: initialValues?.isNewMemberCalendar ?? false,
        isLeadCalendar: initialValues?.isLeadCalendar ?? false
      };
      reset(frozenValuesRef.current);
    } else {
      frozenValuesRef.current = {
        name: '',
        description: '',
        colorHexCode: '',
        isNewMemberCalendar: false,
        isLeadCalendar: false
      };
      reset(frozenValuesRef.current);
    }
  }, [open, initialValues, reset]);

  const computedTitle = frozenValuesRef.current.name !== '' ? 'Edit Calendar' : 'Create Calendar';

  const onFormSubmit = async (data: CalendarFormValues) => {
    try {
      await onSubmit(data);
      onClose();
      reset({ name: '', description: '', colorHexCode: '', isNewMemberCalendar: false, isLeadCalendar: false });
    } catch (e: unknown) {
      if (e instanceof Error) toast.error(e.message);
    }
  };

  const selectedColor = watch('colorHexCode');

  const handleColorClick = (value: string) => {
    setValue('colorHexCode', value, { shouldValidate: true });
  };

  return (
    <NERFormModal
      open={open}
      onHide={() => {
        onClose();
        reset({ name: '', description: '', colorHexCode: '', isNewMemberCalendar: false, isLeadCalendar: false });
      }}
      title={computedTitle}
      reset={() => reset({ name: '', description: '', colorHexCode: '', isNewMemberCalendar: false, isLeadCalendar: false })}
      handleUseFormSubmit={handleSubmit}
      onFormSubmit={onFormSubmit}
      formId="calendar-form"
      showCloseButton
    >
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, width: 350 }}>
        <FormControl fullWidth>
          <Typography color="#ef4345" variant="h5" sx={{ fontWeight: 'bold', fontSize: 20 }}>
            Calendar:*
          </Typography>
          <ReactHookTextField name="name" control={control} placeholder="Calendar Name" fullWidth />
          <FormHelperText error>{errors.name?.message}</FormHelperText>
        </FormControl>

        <FormControl fullWidth>
          <Typography color="#ef4345" variant="h5" sx={{ fontWeight: 'bold', fontSize: 20 }}>
            Description:*
          </Typography>
          <ReactHookTextField
            name="description"
            control={control}
            placeholder="Enter description"
            fullWidth
            multiline
            rows={4}
          />
          <FormHelperText error>{errors.description?.message}</FormHelperText>
        </FormControl>

        <FormControl fullWidth>
          <Typography color="#ef4345" variant="h5" sx={{ fontWeight: 'bold', fontSize: 20 }}>
            Color:*
          </Typography>
          <ColorPickerInput selectedColor={selectedColor} onColorClick={handleColorClick} />
          <FormHelperText error>{errors.colorHexCode?.message}</FormHelperText>
        </FormControl>

        <FormControl fullWidth>
          <Controller
            control={control}
            name="isNewMemberCalendar"
            render={({ field: { onChange, value } }) => (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={value}
                    onChange={(event) => {
                      onChange(event);
                      // a calendar can't be both: lead calendars hide their events from new members
                      if (event.target.checked) setValue('isLeadCalendar', false);
                    }}
                  />
                }
                label="New member calendar"
              />
            )}
          />
        </FormControl>
        <FormControl fullWidth>
          <Controller
            control={control}
            name="isLeadCalendar"
            render={({ field: { onChange, value } }) => (
              <FormControlLabel
                control={
                  <Checkbox
                    checked={value}
                    onChange={(event) => {
                      onChange(event);
                      if (event.target.checked) setValue('isNewMemberCalendar', false);
                    }}
                  />
                }
                label="Lead calendar"
              />
            )}
          />
        </FormControl>
      </Box>
    </NERFormModal>
  );
};

export default CalendarModal;
