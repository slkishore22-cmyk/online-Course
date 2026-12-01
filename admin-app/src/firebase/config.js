import { initializeApp } from 'firebase/app'
import { getAnalytics, isSupported } from 'firebase/analytics'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

export const firebaseConfig = {
  apiKey: 'AIzaSyCkFjMGssr5O3DW3_Ei1phGJaW_1rpjPTk',
  authDomain: 'course-de728.firebaseapp.com',
  projectId: 'course-de728',
  storageBucket: 'course-de728.firebasestorage.app',
  messagingSenderId: '842775168590',
  appId: '1:842775168590:web:277c4c3266fa7c78c6651f',
  measurementId: 'G-7HMTVKS0SM',
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)
export const db = getFirestore(app)

export let analytics = null
isSupported()
  .then((supported) => {
    if (supported) {
      analytics = getAnalytics(app)
    }
  })
  .catch(() => {
    // Ignore analytics errors in restricted browsers or ad-blockers
  })
