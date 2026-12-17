import express from 'express';
import Kit from '../models/Kit.js';
import { requireAuth, requireAdmin } from '../lib/auth.js';

const router = express.Router();

// Normalize kit IDs so they always match the ESP32 firmware topics.
// - trims spaces and uppercases
// - in the last segment, letter "O" is converted to digit "0" if the result is all digits
//   e.g. "client-kit-OO1" -> "CLIENT-KIT-001"
function normalizeKitId(raw) {
  const id = String(raw || '').trim().toUpperCase().replace(/\s+/g, '');
  const parts = id.split('-');
  const last = parts.pop() || '';
  const fixed = last.replace(/O/g, '0');
  parts.push(/^\d+$/.test(fixed) ? fixed : last);
  return parts.join('-');
}

// GET /api/kits - Fetch all kits (Admin)
router.get('/', requireAuth, requireAdmin, async (req, res) => {
  try {
    const kits = await Kit.find().sort({ created_at: -1 });
    const formattedKits = kits.map(k => ({
      ...k._doc,
      kit_id: k.kitId
    }));
    res.json(formattedKits);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch kits' });
  }
});

// POST /api/kits - Create a new kit (Admin)
router.post('/', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { name } = req.body;
    const kit_id = normalizeKitId(req.body.kit_id);
    if (!/^[A-Z0-9]+(-[A-Z0-9]+)*$/.test(kit_id)) {
      return res.status(400).json({ error: 'Kit ID may only contain letters, digits and hyphens (e.g. CLIENT-KIT-001)' });
    }

    let kit = await Kit.findOne({ kitId: kit_id });
    if (kit) return res.status(400).json({ error: 'Kit already exists' });
    
    kit = new Kit({ 
      kitId: kit_id, 
      kit_id: kit_id, // Satisfy orphaned MongoDB index
      name: name || 'FUNAAB SMART FERTIGATION SYSTEM' 
    });
    await kit.save();
    
    // Map back for frontend
    res.json({ ...kit._doc, kit_id: kit.kitId });
  } catch (error) {
    res.status(500).json({ error: 'Failed to create kit', details: error.message });
  }
});

// PUT /api/kits/:id - Assign kit to user (Admin)
router.put('/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { owner_id } = req.body;
    const kit = await Kit.findByIdAndUpdate(
      req.params.id, 
      { owner_id: owner_id || null }, 
      { new: true }
    );
    if (!kit) return res.status(404).json({ error: 'Kit not found' });
    res.json(kit);
  } catch (error) {
    res.status(500).json({ error: 'Failed to update kit' });
  }
});

// DELETE /api/kits/:id - Delete a kit (Admin)
router.delete('/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    await Kit.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete kit' });
  }
});

// GET /api/kits/my-kits - Fetch kits for logged in client
router.get('/my-kits', requireAuth, async (req, res) => {
  try {
    const kits = await Kit.find({ owner_id: req.user.id });
    // Make sure we map kit_id to kitId for the frontend backwards compatibility if needed
    const formattedKits = kits.map(k => ({
      ...k._doc,
      kitId: k.kit_id
    }));
    res.json(formattedKits);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch your kits' });
  }
});

export default router;
