const express = require('express');
const router = express.Router();
const Order = require('../models/Order');
const Shop = require('../models/Shop');
const Customer = require('../models/Customer');
const Config = require('../models/Config');

router.get('/api/config', async (req, res) => {
    try {
        let config = await Config.findOne();
        if (!config) config = await Config.create({});
        res.json(config);
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

router.post('/api/config', express.json(), async (req, res) => {
    try {
        const { orderGroupId } = req.body;
        let config = await Config.findOne();
        if (!config) config = new Config();
        config.orderGroupId = orderGroupId;
        await config.save();
        res.json({ success: true, orderGroupId });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

router.get('/api/stats', async (req, res) => {
    try {
        const totalOrders = await Order.countDocuments();
        const pendingOrders = await Order.countDocuments({ status: 'PENDING' });
        const acceptedOrders = await Order.countDocuments({ status: 'ACCEPTED' });
        const completedOrders = await Order.countDocuments({ status: 'COMPLETED' });
        const cancelledOrders = await Order.countDocuments({ status: 'CANCELLED' });
        const totalShops = await Shop.countDocuments();
        const totalCustomers = await Customer.countDocuments();

        res.json({
            totalOrders,
            pendingOrders,
            acceptedOrders,
            completedOrders,
            cancelledOrders,
            totalShops,
            totalCustomers
        });
    } catch (e) {
        res.status(500).json({ error: e.message });
    }
});

router.get('/', (req, res) => {
    res.send(`
        <html>
        <head>
            <title>Grocery Dashboard</title>
            <style>
                body { font-family: Arial, sans-serif; background: #f4f7f6; margin: 0; padding: 20px; }
                .container { max-width: 800px; margin: auto; background: white; padding: 20px; border-radius: 8px; box-shadow: 0 4px 8px rgba(0,0,0,0.1); }
                h1 { color: #333; }
                .stat-box { display: inline-block; width: 30%; background: #e0f7fa; margin: 1%; padding: 15px; border-radius: 8px; text-align: center; }
                .stat-box h3 { margin: 0; font-size: 1.2em; color: #00796b; }
                .stat-box p { font-size: 2em; margin: 5px 0 0 0; color: #004d40; }
            </style>
        </head>
        <body>
            <div class="container">
                <h1>Grocery Admin Dashboard</h1>
                <div id="stats">Loading stats...</div>
            </div>
            <script>
                fetch('/grocery-admin/api/stats').then(r => r.json()).then(data => {
                    document.getElementById('stats').innerHTML = \`
                        <div class="stat-box"><h3>Total Orders</h3><p>\${data.totalOrders}</p></div>
                        <div class="stat-box"><h3>Pending</h3><p>\${data.pendingOrders}</p></div>
                        <div class="stat-box"><h3>Accepted</h3><p>\${data.acceptedOrders}</p></div>
                        <div class="stat-box"><h3>Completed</h3><p>\${data.completedOrders}</p></div>
                        <div class="stat-box"><h3>Cancelled</h3><p>\${data.cancelledOrders}</p></div>
                        <div class="stat-box"><h3>Total Shops</h3><p>\${data.totalShops}</p></div>
                        <div class="stat-box"><h3>Total Customers</h3><p>\${data.totalCustomers}</p></div>
                    \`;
                });
            </script>
        </body>
        </html>
    `);
});

module.exports = router;
