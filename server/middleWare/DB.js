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

const supportsTransactions = async () => {
    try {
        const admin = mongoose.connection.db.admin();
        const hello = await admin.command({ hello: 1 });
        return Boolean(hello.setName || hello.msg === 'isdbgrid');
    } catch (error) {
        return false;
    }
};

const assertTransactionsSupported = async () => {
    const ok = await supportsTransactions();
    if (!ok) {
        const err = new Error('MongoDB transactions require a replica set or supported sharded deployment');
        err.statusCode = 503;
        throw err;
    }
};

module.exports = connectDB;
module.exports.connectDB = connectDB;
module.exports.supportsTransactions = supportsTransactions;
module.exports.assertTransactionsSupported = assertTransactionsSupported;

