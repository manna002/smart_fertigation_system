import express from 'express';
import mqtt from 'mqtt';
import SensorLog from '../models/SensorLog.js';
import Kit from '../models/Kit.js';

const router = express.Router();

// GET /api/reports/water/:kitId
router.get('/water/:kitId', async (req, res) => {
  try {
    const { kitId } = req.params;
    const { from, to, days } = req.query;
    
    let startDate = new Date();
    let endDate = new Date();
    
    if (from && to) {
      startDate = new Date(from);
      startDate.setHours(0, 0, 0, 0);
      
      endDate = new Date(to);
      endDate.setHours(23, 59, 59, 999);
    } else {
      const d = parseInt(days) || 7;
      startDate.setDate(startDate.getDate() - d);
      startDate.setHours(0, 0, 0, 0);
    }

    const logs = await SensorLog.find({
      kitId: kitId,
      timestamp: { $gte: startDate, $lte: endDate }
    }).sort({ timestamp: 1 });

    res.json(logs);
  } catch (error) {
    console.error('Error fetching reports:', error);
    res.status(500).json({ error: 'Server error fetching reports' });
  }
});

const DAYTIME_SLOTS = ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00'];

// POST /api/reports/log - Persist a real live ESP32 reading snapshot to MongoDB
// Scheduled logs run strictly at 08:00, 10:00, 12:00, 14:00, 16:00, 18:00 (no night logging)
router.post('/log', async (req, res) => {
  try {
    const {
      kitId, temperature, humidity, moisture, nitrogen, phosphorus, potassium,
      scheduled = false, timeSlot: requestedSlot
    } = req.body || {};
    if (!kitId) {
      return res.status(400).json({ error: 'kitId is required' });
    }

    const normalizedKit = String(kitId).trim().toUpperCase();
    const now = new Date();
    const defaultSlot = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`;
    const timeSlot = requestedSlot ? String(requestedSlot).trim() : defaultSlot;

    if (scheduled) {
      if (!DAYTIME_SLOTS.includes(timeSlot)) {
        return res.status(200).json({
          success: true,
          skipped: true,
          reason: `Outside daytime fertigation schedule (08:00–18:00 every 2 hours). Slot: ${timeSlot}`,
        });
      }

      // Deduplicate: only 1 scheduled log per kit per daytime slot per calendar day
      const dayStart = new Date(now);
      dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(now);
      dayEnd.setHours(23, 59, 59, 999);

      const existing = await SensorLog.findOne({
        kitId: normalizedKit,
        timeSlot,
        timestamp: { $gte: dayStart, $lte: dayEnd },
      });

      if (existing) {
        return res.status(200).json({
          success: true,
          skipped: true,
          reason: `Slot ${timeSlot} already logged today for ${normalizedKit}`,
          log: existing,
        });
      }
    }

    const toNum = (v) => {
      const n = parseFloat(v);
      return Number.isFinite(n) ? n : 0;
    };

    const log = await SensorLog.create({
      kitId: normalizedKit,
      timestamp: now,
      timeSlot,
      temperature: toNum(temperature),
      humidity: toNum(humidity),
      moisture: toNum(moisture),
      nitrogen: toNum(nitrogen),
      phosphorus: toNum(phosphorus),
      potassium: toNum(potassium),
    });

    res.status(201).json({ success: true, log });
  } catch (error) {
    console.error('Error saving live sensor snapshot:', error);
    res.status(500).json({ error: 'Failed to save sensor snapshot' });
  }
});

// GET /api/reports/capture - Triggered by Vercel Cron
router.get('/capture', async (req, res) => {
  // Optional: Verify Vercel Cron Secret in production
  if (process.env.NODE_ENV === 'production') {
    const authHeader = req.headers.authorization;
    if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
      return res.status(401).json({ error: 'Unauthorized CRON trigger' });
    }
  }

  const BROKER = process.env.MQTT_BROKER || 'wss://broker.hivemq.com:8884/mqtt';
  const USERNAME = process.env.MQTT_USERNAME || '';
  const PASSWORD = process.env.MQTT_PASSWORD || '';

  const options = {
    clientId: 'FUNAAB_FERTIGATION_CRON_' + Math.random().toString(16).slice(2, 8),
    clean: true,
  };
  if (USERNAME && PASSWORD) {
    options.username = USERNAME;
    options.password = PASSWORD;
  }

  const latestReadings = {};

  try {
    const client = mqtt.connect(BROKER, options);
    
    client.on('connect', () => {
      console.log('[Cron] Connected to MQTT for snapshot');
      client.subscribe('+/sensor/temperature');
      client.subscribe('+/sensor/humidity');
      client.subscribe('+/sensor/moisture');
      client.subscribe('+/sensor/nitrogen');
      client.subscribe('+/sensor/phosphorus');
      client.subscribe('+/sensor/potassium');
    });

    client.on('message', (topic, payload) => {
      const msg = payload.toString();
      const parts = topic.split('/');
      if (parts.length >= 3) {
        const kitId = parts[0];
        const sensorType = parts[2];

        if (!latestReadings[kitId]) {
          latestReadings[kitId] = { temperature: 0, humidity: 0, moisture: 0, nitrogen: 0, phosphorus: 0, potassium: 0 };
        }

        if (sensorType === 'temperature') latestReadings[kitId].temperature = parseFloat(msg);
        if (sensorType === 'humidity') latestReadings[kitId].humidity = parseFloat(msg);
        if (sensorType === 'moisture') latestReadings[kitId].moisture = parseFloat(msg);
        if (sensorType === 'nitrogen') latestReadings[kitId].nitrogen = parseFloat(msg);
        if (sensorType === 'phosphorus') latestReadings[kitId].phosphorus = parseFloat(msg);
        if (sensorType === 'potassium') latestReadings[kitId].potassium = parseFloat(msg);
      }
    });

    // The ESP32 publishes every 3 seconds. Wait 4 seconds to capture data, then save.
    await new Promise(resolve => setTimeout(resolve, 4000));
    
    // Disconnect safely so Vercel can close the function
    client.end();
    console.log('[Cron] Disconnected from MQTT. Saving to DB...');

    // Save to DB
    const kits = await Kit.find({});
    const hour = new Date().getHours();
    const timeSlot = `${hour.toString().padStart(2, '0')}:00`;
    
    const savedLogs = [];

    for (const kit of kits) {
      const kitId = kit.kitId || kit.kit_id;
      const data = latestReadings[kitId];
      
      if (data) {
        const log = await SensorLog.create({
          kitId,
          timeSlot,
          temperature: data.temperature,
          humidity: data.humidity,
          moisture: data.moisture,
          nitrogen: data.nitrogen,
          phosphorus: data.phosphorus,
          potassium: data.potassium
        });
        savedLogs.push(log);
      }
    }

    res.json({ success: true, message: `Snapshot saved for ${savedLogs.length} kits`, data: savedLogs });
  } catch (error) {
    console.error('[Cron] Error during capture:', error);
    res.status(500).json({ error: 'Capture failed', details: error.message });
  }
});

export default router;
