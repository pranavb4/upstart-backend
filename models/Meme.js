const mongoose = require('mongoose');

const commentSchema = new mongoose.Schema({
  text: { type: String, required: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  createdAt: { type: Date, default: Date.now }
});

const memeSchema = new mongoose.Schema({
  imageUrl: { type: String, required: true },
  caption: { type: String },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  
  // SRS 3.3.2: Interactions
  likes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], // Array of User IDs
  comments: [commentSchema],
  
  // SRS 3.3.3: Moderation
  reports: { type: Number, default: 0 }
}, { timestamps: true });

module.exports = mongoose.model('Meme', memeSchema);