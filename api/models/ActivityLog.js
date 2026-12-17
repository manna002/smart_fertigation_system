import mongoose from 'mongoose';

const ActivityLogSchema = new mongoose.Schema({
  userId:    { type: String, default: '' },
  userEmail: { type: String, default: 'system' },
  action:    { type: String, required: true, index: true },
  details:   { type: String, default: '' },
  deviceId:  { type: String, default: 'CLIENT-KIT-001' },
  createdAt: { type: Date, default: Date.now, index: true },
});

export default mongoose.models.ActivityLog || mongoose.model('ActivityLog', ActivityLogSchema);
