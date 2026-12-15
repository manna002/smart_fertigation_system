import { useEffect, useState } from 'react'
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

/**
 * Subscribe to live telemetry topics for multiple kits simultaneously.
 * Only opens an MQTT connection when `enabled` is true and at least one kit ID is provided.
 */
export default function useFleetMqtt(kitIds = [], enabled = false) {
  const [fleetData, setFleetData] = useState({})
  const key = kitIds.filter(Boolean).join(',')

  useEffect(() => {
    const ids = kitIds.filter(Boolean)
    if (!enabled || ids.length === 0) return

    const options = {
      clientId: 'FUNAAB_FLEET_' + Math.random().toString(16).slice(2, 8),
      clean: true,
      reconnectPeriod: 3000,
    }

    if (USERNAME && PASSWORD) {
      options.username = USERNAME
      options.password = PASSWORD
    }

    let client
    try {
      client = mqtt.connect(BROKER, options)
    } catch (err) {
      console.error('Failed to initialize Fleet MQTT client:', err)
      return
    }
    const idSet = new Set(ids)

    client.on('connect', () => {
      ids.forEach((id) => {
        ;[
          `${id}/sensor/temperature`,
          `${id}/sensor/humidity`,
          `${id}/sensor/moisture`,
          `${id}/sensor/nitrogen`,
          `${id}/sensor/phosphorus`,
          `${id}/sensor/potassium`,
          `${id}/relay/state`,
          `${id}/mode/state`,
          `${id}/log`,
        ].forEach((topic) => client.subscribe(topic))
      })
    })

    client.on('message', (topic, payload) => {
      const msg = payload.toString()
      const slashIdx = topic.indexOf('/')
      if (slashIdx === -1) return

      const kitId = topic.slice(0, slashIdx)
      if (!idSet.has(kitId)) return

      const subTopic = topic.slice(slashIdx + 1)

      setFleetData((prev) => {
        const current = prev[kitId] || {
          espStatus: null,
          relayState: 'OFF',
          mode: 'MANUAL',
          sensors: {},
        }

        if (subTopic.startsWith('sensor/')) {
          const field = subTopic.slice('sensor/'.length)
          return {
            ...prev,
            [kitId]: {
              ...current,
              sensors: { ...current.sensors, [field]: msg },
            },
          }
        }

        if (subTopic === 'relay/state') {
          return { ...prev, [kitId]: { ...current, relayState: msg } }
        }
        if (subTopic === 'mode/state') {
          return { ...prev, [kitId]: { ...current, mode: msg } }
        }
        if (subTopic === 'log') {
          if (msg.includes('Microcontroller Online')) {
            return { ...prev, [kitId]: { ...current, espStatus: 'ONLINE' } }
          }
          if (msg.includes('Microcontroller Offline')) {
            return { ...prev, [kitId]: { ...current, espStatus: 'OFFLINE' } }
          }
        }

        return prev
      })
    })

    return () => {
      client.end()
    }
  }, [key, enabled])

  return fleetData
}
