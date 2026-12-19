// Menyalurkan token akun uji ke proses lokal melalui pipe privat.
const { admin } = require('./firebase');
const https = require('https');

const apiKey = process.env.FIREBASE_WEB_API_KEY;
const uid = process.env.TEST_FIREBASE_UID;
if (!apiKey || !uid || process.env.NODE_ENV === 'production' || process.stdout.isTTY) {
  throw new Error('Hanya untuk tes lokal. Tentukan FIREBASE_WEB_API_KEY dan TEST_FIREBASE_UID lalu gunakan pipe privat.');
}

async function generateToken() {
  try {
    const customToken = await admin.auth().createCustomToken(uid);
    
    const postData = JSON.stringify({
      token: customToken,
      returnSecureToken: true
    });

    const options = {
      hostname: 'identitytoolkit.googleapis.com',
      port: 443,
      path: `/v1/accounts:signInWithCustomToken?key=${apiKey}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });

      res.on('end', () => {
        const responseObj = JSON.parse(data);
        if (responseObj.idToken) {
          process.stdout.write(responseObj.idToken);
        } else {
          console.error("Gagal mendapatkan ID token:", responseObj.error?.code);
        }
      });
    });

    req.on('error', (e) => {
      console.error(`Error: ${e.message}`);
    });

    req.write(postData);
    req.end();
  } catch (error) {
    console.error("Error generating custom token:", error.code);
  }
}

generateToken();
