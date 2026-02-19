const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  email: { type: String, required: true, unique: true },
  password: { type: String },
  googleId: { type: String },
  
  // Verification Fields
  isVerified: { type: Boolean, default: false },
  verificationToken: String,
  verificationTokenExpires: Date,

  // Gamification & Role
  xp: { type: Number, default: 0 },
  level: { type: Number, default: 1 },
  role: { type: String, enum: ['student', 'admin'], default: 'student' },
  
  // Profile - Default values
  college: { type: String, default: 'Sardar Patel College of Engineering' },
  branch: { type: String, default: 'General' },
  semester: { type: String, default: 'SEM I' },

  // ===== NEW PROFILE COMPLETION FIELDS =====
  displayName: { type: String }, // Preferred name (overrides username)
  gender: { type: String, enum: ['Male', 'Female', 'Other', ''], default: '' },
  dateOfBirth: { type: Date },
  collegeIdUrl: { type: String }, // Path to uploaded college ID
  profilePictureUrl: { type: String }, // Path to uploaded profile picture
  region: { type: String }, // User's region/state
  profileCompleted: { type: Boolean, default: false }, // Track if onboarding done
  // ============================================
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);