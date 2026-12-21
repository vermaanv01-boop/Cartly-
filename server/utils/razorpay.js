const crypto = require("crypto");
const Razorpay = require("razorpay");
const AppError = require("./AppError");

let clientOverride = null;

const getConfig = () => ({
    keyId: process.env.RAZORPAY_KEY_ID || "",
    keySecret: process.env.RAZORPAY_KEY_SECRET || "",
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || ""
});

const assertApiConfig = () => {
    const { keyId, keySecret } = getConfig();
    if (!keyId || !keySecret) {
        throw new AppError("Payment service is not configured", 503);
    }
};

const assertWebhookConfig = () => {
    if (!getConfig().webhookSecret) {
        throw new AppError("Webhook verification is not configured", 503);
    }
};

const setClient = (client) => {
    clientOverride = client;
};

const resetClient = () => {
    clientOverride = null;
};

const getClient = () => {
    if (clientOverride) return clientOverride;
    if (process.env.NODE_ENV === "test") {
        throw new AppError("Razorpay client must be injected in tests", 503);
    }
    assertApiConfig();
    const { keyId, keySecret } = getConfig();
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
};

const computeHmac = (payload, secret) => crypto.createHmac("sha256", secret).update(payload).digest("hex");

const safeCompare = (received, expected) => {
    const a = Buffer.from(String(received || ""), "utf8");
    const b = Buffer.from(String(expected || ""), "utf8");
    if (a.length === 0 || a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
};

const verifyPaymentSignature = ({ razorpayOrderId, razorpayPaymentId, signature }) => {
    assertApiConfig();
    return safeCompare(signature, computeHmac(`${razorpayOrderId}|${razorpayPaymentId}`, getConfig().keySecret));
};

const verifyWebhookSignature = (rawBody, signature) => {
    assertWebhookConfig();
    const payload = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
    return safeCompare(signature, computeHmac(payload, getConfig().webhookSecret));
};

const createRazorpayOrder = ({ amount, currency, receipt, notes }) =>
    getClient().orders.create({ amount, currency, receipt, notes });

const fetchRazorpayPayment = (paymentId) => getClient().payments.fetch(paymentId);

const createRazorpayRefund = ({ paymentId, notes }) =>
    getClient().refunds.create({ payment_id: paymentId, notes });

module.exports = {
    getConfig,
    assertApiConfig,
    assertWebhookConfig,
    setClient,
    resetClient,
    getClient,
    verifyPaymentSignature,
    verifyWebhookSignature,
    createRazorpayOrder,
    fetchRazorpayPayment,
    createRazorpayRefund
};
