const mongoose = require('mongoose');
const { configDotenv } = require('dotenv');

configDotenv();

const connectDB = async () => {
    const url = process.env.DB_URL;
    if (!url) {
        throw new Error('DB_URL is not set');
    }

    try {
        await mongoose.connect(url);
        console.log('DB connected');
    } catch (error) {
        console.error('DB connection failed:', error.message);
        throw error;
    }
};

module.exports = connectDB;