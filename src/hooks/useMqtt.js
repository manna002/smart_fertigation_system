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

export default function useMqtt(kitId) {
  const clientRef = useRef(null)
  const markedOnlineRef = useRef(false)
  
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
  const [logs,        setLogs]        = useState([])
  const [alerts,      setAlerts]      = useState([])
  const [feedback,    setFeedback]    = useState(null)
  const [espStatus,   setEspStatus]   = useState(null)
  const [tempHistory, setTempHistory] = useState([])
  const [moistHistory,setMoistHistory]= useState([])
  const [humHistory,  setHumHistory]  = useState([])

  useEffect(() => {
    // If no kit is selected, don't connect yet
    if (!kitId) return
    
    // Reset the online marker when kitId changes so it updates the new kit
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
      console.log('Subscribing to topics with base:', base)
      setConnected(true)
      TOPICS.forEach(t => {
        client.subscribe(t)
        console.log('  Subscribed:', t)
      })
    })

    client.on('disconnect', () => setConnected(false))
    client.on('error', (err)  => { console.error('MQTT Error:', err); setConnected(false) })
    client.on('offline', ()  => setConnected(false))

    client.on('message', (topic, payload) => {
      const msg = payload.toString()
      const ts  = new Date().toLocaleTimeString()
      console.log('MQTT Message received:', topic, '=', msg)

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
          break
        case `${base}/mode/state`:
          setMode(msg)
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
          setLogs(l => [{ ts, msg }, ...l.slice(0, 99)])
          
          if (msg.includes('Microcontroller Online')) {
            markedOnlineRef.current = Date.now()
            setEspStatus('ONLINE')
          } else if (msg.includes('Microcontroller Offline')) {
            // Ignore ghost offline messages that arrive within 3 seconds of an online message!
            if (Date.now() - (markedOnlineRef.current || 0) > 3000) {
              setEspStatus('OFFLINE')
            } else {
              console.log('Ignored ghost offline message due to race condition')
            }
          }
          break
        case `${base}/alert`:
          setAlerts(a => [{ ts, msg }, ...a.slice(0, 49)])
          break
        case `${base}/feedback`:
          setFeedback({ ts, msg })
          
          setLogs(l => {
            const newMsg = `[System Action] ${msg}`
            
            // If this is a manual pump command, remove any older manual pump commands from the log
            // so we only show the single most recent manual action, keeping the feed clean!
            if (msg.includes('(Manual Command)')) {
              const filtered = l.filter(log => !log.msg.includes('(Manual Command)'))
              return [{ ts, msg: newMsg }, ...filtered].slice(0, 99)
            }
            
            if (l.length > 0 && l[0].msg === newMsg) return l // Skip duplicate spam
            return [{ ts, msg: newMsg }, ...l.slice(0, 99)]
          })
          break
      }
    })

    return () => {
      client.end()
    }
  }, [kitId]) // Reconnect if kitId changes

  const publish = useCallback((topic, payload) => {
    if (clientRef.current?.connected) {
      clientRef.current.publish(topic, String(payload), { retain: true })
    }
  }, [])

  return {
    connected, sensors, relayState, mode,
    threshLow, threshHigh, threshNMin, threshNMax, threshPMin, threshPMax, threshKMin, threshKMax,
    timersJson, currentTime,
    logs, alerts, feedback,
    tempHistory, moistHistory, humHistory, espStatus,
    publish,
  }
}
