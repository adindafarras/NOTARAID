const { admin } = require('./firebase');
const https = require('https');

const apiKey = "AIzaSyAWXPRdlSFpjwNVh4gOKmDfD7isqnbg_cU";
const uid = "test-user-123";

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
          console.log("\n=================== FIREBASE ID TOKEN ===================");
          console.log(responseObj.idToken);
          console.log("=========================================================\n");
        } else {
          console.error("Gagal mendapatkan ID token:", responseObj);
        }
      });
    });

    req.on('error', (e) => {
      console.error(`Error: ${e.message}`);
    });

    req.write(postData);
    req.end();
  } catch (error) {
    console.error("Error generating custom token:", error);
  }
}

generateToken();
