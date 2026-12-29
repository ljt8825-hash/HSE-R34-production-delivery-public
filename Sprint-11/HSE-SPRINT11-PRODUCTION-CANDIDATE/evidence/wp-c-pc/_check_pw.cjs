const bcrypt = require('F:/hse-sprint11/worktrees/wp-c-pc/server/node_modules/bcryptjs');
const H = {
  admin: '$2b$10$iiRdJFl7xIHAH7Bumv/D1OtcwBj1rBWmd15ba60smBGj5L5twMnoK',
  sa: '$2b$10$dRIFOL3oFCy.Z2uzQIH7.u1mvEQNuOgcvjoGy7EWOnl8oho40lV46',
  sm: '$2b$10$FHfBfgXiwcLubfEgGIhve.TrILXZkblNGpS6WCLe4mJtQmlfH3hlC',
};
const candidates = ['admin123','123456','12345678','password','Admin123','admin1234','111111','000000','123456789','admin','hse123456','test1234','1234567890','qwerty','123123','abc123','Admin@123','admin@123','Hse123456','1qaz2wsx','sprint10','123456a','12345678a'];
for (const [k, h] of Object.entries(H)) {
  for (const p of candidates) {
    if (bcrypt.compareSync(p, h)) console.log(k, 'MATCH:', p);
  }
}
console.log('done');
