const mongoose = require('mongoose');

const CommentSchema = new mongoose.Schema({
  content: { type: String, required: true },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  post: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', required: true }, // Links to the main thread
  
  // The Logic for Nesting:
  // If parentComment is null, it's a Top-Level Comment.
  // If it has an ID, it is a Reply to that ID.
  parentComment: { type: mongoose.Schema.Types.ObjectId, ref: 'Comment', default: null },

  upvotes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  downvotes: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
}, { timestamps: true });

module.exports = mongoose.model('Comment', CommentSchema);