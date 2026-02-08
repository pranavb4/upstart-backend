const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  channel: { type: String, required: true, default: 'general' }, // SRS 3.4.2: Channels
  content: { type: String, required: true },
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdAt: { type: Date, default: Date.now }
});

// SRS 3.4.1: Auto-delete messages after 24 hours (86400 seconds)
// This tells MongoDB to automatically remove documents older than this time.
messageSchema.index({ createdAt: 1 }, { expireAfterSeconds: 86400 });

module.exports = mongoose.model('Message', messageSchema);