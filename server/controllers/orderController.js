const Order = require("../models/orderModel");

const createOrder = async (req, res) => {
    try {
        const { user, items, totalAmount } = req.body;

        if (!user || !items || items.length === 0 || !totalAmount) {
            return res.status(400).json({ message: "All fields are required" });
        }

        const order = new Order({
            user,
            items,
            totalAmount
        });

        await order.save();

        return res.status(201).json({
            message: "Order created successfully",
            order
        });

    } catch (error) {
        console.log(error);
        return res.status(500).json({
            message: " Internal Server Error"
        });
    }
};

const getAllOrders = async (req, res) => {
    try {
        const orders = await Order.find()
            .populate("user", "name email")
            .populate("items.product", "name price");

        return res.status(200).json({
            message: "Orders fetched successfully",
            orders
        });

    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: " Internal Server Error" });
    }
};

const updateOrder = async (req, res) => {
    try {
        const { id } = req.params;
        const { status } = req.body;

        const order = await Order.findById(id);

        if (!order) {
            return res.status(404).json({ message: "Order not found" });
        }

        if (status) {
            order.status = status;
        }

        await order.save();

        return res.status(200).json({
            message: "Order updated successfully",
            order
        });

    } catch (error) {
        console.log(error);
        return res.status(500).json({ message: " Internal Server Error" });
    }
};


const deleteOrder = async (req, res) => {
  try {
    const { id } = req.params;

    const order = await Order.findByIdAndDelete(id);

    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    return res.status(200).json({
      message: "Order deleted successfully"
    });

  } catch (error) {
    console.log(error);
    return res.status(500).json({ message: "Internal Server Error" });
  }
};

module.exports = {createOrder,getAllOrders,updateOrder,deleteOrder}


