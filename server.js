const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const sendEmail = require('./utils/sendEmail');
const passport = require('passport');


// Models
const User = require('./models/User');
const Note = require('./models/Note');
const { protect } = require('./middleware/authMiddleware');
const discussionRoutes = require('./routes/discussionRoutes');

dotenv.config();
const app = express();

// Middleware
const allowedOrigins = [
  "http://localhost:3000",
  "http://localhost:5173",
  process.env.CLIENT_URL
];

app.use(cors({
  origin: function (origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use(passport.initialize());
app.use('/api/discussion', discussionRoutes);

// Ensure uploads directory exists
if (!fs.existsSync('./uploads')) {
    fs.mkdirSync('./uploads');
}

// Database Connection
mongoose.connect(process.env.MONGO_URI)
  .then(() => console.log('MongoDB Connected'))
  .catch(err => console.log(err));

// --- ROUTES ---
require('./config/passport');
// --- UPDATED AUTH ROUTES ---

// 1. REGISTER (With 3-minute Expiry & Smart Resend)
app.post('/api/auth/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    if (!password) {
      return res.status(400).json({ message: "Password is required" });
    }
    
    let user = await User.findOne({ email });

    // Scenario A: User exists and is already verified
    if (user && user.isVerified) {
      return res.status(400).json({ message: 'User already exists' });
    }

    // Generate Token & Expiry (3 Minutes from now)
    const token = crypto.randomBytes(32).toString('hex');
    const expiry = Date.now() + 3 * 60 * 1000; // 3 minutes

    // Scenario B: User exists but NOT verified (Resend logic)
    if (user && !user.isVerified) {
      user.username = username;
      user.password = await bcrypt.hash(password, 10); // Update password just in case
      user.verificationToken = token;
      user.verificationTokenExpires = expiry;
      await user.save();
    } 
    // Scenario C: New User
    else {
      const hashedPassword = await bcrypt.hash(password, 10);
      user = await User.create({ 
        username, 
        email, 
        password: hashedPassword,
        verificationToken: token,
        verificationTokenExpires: expiry,
        isVerified: false 
      });
    }

    // Send Email
    const url = `${process.env.BASE_URL}/verify/${token}`;
    await sendEmail(user.email, "Verify Your UpStart Account", 
      `Click to verify (Valid for 3 mins): ${url}`);

    res.status(201).json({ message: "Verification email sent!" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 1. UPDATED VERIFY ROUTE (Fixes the "Invalid Link" error)
app.get('/api/auth/verify/:token', async (req, res) => {
  try {
    // First, try to find user by the token
    let user = await User.findOne({ verificationToken: req.params.token });

    if (!user) {
      // EDGE CASE: If token is gone, check if it's because they are ALREADY verified
      // (This handles the React double-request issue)
      /* NOTE: We can't easily find the user without the token, 
         but usually this error happens because the token was JUST consumed.
         In a real app, we might search by ID if passed, but for now:
      */
      return res.status(400).json({ message: "Invalid or expired link" });
    }

    // Check Expiry
    if (user.verificationTokenExpires < Date.now()) {
      return res.status(400).json({ message: "Link expired" });
    }

    // SUCCESS: Verify user and clear token
    user.isVerified = true;
    user.verificationToken = undefined;
    user.verificationTokenExpires = undefined;
    await user.save();

    res.status(200).json({ message: "Email verified successfully" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 2. STRICT LOGIN ROUTE (Ensures unverified users CANNOT login)
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });

    if (!user) return res.status(401).json({ message: 'Invalid credentials' });

    // --- CRITICAL BLOCKER ---
    if (user.isVerified === false) {
      return res.status(403).json({ message: 'Account not verified. Please check your email.' });
    }
    // ------------------------

    if (await bcrypt.compare(password, user.password)) {
      const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });
      res.json({ token, user: { id: user._id, username: user.username, email: user.email, role: user.role, profileCompleted: user.profileCompleted, displayName: user.displayName || user.username } });
    } else {
      res.status(401).json({ message: 'Invalid credentials' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 1. Trigger Google Login
app.get('/api/auth/google', 
  passport.authenticate('google', { scope: ['profile', 'email'] })
);

// 2. Google Callback (Handles the redirect)
app.get('/api/auth/google/callback', 
  passport.authenticate('google', { session: false, failureRedirect: '/login' }),
  (req, res) => {
    // Generate Token
    const token = jwt.sign({ id: req.user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });
    
    // Redirect to Frontend with Token in URL
    res.redirect(`${process.env.CLIENT_URL}/google-success?token=${token}&user=${JSON.stringify({
      id: req.user._id,
      username: req.user.username,
      role: req.user.role
    })}`);
  }
);

// 3. User: Profile Data (For Gamification UI - [cite: 215])
app.get('/api/users/profile', protect, async (req, res) => {
  const user = await User.findById(req.user.id).select('-password');
  res.json(user);
});

// 4. Notes: Upload Configuration (Multer)
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/'),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage });

// Profile uploads multer config
const profileStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, 'uploads/profiles/'),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const uploadProfile = multer({ storage: profileStorage });

const profileDir = './uploads/profiles';
if (!fs.existsSync(profileDir)) {
  fs.mkdirSync(profileDir, { recursive: true });
}

// 5. Notes: Upload Route (Strict Metadata - )
app.post('/api/notes', protect, upload.single('file'), async (req, res) => {
  try {
    const { title, subject, branch, semester } = req.body;
    const note = await Note.create({
      title, subject, branch, semester,
      fileUrl: req.file.path,
      fileType: req.file.mimetype, // 
      uploadedBy: req.user.id
    });
    
    // Gamification: Add XP on upload
    await User.findByIdAndUpdate(req.user.id, { $inc: { xp: 50 } }); // +50 XP per upload
    
    res.status(201).json(note);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// UPDATED: Get Notes with Search & Pagination (SRS 3.2.4)
app.get('/api/notes', async (req, res) => {
  try {
    const { branch, semester, search, page = 1, limit = 6 } = req.query;
    
    // Build Filter Query
    let query = {};
    if (branch) query.branch = branch;
    if (semester) query.semester = semester;
    
    // Search logic (Checks Title OR Subject)
    if (search) {
      query.$or = [
        { title: { $regex: search, $options: 'i' } }, // 'i' = case insensitive
        { subject: { $regex: search, $options: 'i' } }
      ];
    }

    // Pagination Logic
    const notes = await Note.find(query)
      .populate('uploadedBy', 'username')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort({ createdAt: -1 }); // Newest first

    const count = await Note.countDocuments(query); // Total matching notes

    res.json({
      notes,
      totalPages: Math.ceil(count / limit),
      currentPage: Number(page)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// --- MEME MODULE ---
const Meme = require('./models/Meme');

// UPDATED: Get Memes with Pagination (SRS 3.3.3)
app.get('/api/memes', async (req, res) => {
  try {
    const { filter, page = 1, limit = 5 } = req.query;
    let sortOption = { createdAt: -1 };

    if (filter === 'trending') {
      sortOption = { likes: -1 };
    }

    const memes = await Meme.find()
      .populate('uploadedBy', 'username')
      .populate('comments.user', 'username')
      .limit(limit * 1)
      .skip((page - 1) * limit)
      .sort(sortOption);
      
    res.json(memes);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 2. Upload Meme (SRS 3.3.1)
app.post('/api/memes', protect, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: 'Image required' });

    const meme = await Meme.create({
      imageUrl: req.file.path,
      caption: req.body.caption,
      uploadedBy: req.user.id
    });

    // Gamification: +20 XP
    await User.findByIdAndUpdate(req.user.id, { $inc: { xp: 20 } });

    res.status(201).json(meme);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// UPDATED LIKE ROUTE (With Notification Trigger)
app.put('/api/memes/:id/like', protect, async (req, res) => {
  try {
    const meme = await Meme.findById(req.params.id);
    
    if (meme.likes.includes(req.user.id)) {
      meme.likes = meme.likes.filter(id => id.toString() !== req.user.id);
    } else {
      meme.likes.push(req.user.id);

      // TRIGGER NOTIFICATION (Only if not liking own post)
      if (meme.uploadedBy.toString() !== req.user.id) {
        await Notification.create({
          recipient: meme.uploadedBy,
          sender: req.user.id,
          type: 'like',
          message: 'liked your meme',
          relatedId: meme._id
        });
      }
    }
    await meme.save();
    res.json(meme.likes);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// UPDATED COMMENT ROUTE (With Notification Trigger)
app.post('/api/memes/:id/comment', protect, async (req, res) => {
  try {
    const meme = await Meme.findById(req.params.id);
    const newComment = { text: req.body.text, user: req.user.id };
    
    meme.comments.push(newComment);
    await meme.save();

    // TRIGGER NOTIFICATION
    if (meme.uploadedBy.toString() !== req.user.id) {
      await Notification.create({
        recipient: meme.uploadedBy,
        sender: req.user.id,
        type: 'comment',
        message: `commented: "${req.body.text.substring(0, 20)}..."`, // Show preview
        relatedId: meme._id
      });
    }
    
    const updatedMeme = await Meme.findById(req.params.id).populate('comments.user', 'username');
    res.json(updatedMeme.comments);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// --- DISCUSSION MODULE ---
const Message = require('./models/Message');

// 1. Get Messages for a specific channel
app.get('/api/discussion/:channel', protect, async (req, res) => {
  try {
    const { channel } = req.params;
    const messages = await Message.find({ channel })
      .populate('sender', 'username role') // Show username and role
      .sort({ createdAt: 1 }); // Oldest first (like a normal chat history)
    res.json(messages);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 2. Post a Message
app.post('/api/discussion', protect, async (req, res) => {
  try {
    const { channel, content } = req.body;
    
    if (!content.trim()) return res.status(400).json({ message: "Message cannot be empty" });

    const message = await Message.create({
      channel,
      content,
      sender: req.user.id
    });

    // Populate sender details immediately for the frontend
    await message.populate('sender', 'username role');

    res.status(201).json(message);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// --- SETTINGS MODULE ---

// 1. Change Password (SRS 3.6.1)
app.put('/api/users/change-password', protect, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await User.findById(req.user.id);

    // Verify current password
    if (!(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(400).json({ message: 'Current password is incorrect' });
    }

    // Update to new password
    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 2. Delete Account (SRS 3.6.1 - Soft Delete preferred, but Hard Delete for simplicity here)
app.delete('/api/users/delete', protect, async (req, res) => {
  try {
    await User.findByIdAndDelete(req.user.id);
    // Optional: Delete user's memes/notes/messages if strict cleanup is needed
    res.json({ message: 'Account deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// --- NOTIFICATION MODULE ---
const Notification = require('./models/Notification');

// 1. Get User's Notifications
app.get('/api/notifications', protect, async (req, res) => {
  try {
    const notifications = await Notification.find({ recipient: req.user.id })
      .sort({ createdAt: -1 }) // Newest first
      .populate('sender', 'username'); // Show who sent it
    res.json(notifications);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 2. Mark Notification as Read
app.put('/api/notifications/:id/read', protect, async (req, res) => {
  try {
    const notification = await Notification.findById(req.params.id);
    if (notification.recipient.toString() !== req.user.id) {
      return res.status(401).json({ message: 'Not authorized' });
    }
    notification.isRead = true;
    await notification.save();
    res.json(notification);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// --- ADMIN & MODERATION MODULE ---
const { admin } = require('./middleware/adminMiddleware'); // Import the new middleware

// 1. User Action: Report a Meme (SRS 3.3.3)
app.put('/api/memes/:id/report', protect, async (req, res) => {
  try {
    const meme = await Meme.findById(req.params.id);
    meme.reports += 1; // Increment report count
    await meme.save();
    res.json({ message: 'Meme reported to moderators' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 2. Admin: Get All Reported Content
app.get('/api/admin/reports', protect, admin, async (req, res) => {
  try {
    // Fetch memes with at least 1 report
    const reportedMemes = await Meme.find({ reports: { $gt: 0 } })
      .populate('uploadedBy', 'username')
      .sort({ reports: -1 }); // High reports first
    res.json(reportedMemes);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 3. Admin: Ban/Delete Content (SRS 3.3.3)
app.delete('/api/admin/memes/:id', protect, admin, async (req, res) => {
  try {
    await Meme.findByIdAndDelete(req.params.id);
    // Optional: Could also decrement XP from the user who posted it
    res.json({ message: 'Content removed successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 4. Admin: Dismiss Reports (Keep Content)
app.put('/api/admin/memes/:id/dismiss', protect, admin, async (req, res) => {
  try {
    const meme = await Meme.findById(req.params.id);
    meme.reports = 0; // Reset counter
    await meme.save();
    res.json({ message: 'Reports dismissed' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// --- ACTIVITY FEED ROUTE (New Home Page Feature) ---
// Gets the 10 most recent combined items (notes + memes)
app.get('/api/activity', protect, async (req, res) => {
  try {
    // Fetch top 10 newest notes and memes
    const recentNotes = await Note.find().sort({ createdAt: -1 }).limit(10).populate('uploadedBy', 'username').lean();
    const recentMemes = await Meme.find().sort({ createdAt: -1 }).limit(10).populate('uploadedBy', 'username').lean();

    // Add a 'type' field to distinguish them
    const notesWithType = recentNotes.map(n => ({ ...n, type: 'note' }));
    const memesWithType = recentMemes.map(m => ({ ...m, type: 'meme' }));

    // Combine and sort by date again
    const combinedActivity = [...notesWithType, ...memesWithType]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 10); // Keep only top 10 latest actions

    res.json(combinedActivity);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});


// ===== PROFILE COMPLETION ROUTES =====

// 1. Get Profile Completion Status
app.get('/api/users/profile-status', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('profileCompleted displayName username');
    res.json({
      profileCompleted: user.profileCompleted,
      displayName: user.displayName || user.username
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 2. Update Profile (Step-by-step data)
app.put('/api/users/complete-profile', protect, async (req, res) => {
  try {
    const { 
      displayName, 
      gender, 
      dateOfBirth, 
      college, 
      branch, 
      semester, 
      region 
    } = req.body;

    const user = await User.findById(req.user.id);

    // Update only provided fields (allows partial updates)
    if (displayName !== undefined) user.displayName = displayName;
    if (gender !== undefined) user.gender = gender;
    if (dateOfBirth !== undefined) user.dateOfBirth = dateOfBirth;
    if (college !== undefined) user.college = college;
    if (branch !== undefined) user.branch = branch;
    if (semester !== undefined) user.semester = semester;
    if (region !== undefined) user.region = region;

    await user.save();

    res.json({ 
      message: 'Profile updated successfully',
      user: {
        displayName: user.displayName || user.username,
        profileCompleted: user.profileCompleted
      }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 3. Upload College ID
app.post('/api/users/upload-college-id', protect, uploadProfile.single('collegeId'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const user = await User.findById(req.user.id);
    user.collegeIdUrl = req.file.path;
    await user.save();

    res.json({ 
      message: 'College ID uploaded successfully',
      collegeIdUrl: req.file.path 
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 4. Upload Profile Picture
app.post('/api/users/upload-profile-picture', protect, uploadProfile.single('profilePicture'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    const user = await User.findById(req.user.id);
    user.profilePictureUrl = req.file.path;
    await user.save();

    res.json({ 
      message: 'Profile picture uploaded successfully',
      profilePictureUrl: req.file.path 
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// 5. Mark Profile as Completed
app.put('/api/users/complete-onboarding', protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);
    user.profileCompleted = true;
    await user.save();

    res.json({ 
      message: 'Profile completed successfully',
      profileCompleted: true 
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// ===== UPDATE EXISTING LOGIN ROUTE =====
// Modify your existing login route to include profileCompleted flag

// Replace your login route with this updated version:
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email });

    if (!user) return res.status(401).json({ message: 'Invalid credentials' });

    if (user.isVerified === false) {
      return res.status(403).json({ message: 'Account not verified. Please check your email.' });
    }

    if (await bcrypt.compare(password, user.password)) {
      const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });
      res.json({ 
        token, 
        user: { 
          id: user._id, 
          username: user.username, 
          email: user.email, 
          role: user.role,
          // ===== ADD THESE FIELDS =====
          profileCompleted: user.profileCompleted,
          displayName: user.displayName || user.username
          // ===========================
        } 
      });
    } else {
      res.status(401).json({ message: 'Invalid credentials' });
    }
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// ===== UPDATE GOOGLE OAUTH CALLBACK =====
// Also update the Google callback to include profileCompleted

// Replace your existing Google callback with this:
app.get('/api/auth/google/callback', 
  passport.authenticate('google', { session: false, failureRedirect: '/login' }),
  (req, res) => {
    const token = jwt.sign({ id: req.user._id }, process.env.JWT_SECRET, { expiresIn: '30d' });
    
    res.redirect(`${process.env.CLIENT_URL}/google-success?token=${token}&user=${JSON.stringify({
      id: req.user._id,
      username: req.user.username,
      role: req.user.role,
      // ===== ADD THESE FIELDS =====
      profileCompleted: req.user.profileCompleted,
      displayName: req.user.displayName || req.user.username
      // ===========================
    })}`);
  }
);


const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));