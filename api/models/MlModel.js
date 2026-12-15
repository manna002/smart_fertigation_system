import mongoose from 'mongoose';

const featureStatSchema = new mongoose.Schema({
  mean: { type: Number, default: 0 },
  min:  { type: Number, default: 0 },
  max:  { type: Number, default: 0 },
  std:  { type: Number, default: 0 },
}, { _id: false });

const mlModelSchema = new mongoose.Schema({
  kitId: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  algorithm: {
    type: String,
    default: 'Ridge Multiple Linear Regression (OLS)',
  },
  trainedAt: {
    type: Date,
    default: Date.now,
  },
  sampleCount: {
    type: Number,
    default: 0,
  },
  pairCount: {
    type: Number,
    default: 0,
  },
  featureStats: {
    temperature: featureStatSchema,
    humidity:    featureStatSchema,
    moisture:    featureStatSchema,
    nitrogen:    featureStatSchema,
    phosphorus:  featureStatSchema,
    potassium:   featureStatSchema,
  },
  // Weights for [bias, temperature, humidity, moisture, nitrogen, phosphorus, potassium] -> nextMoisture
  weights: {
    type: [Number],
    default: [],
  },
  metrics: {
    mae:  { type: Number, default: 0 },
    rmse: { type: Number, default: 0 },
    r2:   { type: Number, default: 0 },
  },
});

export default mongoose.models.MlModel || mongoose.model('MlModel', mlModelSchema);
