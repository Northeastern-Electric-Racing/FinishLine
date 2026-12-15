import { Box, Card, CardContent, Theme, Typography } from '@mui/material';
import { WorkPackageCard } from 'shared';
import EmptyPageBlockDisplay from './EmptyPageBlockDisplay';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import OverdueWorkPackageCard from './OverdueWorkPackageCard';
import { daysOverdue } from '../../../utils/datetime.utils';

interface OverdueWorkPackagesViewProps {
  theme: Theme;
  workPackages: WorkPackageCard[];
}

const NoOverdueWPsDisplay: React.FC = () => {
  return (
    <EmptyPageBlockDisplay
      icon={<CheckCircleOutlineOutlinedIcon sx={{ fontSize: 128 }} />}
      heading={'Great Job Team!'}
      message={'Your team has no overdue work packages!'}
    />
  );
};

const OverdueWorkPackagesView: React.FC<OverdueWorkPackagesViewProps> = ({ theme, workPackages }) => {
  const isEmpty = workPackages.length === 0;

  // Sort a copy so the prop array isn't mutated
  const sortedWorkPackages = [...workPackages].sort(
    (a, b) => daysOverdue(new Date(b.endDate)) - daysOverdue(new Date(a.endDate))
  );

  return (
    <Box
      sx={{
        position: 'relative',
        mt: 5,
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column'
      }}
    >
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          position: 'absolute',
          top: -40,
          width: '75%',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 1,
          background: theme.palette.background.paper,
          padding: 2,
          borderRadius: 2,
          borderWidth: 2,
          borderStyle: 'solid',
          borderColor: theme.palette.primary.main
        }}
      >
        <Typography variant="h4" align="center">
          All Overdue Work Packages
        </Typography>
      </Box>
      <Card
        variant="outlined"
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          my: 2,
          background: theme.palette.background.paper,
          borderWidth: 2,
          borderColor: theme.palette.primary.main
        }}
      >
        <CardContent
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            pt: isEmpty ? 2 : 6,
            '&:last-child': { pb: 2 } // override MUI's default 24px bottom padding
          }}
        >
          <Box
            sx={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignContent: 'flex-start', // keep wrapped rows from stretching
              gap: 2,
              '&::-webkit-scrollbar': {
                width: '20px'
              },
              '&::-webkit-scrollbar-track': {
                backgroundColor: 'transparent'
              },
              '&::-webkit-scrollbar-thumb': {
                backgroundColor: theme.palette.primary.main,
                borderRadius: '20px',
                border: '6px solid transparent',
                backgroundClip: 'content-box'
              },
              scrollbarWidth: 'auto',
              scrollbarColor: `${theme.palette.primary.main} transparent`
            }}
          >
            {isEmpty ? (
              <NoOverdueWPsDisplay />
            ) : (
              sortedWorkPackages.map((wp) => <OverdueWorkPackageCard key={wp.id} wp={wp} />)
            )}
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
};

export default OverdueWorkPackagesView;
