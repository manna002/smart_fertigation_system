import { useState, useEffect } from 'react'
import { Check, RotateCcw } from 'lucide-react'
import { logActivity } from '../lib/activityLogger'
import styles from './ThresholdControl.module.css'

const DEFAULTS = {
  low: '30', high: '70',
  nMin: '20', nMax: '50',
  pMin: '15', pMax: '45',
  kMin: '25', kMax: '65',
}

export default function ThresholdControl({
  kitId,
  threshLow, threshHigh,
  threshNMin, threshNMax,
  threshPMin, threshPMax,
  threshKMin, threshKMax,
  publish, connected, user, profile
}) {
  const [low,  setLow]  = useState(threshLow  || DEFAULTS.low)
  const [high, setHigh] = useState(threshHigh || DEFAULTS.high)
  const [nMin, setNMin] = useState(threshNMin || DEFAULTS.nMin)
  const [nMax, setNMax] = useState(threshNMax || DEFAULTS.nMax)
  const [pMin, setPMin] = useState(threshPMin || DEFAULTS.pMin)
  const [pMax, setPMax] = useState(threshPMax || DEFAULTS.pMax)
  const [kMin, setKMin] = useState(threshKMin || DEFAULTS.kMin)
  const [kMax, setKMax] = useState(threshKMax || DEFAULTS.kMax)
  const [err,  setErr]  = useState('')
  const [savedMsg, setSavedMsg] = useState('')

  useEffect(() => { if (threshLow)  setLow(String(threshLow)) },   [threshLow])
  useEffect(() => { if (threshHigh) setHigh(String(threshHigh)) }, [threshHigh])
  useEffect(() => { if (threshNMin) setNMin(String(threshNMin)) }, [threshNMin])
  useEffect(() => { if (threshNMax) setNMax(String(threshNMax)) }, [threshNMax])
  useEffect(() => { if (threshPMin) setPMin(String(threshPMin)) }, [threshPMin])
  useEffect(() => { if (threshPMax) setPMax(String(threshPMax)) }, [threshPMax])
  useEffect(() => { if (threshKMin) setKMin(String(threshKMin)) }, [threshKMin])
  useEffect(() => { if (threshKMax) setKMax(String(threshKMax)) }, [threshKMax])

  function sendThresholds(vals, label = 'Thresholds applied') {
    if (!kitId) return

    const lo = parseInt(vals.low, 10)
    const hi = parseInt(vals.high, 10)
    const nLo = parseInt(vals.nMin, 10), nHi = parseInt(vals.nMax, 10)
    const pLo = parseInt(vals.pMin, 10), pHi = parseInt(vals.pMax, 10)
    const kLo = parseInt(vals.kMin, 10), kHi = parseInt(vals.kMax, 10)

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

    const summary = `Moist=${lo}-${hi}%, N=${nLo}-${nHi}, P=${pLo}-${pHi}, K=${kLo}-${kHi} mg/kg`
    publish(`${kitId}/threshold/summary`, summary, false)

    logActivity(
      user?.id || user?._id || '',
      user?.email || profile?.email || 'operator',
      'THRESHOLD_SET',
      `Thresholds: ${summary}`,
      kitId
    )

    setSavedMsg(label)
    setTimeout(() => setSavedMsg(''), 3000)
  }

  function apply() {
    sendThresholds({ low, high, nMin, nMax, pMin, pMax, kMin, kMax }, 'Thresholds applied & saved to ESP32')
  }

  function resetDefaults() {
    setLow(DEFAULTS.low);   setHigh(DEFAULTS.high)
    setNMin(DEFAULTS.nMin); setNMax(DEFAULTS.nMax)
    setPMin(DEFAULTS.pMin); setPMax(DEFAULTS.pMax)
    setKMin(DEFAULTS.kMin); setKMax(DEFAULTS.kMax)
    sendThresholds(DEFAULTS, 'Thresholds reset to defaults')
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
      {savedMsg && (
        <div style={{ color: 'var(--green)', fontSize: '0.84rem', fontWeight: 600, marginBottom: '10px', textAlign: 'center' }}>
          <Check size={14} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '4px' }} />
          {savedMsg}
        </div>
      )}

      <div style={{ display: 'flex', gap: '10px' }}>
        <button
          className={styles.applyBtn}
          onClick={apply}
          disabled={!connected}
          style={{ flex: 1 }}
        >
          <Check size={16} style={{ display: 'inline', verticalAlign: 'middle', marginRight: '6px' }} /> Apply Thresholds
        </button>
        <button
          type="button"
          onClick={resetDefaults}
          disabled={!connected}
          title="Reset all thresholds to factory defaults (Moist 30-70%, N 20-50, P 15-45, K 25-65)"
          style={{
            background: 'transparent',
            border: '1px solid var(--border)',
            borderRadius: '8px',
            padding: '10px 14px',
            color: 'var(--text-muted)',
            fontSize: '0.85rem',
            fontWeight: 600,
            cursor: connected ? 'pointer' : 'not-allowed',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            opacity: connected ? 1 : 0.5,
          }}
        >
          <RotateCcw size={15} /> Reset
        </button>
      </div>
    </div>
  )
}
