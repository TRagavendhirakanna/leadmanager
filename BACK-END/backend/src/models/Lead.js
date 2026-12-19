const mongoose = require('mongoose');

const leadSchema = new mongoose.Schema(
  {
    name: { type: String, default: '', trim: true },
    email: { type: String, default: '', trim: true },
    emailKey: { type: String, default: '', index: true }, // lowercase email for dedupe
    company: { type: String, default: '', trim: true },
    country: { type: String, default: '', trim: true },
    validEmail: { type: Boolean, default: false },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Lead || mongoose.model('Lead', leadSchema);