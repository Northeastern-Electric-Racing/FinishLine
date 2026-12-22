/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { BaseUser, ChangeRequestReview } from 'shared';
import { datePipe, emDashPipe, fullNamePipe } from '../../utils/pipes';
import { Box, Tooltip, Typography } from '@mui/material';
import InfoBlock from '../../components/InfoBlock';

interface ReviewNotesProps {
  reviewer?: BaseUser;
  reviewNotes?: string;
  dateReviewed?: Date;
  // every review the change request has had, oldest first; the current review, if there is one, is the last
  reviews?: ChangeRequestReview[];
}

const ReviewNotes: React.FC<ReviewNotesProps> = ({
  reviewer,
  reviewNotes,
  dateReviewed,
  reviews = []
}: ReviewNotesProps) => {
  // the current review is shown above, so only the ones before it are listed as earlier reviews
  const earlierReviews = dateReviewed ? reviews.slice(0, -1) : reviews;

  return (
    <InfoBlock title={'Review Notes'}>
      <Typography sx={{ py: '8px' }}>
        <Tooltip
          id="tooltip"
          arrow
          placement="bottom"
          title={
            <Typography
              sx={{
                fontSize: 14
              }}
            >
              {'Reviewed on: ' + (dateReviewed ? datePipe(dateReviewed) : emDashPipe(''))}
            </Typography>
          }
        >
          <span>{fullNamePipe(reviewer)} — </span>
        </Tooltip>
        {reviewNotes ?? 'There are no review notes for this change request.'}
      </Typography>
      {earlierReviews.length > 0 && (
        <Box sx={{ pb: '8px' }}>
          <Typography sx={{ fontWeight: 'bold' }}>Earlier Reviews</Typography>
          {earlierReviews.map((review) => (
            <Typography key={`${review.reviewer.userId}-${review.dateReviewed.getTime()}`} sx={{ py: '4px' }}>
              {`${review.reviewer.firstName} ${review.reviewer.lastName} ${review.accepted ? 'accepted' : 'denied'} on ${datePipe(
                review.dateReviewed
              )} — ${review.reviewNotes ?? 'No review notes.'}`}
            </Typography>
          ))}
        </Box>
      )}
    </InfoBlock>
  );
};

export default ReviewNotes;
