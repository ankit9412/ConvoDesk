const mongoose = require('mongoose');

const KnowledgeChunkSchema = new mongoose.Schema({
    index: { type: Number, required: true },
    text: { type: String, required: true }
}, { _id: false });

const KnowledgeDocSchema = new mongoose.Schema({
    title: { type: String, required: true },
    category: {
        type: String,
        enum: ['product_catalogue', 'faq', 'company_doc', 'policy'],
        default: 'company_doc'
    },
    content: { type: String, required: true },
    sourceFileName: { type: String, default: '' },
    tags: [{ type: String }],
    chunks: [KnowledgeChunkSchema],
    isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('KnowledgeDoc', KnowledgeDocSchema);
