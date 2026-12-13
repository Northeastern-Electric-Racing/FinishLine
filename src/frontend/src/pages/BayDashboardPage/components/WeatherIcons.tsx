/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { SvgIcon, SvgIconProps } from '@mui/material';
import { AcUnit, Bedtime, Cloud, ElectricBoltOutlined, NightsStay, WbSunny } from '@mui/icons-material';
import { BayDashboardWeatherCondition } from 'shared';

/*
 * Weather icons from Material Symbols that @mui/icons-material doesn't include.
 * https://fonts.google.com/icons paths are from the downloaded SVG, which draws on this viewBox instead of MUI's 0 0 24 24.
 */
const MATERIAL_SYMBOLS_VIEW_BOX = '0 -960 960 960';

/**
 * Material Symbols "rainy" (filled), a cloud with rain.
 */
export const RainyIcon: React.FC<SvgIconProps> = (props) => (
  <SvgIcon viewBox={MATERIAL_SYMBOLS_VIEW_BOX} {...props}>
    <path d="M558-84q-15 8-30.5 2.5T504-102l-60-120q-8-15-2.5-30.5T462-276q15-8 30.5-2.5T516-258l60 120q8 15 2.5 30.5T558-84Zm240 0q-15 8-30.5 2.5T744-102l-60-120q-8-15-2.5-30.5T702-276q15-8 30.5-2.5T756-258l60 120q8 15 2.5 30.5T798-84Zm-480 0q-15 8-30.5 2.5T264-102l-60-120q-8-15-2.5-30.5T222-276q15-8 30.5-2.5T276-258l60 120q8 15 2.5 30.5T318-84Zm-18-236q-91 0-155.5-64.5T80-540q0-83 55-145t136-73q32-57 87.5-89.5T480-880q90 0 156.5 57.5T717-679q69 6 116 57t47 122q0 75-52.5 127.5T700-320H300Z" />
  </SvgIcon>
);

/**
 * Material Symbols "partly_cloudy_day" (filled), a sun behind a cloud.
 */
export const PartlyCloudyDayIcon: React.FC<SvgIconProps> = (props) => (
  <SvgIcon viewBox={MATERIAL_SYMBOLS_VIEW_BOX} {...props}>
    <path d="M240-160q-66 0-113-47T80-320q0-66 47-113t113-47q48 0 88.5 26t58.5 71l10 23h24q42 0 70.5 29t28.5 71q0 42-29 71t-71 29H240Zm359-112q-4-63-45.5-109T449-438q-31-54-83.5-85.5T250-560q26-73 89-116.5T480-720q100 0 170 70t70 170q0 65-32 120.5T599-272ZM440-760v-160h80v160h-80Zm266 110-56-56 112-114 57 57-113 113Zm54 210v-80h160v80H760Zm2 300L650-254l56-56 114 112-58 58ZM254-650 141-763l57-57 112 114-56 56Z" />
  </SvgIcon>
);

// the icons the TV header displays for the weather conditions with accessibility text
export const weatherConditionIcons: Record<
  BayDashboardWeatherCondition,
  { Icon: React.ComponentType<SvgIconProps>; label: string }
> = {
  [BayDashboardWeatherCondition.SUNNY]: { Icon: WbSunny, label: 'Sunny' },
  [BayDashboardWeatherCondition.CLEAR_NIGHT]: { Icon: Bedtime, label: 'Clear night' },
  [BayDashboardWeatherCondition.PARTLY_CLOUDY]: { Icon: PartlyCloudyDayIcon, label: 'Partly cloudy' },
  [BayDashboardWeatherCondition.PARTLY_CLOUDY_NIGHT]: { Icon: NightsStay, label: 'Partly cloudy night' },
  [BayDashboardWeatherCondition.CLOUDY]: { Icon: Cloud, label: 'Cloudy' },
  [BayDashboardWeatherCondition.RAIN]: { Icon: RainyIcon, label: 'Rain' },
  [BayDashboardWeatherCondition.SNOW]: { Icon: AcUnit, label: 'Snow' },
  [BayDashboardWeatherCondition.THUNDERSTORM]: { Icon: ElectricBoltOutlined, label: 'Thunderstorm' }
};
