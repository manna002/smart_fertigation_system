import { useState, useEffect } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import styles from './AlertBanner.module.css'

export default function AlertBanner({ alerts }) {
  const [dismissed, setDismissed] = useState(false)
  const latest = alerts[0]

  // Re-show banner automatically whenever a new alert arrives
  useEffect(() => {
    if (latest) setDismissed(false)
  }, [latest?.ts, latest?.msg])

  if (dismissed || alerts.length === 0) return null

  return (
    <div className={styles.banner}>
      <span className={styles.icon}><AlertTriangle size={20} /></span>
      <div className={styles.content}>
        <div className={styles.msg}>{latest.msg}</div>
        <div className={styles.meta}>
          {latest.ts} · {alerts.length} alert{alerts.length > 1 ? 's' : ''} total
        </div>
      </div>
      <button className={styles.dismiss} onClick={() => setDismissed(true)}>
        <X size={18} />
      </button>
    </div>
  )
}
