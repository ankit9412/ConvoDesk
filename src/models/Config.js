const mongoose = require('mongoose');

const ConfigSchema = new mongoose.Schema({
    orderGroupId: { type: String, default: null }
});

module.exports = mongoose.model('Config', ConfigSchema);
