import { useState, useEffect } from 'react'
import { Check } from 'lucide-react'
import { logActivity } from '../lib/activityLogger'
import styles from './ThresholdControl.module.css'

export default function ThresholdControl({
  kitId,
  threshLow, threshHigh,
  threshNMin, threshNMax,
  threshPMin, threshPMax,
  threshKMin, threshKMax,
  publish, connected, user, profile
}) {
  const [low,  setLow]  = useState(threshLow  || '30')
  const [high, setHigh] = useState(threshHigh || '70')
  const [nMin, setNMin] = useState(threshNMin || '20')
  const [nMax, setNMax] = useState(threshNMax || '50')
  const [pMin, setPMin] = useState(threshPMin || '15')
  const [pMax, setPMax] = useState(threshPMax || '45')
  const [kMin, setKMin] = useState(threshKMin || '25')
  const [kMax, setKMax] = useState(threshKMax || '65')
  const [err,  setErr]  = useState('')

  useEffect(() => { if (threshLow)  setLow(String(threshLow)) },   [threshLow])
  useEffect(() => { if (threshHigh) setHigh(String(threshHigh)) }, [threshHigh])
  useEffect(() => { if (threshNMin) setNMin(String(threshNMin)) }, [threshNMin])
  useEffect(() => { if (threshNMax) setNMax(String(threshNMax)) }, [threshNMax])
  useEffect(() => { if (threshPMin) setPMin(String(threshPMin)) }, [threshPMin])
  useEffect(() => { if (threshPMax) setPMax(String(threshPMax)) }, [threshPMax])
  useEffect(() => { if (threshKMin) setKMin(String(threshKMin)) }, [threshKMin])
  useEffect(() => { if (threshKMax) setKMax(String(threshKMax)) }, [threshKMax])

  function apply() {
    if (!kitId) return

    const lo = parseInt(low, 10)
    const hi = parseInt(high, 10)
    const nLo = parseInt(nMin, 10), nHi = parseInt(nMax, 10)
    const pLo = parseInt(pMin, 10), pHi = parseInt(pMax, 10)
    const kLo = parseInt(kMin, 10), kHi = parseInt(kMax, 10)

    if ([lo, hi, nLo, nHi, pLo, pHi, kLo, kHi].some(Number.isNaN)) {
      setErr('Enter valid numbers')
      return
    }
    if (lo < 1 || lo > 94) { setErr('Moisture Min must be 1–94%'); return }
    if (hi < 2 || hi > 95) { setErr('Moisture Max must be 2–95%'); return }
    if (lo >= hi)          { setErr('Moisture Min must be less than Max'); return }

    const checkNpk = (name, mn, mx) => {
      if (mn < 0 || mx > 500) return `${name} must be 0–500 mg/kg`
      if (mn >= mx) return `${name} Min must be less than Max`
      return ''
    }
    const npkErr = checkNpk('Nitrogen (N)', nLo, nHi)
      || checkNpk('Phosphorus (P)', pLo, pHi)
      || checkNpk('Potassium (K)', kLo, kHi)
    if (npkErr) { setErr(npkErr); return }

    setErr('')

    publish(`${kitId}/threshold/low`,   String(lo))
    publish(`${kitId}/threshold/high`,  String(hi))
    publish(`${kitId}/threshold/n_min`, String(nLo))
    publish(`${kitId}/threshold/n_max`, String(nHi))
    publish(`${kitId}/threshold/p_min`, String(pLo))
    publish(`${kitId}/threshold/p_max`, String(pHi))
    publish(`${kitId}/threshold/k_min`, String(kLo))
    publish(`${kitId}/threshold/k_max`, String(kHi))

    if (user) {
      logActivity(
        user.id, user.email, 'THRESHOLD_SET',
        `Thresholds: Moist=${lo}-${hi}%, N=${nLo}-${nHi}, P=${pLo}-${pHi}, K=${kLo}-${kHi} mg/kg`,
        profile?.device_id || kitId
      )
    }
  }

  return (
    <div className={styles.card}>
      <div className={styles.title}>Fertigation Thresholds</div>

      <div className={styles.current}>
        Soil Moisture: <span className={styles.currentVal}>{threshLow || '--'}% – {threshHigh || '--'}%</span><br />
        N: <span className={styles.currentVal}>{threshNMin || '--'}–{threshNMax || '--'}</span> &nbsp;|&nbsp;
        P: <span className={styles.currentVal}>{threshPMin || '--'}–{threshPMax || '--'}</span> &nbsp;|&nbsp;
        K: <span className={styles.currentVal}>{threshKMin || '--'}–{threshKMax || '--'} mg/kg</span>
      </div>

      {/* Soil Moisture */}
      <div className={styles.row}>
        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--red)' }}>
            Moisture Min (Valve ON)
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
            Moisture Max (Valve OFF)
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

      {/* Nitrogen (N) */}
      <div className={styles.row} style={{ marginTop: '12px' }}>
        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--blue)' }}>
            Nitrogen (N) Min
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="0" max="499"
              value={nMin}
              onChange={e => setNMin(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--blue)44' }}
            />
            <span className={styles.unit}>mg/kg</span>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--blue)' }}>
            Nitrogen (N) Max
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="1" max="500"
              value={nMax}
              onChange={e => setNMax(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--blue)44' }}
            />
            <span className={styles.unit}>mg/kg</span>
          </div>
        </div>
      </div>

      {/* Phosphorus (P) */}
      <div className={styles.row} style={{ marginTop: '12px' }}>
        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--green)' }}>
            Phosphorus (P) Min
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="0" max="499"
              value={pMin}
              onChange={e => setPMin(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--green)44' }}
            />
            <span className={styles.unit}>mg/kg</span>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--green)' }}>
            Phosphorus (P) Max
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="1" max="500"
              value={pMax}
              onChange={e => setPMax(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--green)44' }}
            />
            <span className={styles.unit}>mg/kg</span>
          </div>
        </div>
      </div>

      {/* Potassium (K) */}
      <div className={styles.row} style={{ marginTop: '12px', marginBottom: '18px' }}>
        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--amber)' }}>
            Potassium (K) Min
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="0" max="499"
              value={kMin}
              onChange={e => setKMin(e.target.value)}
              className={styles.input}
              style={{ borderColor: 'var(--amber)44' }}
            />
            <span className={styles.unit}>mg/kg</span>
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.fieldLabel} style={{ color: 'var(--amber)' }}>
            Potassium (K) Max
          </label>
          <div className={styles.inputWrap}>
            <input
              type="number" min="1" max="500"
              value={kMax}
              onChange={e => setKMax(e.target.value)}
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
