/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Edit } from '@mui/icons-material';
import { Box, IconButton, Table, TableBody, TableCell, TableHead, TableRow } from '@mui/material';
import { useState } from 'react';
import { BayDashboardRotation } from 'shared';
import LoadingIndicator from '../../../components/LoadingIndicator';
import { useGetBayDashboardRotations } from '../../../hooks/bay-dashboard.hooks';
import { headerCellSx } from './CountdownTable';
import RotationFormModal from './RotationFormModal';

const RotationTable: React.FC = () => {
  const [editingRotation, setEditingRotation] = useState<BayDashboardRotation>();
  const { data: rotations, isLoading, isError, error } = useGetBayDashboardRotations();

  if (isLoading) return <LoadingIndicator />;

  return (
    <Box>
      {editingRotation && (
        <RotationFormModal
          key={editingRotation.size}
          showModal
          rotation={editingRotation}
          handleClose={() => setEditingRotation(undefined)}
        />
      )}
      <Table sx={{ '& td': { borderBottom: 'none' } }}>
        <TableHead>
          <TableRow>
            <TableCell align="center" sx={{ ...headerCellSx, borderRadius: '10px 0px 0px 0px' }}>
              Widget Size
            </TableCell>
            <TableCell align="center" sx={headerCellSx}>
              Rotation Duration
            </TableCell>
            <TableCell align="center" sx={{ ...headerCellSx, width: '1%', borderRadius: '0px 10px 0px 0px' }} />
          </TableRow>
        </TableHead>
        <TableBody>
          {(isError || !rotations) && (
            <TableRow>
              <TableCell colSpan={3} align="center" sx={{ color: 'error.main' }}>
                Error loading rotation times{error?.message ? `: ${error.message}` : ''}
              </TableCell>
            </TableRow>
          )}
          {rotations?.map((rotation) => (
            <TableRow key={rotation.size}>
              <TableCell align="center">{rotation.size.charAt(0) + rotation.size.slice(1).toLowerCase()}</TableCell>
              <TableCell align="center">{rotation.rotationSeconds}s</TableCell>
              <TableCell align="center" sx={{ width: '1%', whiteSpace: 'nowrap' }}>
                <IconButton onClick={() => setEditingRotation(rotation)}>
                  <Edit />
                </IconButton>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
};

export default RotationTable;
