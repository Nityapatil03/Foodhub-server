import mongoose from 'mongoose';
import { getNextOrderToken, getTokenDateKey } from '../models/Counter.js';
import FoodItem from '../models/FoodItem.js';
import Order from '../models/Order.js';

const VALID_ORDER_STATUSES = ['Placed', 'Preparing', 'Out for Delivery', 'Delivered', 'Cancelled'];
const DATE_KEY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const parseTokenLookupParams = (req) => {
    const tokenNumber = Number(req.params.tokenNumber);
    if (!Number.isInteger(tokenNumber) || tokenNumber < 1) {
        return { error: 'Token number must be a positive integer' };
    }
    const tokenDate = req.query.date ? String(req.query.date).trim() : getTokenDateKey();
    if (!DATE_KEY_REGEX.test(tokenDate)) {
        return { error: 'Invalid date format. Expected YYYY-MM-DD' };
    }
    return { tokenNumber, tokenDate };
};

const emitOrderStatusEvents = (io, order) => {
    io?.emit('orderStatusUpdated', order);
    if (order.tokenNumber && order.tokenDate) {
        io?.emit('tokenUpdated', {
            _id: order._id,
            tokenNumber: order.tokenNumber,
            tokenDate: order.tokenDate,
            status: order.status,
            updatedAt: order.updatedAt,
        });
    }
};

export const placeOrder = async (req, res) => {
    try {
        const userId = req.user?.id;
        const { items, deliveryAddress } = req.body || {};

        if (!userId) return res.status(401).json({ message: 'Not authorized' });
        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'Order must contain at least one item' });
        }
        if (typeof deliveryAddress !== 'string' || !deliveryAddress.trim()) {
            return res.status(400).json({ message: 'Delivery address is required' });
        }

        const requestedQtyByFoodId = new Map();
        for (const item of items) {
            const foodId = item?.foodId ? String(item.foodId).trim() : '';
            if (!mongoose.Types.ObjectId.isValid(foodId)) {
                return res.status(400).json({ message: `Invalid food item ID: ${item?.foodId}` });
            }
            const qty = Number(item?.qty);
            if (!Number.isInteger(qty) || qty < 1) {
                return res.status(400).json({ message: 'Each item must have a valid quantity (>= 1)' });
            }
            requestedQtyByFoodId.set(foodId, (requestedQtyByFoodId.get(foodId) || 0) + qty);
        }

        const foodIds = Array.from(requestedQtyByFoodId.keys());
        const dbFoods = await FoodItem.find({ _id: { $in: foodIds } });
        const foodMap = new Map(dbFoods.map((food) => [food._id.toString(), food]));

        const orderItems = [];
        let totalAmount = 0;

        for (const [foodId, qty] of requestedQtyByFoodId.entries()) {
            const dbFood = foodMap.get(foodId);
            if (!dbFood) return res.status(404).json({ message: `Food item not found: ${foodId}` });
            if (!dbFood.isAvailable) {
                return res.status(400).json({ message: `${dbFood.name} is currently unavailable` });
            }
            orderItems.push({ foodId: dbFood._id, name: dbFood.name, price: dbFood.price, qty });
            totalAmount += dbFood.price * qty;
        }

        const { tokenNumber, tokenDate } = await getNextOrderToken();

        const newOrder = await Order.create({
            userId,
            tokenNumber,
            tokenDate,
            items: orderItems,
            totalAmount,
            deliveryAddress: deliveryAddress.trim(),
            status: 'Placed',
        });

        req.io?.emit('newOrder', newOrder);
        req.io?.emit('tokenUpdated', {
            _id: newOrder._id,
            tokenNumber: newOrder.tokenNumber,
            tokenDate: newOrder.tokenDate,
            status: newOrder.status,
            updatedAt: newOrder.updatedAt,
        });

        res.status(201).json(newOrder);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getMyOrders = async (req, res) => {
    try {
        const orders = await Order.find({ userId: req.user.id }).sort({ createdAt: -1 });
        res.status(200).json(orders);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getLiveTokenBoard = async (req, res) => {
    try {
        const tokenDate = req.query.date ? String(req.query.date).trim() : getTokenDateKey();
        if (!DATE_KEY_REGEX.test(tokenDate)) {
            return res.status(400).json({ message: 'Invalid date format. Expected YYYY-MM-DD' });
        }

        const tokens = await Order.find({ tokenDate })
            .select('tokenNumber tokenDate status createdAt updatedAt')
            .sort({ tokenNumber: 1 });

        const grouped = { placed: [], preparing: [], outForDelivery: [], delivered: [], cancelled: [] };
        for (const order of tokens) {
            if (order.status === 'Placed') grouped.placed.push(order);
            else if (order.status === 'Preparing') grouped.preparing.push(order);
            else if (order.status === 'Out for Delivery') grouped.outForDelivery.push(order);
            else if (order.status === 'Delivered') grouped.delivered.push(order);
            else if (order.status === 'Cancelled') grouped.cancelled.push(order);
        }

        const activeTokens = tokens.filter(
            (order) => order.status !== 'Delivered' && order.status !== 'Cancelled'
        );

        res.status(200).json({ date: tokenDate, totalTokens: tokens.length, activeTokens, grouped });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getOrderByToken = async (req, res) => {
    try {
        const { tokenNumber, tokenDate, error } = parseTokenLookupParams(req);
        if (error) return res.status(400).json({ message: error });

        const order = await Order.findOne({ tokenDate, tokenNumber }).populate('userId', 'name email');
        if (!order) {
            return res.status(404).json({ message: `Order with token #${tokenNumber} not found for ${tokenDate}` });
        }

        const ownerId = order.userId?._id ? order.userId._id.toString() : order.userId?.toString();
        if (ownerId !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Not authorized to view this order' });
        }
        res.status(200).json(order);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const getAllOrders = async (req, res) => {
    try {
        const filter = {};
        if (req.query.date) {
            const tokenDate = String(req.query.date).trim();
            if (!DATE_KEY_REGEX.test(tokenDate)) {
                return res.status(400).json({ message: 'Invalid date format. Expected YYYY-MM-DD' });
            }
            filter.tokenDate = tokenDate;
        }
        if (req.query.status) {
            const status = String(req.query.status).trim();
            if (!VALID_ORDER_STATUSES.includes(status)) {
                return res.status(400).json({
                    message: `Invalid status. Allowed values: ${VALID_ORDER_STATUSES.join(', ')}`,
                });
            }
            filter.status = status;
        }

        const orders = await Order.find(filter).populate('userId', 'name email').sort({ createdAt: -1 });
        res.status(200).json(orders);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateOrderStatus = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid order ID' });
        }
        const { status } = req.body || {};
        if (!VALID_ORDER_STATUSES.includes(status)) {
            return res.status(400).json({
                message: `Invalid status. Allowed values: ${VALID_ORDER_STATUSES.join(', ')}`,
            });
        }

        const updatedOrder = await Order.findByIdAndUpdate(
            req.params.id,
            { status },
            { returnDocument: 'after' }
        );
        if (!updatedOrder) return res.status(404).json({ message: 'Order not found' });

        emitOrderStatusEvents(req.io, updatedOrder);
        res.status(200).json(updatedOrder);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const updateOrderStatusByToken = async (req, res) => {
    try {
        const { tokenNumber, tokenDate, error } = parseTokenLookupParams(req);
        if (error) return res.status(400).json({ message: error });

        const { status } = req.body || {};
        if (!VALID_ORDER_STATUSES.includes(status)) {
            return res.status(400).json({
                message: `Invalid status. Allowed values: ${VALID_ORDER_STATUSES.join(', ')}`,
            });
        }

        const updatedOrder = await Order.findOneAndUpdate(
            { tokenDate, tokenNumber },
            { status },
            { returnDocument: 'after' }
        );
        if (!updatedOrder) {
            return res.status(404).json({ message: `Order with token #${tokenNumber} not found for ${tokenDate}` });
        }

        emitOrderStatusEvents(req.io, updatedOrder);
        res.status(200).json(updatedOrder);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

export const cancelOrder = async (req, res) => {
    try {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return res.status(400).json({ message: 'Invalid order ID' });
        }

        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: 'Order not found' });

        const isOwner = order.userId?.toString() === req.user.id;
        const isAdmin = req.user.role === 'admin';
        if (!isOwner && !isAdmin) {
            return res.status(403).json({ message: 'Not authorized to cancel this order' });
        }
        if (order.status === 'Delivered' || order.status === 'Cancelled') {
            return res.status(400).json({ message: `Order cannot be cancelled when status is ${order.status}` });
        }
        if (!isAdmin && order.status !== 'Placed') {
            return res.status(400).json({ message: 'Only orders with status Placed can be cancelled by user' });
        }

        order.status = 'Cancelled';
        const updatedOrder = await order.save();
        emitOrderStatusEvents(req.io, updatedOrder);
        res.status(200).json(updatedOrder);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
};

