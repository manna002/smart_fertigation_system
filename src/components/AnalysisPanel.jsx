import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts';
import {
  Calendar, Filter, Activity, FlaskConical, Thermometer, Droplet, Droplets, Sprout, Sparkles, Radio, Save
} from 'lucide-react';
import styles from './AnalysisPanel.module.css';

const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

export default function AnalysisPanel({ kitId, liveSensors = null, connected = false }) {
  const [historyData, setHistoryData] = useState([]);
  const [liveBuffer, setLiveBuffer] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(null);

  const hasLiveReading = useMemo(() => {
    if (!liveSensors) return false;
    return [
      liveSensors.temperature,
      liveSensors.humidity,
      liveSensors.moisture,
      liveSensors.nitrogen,
      liveSensors.phosphorus,
      liveSensors.potassium,
    ].some((v) => toNum(v) !== null);
  }, [liveSensors]);

  // Filters: 'live', '1', '7', '30', 'custom'
  const [preset, setPreset] = useState(hasLiveReading ? 'live' : '7');
  const userPickedPresetRef = useRef(false);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [activeFilter, setActiveFilter] = useState('ALL'); // 'ALL', 'NUTRIENTS', 'CLIMATE'

  const liveSensorsRef = useRef(liveSensors);
  liveSensorsRef.current = liveSensors;
  const lastAutoLogMsRef = useRef(0);

  const baseUrl = import.meta.env.PROD
    ? '/api'
    : (import.meta.env.VITE_API_URL || 'http://localhost:5000/api');

  const selectPreset = (next) => {
    userPickedPresetRef.current = true;
    setPreset(next);
  };

  // Reset buffer & auto-preset when switching kits
  useEffect(() => {
    setLiveBuffer([]);
    setLastSavedAt(null);
    lastAutoLogMsRef.current = 0;
    userPickedPresetRef.current = false;
    setPreset(hasLiveReading ? 'live' : '7');
  }, [kitId]);

  // If live ESP32 data starts streaming and user hasn't manually chosen a historical range, switch to Live
  useEffect(() => {
    if (hasLiveReading && !userPickedPresetRef.current && preset !== 'live') {
      setPreset('live');
    }
  }, [hasLiveReading, preset]);

  const fetchHistory = useCallback(async () => {
    if (!kitId) return;
    setLoading(true);
    try {
      let url = `${baseUrl}/reports/water/${kitId}?`;
      if (preset === 'custom' && fromDate && toDate) {
        url += `from=${fromDate}&to=${toDate}`;
      } else {
        url += `days=${preset === 'live' ? '1' : preset}`;
      }

      const res = await fetch(url);
      const json = await res.json();
      if (!Array.isArray(json)) {
        setHistoryData([]);
        return;
      }

      const formattedData = json.map(log => ({
        ...log,
        displayDate:
          new Date(log.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) +
          ' ' +
          (log.timeSlot || ''),
        nitrogen: log.nitrogen !== undefined ? parseFloat(log.nitrogen) : 0,
        phosphorus: log.phosphorus !== undefined ? parseFloat(log.phosphorus) : 0,
        potassium: log.potassium !== undefined ? parseFloat(log.potassium) : 0,
        temperature: log.temperature !== undefined ? parseFloat(log.temperature) : 0,
        humidity: log.humidity !== undefined ? parseFloat(log.humidity) : 0,
        moisture: log.moisture !== undefined ? parseFloat(log.moisture) : 0,
      }));

      setHistoryData(formattedData);
    } catch (err) {
      console.error('Failed to fetch analysis data', err);
    } finally {
      setLoading(false);
    }
  }, [baseUrl, kitId, preset, fromDate, toDate]);

  const saveLiveSnapshot = useCallback(async (silent = false) => {
    const s = liveSensorsRef.current;
    if (!kitId || !s) return;
    const anyVal = [s.temperature, s.humidity, s.moisture, s.nitrogen, s.phosphorus, s.potassium]
      .some((v) => toNum(v) !== null);
    if (!anyVal) return;

    if (!silent) setSaving(true);
    try {
      const res = await fetch(`${baseUrl}/reports/log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kitId,
          temperature: toNum(s.temperature) ?? 0,
          humidity: toNum(s.humidity) ?? 0,
          moisture: toNum(s.moisture) ?? 0,
          nitrogen: toNum(s.nitrogen) ?? 0,
          phosphorus: toNum(s.phosphorus) ?? 0,
          potassium: toNum(s.potassium) ?? 0,
        }),
      });
      if (res.ok) {
        setLastSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        lastAutoLogMsRef.current = Date.now();
        if (preset !== 'live') {
          fetchHistory();
        }
      }
    } catch (err) {
      console.error('Failed to save live snapshot:', err);
    } finally {
      if (!silent) setSaving(false);
    }
  }, [baseUrl, kitId, preset, fetchHistory]);

  // Sample live ESP32 MQTT stream every 3s into a rolling 60-point buffer & auto-log to MongoDB every 60s
  useEffect(() => {
    if (!hasLiveReading) return;

    const pushSample = () => {
      const s = liveSensorsRef.current;
      if (!s) return;
      const now = new Date();
      const label = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const point = {
        timestamp: now.toISOString(),
        displayDate: label,
        temperature: toNum(s.temperature) ?? 0,
        humidity: toNum(s.humidity) ?? 0,
        moisture: toNum(s.moisture) ?? 0,
        nitrogen: toNum(s.nitrogen) ?? 0,
        phosphorus: toNum(s.phosphorus) ?? 0,
        potassium: toNum(s.potassium) ?? 0,
      };
      setLiveBuffer((prev) => [...prev.slice(-59), point]);

      // Auto-persist a real snapshot to MongoDB every 60 seconds
      if (Date.now() - lastAutoLogMsRef.current >= 60000) {
        saveLiveSnapshot(true);
      }
    };

    const initialTimer = setTimeout(pushSample, 400);
    const interval = setInterval(pushSample, 3000);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [hasLiveReading, kitId, saveLiveSnapshot]);

  useEffect(() => {
    if (!fromDate) {
      const d = new Date();
      d.setDate(d.getDate() - 7);
      setFromDate(d.toISOString().split('T')[0]);
    }
    if (!toDate) {
      setToDate(new Date().toISOString().split('T')[0]);
    }
  }, []);

  useEffect(() => {
    if (preset === 'live') return;
    if (preset !== 'custom' || (preset === 'custom' && fromDate && toDate)) {
      fetchHistory();
    }
  }, [preset, fromDate, toDate, kitId, fetchHistory]);

  const data = preset === 'live' ? liveBuffer : historyData;

  // Statistics calculation for badges
  const stats = useMemo(() => {
    const calc = (key) => {
      if (!data || data.length === 0) return { latest: '--', avg: '--' };
      const vals = data.map(d => d[key]).filter(v => v !== undefined && !isNaN(v));
      if (vals.length === 0) return { latest: '--', avg: '--' };
      const latest = vals[vals.length - 1].toFixed(1);
      const avg = (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1);
      return { latest, avg };
    };
    return {
      nitrogen: calc('nitrogen'),
      phosphorus: calc('phosphorus'),
      potassium: calc('potassium'),
      moisture: calc('moisture'),
      temperature: calc('temperature'),
      humidity: calc('humidity'),
    };
  }, [data]);

  // Configuration for 6 individual graphs
  const chartConfigs = [
    {
      id: 'nitrogen',
      category: 'NUTRIENTS',
      title: 'Nitrogen (N) Concentration',
      unit: 'mg/kg',
      icon: <FlaskConical size={18} />,
      color: '#3b82f6',
      dataKey: 'nitrogen',
      stat: stats.nitrogen
    },
    {
      id: 'phosphorus',
      category: 'NUTRIENTS',
      title: 'Phosphorus (P) Concentration',
      unit: 'mg/kg',
      icon: <Sprout size={18} />,
      color: '#10b981',
      dataKey: 'phosphorus',
      stat: stats.phosphorus
    },
    {
      id: 'potassium',
      category: 'NUTRIENTS',
      title: 'Potassium (K) Concentration',
      unit: 'mg/kg',
      icon: <Sparkles size={18} />,
      color: '#f59e0b',
      dataKey: 'potassium',
      stat: stats.potassium
    },
    {
      id: 'moisture',
      category: 'CLIMATE',
      title: 'Volumetric Soil Moisture',
      unit: '%',
      icon: <Droplet size={18} />,
      color: '#06b6d4',
      dataKey: 'moisture',
      stat: stats.moisture
    },
    {
      id: 'temperature',
      category: 'CLIMATE',
      title: 'Ambient Temperature',
      unit: '°C',
      icon: <Thermometer size={18} />,
      color: '#ef4444',
      dataKey: 'temperature',
      stat: stats.temperature
    },
    {
      id: 'humidity',
      category: 'CLIMATE',
      title: 'Relative Air Humidity',
      unit: '%',
      icon: <Droplets size={18} />,
      color: '#8b5cf6',
      dataKey: 'humidity',
      stat: stats.humidity
    },
  ];

  const visibleCharts = chartConfigs.filter(c => activeFilter === 'ALL' || c.category === activeFilter);

  return (
    <div className={styles.container}>
      {/* Top Header & Range Controls */}
      <div className={styles.header}>
        <div className={styles.titleArea}>
          <Activity size={24} className={styles.icon} />
          <div>
            <h2>Precision Fertigation Analytics</h2>
            <p className={styles.subtitle}>
              {preset === 'live'
                ? (hasLiveReading
                    ? `Live ESP32 telemetry stream (${liveBuffer.length} samples · auto-logging to DB${lastSavedAt ? ` · last saved ${lastSavedAt}` : ''})`
                    : `Waiting for live ESP32 readings on ${kitId}...`)
                : 'Saved MongoDB sensor history for NPK, soil moisture & DHT climate'}
            </p>
          </div>
        </div>

        <div className={styles.controls}>
          {/* Preset Time Buttons */}
          <div className={styles.presets}>
            <button
              className={`${styles.presetBtn} ${preset === 'live' ? styles.active : ''}`}
              onClick={() => selectPreset('live')}
            >
              <Radio size={15} /> Live
            </button>
            <button className={`${styles.presetBtn} ${preset === '1' ? styles.active : ''}`} onClick={() => selectPreset('1')}>1 Day</button>
            <button className={`${styles.presetBtn} ${preset === '7' ? styles.active : ''}`} onClick={() => selectPreset('7')}>7 Days</button>
            <button className={`${styles.presetBtn} ${preset === '30' ? styles.active : ''}`} onClick={() => selectPreset('30')}>30 Days</button>
            <button className={`${styles.presetBtn} ${preset === 'custom' ? styles.active : ''}`} onClick={() => selectPreset('custom')}>
              <Calendar size={16} /> Custom
            </button>
          </div>

          {hasLiveReading && (
            <button
              className={styles.applyBtn}
              onClick={() => saveLiveSnapshot(false)}
              disabled={saving}
              title="Save current live ESP32 reading to MongoDB immediately"
              style={{ gap: '6px', padding: '8px 12px', fontSize: '0.82rem', fontWeight: 600 }}
            >
              <Save size={15} /> {saving ? 'Saving...' : 'Log Now'}
            </button>
          )}

          {preset === 'custom' && (
            <div className={styles.datePicker}>
              <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)} className={styles.dateInput} />
              <span>to</span>
              <input type="date" value={toDate} onChange={e => setToDate(e.target.value)} className={styles.dateInput} />
              <button onClick={fetchHistory} className={styles.applyBtn}><Filter size={16}/></button>
            </div>
          )}
        </div>
      </div>

      {/* Category Filter Pills */}
      <div className={styles.filterBar}>
        <button
          className={`${styles.filterPill} ${activeFilter === 'ALL' ? styles.activeFilter : ''}`}
          onClick={() => setActiveFilter('ALL')}
        >
          All 6 Charts
        </button>
        <button
          className={`${styles.filterPill} ${activeFilter === 'NUTRIENTS' ? styles.activeFilter : ''}`}
          onClick={() => setActiveFilter('NUTRIENTS')}
        >
          Soil Nutrients (N, P, K)
        </button>
        <button
          className={`${styles.filterPill} ${activeFilter === 'CLIMATE' ? styles.activeFilter : ''}`}
          onClick={() => setActiveFilter('CLIMATE')}
        >
          Climate &amp; Soil Moisture
        </button>
      </div>

      {loading && preset !== 'live' ? (
        <div className={styles.loading}>Loading sensor trends...</div>
      ) : data.length === 0 ? (
        <div className={styles.empty}>
          {preset === 'live'
            ? (connected
                ? `Connected to broker — waiting for the next ESP32 reading from ${kitId}...`
                : `No live stream received yet for ${kitId}. Power on the ESP32 or select 1 Day / 7 Days / 30 Days to view saved history.`)
            : 'No log records found for this time period yet. Keep the ESP32 connected or click "Log Now" to save readings.'}
        </div>
      ) : (
        <div className={styles.graphsGrid}>
          {visibleCharts.map(c => (
            <div key={c.id} className={styles.graphCard}>
              <div className={styles.cardHeader}>
                <div className={styles.cardTitle} style={{ color: c.color }}>
                  {c.icon}
                  <h3>{c.title}</h3>
                </div>
                <div className={styles.statBadges}>
                  <span className={styles.badge}>Latest: <strong>{c.stat.latest} {c.unit}</strong></span>
                  <span className={styles.badgeMuted}>Avg: <strong>{c.stat.avg} {c.unit}</strong></span>
                </div>
              </div>

              <div className={styles.graphWrapper}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data} margin={{ top: 15, right: 15, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id={`grad-${c.id}`} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={c.color} stopOpacity={0.35}/>
                        <stop offset="95%" stopColor={c.color} stopOpacity={0.0}/>
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis
                      dataKey="displayDate"
                      stroke="var(--text-muted)"
                      fontSize={11}
                      tickMargin={8}
                    />
                    <YAxis
                      stroke="var(--text-muted)"
                      fontSize={11}
                      unit={` ${c.unit}`}
                      width={65}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--border)',
                        borderRadius: '8px',
                        color: 'var(--text-main)',
                        boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
                      }}
                      formatter={(val) => [`${val} ${c.unit}`, c.title]}
                    />
                    <Area
                      type="monotone"
                      dataKey={c.dataKey}
                      stroke={c.color}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill={`url(#grad-${c.id})`}
                      dot={{ r: 2, fill: c.color }}
                      activeDot={{ r: 5 }}
                      isAnimationActive={preset !== 'live'}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
