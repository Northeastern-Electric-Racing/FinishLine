import { Switch, Tooltip } from '@mui/material';

interface RetrospectiveToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** Switches the gantt chart between the standard and retrospective views */
const RetrospectiveToggle = ({ checked, onChange, disabled = false }: RetrospectiveToggleProps) => {
  return (
    <Tooltip title={disabled ? 'Save or cancel your unsaved edits to view Retro' : 'Retrospective'} placement="top">
      {/* MUI tooltips need a wrapper to show on a disabled element */}
      <span>
        <Switch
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
