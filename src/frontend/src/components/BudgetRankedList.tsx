import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { BudgetHighlight } from 'shared';
import { formatDollars } from '../utils/exec-summary.utils';

interface BudgetRankedListProps {
  heading: string;
  items: BudgetHighlight[];
}

/**
 * An underlined heading over a numbered list of budget highlights, or N/A when there are none.
 */
const BudgetRankedList: React.FC<BudgetRankedListProps> = ({ heading, items }) => (
  <Box>
    <Typography variant="h6" sx={{ fontWeight: 400, textAlign: 'center', borderBottom: '1px solid white', mb: 2 }}>
      {heading}
    </Typography>
    {items.length === 0 ? (
      <Typography textAlign="center">N/A</Typography>
    ) : (
      <Box component="ol" sx={{ m: 0, p: 0, listStylePosition: 'inside', textAlign: 'center' }}>
        {items.map((item) => (
          <li key={item.label}>
            {item.label} ({formatDollars(item.amount)})
          </li>
        ))}
      </Box>
    )}
  </Box>
);

export default BudgetRankedList;
