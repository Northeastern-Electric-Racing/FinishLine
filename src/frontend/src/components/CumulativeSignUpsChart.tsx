/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, XAxis, YAxis } from 'recharts';
import { dbDateToLocalDate, ExecutiveSummary, NewMemberSignUpEvent } from 'shared';
import { buildCumulativeSignUps } from '../utils/exec-summary.utils';
import { datePipe } from '../utils/pipes';
import { useRef, useState } from 'react';

interface CumulativeSignUpsChartProps {
  events: NewMemberSignUpEvent[];
  executiveSummary: Pick<ExecutiveSummary, 'seasonStartDate' | 'seasonEndDate'>;
}

const RED = '#ef4345';

const monthlyTicks = (start: number, end: number): number[] => {
  const ticks: number[] = [];
  const first = new Date(start);
  for (let d = new Date(first.getFullYear(), first.getMonth(), 1); d.getTime() <= end; d.setMonth(d.getMonth() + 1)) {
    if (d.getTime() >= start) ticks.push(d.getTime());
  }
  return ticks;
};

const monthLabel = (timestamp: number) => new Date(timestamp).toLocaleString('en-US', { month: 'short' });

const EventTooltip: React.FC<{ title: string; date: Date; signUps: number }> = ({ title, date, signUps }) => (
  <Box sx={{ backgroundColor: RED, color: 'white', borderRadius: 2, p: 1.5, minWidth: 160, pointerEvents: 'none' }}>
    <Typography fontWeight="bold">{title}</Typography>
    <Typography fontSize={13}>{datePipe(date)}</Typography>
    <Typography fontSize={13}># of New Sign-Ups After Event: {signUps}</Typography>
  </Box>
);

const CumulativeSignUpsChart: React.FC<CumulativeSignUpsChartProps> = ({ events, executiveSummary }) => {
  const [hovered, setHovered] = useState<string | undefined>();
  // where the cursor is inside the chart container, so the tooltip can sit next to it
  const [cursor, setCursor] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement>(null);

  const showTooltip = (eventId: string | undefined, e: React.MouseEvent) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect) setCursor({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    setHovered(eventId);
  };
  const data = buildCumulativeSignUps(events, executiveSummary).map((e) => ({ ...e, time: e.date.getTime() }));
  const { seasonStartDate, seasonEndDate } = executiveSummary;
  // the season end date is inclusive, so the axis runs through the end of that day to keep late-day events in the domain
  const endOfSeasonEndDay = (end: Date) => {
    const day = dbDateToLocalDate(end);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() - 1;
  };
  const seasonBounds =
    seasonStartDate && seasonEndDate
      ? ([dbDateToLocalDate(seasonStartDate).getTime(), endOfSeasonEndDay(seasonEndDate)] as [number, number])
      : undefined;
  const hoveredEvent = data.find((e) => e.eventId === hovered);

  return (
    <Box>
      <Typography variant="h4" sx={{ fontWeight: 400, textDecoration: 'underline', mb: 2 }}>
        Cumulative Member Sign-Ups Over Time
      </Typography>
      {data.length === 0 ? (
        <Typography textAlign="center">No recruitment events recorded for this season.</Typography>
      ) : (
        <Box position="relative" height={320} ref={containerRef}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#3a3a3a" vertical={false} />
              <XAxis
                dataKey="time"
                type="number"
                scale="time"
                domain={seasonBounds ?? ['dataMin', 'dataMax']}
                ticks={seasonBounds && monthlyTicks(...seasonBounds)}
                allowDataOverflow
                tickFormatter={monthLabel}
                stroke="white"
                tick={{ fill: 'white', fontSize: 12 }}
                padding={{ left: 20, right: 20 }}
              />
              <YAxis stroke="white" tick={{ fill: 'white', fontSize: 12 }} allowDecimals={false} />
              {data.map((e) => (
                <ReferenceLine
                  key={e.eventId}
                  x={e.time}
                  stroke="white"
                  strokeDasharray="4 4"
                  strokeWidth={hovered === e.eventId ? 3 : 1}
                  style={{ cursor: 'pointer' }}
                  onMouseEnter={(ev: React.MouseEvent) => showTooltip(e.eventId, ev)}
                  onMouseLeave={() => setHovered(undefined)}
                />
              ))}
              <Line
                type="linear"
                dataKey="cumulativeSignUps"
                stroke={RED}
                strokeWidth={2}
                dot={(props: { cx?: number; cy?: number; payload?: { eventId: string } }) => (
                  <circle
                    key={props.payload?.eventId}
                    cx={props.cx}
                    cy={props.cy}
                    r={5}
                    fill={RED}
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={(ev) => showTooltip(props.payload?.eventId, ev)}
                    onMouseLeave={() => setHovered(undefined)}
                  />
                )}
                activeDot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
          {hoveredEvent && (
            <Box
              position="absolute"
              zIndex={1}
              sx={{
                top: Math.max(0, cursor.y - 80),
                // flip to the cursor's left near the right edge so the tooltip stays inside the chart
                ...(cursor.x > (containerRef.current?.clientWidth ?? 0) / 2
                  ? { right: (containerRef.current?.clientWidth ?? 0) - cursor.x + 12 }
                  : { left: cursor.x + 12 })
              }}
            >
              <EventTooltip title={hoveredEvent.title} date={hoveredEvent.date} signUps={hoveredEvent.signUps} />
            </Box>
          )}
        </Box>
      )}
    </Box>
  );
};

export default CumulativeSignUpsChart;
