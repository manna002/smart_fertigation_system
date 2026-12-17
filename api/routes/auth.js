import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { getJwtSecret, requireAuth } from '../lib/auth.js';

const router = express.Router();

// Register a new user
router.post('/signup', async (req, res) => {
  try {
    const { email, password, displayName, accountType, adminCode } = req.body;

    // Validate admin code if creating admin (supports comma-separated list in ADMIN_SIGNUP_CODE)
    if (accountType === 'admin') {
      const validCodes = (process.env.ADMIN_SIGNUP_CODE || '')
        .split(',')
        .map(c => c.trim())
        .filter(Boolean);
      if (validCodes.length === 0) {
        return res.status(500).json({ error: 'Server configuration error: ADMIN_SIGNUP_CODE is not set' });
      }
      if (!validCodes.includes(String(adminCode || '').trim())) {
        return res.status(401).json({ error: 'Invalid Admin Access Code' });
      }
    }

    // Check if user exists
    let user = await User.findOne({ email });
    if (user) {
      return res.status(400).json({ error: 'User already exists' });
    }

    // Create user
    user = new User({
      email,
      password,
      displayName,
      role: accountType || 'client'
    });

    // Hash password
    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(password, salt);

    await user.save();

    res.status(201).json({ message: 'User registered successfully' });
  } catch (error) {
    console.error('Signup error:', error);
    res.status(500).json({ error: 'Server error during signup' });
  }
});

// Login user
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // Find user
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    // Check password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ error: 'Invalid email or password' });
    }

    // Create JWT
    const payload = {
      user: {
        id: user._id,
        role: user.role,
        displayName: user.displayName,
        email: user.email
      }
    };

    jwt.sign(
      payload,
      getJwtSecret(),
      { expiresIn: '7d' },
      (err, token) => {
        if (err) throw err;
        res.json({ token, user: payload.user });
      }
    );
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Server error during login', details: error.message });
  }
});

// Get current user profile
router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('-password');
    res.json(user);
  } catch (error) {
    console.error(error.message);
    res.status(500).send('Server Error');
  }
});

export default router;
