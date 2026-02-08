const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const User = require('../models/User');

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: `${process.env.BACKEND_URL}/api/auth/google/callback`  // ✅ Full URL
  },
  async (accessToken, refreshToken, profile, done) => {
    try {
      // 1. Check if user exists
      let user = await User.findOne({ email: profile.emails[0].value });

      if (user) {
        // If user exists but has no googleId, link it
        if (!user.googleId) {
          user.googleId = profile.id;
          await user.save();
        }
        return done(null, user);
      }

      // 2. If new user, create account
      user = await User.create({
        username: profile.displayName,
        email: profile.emails[0].value,
        googleId: profile.id,
        isVerified: true, // Google emails are already verified
        password: "", // No password needed
      });
      return done(null, user);

    } catch (err) {
      return done(err, null);
    }
  }
));