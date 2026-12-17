import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import styles from './SensorChart.module.css'

export default function SensorChart({ tempHistory, moistHistory, humHistory }) {
  const data = tempHistory.map((t, i) => ({
    time: t.time,
    temp: t.value,
    moisture: moistHistory?.[i]?.value ?? null,
    humidity: humHistory?.[i]?.value ?? null,
  }))

  if (data.length < 2) {
    return (
      <div className={styles.empty}>
        Waiting for sensor data — chart updates every 10 seconds
      </div>
    )
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.title}>Sensor History (last 30 readings)</div>
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={data}>
          <XAxis dataKey="time" tick={{ fill: '#64748b', fontSize: 11 }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
          <YAxis tick={{ fill: '#64748b', fontSize: 11 }} tickLine={false} axisLine={false} />
          <Tooltip
            contentStyle={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 12, color: '#0f172a', boxShadow: '0 4px 12px rgba(15,23,42,0.08)' }}
            labelStyle={{ color: '#64748b', fontWeight: 600 }}
          />
          <Legend wrapperStyle={{ fontSize: 12, color: '#64748b' }} />
          <Line type="monotone" dataKey="temp"     stroke="#334155" strokeWidth={2} dot={false} name="Temp °C" />
          <Line type="monotone" dataKey="moisture" stroke="#15803d" strokeWidth={2} dot={false} name="Moisture %" />
          <Line type="monotone" dataKey="humidity" stroke="#0f766e" strokeWidth={2} dot={false} name="Humidity %" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
