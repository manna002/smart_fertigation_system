import { Thermometer, Droplet, Leaf, FlaskConical } from 'lucide-react'
import styles from './SensorCards.module.css'

export default function SensorCards({ sensors, relayState, mode }) {
  const m = sensors.moisture !== null ? parseFloat(sensors.moisture) : null

  const cards = [
    {
      label: 'Temperature',
      value: sensors.temperature ?? '--',
      unit: '°C',
      icon: <Thermometer size={18} strokeWidth={1.75} />,
    },
    {
      label: 'Humidity',
      value: sensors.humidity ?? '--',
      unit: '%',
      icon: <Droplet size={18} strokeWidth={1.75} />,
    },
    {
      label: 'Soil Moisture',
      value: sensors.moisture ?? '--',
      unit: '%',
      icon: <Leaf size={18} strokeWidth={1.75} />,
      bar: true,
      barVal: m,
    },
    {
      label: 'Nitrogen (N)',
      value: sensors.nitrogen ?? '--',
      unit: 'mg/kg',
      icon: <FlaskConical size={18} strokeWidth={1.75} />,
    },
    {
      label: 'Phosphorus (P)',
      value: sensors.phosphorus ?? '--',
      unit: 'mg/kg',
      icon: <FlaskConical size={18} strokeWidth={1.75} />,
    },
    {
      label: 'Potassium (K)',
      value: sensors.potassium ?? '--',
      unit: 'mg/kg',
      icon: <FlaskConical size={18} strokeWidth={1.75} />,
    },
  ]

  return (
    <div>
      {/* Status row */}
      <div className={styles.statusRow}>
        <div className={`${styles.statusPill} ${relayState === 'ON' ? styles.pumpOn : styles.pumpOff}`}>
          <span className={styles.pillDot} />
          Valve {relayState}
        </div>
        <div className={styles.modePill}>
          {mode} MODE
        </div>
      </div>

      {/* Cards */}
      <div className={styles.grid}>
        {cards.map(c => (
          <div className={styles.card} key={c.label}>
            <div className={styles.cardHeader}>
              <div className={styles.cardLabel}>{c.label}</div>
              <div className={styles.cardIcon}>{c.icon}</div>
            </div>
            <div className={styles.cardValue}>
              {c.value}
              <span className={styles.cardUnit}>{c.unit}</span>
            </div>
            {c.bar && c.barVal !== null && (
              <div className={styles.barTrack}>
                <div
                  className={styles.barFill}
                  style={{
                    width: `${Math.min(c.barVal, 100)}%`,
                    background: c.barVal < 20 ? 'var(--red)' : 'var(--green)',
                  }}
                />
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
