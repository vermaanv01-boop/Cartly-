const Order = require("../models/orderModel");
const Product = require("../models/product");

const restoreInventoryOnce = async (order, session) => {
    if (!order || order.inventoryRestored) return false;
    for (const item of order.items) {
        const updated = await Product.findByIdAndUpdate(
            item.product,
            { $inc: { stock: item.quantity } },
            { returnDocument: "after", session }
        );
        if (!updated) {
            const error = new Error(`Product not found for inventory restore: ${item.product_code}`);
            error.statusCode = 500;
            throw error;
        }
    }
    const reserved = await Order.findOneAndUpdate(
        { _id: order._id, inventoryRestored: false },
        { $set: { inventoryRestored: true } },
        { returnDocument: "after", session }
    );
    return Boolean(reserved);
};

const completeCancellationIfRequested = async (orderId, session) => {
    const order = await Order.findById(orderId).session(session);
    if (!order || !order.cancellationRequested) return null;
    if (!order.inventoryRestored && ["Pending", "Confirmed"].includes(order.status)) {
        await restoreInventoryOnce(order, session);
    }
    const updated = await Order.findOneAndUpdate(
        { _id: orderId, status: { $ne: "Cancelled" } },
        {
            $set: {
                status: "Cancelled",
                cancelledAt: order.cancelledAt || new Date(),
                cancellationRequested: false
            }
        },
        { returnDocument: "after", session }
    );
    if (!updated) {
        await Order.updateOne({ _id: orderId }, { $set: { cancellationRequested: false } }, { session });
    }
    return updated || order;
};

const clearCancellationRequest = async (orderId, session, paymentStatus) => {
    const update = { $set: { cancellationRequested: false } };
    if (paymentStatus) update.$set.paymentStatus = paymentStatus;
    return Order.findByIdAndUpdate(orderId, update, { returnDocument: "after", session });
};

module.exports = { restoreInventoryOnce, completeCancellationIfRequested, clearCancellationRequest };
