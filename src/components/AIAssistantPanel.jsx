import { useState, useEffect, useCallback } from 'react';
import {
  BrainCircuit, MessageSquare, Database, Sparkles, RefreshCw, Sliders, CheckCircle2, AlertTriangle
} from 'lucide-react';
import styles from './AIAssistantPanel.module.css';

const API_URL = import.meta.env.PROD ? '/api' : (import.meta.env.VITE_API_URL || 'http://localhost:5000/api');

export default function AIAssistantPanel({ kitId, liveSensors = {} }) {
  const [activeTab, setActiveTab] = useState('train'); // 'train', 'predict', 'chat'

  // ML status & training state
  const [model, setModel] = useState(null);
  const [logCount, setLogCount] = useState(0);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [training, setTraining] = useState(false);
  const [trainError, setTrainError] = useState('');
  const [trainMsg, setTrainMsg] = useState('');

  // Prediction tester state
  const [form, setForm] = useState({
    temperature: '28.5',
    humidity: '58',
    moisture: '32',
    nitrogen: '16',
    phosphorus: '21',
    potassium: '34',
  });
  const [predicting, setPredicting] = useState(false);
  const [prediction, setPrediction] = useState(null);
  const [predictError, setPredictError] = useState('');

  // Chat state
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      content: `Hello! I am your FUNAAB Fertigation ML Assistant for ${kitId}. Ask about NPK levels, soil moisture forecasts, 12V solenoid recommendations, or model accuracy.`
    }
  ]);
  const [input, setInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!kitId) return;
    setLoadingStatus(true);
    try {
      const res = await fetch(`${API_URL}/ml/status/${kitId}`);
      if (res.ok) {
        const data = await res.json();
        setModel(data.model || null);
        setLogCount(data.logCount || 0);
      }
    } catch (err) {
      console.error('Failed to load ML status:', err);
    } finally {
      setLoadingStatus(false);
    }
  }, [kitId]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const handleSeed = async () => {
    setSeeding(true);
    setTrainError('');
    setTrainMsg('');
    try {
      const res = await fetch(`${API_URL}/ml/seed/${kitId}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to seed data');
      setTrainMsg(data.message);
      await loadStatus();
    } catch (err) {
      setTrainError(err.message);
    } finally {
      setSeeding(false);
    }
  };

  const handleTrain = async () => {
    setTraining(true);
    setTrainError('');
    setTrainMsg('');
    try {
      const res = await fetch(`${API_URL}/ml/train/${kitId}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Training failed');
      setModel(data.model);
      setTrainMsg(`Model trained on ${data.model.sampleCount} MongoDB records (R² = ${data.model.metrics.r2}, MAE = ${data.model.metrics.mae}%).`);
    } catch (err) {
      setTrainError(err.message);
    } finally {
      setTraining(false);
    }
  };

  const loadLiveIntoForm = () => {
    setForm(prev => ({
      temperature: liveSensors.temperature ?? prev.temperature,
      humidity:    liveSensors.humidity ?? prev.humidity,
      moisture:    liveSensors.moisture ?? prev.moisture,
      nitrogen:    liveSensors.nitrogen ?? prev.nitrogen,
      phosphorus:  liveSensors.phosphorus ?? prev.phosphorus,
      potassium:   liveSensors.potassium ?? prev.potassium,
    }));
  };

  const handlePredict = async (e) => {
    e.preventDefault();
    setPredicting(true);
    setPredictError('');
    try {
      const res = await fetch(`${API_URL}/ml/predict/${kitId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          temperature: parseFloat(form.temperature),
          humidity:    parseFloat(form.humidity),
          moisture:    parseFloat(form.moisture),
          nitrogen:    parseFloat(form.nitrogen),
          phosphorus:  parseFloat(form.phosphorus),
          potassium:   parseFloat(form.potassium),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Prediction failed');
      setPrediction(data.prediction);
    } catch (err) {
      setPredictError(err.message);
    } finally {
      setPredicting(false);
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!input.trim() || chatLoading) return;

    const question = input.trim();
    setMessages(prev => [...prev, { role: 'user', content: question }]);
    setInput('');
    setChatLoading(true);

    try {
      const res = await fetch(`${API_URL}/ml/chat/${kitId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, liveSensors }),
      });
      const data = await res.json();
      setMessages(prev => [
        ...prev,
        { role: 'assistant', content: data.reply || data.error || 'Unable to compute response.' }
      ]);
    } catch (err) {
      setMessages(prev => [...prev, { role: 'assistant', content: `Error: ${err.message}` }]);
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <div className={styles.container}>
      {/* Header Tabs */}
      <div className={styles.tabHeader}>
        <button
          className={`${styles.tabBtn} ${activeTab === 'train' ? styles.active : ''}`}
          onClick={() => setActiveTab('train')}
        >
          <Database size={17} />
          Train Model
        </button>
        <button
          className={`${styles.tabBtn} ${activeTab === 'predict' ? styles.active : ''}`}
          onClick={() => setActiveTab('predict')}
        >
          <Sliders size={17} />
          Test Predictions
        </button>
        <button
          className={`${styles.tabBtn} ${activeTab === 'chat' ? styles.active : ''}`}
          onClick={() => setActiveTab('chat')}
        >
          <MessageSquare size={17} />
          AI Agronomist
        </button>
      </div>

      {/* 1. MODEL TRAINING VIEW */}
      {activeTab === 'train' && (
        <div className={styles.panelBody}>
          <div className={styles.card}>
            <div className={styles.cardTitleRow}>
              <h3>Fertigation ML Training (MongoDB)</h3>
              <span className={`${styles.pill} ${model ? styles.pillOk : styles.pillWarn}`}>
                {loadingStatus ? 'Loading...' : model ? 'Trained' : 'Untrained'}
              </span>
            </div>
            <p className={styles.desc}>
              Trains a Ridge Multiple Linear Regression model on your stored MongoDB <code>SensorLog</code> records
              (DHT Temp/Humidity, Capacitive Soil Moisture, and N/P/K) to forecast next-window soil moisture and
              recommend 12V solenoid valve fertigation cycles.
            </p>

            <div className={styles.metricsGrid}>
              <div className={styles.metricBox}>
                <span className={styles.metricLabel}>MongoDB Records</span>
                <strong className={styles.metricVal}>{logCount}</strong>
              </div>
              <div className={styles.metricBox}>
                <span className={styles.metricLabel}>Model R² Score</span>
                <strong className={styles.metricVal}>{model ? model.metrics.r2 : '--'}</strong>
              </div>
              <div className={styles.metricBox}>
                <span className={styles.metricLabel}>MAE Error</span>
                <strong className={styles.metricVal}>{model ? `${model.metrics.mae}%` : '--'}</strong>
              </div>
              <div className={styles.metricBox}>
                <span className={styles.metricLabel}>RMSE</span>
                <strong className={styles.metricVal}>{model ? `${model.metrics.rmse}%` : '--'}</strong>
              </div>
            </div>

            {model && (
              <div className={styles.metaNote}>
                Last trained: <strong>{new Date(model.trainedAt).toLocaleString()}</strong> on{' '}
                <strong>{model.sampleCount}</strong> logs ({model.pairCount} time-step pairs) · {model.algorithm}
              </div>
            )}

            {trainError && (
              <div className={styles.errorBox}>
                <AlertTriangle size={16} /> {trainError}
              </div>
            )}
            {trainMsg && (
              <div className={styles.successBox}>
                <CheckCircle2 size={16} /> {trainMsg}
              </div>
            )}

            <div className={styles.btnRow}>
              <button
                className={styles.secondaryBtn}
                onClick={handleSeed}
                disabled={seeding || training}
              >
                <Database size={16} />
                {seeding ? 'Seeding...' : 'Seed 42 Test Logs'}
              </button>
              <button
                className={styles.primaryBtn}
                onClick={handleTrain}
                disabled={training || seeding}
              >
                <RefreshCw size={16} className={training ? styles.spin : ''} />
                {training ? 'Training...' : model ? 'Re-Train ML Model' : 'Train ML Model'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. PREDICTION TESTER VIEW */}
      {activeTab === 'predict' && (
        <div className={styles.panelBody}>
          <div className={styles.card}>
            <div className={styles.cardTitleRow}>
              <h3>Test Fertigation ML Prediction</h3>
              <button type="button" className={styles.smallBtn} onClick={loadLiveIntoForm}>
                Load Live EMQX Values
              </button>
            </div>

            <form onSubmit={handlePredict} className={styles.formGrid}>
              {[
                { key: 'temperature', label: 'Temp (°C)' },
                { key: 'humidity',    label: 'Humidity (%)' },
                { key: 'moisture',    label: 'Soil Moisture (%)' },
                { key: 'nitrogen',    label: 'Nitrogen (mg/kg)' },
                { key: 'phosphorus',  label: 'Phosphorus (mg/kg)' },
                { key: 'potassium',   label: 'Potassium (mg/kg)' },
              ].map(f => (
                <label className={styles.field} key={f.key}>
                  <span>{f.label}</span>
                  <input
                    type="number"
                    step="0.1"
                    value={form[f.key]}
                    onChange={e => setForm(prev => ({ ...prev, [f.key]: e.target.value }))}
                    required
                  />
                </label>
              ))}

              <div className={styles.formSubmit}>
                <button type="submit" className={styles.primaryBtn} disabled={predicting}>
                  <Sparkles size={16} />
                  {predicting ? 'Running Model...' : 'Run Fertigation Prediction'}
                </button>
              </div>
            </form>

            {predictError && (
              <div className={styles.errorBox}>
                <AlertTriangle size={16} /> {predictError}
              </div>
            )}

            {prediction && (
              <div className={styles.resultBox}>
                <div className={styles.resultHeader}>
                  <span className={`${styles.actionBadge} ${prediction.action === 'ACTUATE_SOLENOID' ? styles.actionOn : styles.actionHold}`}>
                    {prediction.action === 'ACTUATE_SOLENOID'
                      ? `OPEN 12V SOLENOID (${prediction.recommendedDurationMin} min)`
                      : prediction.action === 'MONITOR'
                        ? `MONITOR (${prediction.recommendedDurationMin} min standby)`
                        : 'HOLD OFF — OPTIMAL'}
                  </span>
                  <span className={styles.confidence}>Confidence: {prediction.confidence}%</span>
                </div>

                <div className={styles.resultMetrics}>
                  <div>
                    <small>Projected Next Moisture</small>
                    <strong>
                      {prediction.predictedNextMoisture}% ({prediction.moistureDelta >= 0 ? '+' : ''}{prediction.moistureDelta}%)
                    </strong>
                  </div>
                  <div>
                    <small>N Status</small>
                    <strong className={styles[`status_${prediction.npkStatus.nitrogen}`]}>{prediction.npkStatus.nitrogen}</strong>
                  </div>
                  <div>
                    <small>P Status</small>
                    <strong className={styles[`status_${prediction.npkStatus.phosphorus}`]}>{prediction.npkStatus.phosphorus}</strong>
                  </div>
                  <div>
                    <small>K Status</small>
                    <strong className={styles[`status_${prediction.npkStatus.potassium}`]}>{prediction.npkStatus.potassium}</strong>
                  </div>
                </div>

                <p className={styles.rationale}>{prediction.rationale}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. DATA-GROUNDED AI CHATBOT VIEW */}
      {activeTab === 'chat' && (
        <div className={styles.chatArea}>
          <div className={styles.messagesBox}>
            {messages.map((msg, i) => (
              <div key={i} className={`${styles.messageWrapper} ${msg.role === 'user' ? styles.userWrap : styles.botWrap}`}>
                <div className={`${styles.message} ${msg.role === 'user' ? styles.userMsg : styles.botMsg}`}>
                  {msg.role === 'assistant' && <BrainCircuit size={16} className={styles.botIcon} />}
                  <span>{msg.content}</span>
                </div>
              </div>
            ))}
          </div>
          <form className={styles.inputArea} onSubmit={handleSend}>
            <input
              type="text"
              placeholder="Ask about NPK status, solenoid valve recommendation, or model accuracy..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className={styles.textInput}
            />
            <button type="submit" className={styles.sendBtn} disabled={!input.trim() || chatLoading}>
              <Sparkles size={16} />
              {chatLoading ? 'Thinking...' : 'Ask AI'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
