const express = require('express');
const pool = require('../config/db');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

// GET /api/medicines (Logged-in: Patient & Pharmacist)
// Supports: ?search=, ?category=, ?inStock=true, ?sort=name|price_asc|price_desc|stock_asc|expiry_asc
router.get('/', verifyToken, async (req, res) => {
  try {
    const search = (req.query.search || '').trim();
    const category = (req.query.category || '').trim();
    const inStock = req.query.inStock === 'true';
    const sort = (req.query.sort || '').trim();

    let sql = 'SELECT * FROM medicines WHERE 1=1';
    const params = [];

    if (search) {
      sql += ' AND (name LIKE ? OR category LIKE ? OR dosage LIKE ?)';
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern);
    }

    if (category && category.toLowerCase() !== 'all') {
      sql += ' AND category = ?';
      params.push(category);
    }

    if (inStock) {
      sql += ' AND stock_quantity > 0';
    }

    const sortMap = {
      name: 'name ASC',
      price_asc: 'price ASC',
      price_desc: 'price DESC',
      stock_asc: 'stock_quantity ASC',
      expiry_asc: 'expiry_date ASC'
    };
    sql += ` ORDER BY ${sortMap[sort] || 'medicine_id DESC'}`;

    const [rows] = await pool.query(sql, params);
    return res.status(200).json({ count: rows.length, medicines: rows });
  } catch (err) {
    console.error('GET /api/medicines error:', err.message);
    return res.status(500).json({ message: 'Server error fetching medicines.' });
  }
});

// GET /api/medicines/:id (Logged-in: Patient & Pharmacist)
router.get('/:id', verifyToken, async (req, res) => {
  try {
    const medicineId = Number(req.params.id);
    if (!Number.isInteger(medicineId) || medicineId <= 0) {
      return res.status(400).json({ message: 'Invalid medicine ID.' });
    }

    const [rows] = await pool.query('SELECT * FROM medicines WHERE medicine_id = ?', [medicineId]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Medicine not found.' });
    }

    return res.status(200).json({ medicine: rows[0] });
  } catch (err) {
    console.error('GET /api/medicines/:id error:', err.message);
    return res.status(500).json({ message: 'Server error fetching medicine.' });
  }
});

// POST /api/medicines (Pharmacist only)
router.post('/', verifyToken, requireRole('pharmacist'), async (req, res) => {
  try {
    const name = (req.body.name || '').trim();
    const category = (req.body.category || '').trim();
    const dosage = req.body.dosage ? String(req.body.dosage).trim() : null;
    const price = Number(req.body.price);
    const stockQuantity = Number(req.body.stock_quantity);
    const requiresPrescription = Boolean(req.body.requires_prescription);
    const expiryDate = (req.body.expiry_date || '').trim();

    if (!name || !category || !expiryDate) {
      return res.status(400).json({ message: 'Name, category, and expiry date are required.' });
    }
    if (Number.isNaN(price) || price < 0) {
      return res.status(400).json({ message: 'Price must be a non-negative number.' });
    }
    if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
      return res.status(400).json({ message: 'Stock quantity must be a non-negative integer.' });
    }

    const [result] = await pool.query(
      `INSERT INTO medicines (name, category, dosage, price, stock_quantity, requires_prescription, expiry_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [name, category, dosage, price, stockQuantity, requiresPrescription, expiryDate]
    );

    const [rows] = await pool.query('SELECT * FROM medicines WHERE medicine_id = ?', [result.insertId]);
    return res.status(201).json({
      message: 'Medicine added successfully.',
      medicine: rows[0]
    });
  } catch (err) {
    console.error('POST /api/medicines error:', err.message);
    return res.status(500).json({ message: 'Server error adding medicine.' });
  }
});

// PUT /api/medicines/:id (Pharmacist only)
router.put('/:id', verifyToken, requireRole('pharmacist'), async (req, res) => {
  try {
    const medicineId = Number(req.params.id);
    if (!Number.isInteger(medicineId) || medicineId <= 0) {
      return res.status(400).json({ message: 'Invalid medicine ID.' });
    }

    const [existing] = await pool.query('SELECT * FROM medicines WHERE medicine_id = ?', [medicineId]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Medicine not found.' });
    }

    const name = (req.body.name || '').trim();
    const category = (req.body.category || '').trim();
    const dosage = req.body.dosage ? String(req.body.dosage).trim() : null;
    const price = Number(req.body.price);
    const stockQuantity = Number(req.body.stock_quantity);
    const requiresPrescription = Boolean(req.body.requires_prescription);
    const expiryDate = (req.body.expiry_date || '').trim();

    if (!name || !category || !expiryDate) {
      return res.status(400).json({ message: 'Name, category, and expiry date are required.' });
    }
    if (Number.isNaN(price) || price < 0) {
      return res.status(400).json({ message: 'Price must be a non-negative number.' });
    }
    if (!Number.isInteger(stockQuantity) || stockQuantity < 0) {
      return res.status(400).json({ message: 'Stock quantity must be a non-negative integer.' });
    }

    await pool.query(
      `UPDATE medicines
       SET name = ?, category = ?, dosage = ?, price = ?, stock_quantity = ?, requires_prescription = ?, expiry_date = ?
       WHERE medicine_id = ?`,
      [name, category, dosage, price, stockQuantity, requiresPrescription, expiryDate, medicineId]
    );

    const [rows] = await pool.query('SELECT * FROM medicines WHERE medicine_id = ?', [medicineId]);
    return res.status(200).json({
      message: 'Medicine updated successfully.',
      medicine: rows[0]
    });
  } catch (err) {
    console.error('PUT /api/medicines/:id error:', err.message);
    return res.status(500).json({ message: 'Server error updating medicine.' });
  }
});

// DELETE /api/medicines/:id (Pharmacist only)
router.delete('/:id', verifyToken, requireRole('pharmacist'), async (req, res) => {
  try {
    const medicineId = Number(req.params.id);
    if (!Number.isInteger(medicineId) || medicineId <= 0) {
      return res.status(400).json({ message: 'Invalid medicine ID.' });
    }

    const [result] = await pool.query('DELETE FROM medicines WHERE medicine_id = ?', [medicineId]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Medicine not found.' });
    }

    return res.status(200).json({ message: 'Medicine deleted successfully.' });
  } catch (err) {
    console.error('DELETE /api/medicines/:id error:', err.message);
    return res.status(500).json({ message: 'Server error deleting medicine.' });
  }
});

module.exports = router;