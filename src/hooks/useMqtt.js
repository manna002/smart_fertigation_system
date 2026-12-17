import { useEffect, useRef, useState, useCallback } from 'react'
import mqtt from 'mqtt'

const DEFAULT_BROKER = 'wss://broker.emqx.io:8084/mqtt'

function resolveMqttConfig() {
  const rawBroker = (import.meta.env.VITE_MQTT_BROKER || '').trim()
  const rawUser = (import.meta.env.VITE_MQTT_USERNAME || '').trim()
  const rawPass = (import.meta.env.VITE_MQTT_PASSWORD || '').trim()

  let broker = DEFAULT_BROKER
  if (rawBroker && !rawBroker.includes('<') && !rawBroker.includes('>')) {
    try {
      new URL(rawBroker)
      broker = rawBroker
    } catch {
      console.warn('Invalid VITE_MQTT_BROKER URL, falling back to default public EMQX broker')
    }
  }

  const username = rawUser && !rawUser.includes('<') ? rawUser : ''
  const password = rawPass && !rawPass.includes('<') ? rawPass : ''
  return { broker, username, password }
}

const { broker: BROKER, username: USERNAME, password: PASSWORD } = resolveMqttConfig()

const CLIENT_ID = 'FUNAAB_DASH_' + Math.random().toString(16).slice(2, 8)

const THRESHOLD_LABELS = {
  'threshold/low':   { label: 'Soil Moisture Min', unit: '%' },
  'threshold/high':  { label: 'Soil Moisture Max', unit: '%' },
  'threshold/n_min': { label: 'Nitrogen (N) Min', unit: ' mg/kg' },
  'threshold/n_max': { label: 'Nitrogen (N) Max', unit: ' mg/kg' },
  'threshold/p_min': { label: 'Phosphorus (P) Min', unit: ' mg/kg' },
  'threshold/p_max': { label: 'Phosphorus (P) Max', unit: ' mg/kg' },
  'threshold/k_min': { label: 'Potassium (K) Min', unit: ' mg/kg' },
  'threshold/k_max': { label: 'Potassium (K) Max', unit: ' mg/kg' },
}

function loadSavedLogs(kitId) {
  if (!kitId) return []
  try {
    const raw = localStorage.getItem(`funaab_event_logs_${kitId}`)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.slice(0, 150) : []
  } catch {
    return []
  }
}

export default function useMqtt(kitId) {
  const clientRef = useRef(null)
  const markedOnlineRef = useRef(false)
  const prevRelayRef = useRef(null)
  const prevModeRef = useRef(null)
  const espOnlineLoggedRef = useRef(false)

  const [connected, setConnected]   = useState(false)
  const [sensors,   setSensors]     = useState({
    temperature: null,
    humidity:    null,
    moisture:    null,
    nitrogen:    null,
    phosphorus:  null,
    potassium:   null,
  })
  const [relayState,  setRelayState]  = useState('OFF')
  const [mode,        setMode]        = useState('MANUAL')
  const [threshLow,   setThreshLow]   = useState('30')
  const [threshHigh,  setThreshHigh]  = useState('70')
  const [threshNMin,  setThreshNMin]  = useState('20')
  const [threshNMax,  setThreshNMax]  = useState('50')
  const [threshPMin,  setThreshPMin]  = useState('15')
  const [threshPMax,  setThreshPMax]  = useState('45')
  const [threshKMin,  setThreshKMin]  = useState('25')
  const [threshKMax,  setThreshKMax]  = useState('65')
  const [timersJson,  setTimersJson]  = useState(null)
  const [currentTime, setCurrentTime] = useState(null)
  const [logs,        setLogs]        = useState(() => loadSavedLogs(kitId))
  const [alerts,      setAlerts]      = useState([])
  const [feedback,    setFeedback]    = useState(null)
  const [espStatus,   setEspStatus]   = useState(null)
  const [tempHistory, setTempHistory] = useState([])
  const [moistHistory,setMoistHistory]= useState([])
  const [humHistory,  setHumHistory]  = useState([])

  const sensorsRef = useRef(sensors)
  sensorsRef.current = sensors

  // Continuously persist real-time ESP32 readings to MongoDB across all dashboard tabs
  useEffect(() => {
    if (!kitId) return
    const baseUrl = import.meta.env.PROD
      ? '/api'
      : (import.meta.env.VITE_API_URL || 'http://localhost:5000/api')

    const toNum = (v) => {
      if (v === null || v === undefined || v === '') return null
      const n = parseFloat(v)
      return Number.isFinite(n) ? n : null
    }

    const saveLiveToDb = async () => {
      const s = sensorsRef.current
      const vals = [s.temperature, s.humidity, s.moisture, s.nitrogen, s.phosphorus, s.potassium]
      if (!vals.some((v) => toNum(v) !== null)) return
      try {
        await fetch(`${baseUrl}/reports/log`, {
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
        })
      } catch (err) {
        console.warn('Auto-log to MongoDB failed:', err)
      }
    }

    const firstTimer = setTimeout(saveLiveToDb, 5000)
    const interval = setInterval(saveLiveToDb, 60000)
    return () => {
      clearTimeout(firstTimer)
      clearInterval(interval)
    }
  }, [kitId])

  const addLog = useCallback((msg) => {
    const ts = new Date().toLocaleTimeString()
    setLogs(prev => {
      if (prev.length > 0 && prev[0].msg === msg && prev[0].ts === ts) return prev
      const next = [{ ts, msg }, ...prev].slice(0, 150)
      if (kitId) {
        try {
          localStorage.setItem(`funaab_event_logs_${kitId}`, JSON.stringify(next))
        } catch {
          // ignore storage quota errors
        }
      }
      return next
    })
  }, [kitId])

  const clearLogs = useCallback(() => {
    setLogs([])
    if (kitId) {
      try {
        localStorage.removeItem(`funaab_event_logs_${kitId}`)
      } catch {
        // ignore
      }
    }
  }, [kitId])

  // Load persisted logs when kitId changes
  useEffect(() => {
    setLogs(loadSavedLogs(kitId))
    prevRelayRef.current = null
    prevModeRef.current = null
    espOnlineLoggedRef.current = false
  }, [kitId])

  useEffect(() => {
    if (!kitId) return

    markedOnlineRef.current = false

    const base = kitId // dynamic topic base, e.g. "CLIENT-KIT-001"
    const TOPICS = [
      `${base}/sensor/temperature`,
      `${base}/sensor/humidity`,
      `${base}/sensor/moisture`,
      `${base}/sensor/nitrogen`,
      `${base}/sensor/phosphorus`,
      `${base}/sensor/potassium`,
      `${base}/relay/state`,
      `${base}/mode/state`,
      `${base}/time/current`,
      `${base}/threshold/low`,
      `${base}/threshold/high`,
      `${base}/threshold/n_min`,
      `${base}/threshold/n_max`,
      `${base}/threshold/p_min`,
      `${base}/threshold/p_max`,
      `${base}/threshold/k_min`,
      `${base}/threshold/k_max`,
      `${base}/timers/state`,
      `${base}/alert`,
      `${base}/log`,
      `${base}/feedback`,
    ]

    const options = {
      clientId: CLIENT_ID,
      clean: true,
      reconnectPeriod: 3000,
    }

    if (USERNAME && PASSWORD) {
      options.username = USERNAME
      options.password = PASSWORD
    }

    console.log('Attempting to connect to MQTT Broker:', BROKER)
    let client
    try {
      client = mqtt.connect(BROKER, options)
    } catch (err) {
      console.error('Failed to initialize MQTT client:', err)
      setConnected(false)
      return
    }
    clientRef.current = client

    client.on('connect', () => {
      console.log('Successfully connected to MQTT Broker!')
      setConnected(true)
      addLog(`[Connection] Connected to EMQX broker — monitoring ${base}`)
      TOPICS.forEach(t => {
        client.subscribe(t)
      })
    })

    client.on('disconnect', () => {
      setConnected(false)
      addLog(`[Connection] Disconnected from EMQX broker (${base})`)
    })
    client.on('error', (err) => {
      console.error('MQTT Error:', err)
      setConnected(false)
    })
    client.on('offline', () => {
      setConnected(false)
    })

    client.on('message', (topic, payload) => {
      const msg = payload.toString()
      const ts  = new Date().toLocaleTimeString()

      // Mark ESP online as soon as live sensor telemetry streams in
      if (topic.startsWith(`${base}/sensor/`) && !espOnlineLoggedRef.current) {
        espOnlineLoggedRef.current = true
        markedOnlineRef.current = Date.now()
        setEspStatus('ONLINE')
        addLog(`[Device] ${base} is ONLINE and streaming live telemetry`)
      }

      switch (topic) {
        case `${base}/sensor/temperature`:
          setSensors(s => ({ ...s, temperature: msg }))
          setTempHistory(h => [...h.slice(-29), { time: ts, value: parseFloat(msg) }])
          break
        case `${base}/sensor/humidity`:
          setSensors(s => ({ ...s, humidity: msg }))
          setHumHistory(h => [...h.slice(-29), { time: ts, value: parseFloat(msg) }])
          break
        case `${base}/sensor/moisture`:
          setSensors(s => ({ ...s, moisture: msg }))
          setMoistHistory(h => [...h.slice(-29), { time: ts, value: parseFloat(msg) }])
          break
        case `${base}/sensor/nitrogen`:
          setSensors(s => ({ ...s, nitrogen: msg }))
          break
        case `${base}/sensor/phosphorus`:
          setSensors(s => ({ ...s, phosphorus: msg }))
          break
        case `${base}/sensor/potassium`:
          setSensors(s => ({ ...s, potassium: msg }))
          break
        case `${base}/relay/state`:
          setRelayState(msg)
          if (prevRelayRef.current !== null && prevRelayRef.current !== msg) {
            addLog(`[Valve] Valve state changed to ${msg === 'ON' ? 'OPEN (ON)' : 'CLOSED (OFF)'}`)
          }
          prevRelayRef.current = msg
          break
        case `${base}/mode/state`:
          setMode(msg)
          if (prevModeRef.current !== null && prevModeRef.current !== msg) {
            addLog(`[Mode] Control mode changed to ${msg}`)
          }
          prevModeRef.current = msg
          break
        case `${base}/time/current`:
          setCurrentTime(msg)
          break
        case `${base}/threshold/low`:
          setThreshLow(msg)
          break
        case `${base}/threshold/high`:
          setThreshHigh(msg)
          break
        case `${base}/threshold/n_min`:
          setThreshNMin(msg)
          break
        case `${base}/threshold/n_max`:
          setThreshNMax(msg)
          break
        case `${base}/threshold/p_min`:
          setThreshPMin(msg)
          break
        case `${base}/threshold/p_max`:
          setThreshPMax(msg)
          break
        case `${base}/threshold/k_min`:
          setThreshKMin(msg)
          break
        case `${base}/threshold/k_max`:
          setThreshKMax(msg)
          break
        case `${base}/timers/state`:
          setTimersJson(msg)
          break
        case `${base}/log`:
          addLog(`[Device] ${msg}`)

          if (msg.includes('Microcontroller Online')) {
            markedOnlineRef.current = Date.now()
            espOnlineLoggedRef.current = true
            setEspStatus('ONLINE')
          } else if (msg.includes('Microcontroller Offline')) {
            if (Date.now() - (markedOnlineRef.current || 0) > 3000) {
              espOnlineLoggedRef.current = false
              setEspStatus('OFFLINE')
            }
          }
          break
        case `${base}/alert`:
          setAlerts(a => [{ ts, msg }, ...a.slice(0, 49)])
          addLog(`[Alert] ${msg}`)
          break
        case `${base}/feedback`:
          setFeedback({ ts, msg })
          addLog(`[ESP32] ${msg}`)
          break
      }
    })

    return () => {
      client.end()
    }
  }, [kitId, addLog])

  const publish = useCallback((topic, payload) => {
    const val = String(payload)
    if (clientRef.current?.connected) {
      clientRef.current.publish(topic, val, { retain: true })

      // Log dashboard actions immediately so every user command appears in Event Log
      const suffix = kitId && topic.startsWith(`${kitId}/`) ? topic.slice(kitId.length + 1) : topic
      if (suffix === 'relay/state') {
        addLog(`[Command] Valve set to ${val === 'ON' ? 'OPEN (ON)' : 'CLOSED (OFF)'}`)
      } else if (suffix === 'mode/state') {
        addLog(`[Command] Mode switched to ${val}`)
      } else if (THRESHOLD_LABELS[suffix]) {
        const meta = THRESHOLD_LABELS[suffix]
        addLog(`[Threshold] ${meta.label} set to ${val}${meta.unit}`)
      }
    }
  }, [kitId, addLog])

  return {
    connected, sensors, relayState, mode,
    threshLow, threshHigh, threshNMin, threshNMax, threshPMin, threshPMax, threshKMin, threshKMax,
    timersJson, currentTime,
    logs, alerts, feedback,
    tempHistory, moistHistory, humHistory, espStatus,
    publish, clearLogs,
  }
}
