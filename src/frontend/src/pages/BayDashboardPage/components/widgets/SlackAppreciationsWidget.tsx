/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { CircularProgress, Stack, Typography } from '@mui/material';
import { PublicBayDashboardAppreciation } from 'shared';
import NERWidget from '../../../../components/NERWidget';
import { useGetBayDashboardAppreciation } from '../../../../hooks/bay-dashboard.hooks';
import { BayDashboardWidgetProps } from '../../../../utils/bay-dashboard.utils';
import { NER_RED } from './OverdueWorkPackageCard';

const CenteredText: React.FC<{ heading: string; message?: string }> = ({ heading, message }) => (
  <Stack sx={{ height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', color: 'white' }}>
    <Typography sx={{ fontSize: '3.4cqw', fontWeight: 700, lineHeight: 1.2 }}>{heading}</Typography>
    {message && <Typography sx={{ fontSize: '2.3cqw', opacity: 0.8, lineHeight: 1.2 }}>{message}</Typography>}
  </Stack>
);

interface SlackAppreciationsWidgetViewProps {
  appreciation?: PublicBayDashboardAppreciation | null;
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
}

/**
 * The newest message in the appreciations channel, with the sender's name underneath.
 */
export const SlackAppreciationsWidgetView: React.FC<SlackAppreciationsWidgetViewProps> = ({
  appreciation,
  isLoading,
  isError,
  error
}) => {
  // a failed background refetch keeps showing the last appreciation rather than blanking the TV
  if (isError && appreciation === undefined) {
    return <CenteredText heading="Couldn't load the latest appreciation" message={error?.message ?? 'Trying again soon'} />;
  }

  if (isLoading || appreciation === undefined) {
    return (
      <Stack sx={{ height: '100%', alignItems: 'center', justifyContent: 'center' }}>
        <CircularProgress size="6cqw" sx={{ color: NER_RED }} />
      </Stack>
    );
  }

  if (!appreciation) {
    return <CenteredText heading="No appreciations yet" message="Shout someone out in the appreciations channel on Slack" />;
  }

  return (
    <Stack
      sx={{ height: '100%', alignItems: 'center', justifyContent: 'center', gap: '0.8cqw', color: 'white', minWidth: 0 }}
    >
      <Typography
        sx={{
          fontSize: '3.3cqw',
          fontWeight: 700,
          lineHeight: 1.15,
          textAlign: 'center',
          wordBreak: 'break-word',
          // the small widget fits two lines, longer appreciations end in an ellipsis instead of spilling out
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden'
        }}
      >
        {appreciation.message}
      </Typography>
      <Typography noWrap sx={{ fontSize: '2.3cqw', lineHeight: 1.15, opacity: 0.8, maxWidth: '100%' }}>
        — {appreciation.senderName}
      </Typography>
    </Stack>
  );
};

/**
 * Shows the newest message posted in the organization's appreciations Slack channel.
 * A new message replaces the old one as soon as it's posted.
 */
const SlackAppreciationsWidget: React.FC<BayDashboardWidgetProps> = ({ size, slug }) => {
  const { data: appreciation, isLoading, isError, error } = useGetBayDashboardAppreciation(slug);

  return (
    <NERWidget size={size}>
      {slug && (
        <SlackAppreciationsWidgetView appreciation={appreciation} isLoading={isLoading} isError={isError} error={error} />
      )}
    </NERWidget>
  );
};

export default SlackAppreciationsWidget;
