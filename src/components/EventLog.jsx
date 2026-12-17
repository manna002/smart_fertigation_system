import styles from './EventLog.module.css'

export default function EventLog({ logs, onClear }) {
  if (!logs || logs.length === 0) {
    return (
      <div className={styles.empty}>
        No events yet — connection, valve, mode, threshold, and alert events will appear here automatically.
      </div>
    )
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.header}>
        <div className={styles.title}>Event Log</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div className={styles.count}>{logs.length} entries</div>
          {onClear && (
            <button
              type="button"
              onClick={onClear}
              style={{
                background: 'transparent',
                border: '1px solid var(--border)',
                borderRadius: '6px',
                padding: '4px 10px',
                fontSize: '0.78rem',
                fontWeight: 600,
                color: 'var(--text-muted)',
                cursor: 'pointer',
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>
      <div className={styles.log}>
        {logs.map((l, i) => (
          <div className={styles.entry} key={`${l.ts}-${i}`}>
            <span className={styles.ts}>{l.ts}</span>
            <span className={styles.msg}>{l.msg}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
