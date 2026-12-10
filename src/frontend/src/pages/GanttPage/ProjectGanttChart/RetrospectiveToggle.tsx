import { Tooltip, useTheme } from '@mui/material';
import NERSwitch from '../../../components/NERSwitch';

interface RetrospectiveToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** Switches the gantt chart between the standard and retrospective views */
const RetrospectiveToggle = ({ checked, onChange, disabled = false }: RetrospectiveToggleProps) => {
  const theme = useTheme();

  return (
    <Tooltip
      title={disabled ? 'Save or cancel your unsaved edits to view Retro' : 'Retrospective'}
      placement="top"
      arrow
      slotProps={{
        tooltip: { sx: { backgroundColor: theme.palette.primary.main, color: theme.palette.primary.contrastText } },
        arrow: { sx: { color: theme.palette.primary.main } }
      }}
    >
      {/* MUI tooltips need a wrapper to show on a disabled element */}
      <span>
        <NERSwitch
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
          inputProps={{ 'aria-label': 'Retrospective' }}
        />
      </span>
    </Tooltip>
  );
};

export default RetrospectiveToggle;
