const fs = require('fs');
const envConfig = fs.readFileSync('../ELMS-backend/.env', 'utf8').split('\n').forEach(line => {
    let [k, v] = line.split('=');
    if (k && v) process.env[k.trim()] = v.trim();
});
const pool = require('../ELMS-backend/src/config/db');

pool.query("SELECT email, phone_number, recovery_email FROM users LIMIT 3;")
    .then(res => { console.log("DB DATA:", res.rows); process.exit(0); })
    .catch(e => { console.log(e); process.exit(1); });
