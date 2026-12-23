const jwt = require('jsonwebtoken');
const db = require('../config/db');

const authMiddleware = {
  verifyToken: async (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1]; // format: "Bearer <token>"

    if (!token || token === 'demo_token') {
      return res.status(401).json({ message: 'Token otentikasi tidak ditemukan atau tidak valid' });
    }

    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      if (!decoded.tenant_id && decoded.id) {
        const [rows] = await db.query('SELECT tenant_id FROM users WHERE id = ? LIMIT 1', [decoded.id]);
        decoded.tenant_id = rows[0]?.tenant_id || 1;
      }
      req.user = decoded; // { id, role, tenant_id } nempel di req
      next();
    } catch (err) {
      return res.status(401).json({ message: 'Sesi atau token otentikasi telah kedaluwarsa' });
    }
  },

  // Dipake gini: authorizeRole('manager') atau authorizeRole('manager', 'staf')
  authorizeRole: (...allowedRoles) => {
    return (req, res, next) => {
      const userRole = req.user?.role;
      if (!userRole || !allowedRoles.includes(userRole)) {
        return res.status(403).json({ message: 'Akses ditolak untuk role ini' });
      }
      next();
    };
  },
};

module.exports = authMiddleware;