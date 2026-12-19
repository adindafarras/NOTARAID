// Menginisialisasi Firebase Admin untuk akses Firestore backend.
const admin = require('firebase-admin');
const serviceAccount = require('./serviceAccountKey.json');

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

const db = admin.firestore();
db.settings({ preferRest: true });

const storage = admin.storage();

console.log("Firebase Admin SDK Connected Successfully!");

module.exports = { db, storage, admin };