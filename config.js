// Firebase project settings. These values are safe to publish: access is
// controlled by the Firestore security rules (firestore.rules), not by this key.
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyALCllmBGPtZtwd_GJ3u5oQhV6gDZ9R1dA",
  authDomain: "lissabon-reisassistent.firebaseapp.com",
  projectId: "lissabon-reisassistent",
  storageBucket: "lissabon-reisassistent.firebasestorage.app",
  messagingSenderId: "897901032653",
  appId: "1:897901032653:web:9db19bf8385d7d7f736584"
};

// Reisassistent (Gemini via Firebase AI Logic). Laat recaptchaKey op PLAK staan om de assistent uit te zetten.
window.AI_SETTINGS = {
  // João staat uit (12 dec 2026). Terugzetten: vervang PLAK door 6LeVqkUuAAAAAODsF8NhpL5U9ntoB4fEnRfSkJG9
  recaptchaKey: "PLAK",
  model: "gemini-3.8-flash"
};
