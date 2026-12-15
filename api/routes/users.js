import express from 'express';
import User from '../models/User.js';
import { requireAuth, requireAdmin } from '../lib/auth.js';

const router = express.Router();

// Get all users (Admin only)
router.get('/', requireAuth, requireAdmin, async (req, res) => {
  try {
    const users = await User.find({ role: 'client' }).select('-password');
    res.json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

export default router;
