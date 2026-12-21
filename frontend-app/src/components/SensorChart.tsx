import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { ReadingPoint } from '../api/fireApi';

interface SensorChartProps {
  points: ReadingPoint[];
  height?: number;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function SensorChart({ points, height = 300 }: SensorChartProps) {
  if (points.length === 0) {
    return (
      <div
        className="border border-secondary-soft flex items-center justify-center text-sm text-secondary uppercase tracking-tight"
        style={{ height }}
      >
        Chưa có dữ liệu cảm biến để hiển thị biểu đồ
      </div>
    );
  }

  const chartData = points.map((p) => ({
    time: formatTime(p.recorded_at),
    flame: p.flame,
    gas: p.gas,
  }));

  return (
    <div className="w-full border border-secondary-soft bg-white p-4">
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e2e2" />
          <XAxis
            dataKey="time"
            tick={{ fontSize: 11, fill: '#737373' }}
            minTickGap={24}
          />
          <YAxis
            domain={[0, 4095]}
            tick={{ fontSize: 11, fill: '#737373' }}
            width={44}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#ffffff',
              border: '1px solid #000000',
              borderRadius: 0,
              fontSize: '12px',
            }}
          />
          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
          <Line
            type="monotone"
            dataKey="flame"
            name="Lửa (Flame)"
            stroke="#F63115"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="gas"
            name="Gas (MQ-6)"
            stroke="#fcad03"
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AmbientChart({ points, height = 260 }: SensorChartProps) {
  const validPoints = points.filter((p) => p.temperature !== null || p.humidity !== null);

  if (validPoints.length === 0) {
    return (
      <div
        className="border border-secondary-soft flex items-center justify-center text-xs text-secondary uppercase tracking-tight"
        style={{ height }}
      >
        Chưa có dữ liệu nhiệt độ / độ ẩm từ DHT11
      </div>
    );
  }

  const chartData = validPoints.map((p) => ({
    time: formatTime(p.recorded_at),
    temperature: p.temperature,
    humidity: p.humidity,
  }));

  return (
    <div className="w-full border border-secondary-soft bg-white p-4">
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e2e2" />
          <XAxis
            dataKey="time"
            tick={{ fontSize: 11, fill: '#737373' }}
            minTickGap={24}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fontSize: 11, fill: '#737373' }}
            width={40}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#ffffff',
              border: '1px solid #000000',
              borderRadius: 0,
              fontSize: '12px',
            }}
          />
          <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
          <Line
            type="monotone"
            dataKey="temperature"
            name="Nhiệt độ (°C)"
            stroke="#000000"
            strokeWidth={2}
            dot={false}
            connectNulls
            isAnimationActive={false}
          />
          <Line
            type="monotone"
            dataKey="humidity"
            name="Độ ẩm (%RH)"
            stroke="#00c421"
            strokeWidth={2}
            dot={false}
            connectNulls
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
