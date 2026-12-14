/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Typography, Box, Grid } from '@mui/material';
import { ReactElement, ReactNode } from 'react';

interface PageTitleProps {
  title: string;
  titleColor?: string;
  titleAdornment?: ReactNode;
  chips?: ReactNode;
  headerRight?: ReactNode;
  tabs?: ReactElement;
  sticky?: boolean;
  titleColumns?: number | 'auto';
  headerRightGrowsToFit?: boolean;
}

/**
 * Build the page title section for a page.
 * @param title The title of the page
 * @param titleColor optional color for the title text
 * @param titleAdornment optional element displayed directly after the title, e.g. a toggle
 * @param headerRight The button to display on the right side of the page title
 * @param tabs The tabs on the page to display.
 * @param sticky whether or not the header should be sticky
 * @param chips Oval next to the title
 * @param titleColumns how many of the 12 grid columns the title takes up on medium and larger screens, or 'auto' to take
 * up only as much as the title needs
 * @param headerRightGrowsToFit on medium and larger screens, size headerRight to fit its contents using the chips' spare
 * room, instead of a fixed 5 of the 12 grid columns
 **/
const PageTitle: React.FC<PageTitleProps> = ({
  title,
  titleColor,
  titleAdornment,
  headerRight,
  tabs,
  sticky,
  chips,
  titleColumns = 4,
  headerRightGrowsToFit = false
}) => {
  return (
    <>
      <Box
        mb={2}
        position={sticky ? 'sticky' : 'initial'}
        top={sticky ? 0 : 65}
        pt={sticky ? 1 : 0}
        pb={sticky ? 1 : 0}
        zIndex={1}
        marginTop={2}
      >
        <Grid container>
          <Grid container item md={12} display="flex" alignItems={'center'}>
            <Grid md={titleColumns} xs={12} display="flex" alignItems="center">
              <Box
                flexGrow={1}
                display="flex"
                alignItems="center"
                justifyContent={{ xs: 'center', md: 'flex-start' }}
                gap={1}
              >
                <Typography
                  variant="h4"
                  fontSize={30}
                  color={titleColor}
                  sx={{
                    textAlign: {
                      xs: 'center',
                      md: 'left'
                    }
                  }}
                >
                  {title}
                </Typography>
                {titleAdornment}
              </Box>
            </Grid>
            <Box sx={{ display: 'flex', alignItems: 'center' }} flexGrow={4}>
              {chips}
            </Box>
            <Grid
              item
              md={5}
              xs={12}
              // starts with no width of its own, so it can never push itself onto a second row, then a large grow
              // factor takes the chips' spare room first and max-content stops it once everything fits. If there isn't
              // enough room, its contents (the legend) scroll
              sx={
                headerRightGrowsToFit
                  ? { flexBasis: { md: 0 }, flexGrow: { md: 1000 }, maxWidth: { md: 'max-content' }, minWidth: { md: 0 } }
                  : undefined
              }
            >
              <Box textAlign={['left', 'right']}>{headerRight}</Box>
            </Grid>
          </Grid>
          {tabs}
        </Grid>
      </Box>
    </>
  );
};

export default PageTitle;
