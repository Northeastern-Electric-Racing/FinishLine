import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { yupResolver } from '@hookform/resolvers/yup';
import * as yup from 'yup';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import FormHelperText from '@mui/material/FormHelperText';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import {
  EditRecruitmentCycleArgs,
  NewMemberCalendarEvent,
  RecruitmentCycle,
  RecruitmentDivisionCountArgs,
  TeamType,
  Term
} from 'shared';
import { deriveCycleTotals, getEventsInCycle } from '../../utils/exec-summary.utils';
import { datePipe, displayEnum } from '../../utils/pipes';
import NewMemberSignUpsEditor from './NewMemberSignUpsEditor';
import PageLayout from '../../components/PageLayout';
import { useToast } from '../../hooks/toasts.hooks';
import { routes } from '../../utils/routes';

// Numbers are held as strings in the form so an empty input can mean "not filled out".
interface DivisionCountFormValues {
  teamTypeId: string;
  name: string;
  newMembers: string;
  returningMembers: string;
  retainedMembers: string;
}

interface EditRecruitmentCycleFormValues {
  onboarded: string;
  activeMembers: string;
  activeNewMembers: string;
  retainedMembers: string;
  divisionCounts: DivisionCountFormValues[];
}

const countField = yup.string().matches(/^\d*$/, 'Must be a whole number of 0 or more').defined();

const schema = yup.object().shape({
  onboarded: countField,
  activeMembers: countField,
  activeNewMembers: countField,
  retainedMembers: countField,
  divisionCounts: yup
    .array()
    .of(
      yup
        .object()
        .shape({
          teamTypeId: yup.string().required(),
          name: yup.string().required(),
          newMembers: countField,
          returningMembers: countField,
          retainedMembers: countField
        })
        // a division needs both counts or neither, so a half-filled row can't silently save a 0
        .test('both-or-neither', 'Fill in both counts, or leave both blank', function (row) {
          const newBlank = (row.newMembers ?? '').trim() === '';
          const returningBlank = (row.returningMembers ?? '').trim() === '';
          if (newBlank === returningBlank) return true;
          return this.createError({
            path: `${this.path}.${newBlank ? 'newMembers' : 'returningMembers'}`,
            message: 'Required if the other count is filled in'
          });
        })
    )
    .required()
});

const STAT_FIELDS = [
  { name: 'onboarded', label: 'Onboarded' },
  { name: 'activeMembers', label: 'Active Members' },
  { name: 'activeNewMembers', label: 'Active New Members' },
  { name: 'retainedMembers', label: 'Retained Members' }
] as const;

const toStr = (value?: number | null) => (value === undefined || value === null ? '' : `${value}`);
// An emptied stat is sent as null so the server clears it.
const toNullableNumber = (value: string) => (value.trim() === '' ? null : Number(value));

interface EditRecruitmentCycleViewProps {
  term: Term;
  recruitmentCycle?: RecruitmentCycle;
  carName: string;
  teamTypes: TeamType[];
  events: NewMemberCalendarEvent[];
  seasonStartDate?: Date;
  seasonEndDate?: Date;
  onSaveSignUps: (eventId: string, signUps: number | null) => Promise<unknown>;
  isSavingSignUps: boolean;
  onMutate: (payload: EditRecruitmentCycleArgs) => Promise<unknown>;
  isSaving: boolean;
  exitEditMode: () => void;
}

const EditRecruitmentCycleView: React.FC<EditRecruitmentCycleViewProps> = ({
  term,
  recruitmentCycle,
  carName,
  teamTypes,
  events,
  seasonStartDate,
  seasonEndDate,
  onSaveSignUps,
  isSavingSignUps,
  onMutate,
  isSaving,
  exitEditMode
}) => {
  const toast = useToast();

  // events held and total sign ups come from the new member calendar rather than being typed in
  const eventsInCycle = getEventsInCycle(events, term, seasonStartDate, seasonEndDate);
  const { eventsHeld, signUps } = deriveCycleTotals(eventsInCycle, new Date());

  const {
    handleSubmit,
    control,
    formState: { errors }
  } = useForm<EditRecruitmentCycleFormValues>({
    resolver: yupResolver(schema),
    defaultValues: {
      onboarded: toStr(recruitmentCycle?.onboarded),
      activeMembers: toStr(recruitmentCycle?.activeMembers),
      activeNewMembers: toStr(recruitmentCycle?.activeNewMembers),
      retainedMembers: toStr(recruitmentCycle?.retainedMembers),
      // one row per division so every division can be filled in, not just those that already have counts
      divisionCounts: teamTypes.map((teamType) => {
        const existing = (recruitmentCycle?.divisionCounts ?? []).find((d) => d.teamType.teamTypeId === teamType.teamTypeId);
        return {
          teamTypeId: teamType.teamTypeId,
          name: teamType.name,
          newMembers: toStr(existing?.newMembers),
          returningMembers: toStr(existing?.returningMembers),
          retainedMembers: toStr(existing?.retainedMembers)
        };
      })
    }
  });

  const { fields } = useFieldArray({ control, name: 'divisionCounts' });

  const onSubmit = async (data: EditRecruitmentCycleFormValues) => {
    // divisions left completely blank are omitted, which removes their counts from the cycle
    const divisionCounts: RecruitmentDivisionCountArgs[] = data.divisionCounts
      .filter((d) => [d.newMembers, d.returningMembers, d.retainedMembers].some((value) => value.trim() !== ''))
      .map((d) => ({
        teamTypeId: d.teamTypeId,
        newMembers: toNullableNumber(d.newMembers),
        returningMembers: toNullableNumber(d.returningMembers),
        retainedMembers: toNullableNumber(d.retainedMembers)
      }));

    try {
      await onMutate({
        term,
        eventsHeld,
        signUps: signUps ?? null,
        onboarded: toNullableNumber(data.onboarded),
        activeMembers: toNullableNumber(data.activeMembers),
        activeNewMembers: toNullableNumber(data.activeNewMembers),
        retainedMembers: toNullableNumber(data.retainedMembers),
        divisionCounts
      });
      toast.success('Recruitment cycle updated');
      exitEditMode();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to update recruitment cycle', 5000);
    }
  };

  const numberInput = (field: { value: string; onChange: (v: string) => void }, label: string, error?: string) => (
    <TextField
      value={field.value}
      onChange={(e) => field.onChange(e.target.value)}
      label={label}
      type="number"
      inputProps={{ min: 0, step: 1 }}
      error={!!error}
      helperText={error}
      fullWidth
      size="small"
    />
  );

  return (
    <form
      id="edit-recruitment-cycle-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();
        handleSubmit(onSubmit)(e);
      }}
    >
      <PageLayout
        title={`Edit Recruitment Cycle: ${displayEnum(term)}`}
        previousPages={[{ name: `Executive Summaries (${carName})`, route: routes.EXECUTIVE_SUMMARIES }]}
        headerRight={
          <Box display="flex" gap={1}>
            <Button variant="outlined" onClick={exitEditMode} disabled={isSaving}>
              Cancel
            </Button>
            <Button variant="contained" color="success" type="submit" disabled={isSaving}>
              Save
            </Button>
          </Box>
        }
      >
        <Box display="flex" flexDirection="column" gap={2} pb={2}>
          <Card>
            <CardContent>
              <Typography variant="h5" fontWeight="bold" mb={0.5}>
                New Member Events &amp; Sign-Ups
              </Typography>
              <FormHelperText sx={{ mb: 2 }}>
                Events held and total sign-ups are calculated from the new member calendar events in this term
                {seasonStartDate || seasonEndDate
                  ? ' and season'
                  : ' (season dates are not set, so events from every year are counted)'}
                . Sign-up changes save immediately.
              </FormHelperText>
              <Box display="flex" gap={4} mb={2}>
                <Box>
                  <Typography variant="h4" fontWeight="bold">
                    {eventsHeld}
                  </Typography>
                  <Typography variant="body2">Events Held</Typography>
                </Box>
                <Box>
                  <Typography variant="h4" fontWeight="bold">
                    {signUps ?? 'N/A'}
                  </Typography>
                  <Typography variant="body2">Total Sign-Ups</Typography>
                </Box>
              </Box>
              <NewMemberSignUpsEditor
                events={events}
                eventIdsInCycle={new Set(eventsInCycle.map((event) => event.eventId))}
                onSave={onSaveSignUps}
                isSaving={isSavingSignUps}
              />
              {eventsInCycle.length > 0 && (
                <Box mt={2} display="flex" flexDirection="column" gap={0.5}>
                  {eventsInCycle.map((event) => (
                    <Box key={event.eventId} display="flex" justifyContent="space-between" gap={2}>
                      <Typography variant="body2">
                        {event.title} ({datePipe(event.date)})
                      </Typography>
                      <Typography variant="body2" fontWeight="bold">
                        {event.signUps ?? 'Not recorded'}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent>
              <Typography variant="h5" fontWeight="bold" mb={2}>
                Membership Stats
              </Typography>
              <Box display="grid" gap={2} gridTemplateColumns={{ xs: '1fr', sm: '1fr 1fr', lg: 'repeat(2, 1fr)' }}>
                {STAT_FIELDS.map(({ name, label }) => (
                  <Controller
                    key={name}
                    name={name}
                    control={control}
                    render={({ field }) => numberInput(field, label, errors[name]?.message)}
                  />
                ))}
              </Box>
              <FormHelperText>Leave a stat blank to clear it.</FormHelperText>
            </CardContent>
          </Card>

          <Card>
            <CardContent>
              <Typography variant="h5" fontWeight="bold" mb={0.5}>
                Members By Division
              </Typography>
              <FormHelperText sx={{ mb: 2 }}>Divisions with every field left blank are not included.</FormHelperText>
              <Box display="flex" flexDirection="column" gap={2}>
                {fields.map((division, index) => (
                  <Box
                    key={division.id}
                    display="grid"
                    gap={2}
                    alignItems="start"
                    gridTemplateColumns={{ xs: '1fr', sm: '200px 1fr 1fr 1fr' }}
                  >
                    <Typography fontWeight="bold" pt={1}>
                      {division.name}
                    </Typography>
                    <Controller
                      name={`divisionCounts.${index}.newMembers`}
                      control={control}
                      render={({ field }) =>
                        numberInput(field, 'New Members', errors.divisionCounts?.[index]?.newMembers?.message)
                      }
                    />
                    <Controller
                      name={`divisionCounts.${index}.returningMembers`}
                      control={control}
                      render={({ field }) =>
                        numberInput(field, 'Returning Members', errors.divisionCounts?.[index]?.returningMembers?.message)
                      }
                    />
                    <Controller
                      name={`divisionCounts.${index}.retainedMembers`}
                      control={control}
                      render={({ field }) =>
                        numberInput(field, 'Retained Members', errors.divisionCounts?.[index]?.retainedMembers?.message)
                      }
                    />
                  </Box>
                ))}
              </Box>
            </CardContent>
          </Card>
        </Box>
      </PageLayout>
    </form>
  );
};

export default EditRecruitmentCycleView;
