import { useState } from 'react';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import { NewMemberCalendarEvent } from 'shared';
import { datePipe } from '../../utils/pipes';

interface NewMemberSignUpsEditorProps {
  events: NewMemberCalendarEvent[];
  /** ids of the events that count toward the cycle being edited */
  eventIdsInCycle: Set<string>;
  onSave: (eventId: string, signUps: number | null) => Promise<unknown>;
  isSaving: boolean;
}

const IN_CYCLE_GROUP = 'In this recruitment cycle';
const OTHER_GROUP = 'Other new member events';

const NewMemberSignUpsEditor: React.FC<NewMemberSignUpsEditorProps> = ({ events, eventIdsInCycle, onSave, isSaving }) => {
  const [selectedEvent, setSelectedEvent] = useState<NewMemberCalendarEvent | null>(null);
  const [signUps, setSignUps] = useState<string>('');

  // Autocomplete groups must be contiguous, so list the events in this cycle first, newest first within each group
  const options = [...events].sort((a, b) => {
    const groupDiff = Number(eventIdsInCycle.has(b.eventId)) - Number(eventIdsInCycle.has(a.eventId));
    return groupDiff !== 0 ? groupDiff : b.date.getTime() - a.date.getTime();
  });

  const isValid = /^\d*$/.test(signUps);

  const handleSelect = (event: NewMemberCalendarEvent | null) => {
    setSelectedEvent(event);
    setSignUps(event?.signUps === undefined ? '' : `${event.signUps}`);
  };

  const handleSave = async () => {
    if (!selectedEvent || !isValid) return;
    try {
      // a blank count clears the event's recorded sign ups
      await onSave(selectedEvent.eventId, signUps.trim() === '' ? null : Number(signUps));
    } catch {
      // the hook shows the error toast
    }
  };

  return (
    <Box display="grid" gap={2} alignItems="start" gridTemplateColumns={{ xs: '1fr', md: '2fr 1fr auto' }}>
      <Autocomplete
        options={options}
        value={selectedEvent}
        onChange={(_, value) => handleSelect(value)}
        groupBy={(event) => (eventIdsInCycle.has(event.eventId) ? IN_CYCLE_GROUP : OTHER_GROUP)}
        getOptionLabel={(event) => `${event.title} (${datePipe(event.date)})`}
        isOptionEqualToValue={(option, value) => option.eventId === value.eventId}
        noOptionsText="No events on the new member calendar"
        renderInput={(params) => <TextField {...params} label="Event" size="small" />}
      />
      <TextField
        label="Sign-Ups"
        type="number"
        size="small"
        value={signUps}
        onChange={(e) => setSignUps(e.target.value)}
        inputProps={{ min: 0, step: 1 }}
        disabled={!selectedEvent}
        error={!isValid}
        helperText={!isValid ? 'Must be a whole number of 0 or more' : undefined}
      />
      <Button variant="contained" onClick={handleSave} disabled={!selectedEvent || !isValid || isSaving}>
        Save Sign-Ups
      </Button>
    </Box>
  );
};

export default NewMemberSignUpsEditor;
