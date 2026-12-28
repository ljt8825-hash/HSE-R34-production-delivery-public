const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const JWT_SECRET = process.env.JWT_SECRET;
const payload = { id: 1, username: 'admin', role: 'admin', realName: '管理员', type: 'access' };
const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '12h', jwtid: crypto.randomUUID() });
console.log(token);
