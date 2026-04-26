const jwt = require('jsonwebtoken');
const User = require('../models/User');

// checks the jwt cookie and puts the user on req
const protect = async (req, res, next) => {
  try {
    const token = req.cookies?.jwt;

    if (!token) {
      res.status(401);
      throw new Error('Not authorised, no token');
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (jwtErr) {
      res.status(401);
      if (jwtErr.name === 'TokenExpiredError') {
        throw new Error('Not authorised, token expired');
      }
      throw new Error('Not authorised, invalid token');
    }

    const user = await User.findById(decoded.id).select('-passwordHash');

    if (!user) {
      res.status(401);
      throw new Error('Not authorised, user not found');
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
};

module.exports = { protect };
