const express = require('express');
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const Lead = require('../models/Lead');
const { isValidEmail, escapeRegex } = require('../utils');

const router = express.Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 }, // 4 MB (Vercel body limit is ~4.5 MB)
});

const REQUIRED = ['name', 'email', 'company', 'country'];

/* ---------- POST /api/leads/upload ---------- */
router.post('/upload', (req, res, next) => {
  upload.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large (max 4 MB).' : err.message;
      return res.status(400).json({ error: msg });
    }
    if (err) return next(err);
    next();
  });
}, async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) return res.status(400).json({ error: 'No file uploaded. Choose a CSV file.' });

    const isCsv =
      file.originalname.toLowerCase().endsWith('.csv') ||
      ['text/csv', 'application/vnd.ms-excel'].includes(file.mimetype);
    if (!isCsv) return res.status(400).json({ error: 'Wrong file type. Please upload a .csv file.' });

    if (!file.buffer.length || !file.buffer.toString('utf8').trim()) {
      return res.status(400).json({ error: 'The file is empty.' });
    }

    let rows;
    try {
      rows = parse(file.buffer, {
        columns: (headers) => headers.map((h) => String(h).trim().toLowerCase()),
        skip_empty_lines: true,
        bom: true,
        trim: true,
        relax_column_count: true,
      });
    } catch (e) {
      return res.status(400).json({ error: `Could not read CSV: ${e.message}` });
    }

    if (rows.length === 0) {
      return res.status(400).json({ error: 'The file has headers but no data rows.' });
    }

    const headers = Object.keys(rows[0]);
    const missing = REQUIRED.filter((c) => !headers.includes(c));
    if (missing.length) {
      return res.status(400).json({ error: `Missing required column(s): ${missing.join(', ')}` });
    }

    let skipped = 0;
    const docs = [];
    for (const r of rows) {
      const name = (r.name || '').trim();
      const email = (r.email || '').trim();
      const company = (r.company || '').trim();
      const country = (r.country || '').trim();

      // skip rows that are completely blank
      if (!name && !email && !company && !country) { skipped++; continue; }

      docs.push({
        name,
        email,
        emailKey: email.toLowerCase(),
        company,
        country,
        validEmail: isValidEmail(email),
      });
    }

    if (!docs.length) return res.status(400).json({ error: 'No usable rows found in the file.' });

    await Lead.insertMany(docs);

    res.json({
      message: 'Upload successful',
      inserted: docs.length,
      invalidEmails: docs.filter((d) => !d.validEmail).length,
      skippedEmptyRows: skipped,
    });
  } catch (err) {
    next(err);
  }
});

/* ---------- GET /api/leads ---------- */
router.get('/', async (req, res, next) => {
  try {
    const { search = '', country = '' } = req.query;
    const filter = {};

    if (search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      filter.$or = [{ name: rx }, { company: rx }];
    }
    if (country.trim()) filter.country = country.trim();

    const leads = await Lead.find(filter).sort({ createdAt: 1, _id: 1 }).lean();
    const total = await Lead.countDocuments();
    res.json({ leads, count: leads.length, total });
  } catch (err) {
    next(err);
  }
});

/* ---------- GET /api/leads/countries ---------- */
router.get('/countries', async (req, res, next) => {
  try {
    const countries = (await Lead.distinct('country')).filter(Boolean).sort();
    res.json({ countries });
  } catch (err) {
    next(err);
  }
});

/* ---------- POST /api/leads/dedupe ---------- */
router.post('/dedupe', async (req, res, next) => {
  try {
    const groups = await Lead.aggregate([
      { $match: { emailKey: { $ne: '' } } },
      { $sort: { _id: 1 } },
      { $group: { _id: '$emailKey', ids: { $push: '$_id' }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ]);

    // keep the first record of each group, delete the rest
    const toDelete = groups.flatMap((g) => g.ids.slice(1));
    let removed = 0;
    if (toDelete.length) {
      const result = await Lead.deleteMany({ _id: { $in: toDelete } });
      removed = result.deletedCount;
    }

    const remaining = await Lead.countDocuments();
    res.json({ removed, remaining });
  } catch (err) {
    next(err);
  }
});

module.exports = router;