import { Button, Stack } from '@mui/material';
import { useApproveEvent, useDenyEvent } from '../../../hooks/calendar.hooks';
import { useToast } from '../../../hooks/toasts.hooks';

// matches the outlined white button the review banner uses for leadership
const bannerButtonSx = {
  color: 'white',
  borderColor: 'white',
  whiteSpace: 'nowrap',
  textTransform: 'none',
  flexShrink: 0,
  px: 2,
  '&:hover': {
    borderColor: 'white',
    bgcolor: 'rgba(255,255,255,0.1)'
  }
};

interface ConflictReviewActionsProps {
  eventId: string;
}

/**
 * Approve and Deny buttons for the conflict review banner, for approvers who can't open the Review Bookings tab.
 * The conflicts query refetches after either, so the banner moves on to the next request or disappears.
 */
const ConflictReviewActions: React.FC<ConflictReviewActionsProps> = ({ eventId }) => {
  const { mutateAsync: approveEvent, isLoading: approving } = useApproveEvent(eventId);
  const { mutateAsync: denyEvent, isLoading: denying } = useDenyEvent(eventId);
  const toast = useToast();

  const decide = async (decision: () => Promise<void>, success: string, failure: string) => {
    try {
      await decision();
      toast.success(success);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : failure);
    }
  };

  return (
    <Stack direction="row" spacing={1} onClick={(e) => e.stopPropagation()}>
      <Button
        variant="outlined"
        sx={bannerButtonSx}
        disabled={approving || denying}
        onClick={() => decide(approveEvent, 'Event approved successfully', 'Failed to approve event')}
      >
        Approve
      </Button>
      <Button
        variant="outlined"
        sx={bannerButtonSx}
        disabled={approving || denying}
        onClick={() => decide(denyEvent, 'Event denied successfully', 'Failed to deny event')}
      >
        Deny
      </Button>
    </Stack>
  );
};

export default ConflictReviewActions;
