import styles from './FleetDashboard.module.css'
import { FaThermometerHalf, FaTint, FaCloudRain, FaWater, FaFlask } from 'react-icons/fa'

/**
 * Multi-kit overview grid showing live telemetry and 12V solenoid valve status per assigned kit.
 */
export default function FleetDashboard({ kits = [], mqttData = {}, selectedKitId, onSelectKit }) {
  if (!kits || kits.length === 0) {
    return (
      <div className={styles.emptyContainer}>
        <h2>No Kits Assigned</h2>
        <p>You haven't been assigned any Smart Fertigation Kits yet.</p>
      </div>
    )
  }

  return (
    <div className={styles.fleetContainer}>
      <div className={styles.headerRow}>
        <div>
          <h2 className={styles.fleetTitle}>My Fertigation Kits Fleet</h2>
          <p className={styles.fleetSub}>Select any unit to inspect full charts, timers, and solenoid valve controls.</p>
        </div>
        <span className={styles.kitCount}>{kits.length} {kits.length === 1 ? 'Kit' : 'Kits'}</span>
      </div>

      <div className={styles.grid}>
        {kits.map((kit) => {
          const kitKey = kit.kit_id || kit.kitId
          const live = mqttData[kitKey] || { espStatus: null, sensors: {}, relayState: 'OFF' }
          const resolvedStatus = live.espStatus || (kit.status === 'ONLINE' ? 'ONLINE' : 'OFFLINE')
          const isOnline = resolvedStatus === 'ONLINE'
          const isSelected = selectedKitId === kitKey
          const sensors = live.sensors || {}
          const displayName = (kit.name === 'New Smart Kit' || kit.name === 'FUNAAB SMART FARM SYSTEM')
            ? 'FUNAAB SMART FERTIGATION SYSTEM'
            : (kit.name || kitKey)

          return (
            <div
              key={kit.id || kit._id || kitKey}
              className={`${styles.card} ${!isOnline ? styles.cardOffline : ''} ${isSelected ? styles.cardSelected : ''}`}
              onClick={() => onSelectKit?.(kitKey)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelectKit?.(kitKey)
                }
              }}
            >
              <div className={styles.cardHeader}>
                <div>
                  <h3 className={styles.kitName}>{displayName}</h3>
                  <span className={styles.kitId}>{kitKey}</span>
                </div>
                <div className={styles.badges}>
                  {isSelected && <span className={styles.activeBadge}>Active</span>}
                  <span className={`${styles.statusBadge} ${isOnline ? styles.online : styles.offline}`}>
                    {isOnline ? 'Online' : 'Offline'}
                  </span>
                </div>
              </div>

              <div className={styles.metricsGrid}>
                <div className={styles.metric}>
                  <FaTint className={styles.iconBlue} />
                  <span>{sensors.moisture ?? '--'} %</span>
                  <small className={styles.metricLabel}>Moisture</small>
                </div>
                <div className={styles.metric}>
                  <FaThermometerHalf className={styles.iconRed} />
                  <span>{sensors.temperature ?? '--'} &deg;C</span>
                  <small className={styles.metricLabel}>Temp</small>
                </div>
                <div className={styles.metric}>
                  <FaCloudRain className={styles.iconBlue} />
                  <span>{sensors.humidity ?? '--'} %</span>
                  <small className={styles.metricLabel}>Humidity</small>
                </div>
                <div className={styles.metric}>
                  <FaWater className={live.relayState === 'ON' ? styles.iconGreen : styles.iconGray} />
                  <span>Valve {live.relayState || 'OFF'}</span>
                  <small className={styles.metricLabel}>12V Solenoid</small>
                </div>
              </div>

              <div className={styles.npkRow}>
                <FaFlask className={styles.iconGreen} />
                <span>
                  NPK: N {sensors.nitrogen ?? '--'} &bull; P {sensors.phosphorus ?? '--'} &bull; K {sensors.potassium ?? '--'} mg/kg
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
