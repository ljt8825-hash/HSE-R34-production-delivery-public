const fs = require('fs');
const login = JSON.parse(fs.readFileSync('F:/hse-sprint11/evidence/wp-c-pc/login-admin.json', 'utf8'));
const token = login.data ? login.data.accessToken : login.accessToken;
console.log('token len', token.length, 'head', token.slice(0, 16));
const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString('utf8'));
console.log('payload', JSON.stringify(payload));
