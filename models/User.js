const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true },
  password: { type: String },
  googleId: { type: String }, // NEW FIELD
  
  // Verification Fields
  isVerified: { type: Boolean, default: false },
  verificationToken: String,
  verificationTokenExpires: Date, // NEW FIELD: For the 3-minute timer

  // Gamification & Role
  xp: { type: Number, default: 0 },
  level: { type: Number, default: 1 },
  role: { type: String, enum: ['student', 'admin'], default: 'student' },
  
  // Profile
  college: { type: String, default: 'Sardar Patel College of Engineering' },
  branch: { type: String, default: 'General' },
  semester: { type: String, default: 'SEM I' }
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);