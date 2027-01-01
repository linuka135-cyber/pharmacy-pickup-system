const express = require('express');
const pool = require('../config/db');
const { verifyToken, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

const VALID_STATUSES = ['Pending', 'Preparing', 'Ready for Pickup', 'Completed', 'Cancelled'];
const DEDUCT_STATUSES = ['Ready for Pickup', 'Completed'];

// GET /api/requests (Patient sees own requests; Pharmacist sees all)
// Optional query: ?status=Pending
router.get('/', verifyToken, async (req, res) => {
  try {
    const status = (req.query.status || '').trim();
    const isPharmacist = req.user.role === 'pharmacist';

    let sql = `
      SELECT pr.*,
             m.name AS medicine_name,
             m.category AS medicine_category,
             m.price AS unit_price,
             m.stock_quantity AS current_stock,
             u.full_name AS patient_name,
             u.email AS patient_email,
             u.phone AS patient_phone
      FROM pickup_requests pr
      JOIN medicines m ON pr.medicine_id = m.medicine_id
      JOIN users u ON pr.patient_id = u.user_id
      WHERE 1=1
    `;
    const params = [];

    if (!isPharmacist) {
      sql += ' AND pr.patient_id = ?';
      params.push(req.user.user_id);
    }

    if (status && status.toLowerCase() !== 'all') {
      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({ message: 'Invalid status filter.' });
      }
      sql += ' AND pr.status = ?';
      params.push(status);
    }

    sql += ' ORDER BY pr.request_id DESC';

    const [rows] = await pool.query(sql, params);
    return res.status(200).json({ count: rows.length, requests: rows });
  } catch (err) {
    console.error('GET /api/requests error:', err.message);
    return res.status(500).json({ message: 'Server error fetching pickup requests.' });
  }
});

// POST /api/requests (Patient only - submit a pickup request)
router.post('/', verifyToken, requireRole('patient'), async (req, res) => {
  try {
    const medicineId = Number(req.body.medicine_id);
    const quantity = Number(req.body.quantity);
    const pickupTime = (req.body.pickup_time || '').trim();
    const prescriptionRef = req.body.prescription_ref
      ? String(req.body.prescription_ref).trim()
      : null;
    const notes = req.body.notes ? String(req.body.notes).trim() : null;

    if (!Number.isInteger(medicineId) || medicineId <= 0) {
      return res.status(400).json({ message: 'Valid medicine_id is required.' });
    }
    if (!Number.isInteger(quantity) || quantity <= 0) {
      return res.status(400).json({ message: 'Quantity must be a positive integer.' });
    }
    if (!pickupTime) {
      return res.status(400).json({ message: 'Preferred pickup time is required.' });
    }

    const [medRows] = await pool.query(
      'SELECT medicine_id, name, stock_quantity FROM medicines WHERE medicine_id = ?',
      [medicineId]
    );
    if (medRows.length === 0) {
      return res.status(404).json({ message: 'Medicine not found.' });
    }
    if (medRows[0].stock_quantity <= 0) {
      return res.status(400).json({ message: `${medRows[0].name} is currently out of stock.` });
    }
    if (quantity > medRows[0].stock_quantity) {
      return res.status(400).json({
        message: `Only ${medRows[0].stock_quantity} unit(s) of ${medRows[0].name} are available.`
      });
    }

    const [result] = await pool.query(
      `INSERT INTO pickup_requests (patient_id, medicine_id, quantity, pickup_time, prescription_ref, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, 'Pending')`,
      [req.user.user_id, medicineId, quantity, pickupTime, prescriptionRef, notes]
    );

    const [rows] = await pool.query('SELECT * FROM pickup_requests WHERE request_id = ?', [
      result.insertId
    ]);
    return res.status(201).json({
      message: 'Pickup request submitted successfully.',
      request: rows[0]
    });
  } catch (err) {
    console.error('POST /api/requests error:', err.message);
    return res.status(500).json({ message: 'Server error creating pickup request.' });
  }
});

// PATCH /api/requests/:id
// - Patient: edit quantity/pickup_time/prescription_ref/notes OR cancel while Pending
// - Pharmacist: update order status (auto-deducts stock once when moved to Ready for Pickup / Completed)
router.patch('/:id', verifyToken, async (req, res) => {
  const connection = await pool.getConnection();
  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ message: 'Invalid request ID.' });
    }

    await connection.beginTransaction();

    const [reqRows] = await connection.query(
      'SELECT * FROM pickup_requests WHERE request_id = ? FOR UPDATE',
      [requestId]
    );
    if (reqRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Pickup request not found.' });
    }

    const current = reqRows[0];

    if (req.user.role === 'patient') {
      if (current.patient_id !== req.user.user_id) {
        await connection.rollback();
        return res.status(403).json({ message: 'Forbidden. You can only modify your own requests.' });
      }
      if (current.status !== 'Pending') {
        await connection.rollback();
        return res.status(400).json({ message: 'Only Pending requests can be modified or cancelled.' });
      }

      const newStatus = req.body.status === 'Cancelled' ? 'Cancelled' : 'Pending';
      const newQuantity =
        req.body.quantity !== undefined ? Number(req.body.quantity) : current.quantity;
      const newPickupTime =
        req.body.pickup_time !== undefined
          ? String(req.body.pickup_time).trim()
          : current.pickup_time;
      const newPrescriptionRef =
        req.body.prescription_ref !== undefined
          ? String(req.body.prescription_ref).trim() || null
          : current.prescription_ref;
      const newNotes =
        req.body.notes !== undefined
          ? String(req.body.notes).trim() || null
          : current.notes;

      if (!Number.isInteger(newQuantity) || newQuantity <= 0) {
        await connection.rollback();
        return res.status(400).json({ message: 'Quantity must be a positive integer.' });
      }
      if (!newPickupTime) {
        await connection.rollback();
        return res.status(400).json({ message: 'Preferred pickup time is required.' });
      }

      if (newStatus === 'Pending') {
        const [medRows] = await connection.query(
          'SELECT stock_quantity FROM medicines WHERE medicine_id = ?',
          [current.medicine_id]
        );
        if (medRows.length === 0 || newQuantity > medRows[0].stock_quantity) {
          await connection.rollback();
          return res.status(400).json({ message: 'Requested quantity exceeds available stock.' });
        }
      }

      await connection.query(
        `UPDATE pickup_requests
         SET quantity = ?, pickup_time = ?, prescription_ref = ?, notes = ?, status = ?
         WHERE request_id = ?`,
        [newQuantity, newPickupTime, newPrescriptionRef, newNotes, newStatus, requestId]
      );
    } else if (req.user.role === 'pharmacist') {
      const newStatus = (req.body.status || '').trim();
      if (!VALID_STATUSES.includes(newStatus)) {
        await connection.rollback();
        return res.status(400).json({
          message: `Invalid status. Allowed: ${VALID_STATUSES.join(', ')}`
        });
      }

      const wasDeducted = DEDUCT_STATUSES.includes(current.status);
      const willDeduct = DEDUCT_STATUSES.includes(newStatus);

      // Deduct stock once when first moving into Ready for Pickup or Completed
      if (!wasDeducted && willDeduct) {
        const [medRows] = await connection.query(
          'SELECT name, stock_quantity FROM medicines WHERE medicine_id = ? FOR UPDATE',
          [current.medicine_id]
        );
        if (medRows.length === 0) {
          await connection.rollback();
          return res.status(404).json({ message: 'Associated medicine not found.' });
        }
        if (medRows[0].stock_quantity < current.quantity) {
          await connection.rollback();
          return res.status(400).json({
            message: `Insufficient stock for ${medRows[0].name}. Available: ${medRows[0].stock_quantity}.`
          });
        }
        await connection.query(
          'UPDATE medicines SET stock_quantity = stock_quantity - ? WHERE medicine_id = ?',
          [current.quantity, current.medicine_id]
        );
      }

      await connection.query('UPDATE pickup_requests SET status = ? WHERE request_id = ?', [
        newStatus,
        requestId
      ]);
    }

    await connection.commit();

    const [updated] = await pool.query('SELECT * FROM pickup_requests WHERE request_id = ?', [
      requestId
    ]);
    return res.status(200).json({
      message: 'Pickup request updated successfully.',
      request: updated[0]
    });
  } catch (err) {
    await connection.rollback();
    console.error('PATCH /api/requests/:id error:', err.message);
    return res.status(500).json({ message: 'Server error updating pickup request.' });
  } finally {
    connection.release();
  }
});

// DELETE /api/requests/:id (Patient deletes own Pending/Cancelled; Pharmacist deletes any)
router.delete('/:id', verifyToken, async (req, res) => {
  try {
    const requestId = Number(req.params.id);
    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ message: 'Invalid request ID.' });
    }

    const [rows] = await pool.query('SELECT * FROM pickup_requests WHERE request_id = ?', [
      requestId
    ]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Pickup request not found.' });
    }

    const record = rows[0];
    if (req.user.role === 'patient') {
      if (record.patient_id !== req.user.user_id) {
        return res.status(403).json({ message: 'Forbidden. You can only delete your own requests.' });
      }
      if (!['Pending', 'Cancelled'].includes(record.status)) {
        return res.status(400).json({ message: 'Only Pending or Cancelled requests can be deleted.' });
      }
    }

    await pool.query('DELETE FROM pickup_requests WHERE request_id = ?', [requestId]);
    return res.status(200).json({ message: 'Pickup request deleted successfully.' });
  } catch (err) {
    console.error('DELETE /api/requests/:id error:', err.message);
    return res.status(500).json({ message: 'Server error deleting pickup request.' });
  }
});

module.exports = router;