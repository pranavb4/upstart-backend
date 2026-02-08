const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, // Who gets the alert
  sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // Who caused it
  type: { type: String, enum: ['like', 'comment', 'reply', 'system'], required: true },
  message: { type: String, required: true },
  relatedId: { type: String }, // ID of the meme/note/discussion to link to
  isRead: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Notification', notificationSchema);