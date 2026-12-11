const mongoose = require('mongoose');
const logger = require('../utils/logger');

async function connectDB(uri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
  logger.info('Connected to MongoDB');
}

async function disconnectDB() {
  await mongoose.disconnect();
  logger.info('Disconnected from MongoDB');
}

module.exports = { connectDB, disconnectDB };
