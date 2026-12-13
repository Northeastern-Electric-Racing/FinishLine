import { useState } from 'react';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Typography from '@mui/material/Typography';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { TeamAttendanceSeries } from 'shared';
import { datePipe } from '../utils/pipes';

interface TeamAttendanceChartProps {
  teamTypeName: string;
  series: TeamAttendanceSeries[];
}

const RED = '#ef4345';
const LINE_COLORS = [RED, '#F28C28', '#E8A0A0', '#9B3425', '#B3B3B3', '#5E9BD6', '#7BC47F', '#C58AE0'];

const monthLabel = (timestamp: number) => new Date(timestamp).toLocaleString('en-US', { month: 'short' });

const monthlyTicks = (start: number, end: number): number[] => {
  const ticks: number[] = [];
  for (let d = new Date(new Date(start).getFullYear(), new Date(start).getMonth(), 1); d.getTime() <= end; ) {
    if (d.getTime() >= start) ticks.push(d.getTime());
    d.setMonth(d.getMonth() + 1);
  }
  return ticks;
};

interface AttendanceTooltipProps {
  active?: boolean;
  label?: number;
  series: TeamAttendanceSeries[];
  visible: Set<string>;
}

const AttendanceTooltip: React.FC<AttendanceTooltipProps> = ({ active, label, series, visible }) => {
  if (!active || label === undefined) return null;
  const rows = series
    .filter((s) => visible.has(s.teamId))
    .map((s) => ({ teamName: s.teamName, week: s.weeks.find((w) => w.weekStart.getTime() === label) }))
    .filter((row) => row.week);
  if (rows.length === 0) return null;

  return (
    <Box sx={{ backgroundColor: RED, color: 'white', borderRadius: 2, p: 1.5, minWidth: 200, pointerEvents: 'none' }}>
      <Typography fontWeight="bold" sx={{ textDecoration: 'underline' }}>
        Week of {datePipe(new Date(label))}
      </Typography>
      {rows.map(({ teamName, week }) => (
        <Typography key={teamName} fontSize={13}>
          • {teamName}: {week!.attended}/{week!.total} ({Math.round(week!.percent)}%)
        </Typography>
      ))}
    </Box>
  );
};

const TeamAttendanceChart: React.FC<TeamAttendanceChartProps> = ({ teamTypeName, series }) => {
  const sortedSeries = [...series].sort((a, b) => a.teamName.localeCompare(b.teamName));
  const colorOf = (teamId: string) => LINE_COLORS[sortedSeries.findIndex((s) => s.teamId === teamId) % LINE_COLORS.length];

  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const visible = new Set(sortedSeries.filter((s) => !hidden.has(s.teamId)).map((s) => s.teamId));

  const toggle = (teamId: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });

  const rowsByTime = new Map<number, Record<string, number>>();
  sortedSeries.forEach((s) =>
    s.weeks.forEach((w) => {
      const time = w.weekStart.getTime();
      rowsByTime.set(time, { ...(rowsByTime.get(time) ?? { time }), [s.teamId]: w.percent });
    })
  );
  const data = [...rowsByTime.values()].sort((a, b) => a.time - b.time);

  return (
    <Box>
      <Typography variant="h4" sx={{ fontWeight: 400, textDecoration: 'underline', mb: 2 }}>
        {teamTypeName} Meeting Attendance
      </Typography>
      {data.length === 0 ? (
        <Typography textAlign="center">No meeting attendance recorded for this season.</Typography>
      ) : (
        <Box>
          <Box height={320}>
            <Box flexGrow={1} minWidth={0} height="100%">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#3a3a3a" vertical={false} />
                  <XAxis
                    dataKey="time"
                    type="number"
                    scale="time"
                    domain={['dataMin', 'dataMax']}
                    ticks={monthlyTicks(data[0].time, data[data.length - 1].time)}
                    tickFormatter={monthLabel}
                    stroke="white"
                    tick={{ fill: 'white', fontSize: 12 }}
                    padding={{ left: 20, right: 20 }}
                  />
                  <YAxis
                    domain={[0, 100]}
                    tickFormatter={(v) => `${v}%`}
                    stroke="white"
                    tick={{ fill: 'white', fontSize: 12 }}
                  />
                  <Tooltip
                    cursor={{ stroke: 'white', strokeDasharray: '4 4' }}
                    content={<AttendanceTooltip series={sortedSeries} visible={visible} />}
                  />
                  {sortedSeries
                    .filter((s) => visible.has(s.teamId))
                    .map((s) => (
                      <Line
                        key={s.teamId}
                        type="linear"
                        dataKey={s.teamId}
                        stroke={colorOf(s.teamId)}
                        strokeWidth={2}
                        dot={false}
                        connectNulls
                        isAnimationActive={false}
                      />
                    ))}
                </LineChart>
              </ResponsiveContainer>
            </Box>
          </Box>
          <Box display="flex" flexWrap="wrap" columnGap={2} justifyContent="center" pt={1}>
            {sortedSeries.map((s) => (
              <FormControlLabel
                key={s.teamId}
                label={s.teamName}
                sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: 11 } }}
                control={
                  <Checkbox
                    size="small"
                    checked={visible.has(s.teamId)}
                    onChange={() => toggle(s.teamId)}
                    sx={{ p: 0.25, color: colorOf(s.teamId), '&.Mui-checked': { color: colorOf(s.teamId) } }}
                  />
                }
              />
            ))}
          </Box>
        </Box>
      )}
    </Box>
  );
};

export default TeamAttendanceChart;
