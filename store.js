// Capa de datos: Firebase (real, compartido) o localStorage (modo demo).
import { firebaseConfig } from './firebase-config.js';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';

export async function createStore() {
  return firebaseConfig ? firebaseStore(firebaseConfig) : demoStore();
}

// ---------- Modo demo ----------
function demoStore() {
  const KEY = 'cuarenta-demo-v1';
  const load = () => JSON.parse(localStorage.getItem(KEY) || 'null') || { config: { name: 'Campeonato de Cuarenta', registrationOpen: true, started: false }, teams: [], brackets: [] };
  let data = load();
  let admin = false;
  const subs = new Set();
  const authSubs = new Set();
  const save = () => { localStorage.setItem(KEY, JSON.stringify(data)); subs.forEach((cb) => cb(structuredClone(data))); };
  const id = () => Math.random().toString(36).slice(2, 10);
  window.addEventListener('storage', (e) => { if (e.key === KEY) { data = load(); subs.forEach((cb) => cb(structuredClone(data))); } });

  return {
    demo: true,
    subscribe(cb) { subs.add(cb); cb(structuredClone(data)); return () => subs.delete(cb); },
    onAuth(cb) { authSubs.add(cb); cb({ user: admin ? { email: 'admin@demo' } : null, isAdmin: admin }); },
    async login() { admin = true; authSubs.forEach((cb) => cb({ user: { email: 'admin@demo' }, isAdmin: true })); },
    async logout() { admin = false; authSubs.forEach((cb) => cb({ user: null, isAdmin: false })); },
    async registerTeam(t) {
      if (data.config.registrationOpen === false) throw new Error('Las inscripciones están cerradas.');
      data.teams.push({ id: id(), ...t, bracketId: null, createdAt: Date.now() }); save();
    },
    async deleteTeam(teamId) { data.teams = data.teams.filter((t) => t.id !== teamId); save(); },
    async updateConfig(patch) { Object.assign(data.config, patch); save(); },
    async createBracket(b, teamIds, configPatch) {
      const bid = id();
      data.brackets.push({ id: bid, ...b, results: {}, createdAt: Date.now() });
      data.teams.forEach((t) => { if (teamIds.includes(t.id)) t.bracketId = bid; });
      if (configPatch) Object.assign(data.config, configPatch);
      save();
    },
    async setResult(bracketId, matchId, winner) {
      const b = data.brackets.find((x) => x.id === bracketId);
      if (winner) b.results[matchId] = winner; else delete b.results[matchId];
      save();
    },
    async deleteBracket(bracketId) {
      data.brackets = data.brackets.filter((b) => b.id !== bracketId);
      data.teams.forEach((t) => { if (t.bracketId === bracketId) t.bracketId = null; });
      save();
    },
    async addAdmin() { throw new Error('En modo demo no hay administradores reales.'); },
    async listAdmins() { return []; },
    async removeAdmin() {},
    async resetAll() { localStorage.removeItem(KEY); data = load(); save(); },
  };
}

// ---------- Firebase ----------
async function firebaseStore(config) {
  const { initializeApp } = await import(FB + 'firebase-app.js');
  const fs = await import(FB + 'firebase-firestore.js');
  const au = await import(FB + 'firebase-auth.js');
  const app = initializeApp(config);
  const db = fs.getFirestore(app);
  const auth = au.getAuth(app);

  const state = { config: { name: 'Campeonato de Cuarenta', registrationOpen: true, started: false }, teams: [], brackets: [] };
  const subs = new Set();
  const emit = () => subs.forEach((cb) => cb(structuredClone(state)));
  const ts = (v) => (v && v.toMillis ? v.toMillis() : v || 0);

  fs.onSnapshot(fs.doc(db, 'config', 'main'), (s) => { if (s.exists()) state.config = { ...state.config, ...s.data() }; emit(); });
  fs.onSnapshot(fs.collection(db, 'teams'), (s) => { state.teams = s.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) })); emit(); });
  fs.onSnapshot(fs.collection(db, 'brackets'), (s) => { state.brackets = s.docs.map((d) => ({ id: d.id, ...d.data(), createdAt: ts(d.data().createdAt) })); emit(); });

  let authState = { user: null, isAdmin: false };
  const authSubs = new Set();
  au.onAuthStateChanged(auth, async (user) => {
    let isAdmin = false;
    if (user) {
      const ref = fs.doc(db, 'admins', user.email.toLowerCase());
      try {
        const snap = await fs.getDoc(ref);
        isAdmin = snap.exists();
        if (!isAdmin) {
          // El dueño (correo puesto en las reglas) se registra solo la primera vez.
          await fs.setDoc(ref, { addedAt: fs.serverTimestamp(), owner: true });
          isAdmin = true;
        }
      } catch { isAdmin = false; }
    }
    authState = { user, isAdmin };
    authSubs.forEach((cb) => cb(authState));
  });

  return {
    demo: false,
    subscribe(cb) { subs.add(cb); cb(structuredClone(state)); return () => subs.delete(cb); },
    onAuth(cb) { authSubs.add(cb); cb(authState); },
    async login() { await au.signInWithPopup(auth, new au.GoogleAuthProvider()); },
    async logout() { await au.signOut(auth); },
    async registerTeam(t) {
      await fs.addDoc(fs.collection(db, 'teams'), { ...t, bracketId: null, createdAt: fs.serverTimestamp() });
    },
    async deleteTeam(id) { await fs.deleteDoc(fs.doc(db, 'teams', id)); },
    async updateConfig(patch) { await fs.setDoc(fs.doc(db, 'config', 'main'), patch, { merge: true }); },
    async createBracket(b, teamIds, configPatch) {
      const batch = fs.writeBatch(db);
      const ref = fs.doc(fs.collection(db, 'brackets'));
      batch.set(ref, { ...b, results: {}, createdAt: fs.serverTimestamp() });
      teamIds.forEach((id) => batch.update(fs.doc(db, 'teams', id), { bracketId: ref.id }));
      if (configPatch) batch.set(fs.doc(db, 'config', 'main'), configPatch, { merge: true });
      await batch.commit();
    },
    async setResult(bracketId, matchId, winner) {
      await fs.updateDoc(fs.doc(db, 'brackets', bracketId), { [`results.${matchId}`]: winner || fs.deleteField() });
    },
    async deleteBracket(bracketId) {
      const batch = fs.writeBatch(db);
      batch.delete(fs.doc(db, 'brackets', bracketId));
      state.teams.filter((t) => t.bracketId === bracketId).forEach((t) => batch.update(fs.doc(db, 'teams', t.id), { bracketId: null }));
      await batch.commit();
    },
    async addAdmin(email) { await fs.setDoc(fs.doc(db, 'admins', email.trim().toLowerCase()), { addedAt: fs.serverTimestamp() }); },
    async listAdmins() { const s = await fs.getDocs(fs.collection(db, 'admins')); return s.docs.map((d) => d.id); },
    async removeAdmin(email) { await fs.deleteDoc(fs.doc(db, 'admins', email)); },
    async resetAll() { throw new Error('Para borrar todo en modo real, usa la consola de Firebase.'); },
  };
}
