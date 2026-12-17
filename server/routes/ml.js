import express from 'express';
import SensorLog from '../models/SensorLog.js';
import MlModel from '../models/MlModel.js';

const router = express.Router();

// Solve linear system A * x = b using Gaussian elimination with partial pivoting
function solveLinearSystem(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivotRow][col])) pivotRow = r;
    }
    [M[col], M[pivotRow]] = [M[pivotRow], M[col]];

    const pivot = M[col][col];
    if (Math.abs(pivot) < 1e-10) continue;

    for (let j = col; j <= n; j++) M[col][j] /= pivot;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }
  return M.map(row => row[n]);
}

// Fit Ridge-regularized Multiple Linear Regression: (X^T X + lambda*I) w = X^T y
function fitRidgeRegression(X, y, lambda = 0.5) {
  const m = X.length;
  const p = X[0].length;
  const XtX = Array.from({ length: p }, () => Array(p).fill(0));
  const Xty = Array(p).fill(0);

  for (let i = 0; i < m; i++) {
    for (let j = 0; j < p; j++) {
      Xty[j] += X[i][j] * y[i];
      for (let k = 0; k < p; k++) {
        XtX[j][k] += X[i][j] * X[i][k];
      }
    }
  }

  // Regularize feature weights (leave bias term j=0 unpenalized)
  for (let j = 1; j < p; j++) {
    XtX[j][j] += lambda;
  }

  return solveLinearSystem(XtX, Xty);
}

function computeStats(values) {
  if (!values.length) return { mean: 0, min: 0, max: 0, std: 0 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return {
    mean: Number(mean.toFixed(2)),
    min:  Number(min.toFixed(2)),
    max:  Number(max.toFixed(2)),
    std:  Number(Math.sqrt(variance).toFixed(2)),
  };
}

function predictWithWeights(weights, features) {
  const vec = [
    1,
    Number(features.temperature) || 0,
    Number(features.humidity) || 0,
    Number(features.moisture) || 0,
    Number(features.nitrogen) || 0,
    Number(features.phosphorus) || 0,
    Number(features.potassium) || 0,
  ];
  const raw = vec.reduce((sum, val, i) => sum + val * (weights[i] || 0), 0);
  return Math.max(0, Math.min(100, Number(raw.toFixed(1))));
}

function evaluateFertigation(input, model) {
  const temp = Number(input.temperature) || 0;
  const hum = Number(input.humidity) || 0;
  const moist = Number(input.moisture) || 0;
  const n = Number(input.nitrogen) || 0;
  const p = Number(input.phosphorus) || 0;
  const k = Number(input.potassium) || 0;

  const predictedNextMoisture = model?.weights?.length === 7
    ? predictWithWeights(model.weights, { temperature: temp, humidity: hum, moisture: moist, nitrogen: n, phosphorus: p, potassium: k })
    : Math.max(0, Math.min(100, Number((moist - (temp > 30 ? 3.5 : 1.5)).toFixed(1))));

  const moistureDelta = Number((predictedNextMoisture - moist).toFixed(1));

  const classify = (val, low, high) => {
    if (val < low) return 'LOW';
    if (val > high) return 'HIGH';
    return 'OPTIMAL';
  };

  const npkStatus = {
    nitrogen:   classify(n, 20, 50),
    phosphorus: classify(p, 15, 45),
    potassium:  classify(k, 25, 65),
  };

  const deficientNutrients = [];
  if (npkStatus.nitrogen === 'LOW') deficientNutrients.push('Nitrogen (N)');
  if (npkStatus.phosphorus === 'LOW') deficientNutrients.push('Phosphorus (P)');
  if (npkStatus.potassium === 'LOW') deficientNutrients.push('Potassium (K)');

  const npkHigh = npkStatus.nitrogen === 'HIGH' || npkStatus.phosphorus === 'HIGH' || npkStatus.potassium === 'HIGH';

  // Core Two-Step Fertigation Logic: Step 1 = Soil Moisture (Primary Trigger), Step 2 = NPK
  let action = 'HOLD_OFF';
  let recommendedDurationMin = 0;
  let rationale = 'Soil moisture and NPK levels are within optimal targets. No action needed.';

  if (moist > 35 && predictedNextMoisture > 32) {
    // Step 1: Soil Moisture is HIGH/OK -> Do NOT open valve
    action = 'HOLD_OFF';
    recommendedDurationMin = 0;
    if (deficientNutrients.length > 0) {
      rationale = `Soil moisture is OK/HIGH (${moist}%) so do NOT fertigate yet (avoids root drowning & nutrient leaching). ${deficientNutrients.join(', ')} are low — add NPK nutrients to the tank so it is ready once soil moisture drops.`;
    } else if (npkHigh) {
      rationale = `Soil moisture is OK (${moist}%) and NPK is above maximum target — hold off on fertilizer.`;
    }
  } else {
    // Step 1: Soil Moisture is LOW -> Proceed to Step 2 (Check NPK)
    action = 'ACTUATE_SOLENOID';
    const deficit = Math.max(0, 55 - Math.min(moist, predictedNextMoisture));
    if (deficientNutrients.length > 0 && !npkHigh) {
      recommendedDurationMin = Math.min(30, Math.max(5, Math.round(deficit * 0.45 + deficientNutrients.length * 3)));
      rationale = `Step 1: Soil moisture is LOW (${moist}%, projected ${predictedNextMoisture}%). Step 2: ${deficientNutrients.join(', ')} are LOW — run a FERTIGATION cycle (Water + NPK) for ${recommendedDurationMin} min. Shut valve off immediately if NPK reaches max.`;
    } else {
      recommendedDurationMin = Math.min(25, Math.max(5, Math.round(deficit * 0.4)));
      rationale = `Step 1: Soil moisture is LOW (${moist}%, projected ${predictedNextMoisture}%). Step 2: NPK is sufficient/high — run a PLAIN WATER ONLY cycle for ${recommendedDurationMin} min (do NOT add NPK fertilizer).`;
    }
  }

  const confidence = model
    ? Math.round(Math.min(97, Math.max(55, 60 + (Math.min(model.sampleCount, 100) / 100) * 20 + Math.max(0, model.metrics.r2) * 17)))
    : 55;

  return {
    predictedNextMoisture,
    moistureDelta,
    npkStatus,
    deficientNutrients,
    action,
    recommendedDurationMin,
    rationale,
    confidence,
  };
}

// GET /api/ml/status/:kitId - Return saved model & MongoDB sample count
router.get('/status/:kitId', async (req, res) => {
  try {
    const { kitId } = req.params;
    const [model, logCount, latestLog] = await Promise.all([
      MlModel.findOne({ kitId }),
      SensorLog.countDocuments({ kitId }),
      SensorLog.findOne({ kitId }).sort({ timestamp: -1 }),
    ]);
    res.json({ model, logCount, latestLog });
  } catch (error) {
    console.error('[ML] Status error:', error);
    res.status(500).json({ error: 'Failed to load ML status', details: error.message });
  }
});

// POST /api/ml/seed/:kitId - Seed 42 realistic 6-day fertigation SensorLog rows for testing
router.post('/seed/:kitId', async (req, res) => {
  try {
    const { kitId } = req.params;
    const timeSlots = ['06:00', '08:00', '10:00', '12:00', '14:00', '16:00', '18:00'];
    const docs = [];

    let moist = 58;
    let n = 26;
    let p = 24;
    let k = 38;

    for (let dayOffset = 5; dayOffset >= 0; dayOffset--) {
      const date = new Date();
      date.setDate(date.getDate() - dayOffset);

      timeSlots.forEach((slot, idx) => {
        const isMorning = idx < 2;
        const isMidday = idx >= 2 && idx <= 4;
        const temp = isMorning ? 23 + Math.random() * 2.5 : (isMidday ? 30 + Math.random() * 4.5 : 26 + Math.random() * 2.5);
        const hum = isMorning ? 74 + Math.random() * 10 : (isMidday ? 45 + Math.random() * 12 : 60 + Math.random() * 8);

        // Simulate realistic evapotranspiration & solenoid fertigation recovery
        const drop = (temp - 20) * 0.45 + (100 - hum) * 0.08;
        moist = Math.max(24, moist - drop + (Math.random() * 2 - 1));
        n = Math.max(12, n - 0.6 + (Math.random() * 0.8 - 0.4));
        p = Math.max(12, p - 0.4 + (Math.random() * 0.6 - 0.3));
        k = Math.max(20, k - 0.7 + (Math.random() * 0.8 - 0.4));

        // Simulate fertigation valve actuation when moisture drops below 35%
        if (moist < 35) {
          moist = Math.min(72, moist + 26 + Math.random() * 6);
          n = Math.min(42, n + 9);
          p = Math.min(36, p + 6);
          k = Math.min(54, k + 10);
        }

        const [hh, mm] = slot.split(':');
        const timestamp = new Date(date);
        timestamp.setHours(parseInt(hh, 10), parseInt(mm, 10), 0, 0);

        docs.push({
          kitId,
          timestamp,
          timeSlot: slot,
          temperature: Number(temp.toFixed(1)),
          humidity:    Number(hum.toFixed(1)),
          moisture:    Number(moist.toFixed(1)),
          nitrogen:    Number(n.toFixed(1)),
          phosphorus:  Number(p.toFixed(1)),
          potassium:   Number(k.toFixed(1)),
        });
      });
    }

    await SensorLog.deleteMany({ kitId });
    await SensorLog.insertMany(docs);
    res.json({ success: true, inserted: docs.length, message: `Seeded ${docs.length} fertigation records for ${kitId}` });
  } catch (error) {
    console.error('[ML] Seed error:', error);
    res.status(500).json({ error: 'Failed to seed test logs', details: error.message });
  }
});

// POST /api/ml/train/:kitId - Train Ridge Linear Regression model on MongoDB SensorLogs
router.post('/train/:kitId', async (req, res) => {
  try {
    const { kitId } = req.params;
    const logs = await SensorLog.find({ kitId }).sort({ timestamp: 1 });

    if (logs.length < 5) {
      return res.status(400).json({
        error: `Need at least 5 SensorLog records to train (found ${logs.length}). Keep your ESP32 connected during daytime slots (08:00–18:00) or click "Log Now" in Analysis to collect real readings.`,
      });
    }

    const X = [];
    const y = [];
    for (let i = 0; i < logs.length - 1; i++) {
      const cur = logs[i];
      const next = logs[i + 1];
      X.push([
        1,
        cur.temperature || 0,
        cur.humidity || 0,
        cur.moisture || 0,
        cur.nitrogen || 0,
        cur.phosphorus || 0,
        cur.potassium || 0,
      ]);
      y.push(next.moisture || 0);
    }

    const weights = fitRidgeRegression(X, y, 0.5);

    // Evaluate MAE, RMSE, R^2
    const yMean = y.reduce((a, b) => a + b, 0) / y.length;
    let absErr = 0;
    let sqErr = 0;
    let ssTot = 0;

    for (let i = 0; i < X.length; i++) {
      const pred = X[i].reduce((s, v, j) => s + v * weights[j], 0);
      const err = pred - y[i];
      absErr += Math.abs(err);
      sqErr += err * err;
      ssTot += (y[i] - yMean) ** 2;
    }

    const mae = Number((absErr / y.length).toFixed(2));
    const rmse = Number(Math.sqrt(sqErr / y.length).toFixed(2));
    const r2 = ssTot > 0 ? Number((1 - sqErr / ssTot).toFixed(3)) : 0;

    const featureStats = {
      temperature: computeStats(logs.map(l => l.temperature || 0)),
      humidity:    computeStats(logs.map(l => l.humidity || 0)),
      moisture:    computeStats(logs.map(l => l.moisture || 0)),
      nitrogen:    computeStats(logs.map(l => l.nitrogen || 0)),
      phosphorus:  computeStats(logs.map(l => l.phosphorus || 0)),
      potassium:   computeStats(logs.map(l => l.potassium || 0)),
    };

    const model = await MlModel.findOneAndUpdate(
      { kitId },
      {
        kitId,
        algorithm: 'Ridge Multiple Linear Regression (OLS)',
        trainedAt: new Date(),
        sampleCount: logs.length,
        pairCount: X.length,
        featureStats,
        weights: weights.map(w => Number(w.toFixed(5))),
        metrics: { mae, rmse, r2 },
      },
      { upsert: true, new: true }
    );

    res.json({ success: true, model });
  } catch (error) {
    console.error('[ML] Train error:', error);
    res.status(500).json({ error: 'Model training failed', details: error.message });
  }
});

// POST /api/ml/predict/:kitId - Run fertigation & soil moisture prediction
router.post('/predict/:kitId', async (req, res) => {
  try {
    const { kitId } = req.params;
    const model = await MlModel.findOne({ kitId });
    if (!model) {
      return res.status(400).json({ error: 'No trained model found for this kit yet. Train the model first.' });
    }
    const prediction = evaluateFertigation(req.body, model);
    res.json({ success: true, trainedAt: model.trainedAt, metrics: model.metrics, prediction });
  } catch (error) {
    console.error('[ML] Predict error:', error);
    res.status(500).json({ error: 'Prediction failed', details: error.message });
  }
});

// POST /api/ml/chat/:kitId - Data-grounded Agronomist Assistant
router.post('/chat/:kitId', async (req, res) => {
  try {
    const { kitId } = req.params;
    const { question = '', liveSensors = {} } = req.body;
    const q = question.toLowerCase();

    const [model, latestLog, logCount] = await Promise.all([
      MlModel.findOne({ kitId }),
      SensorLog.findOne({ kitId }).sort({ timestamp: -1 }),
      SensorLog.countDocuments({ kitId }),
    ]);

    const current = {
      temperature: liveSensors.temperature ?? latestLog?.temperature ?? model?.featureStats?.temperature?.mean ?? 0,
      humidity:    liveSensors.humidity ?? latestLog?.humidity ?? model?.featureStats?.humidity?.mean ?? 0,
      moisture:    liveSensors.moisture ?? latestLog?.moisture ?? model?.featureStats?.moisture?.mean ?? 0,
      nitrogen:    liveSensors.nitrogen ?? latestLog?.nitrogen ?? model?.featureStats?.nitrogen?.mean ?? 0,
      phosphorus:  liveSensors.phosphorus ?? latestLog?.phosphorus ?? model?.featureStats?.phosphorus?.mean ?? 0,
      potassium:   liveSensors.potassium ?? latestLog?.potassium ?? model?.featureStats?.potassium?.mean ?? 0,
    };

    const pred = evaluateFertigation(current, model);

    let reply = '';
    if (q.includes('npk') || q.includes('nutrient') || q.includes('nitrogen') || q.includes('phosphorus') || q.includes('potassium') || q.includes('fertil')) {
      reply = `Current NPK for ${kitId}: N=${current.nitrogen} mg/kg (${pred.npkStatus.nitrogen}), P=${current.phosphorus} mg/kg (${pred.npkStatus.phosphorus}), K=${current.potassium} mg/kg (${pred.npkStatus.potassium}). ` +
        (pred.deficientNutrients.length
          ? `Deficiency detected in ${pred.deficientNutrients.join(', ')}. Recommended action: ${pred.rationale}`
          : 'All three macronutrients are within healthy agronomic ranges.');
    } else if (q.includes('valve') || q.includes('solenoid') || q.includes('fertigat') || q.includes('water') || q.includes('moist')) {
      reply = `Soil moisture is ${current.moisture}% (ML projected next window: ${pred.predictedNextMoisture}%, delta ${pred.moistureDelta >= 0 ? '+' : ''}${pred.moistureDelta}%). ` +
        `Valve recommendation: ${pred.action === 'ACTUATE_SOLENOID' ? 'OPEN VALVE' : pred.action} (${pred.recommendedDurationMin} min). ${pred.rationale}`;
    } else if (q.includes('model') || q.includes('accuracy') || q.includes('train') || q.includes('metric')) {
      reply = model
        ? `Your ${model.algorithm} model for ${kitId} was trained on ${model.sampleCount} MongoDB SensorLog records (${model.pairCount} time-step pairs). Metrics: MAE = ${model.metrics.mae}%, RMSE = ${model.metrics.rmse}%, R² = ${model.metrics.r2}.`
        : `No ML model is trained yet for ${kitId} (${logCount} SensorLog records in MongoDB). Open the "Train Model" tab to train on your dataset.`;
    } else {
      reply = `Summary for ${kitId} (${logCount} DB logs${model ? `, model R²=${model.metrics.r2}` : ''}): ` +
        `Temp ${current.temperature}°C, Humidity ${current.humidity}%, Moisture ${current.moisture}% (projected ${pred.predictedNextMoisture}%), ` +
        `NPK ${current.nitrogen}/${current.phosphorus}/${current.potassium} mg/kg. ` +
        `Recommendation: ${pred.action} (${pred.recommendedDurationMin} min) — ${pred.rationale}`;
    }

    res.json({ reply, prediction: pred, hasModel: !!model, logCount });
  } catch (error) {
    console.error('[ML] Chat error:', error);
    res.status(500).json({ error: 'Assistant query failed', details: error.message });
  }
});

export default router;
