/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Box, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import LoadingIndicator from '../../../components/LoadingIndicator';
import { useGetBayDashboardRotations } from '../../../hooks/bay-dashboard.hooks';
import ErrorPage from '../../ErrorPage';
import { headerCellSx } from './CountdownTable';

const RotationTable: React.FC = () => {
  const { data: rotations, isLoading, isError, error } = useGetBayDashboardRotations();

  if (isError) return <ErrorPage message={error.message} />;
  if (isLoading || !rotations) return <LoadingIndicator />;

  return (
    <Box>
      <Table sx={{ '& td': { borderBottom: 'none' } }}>
        <TableHead>
          <TableRow>
            <TableCell align="center" sx={{ ...headerCellSx, borderRadius: '10px 0px 0px 0px' }}>
              Widget Size
            </TableCell>
            <TableCell align="center" sx={{ ...headerCellSx, borderRadius: '0px 10px 0px 0px' }}>
              Rotation Time
            </TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rotations.map((rotation) => (
            <TableRow key={rotation.size}>
              <TableCell align="center">{rotation.size.charAt(0) + rotation.size.slice(1).toLowerCase()}</TableCell>
              <TableCell align="center">{rotation.rotationSeconds}s</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
};

export default RotationTable;
