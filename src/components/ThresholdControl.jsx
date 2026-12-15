import { useState, useEffect } from 'react'
import { Check } from 'lucide-react'
import { logActivity } from '../lib/activityLogger'
import styles from './ThresholdControl.module.css'

export default function ThresholdControl({
  kitId, threshLow, threshHigh, threshN, threshP, threshK, publish, connected, user, profile
}) {
  const [low,  setLow]  = useState(threshLow || '30')
  const [high, setHigh] = useState(threshHigh || '70')
  const [nMin, setNMin] = useState(threshN || '20')
  const [pMin, setPMin] = useState(threshP || '15')
  const [kMin, setKMin] = useState(threshK || '25')
  const [err,  setErr]  = useState('')

  useEffect(() => { if (threshLow)  setLow(String(threshLow)) },   [threshLow])
  useEffect(() => { if (threshHigh) setHigh(String(threshHigh)) }, [threshHigh])
  useEffect(() => { if (threshN)    setNMin(String(threshN)) },    [threshN])
  useEffect(() => { if (threshP)    setPMin(String(threshP)) },    [threshP])
  useEffect(() => { if (threshK)    setKMin(String(threshK)) },    [threshK])

  function apply() {
    if (!kitId) return

    const lo = parseInt(low, 10)
    const hi = parseInt(high, 10)
    const nv = parseInt(nMin, 10)
    const pv = parseInt(pMin, 10)
    const kv = parseInt(kMin, 10)

    if ([lo, hi, nv, pv, kv].some(Number.isNaN)) { setErr('Enter valid numbers'); return }
    if (lo < 1 || lo > 94)      { setErr('Moisture Low must be 1–94%'); return }
    if (hi < 2 || hi > 95)      { setErr('Moisture High must be 2–95%'); return }
    if (lo >= hi)               { setErr('Moisture Low must be less than High'); return }
    if (nv < 0 || nv > 500 || pv < 0 || pv > 500 || kv < 0 || kv > 500) {
      setErr('N, P, K thresholds must be 0–500 mg/kg')
      return
    }

    setErr('')

    publish(`${kitId}/threshold/low`,  String(lo))
    publish(`${kitId}/threshold/high`, String(hi))
    publish(`${kitId}/threshold/n`,    String(nv))
    publish(`${kitId}/threshold/p`,    String(pv))
    publish(`${kitId}/threshold/k`,    String(kv))

    if (user) {
      logActivity(
        user.id, user.email, 'THRESHOLD_SET',
        `Thresholds set: Moist=${lo}-${hi}%, N>=${nv}, P>=${pv}, K>=${kv} mg/kg`,
        profile?.device_id || kitId
      )
    }
  }

  return (
    <div className={styles.card}>
      <div className={styles.title}>Fertigation Thresholds</div>

      <div className={styles.current}>
        Current Soil Moisture: <span className={styles.currentVal}>Low: {threshLow || '--'}% | High: {threshHigh || '--'}%</span><br />
        Current NPK Minimums: <span className={styles.currentVal}>N: {threshN || '--'} | P: {threshP || '--'} | K: {threshK || '--'} mg/kg</span>
      </div>

      {/* Soil Moisture Thresholds */}
      <div className={styles.row}>
        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--red)' }}>
            Valve ON at or below
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="1" max="94"
              value={low}
              onChange={e => setLow(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--red)44' }}
            />
            <span className={styles.unit}>%</span>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--green)' }}>
            Valve OFF at or above
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="2" max="95"
              value={high}
              onChange={e => setHigh(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--green)44' }}
            />
            <span className={styles.unit}>%</span>
          </div>
        </div>
      </div>

      {/* NPK Minimum Thresholds */}
      <div className={styles.row} style={{ marginTop: '14px', marginBottom: '18px' }}>
        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--blue)' }}>
            Nitrogen (N) Min
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="0" max="500"
              value={nMin}
              onChange={e => setNMin(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--blue)44' }}
            />
            <span className={styles.unit}>mg/kg</span>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--green)' }}>
            Phosphorus (P) Min
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="0" max="500"
              value={pMin}
              onChange={e => setPMin(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--green)44' }}
            />
            <span className={styles.unit}>mg/kg</span>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--amber)' }}>
            Potassium (K) Min
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="0" max="500"
              value={kMin}
              onChange={e => setKMin(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--amber)44' }}
            />
            <span className={styles.unit}>mg/kg</span>
          </div>
        </div>
      </div>

      {err && <div className={styles.err}>{err}</div>}

      <button
        className={styles.applyBtn}
        onClick={apply}
        disabled={!connected}
      >
        <Check size={16} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} /> Apply Thresholds
      </button>
    </div>
  )
}
