require('dotenv').config({ path: '../ELMS-backend/.env' });
const pool = require('../ELMS-backend/src/config/db');

async function checkAndAddColumns() {
    try {
        console.log("Checking columns...");
        const res = await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name = 'users';");
        const columns = res.rows.map(r => r.column_name);
        console.log("Existing columns:", columns);

        if (!columns.includes('phone_number')) {
            console.log("Adding phone_number...");
            await pool.query("ALTER TABLE users ADD COLUMN phone_number VARCHAR(20);");
        }
        if (!columns.includes('recovery_email')) {
            console.log("Adding recovery_email...");
            await pool.query("ALTER TABLE users ADD COLUMN recovery_email VARCHAR(255);");
        }
        console.log("Done checking and adding columns.");
        process.exit(0);
    } catch (e) {
        console.error(e);
        process.exit(1);
    }
}

checkAndAddColumns();
