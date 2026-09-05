// Akses Firestore untuk profil user (koleksi "users"). Terhubung ke: controllers/userController.js
const { db } = require('../firebase');

const USERS_COLLECTION = 'users';

// Ambil profil user by uid, null kalau belum onboarding.
const getUserProfile = async (uid) => {
  const docRef = db.collection(USERS_COLLECTION).doc(uid);
  const docSnap = await docRef.get();

  if (!docSnap.exists) {
    return null;
  }

  return docSnap.data();
};

// Buat/update profil user (merge:true supaya field lain tidak hilang).
const setUserProfile = async (uid, { namaWarung, email }) => {
  const docRef = db.collection(USERS_COLLECTION).doc(uid);

  const profileData = {
    uid,
    namaWarung,
    email,
    updatedAt: new Date().toISOString(),
  };

  await docRef.set(profileData, { merge: true });

  return profileData;
};

module.exports = {
  getUserProfile,
  setUserProfile,
};
