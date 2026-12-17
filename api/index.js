import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';

import connectDB from '../server/lib/mongodb.js';

const app = express();
app.use(cors());
app.use(express.json());

// Ensure DB is connected before handling any requests
app.use(async (req, res, next) => {
  try {
    if (mongoose.connection.readyState !== 1) {
      await connectDB();
    }
    next();
  } catch (error) {
    res.status(500).json({ error: 'Database connection failed', details: error.message });
  }
});

// Import routes
import authRoutes from '../server/routes/auth.js';
import kitRoutes from '../server/routes/kits.js';
import userRoutes from '../server/routes/users.js';
import reportRoutes from '../server/routes/reports.js';
import mlRoutes from '../server/routes/ml.js';
import activityRoutes from '../server/routes/activities.js';

app.use('/api/auth', authRoutes);
app.use('/api/kits', kitRoutes);
app.use('/api/users', userRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/ml', mlRoutes);
app.use('/api/activities', activityRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Backend is running', hasMongoURI: !!process.env.MONGODB_URI });
});

// Start server locally
if (process.env.NODE_ENV !== 'production') {
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
}

export default app;
