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

const buildClient = (headers) => {
    const { keyId, keySecret } = getConfig();
    return new Razorpay({
        key_id: keyId,
        key_secret: keySecret,
        ...(headers ? { headers } : {})
    });
};

const getClient = (headers) => {
    if (clientOverride) return clientOverride;
    if (process.env.NODE_ENV === "test") {
        throw new AppError("Razorpay client must be injected in tests", 503);
    }
    assertApiConfig();
    return buildClient(headers);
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

const fetchOrderByReceipt = async (receipt) => {
    if (clientOverride) {
        if (!clientOverride.orders || typeof clientOverride.orders.all !== "function") return { items: [] };
        return clientOverride.orders.all({ receipt, count: 10 });
    }
    return getClient().orders.all({ receipt, count: 10 });
};

const fetchRefundsForPayment = async (paymentId) => {
    if (clientOverride) {
        if (!clientOverride.refunds || typeof clientOverride.refunds.all !== "function") return { items: [] };
        return clientOverride.refunds.all({ payment_id: paymentId, count: 100 });
    }
    return getClient().refunds.all({ payment_id: paymentId, count: 100 });
};

const createRazorpayRefund = ({ paymentId, idempotencyKey, receipt, notes, amount }) => {
    const payload = {
        ...(amount !== undefined ? { amount } : {}),
        ...(receipt ? { receipt } : {}),
        ...(notes ? { notes } : {})
    };
    if (clientOverride) {
        return clientOverride.refunds.create({
            payment_id: paymentId,
            ...payload,
            ...(idempotencyKey ? { idempotencyKey, headers: { "X-Refund-Idempotency": idempotencyKey } } : {})
        });
    }
    const headers = idempotencyKey ? { "X-Refund-Idempotency": idempotencyKey } : undefined;
    return getClient(headers).payments.refund(paymentId, { speed: "normal", ...payload });
};

const markRazorpayOrderCancelled = async (orderId, reason) => {
    const notes = { cartlyCancelled: "true", cartlyCancellationReason: String(reason || "").slice(0, 200) };
    if (clientOverride) {
        if (!clientOverride.orders || typeof clientOverride.orders.edit !== "function") return null;
        return clientOverride.orders.edit(orderId, { notes });
    }
    return getClient().orders.edit(orderId, { notes });
};

const getErrorStatus = (error) => {
    if (!error || typeof error !== "object") return undefined;
    return error.statusCode || error.status || (error.error && error.error.statusCode) || error.response?.status;
};

const getErrorCode = (error) => {
    if (!error || typeof error !== "object") return "";
    return String(error.code || (error.error && error.error.code) || error.codeName || "");
};

const isAmbiguousGatewayError = (error) => {
    const status = getErrorStatus(error);
    const code = getErrorCode(error).toUpperCase();
    if (!status) return true;
    if (status >= 500) return true;
    return ["ECONNRESET", "ETIMEDOUT", "ECONNABORTED", "EAI_AGAIN", "UND_ERR_CONNECT_TIMEOUT", "SERVER_ERROR"].includes(code);
};

const isDuplicateReceiptError = (error) => {
    const description = String((error && error.error && error.error.description) || error?.message || "");
    return /duplicate receipt|already been processed|already exists/i.test(description);
};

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
    fetchOrderByReceipt,
    fetchRefundsForPayment,
    createRazorpayRefund,
    markRazorpayOrderCancelled,
    isAmbiguousGatewayError,
    isDuplicateReceiptError,
    getErrorStatus
};
