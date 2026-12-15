import { useRef } from 'react'
import { Droplet } from 'lucide-react'
import { logActivity } from '../lib/activityLogger'
import styles from './PumpControl.module.css'

const MODES = ['MANUAL', 'AUTO', 'TIMER']

export default function PumpControl({ kitId, relayState, mode, publish, connected, user, profile }) {
  const isManual = mode === 'MANUAL'

  function changeMode(m) {
    if (!kitId) return
    publish(`${kitId}/mode/state`, m)
    if (user) {
      logActivity(user.id, user.email, 'MODE_CHANGE', `Mode changed to ${m}`, profile?.device_id || kitId)
    }
  }

  const lastToggleRef = useRef(0)

  function controlValve(cmd) {
    if (!kitId) return
    
    // Prevent mobile "ghost clicks" (double-firing) by throttling to 1 action per 500ms
    const now = Date.now()
    if (now - lastToggleRef.current < 500) return
    lastToggleRef.current = now

    publish(`${kitId}/relay/state`, cmd)
    if (user) {
      const action = cmd === 'ON' ? 'VALVE_ON' : cmd === 'OFF' ? 'VALVE_OFF' : 'VALVE_TOGGLE'
      logActivity(user.id, user.email, action, `12V Solenoid Valve ${cmd}`, profile?.device_id || kitId)
    }
  }

  return (
    <div className={styles.card}>
      <div className={styles.title}>Solenoid Valve &amp; Mode Control</div>

      {/* MODE SELECTOR */}
      <div className={styles.section}>
        <div className={styles.label}>Operating Mode</div>
        <div className={styles.modeRow}>
          {MODES.map(m => (
            <button
              key={m}
              className={`${styles.modeBtn} ${mode === m ? styles.modeBtnActive : ''}`}
              onClick={() => changeMode(m)}
              disabled={!connected}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* 12V SOLENOID VALVE */}
      <div className={styles.section}>
        <div className={styles.label}>
          <Droplet size={14} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} />
          12V Solenoid Valve (Fertigation Relay)
        </div>
        <div className={styles.pumpRow}>
          <div className={`${styles.pumpIndicator} ${relayState === 'ON' ? styles.pumpOn : styles.pumpOff}`}>
            <span className={styles.pumpDot} />
            {relayState}
          </div>
          {!isManual && (
            <div className={styles.autoNote}>
              Solenoid valve controlled by {mode} mode
            </div>
          )}
        </div>

        {isManual && (
          <div className={styles.switchWrapper}>
            <span className={styles.switchLabel}>Valve Power (12V Relay)</span>
            <label className={`${styles.switch} ${!connected ? styles.disabled : ''}`}>
              <input
                type="checkbox"
                checked={relayState === 'ON'}
                onChange={(e) => controlValve(e.target.checked ? 'ON' : 'OFF')}
                disabled={!connected}
              />
              <span className={styles.slider}></span>
            </label>
          </div>
        )}
      </div>
    </div>
  )
}

