import express from 'express';
import ActivityLog from '../models/ActivityLog.js';

const router = express.Router();

// GET /api/activities - Fetch recent user/system activities for Admin Activity Feed & Kit Event Log
router.get('/', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 250);
    const filter = {};
    if (req.query.deviceId) {
      filter.deviceId = String(req.query.deviceId).trim().toUpperCase();
    }
    const docs = await ActivityLog.find(filter).sort({ createdAt: -1 }).limit(limit).lean();
    const mapped = docs.map((d) => ({
      id: String(d._id),
      user_id: d.userId,
      user_email: d.userEmail,
      action: d.action,
      details: d.details,
      device_id: d.deviceId,
      created_at: d.createdAt,
    }));
    res.json(mapped);
  } catch (error) {
    console.error('Error fetching activities:', error);
    res.status(500).json({ error: 'Failed to fetch activities' });
  }
});

// POST /api/activities - Record a user/system action (valve, mode, threshold, login, etc.)
router.post('/', async (req, res) => {
  try {
    const { userId, userEmail, action, details, deviceId } = req.body || {};
    if (!action) {
      return res.status(400).json({ error: 'action is required' });
    }
    const normalizedDevice = deviceId ? String(deviceId).trim().toUpperCase() : 'CLIENT-KIT-001';
    const created = await ActivityLog.create({
      userId: userId ? String(userId) : '',
      userEmail: userEmail ? String(userEmail) : 'unknown',
      action: String(action),
      details: details ? String(details) : '',
      deviceId: normalizedDevice,
    });

    // Auto-clear oldest entries beyond the latest 100 per kit
    const overflow = await ActivityLog.find({ deviceId: normalizedDevice })
      .sort({ createdAt: -1 })
      .skip(100)
      .select('_id')
      .lean();
    if (overflow.length > 0) {
      await ActivityLog.deleteMany({ _id: { $in: overflow.map((d) => d._id) } });
    }
    res.status(201).json({
      id: String(created._id),
      user_id: created.userId,
      user_email: created.userEmail,
      action: created.action,
      details: created.details,
      device_id: created.deviceId,
      created_at: created.createdAt,
    });
  } catch (error) {
    console.error('Error logging activity:', error);
    res.status(500).json({ error: 'Failed to log activity' });
  }
});

export default router;
