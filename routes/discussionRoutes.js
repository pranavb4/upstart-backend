const express = require('express');
const router = express.Router();
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const { protect } = require('../middleware/authMiddleware'); 

// --- POSTS (OP) ---

// 1. Get All Threads (The "Subreddit" view)
router.get('/', async (req, res) => {
  try {
    const posts = await Post.find()
      .populate('author', 'username level')
      .sort({ createdAt: -1 });
    res.json(posts);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// 2. Create a Thread
router.post('/', protect, async (req, res) => {
  try {
    const newPost = new Post({
      title: req.body.title,
      content: req.body.content,
      author: req.user.id
    });
    const savedPost = await newPost.save();
    res.status(201).json(savedPost);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// 3. Get Single Thread + ALL Comments
router.get('/:id', async (req, res) => {
  try {
    const post = await Post.findById(req.params.id).populate('author', 'username level');
    
    // Fetch all comments for this post (Flat list)
    // We will convert to Tree on Frontend
    const comments = await Comment.find({ post: req.params.id })
      .populate('author', 'username level')
      .sort({ createdAt: 1 }); // Oldest first (like Reddit)

    res.json({ post, comments });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// --- COMMENTS ---

// 4. Add Comment (Top-level OR Reply)
router.post('/:id/comment', protect, async (req, res) => {
  try {
    const newComment = new Comment({
      content: req.body.content,
      author: req.user.id,
      post: req.params.id,
      parentComment: req.body.parentId || null 
    });
    
    const savedComment = await newComment.save();
    // Populate author immediately so it shows up in UI
    await savedComment.populate('author', 'username level');
    
    res.status(201).json(savedComment);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// 5. Vote (Upvote/Downvote logic for Comments)
router.put('/comment/:id/vote', protect, async (req, res) => {
  try {
    const { type } = req.body; // 'upvote' or 'downvote'
    const comment = await Comment.findById(req.params.id);
    const userId = req.user.id;

    if (!comment) return res.status(404).json({ msg: 'Comment not found' });

    // Remove existing vote if any
    comment.upvotes = comment.upvotes.filter(id => id.toString() !== userId);
    comment.downvotes = comment.downvotes.filter(id => id.toString() !== userId);

    if (type === 'upvote') comment.upvotes.push(userId);
    if (type === 'downvote') comment.downvotes.push(userId);

    await comment.save();
    res.json(comment);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;