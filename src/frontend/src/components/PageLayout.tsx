/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { Helmet } from 'react-helmet';
import React, { ReactNode, ReactElement } from 'react';
import PageTitle from '../layouts/PageTitle/PageTitle';
import { LinkItem } from '../utils/types';
import { Box } from '@mui/system';
import PageBreadcrumbs from '../layouts/PageTitle/PageBreadcrumbs';

interface PageLayoutProps {
  children: ReactNode;
  useTitleForHelmet?: boolean;
  title?: string;
  titleColor?: string;
  titleAdornment?: ReactNode;
  chips?: ReactNode;
  hidePageTitle?: boolean;
  previousPages?: LinkItem[];
  headerRight?: ReactNode;
  tabs?: ReactElement;
  stickyHeader?: boolean;
  titleColumns?: number | 'auto';
  headerRightGrowsToFit?: boolean;
}

export const PAGE_GRID_HEIGHT = 85;

const PageLayout: React.FC<PageLayoutProps> = ({
  children,
  title,
  titleColor,
  titleAdornment,
  chips,
  hidePageTitle = false,
  previousPages = [],
  headerRight,
  tabs,
  stickyHeader,
  titleColumns,
  headerRightGrowsToFit,
  useTitleForHelmet = true
}) => {
  return (
    <Box>
      {useTitleForHelmet && (
        <Helmet>
          <title>{`FinishLine ${title && `| ${title}`}`}</title>
          <meta name="description" content="FinishLine Project Management Dashboard" />
        </Helmet>
      )}

      {!hidePageTitle && title && (
        <>
          <Box mb={-1}>
            <PageBreadcrumbs currentPageTitle={title} previousPages={previousPages} />
          </Box>
          <PageTitle
            sticky={stickyHeader}
            {...{ title, titleColor, titleAdornment, chips, headerRight, tabs, titleColumns, headerRightGrowsToFit }}
          />
        </>
      )}
      {children}
    </Box>
  );
};

export default PageLayout;
