// Capa de datos: Firebase (real, compartido) o localStorage (modo demo).
// Colección "brackets": documentos {kind: 'group', number, results, tiebreak} y {kind: 'knockout', seeds, results}.
// La pertenencia a un grupo vive en teams/{id}.bracketId.
import { firebaseConfig } from './firebase-config.js';

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
const DEFAULT_CONFIG = { name: 'Campeonato de Cuarenta', registrationOpen: true, started: false };

export async function createStore() {
  const demo = new URLSearchParams(location.search).has('demo');
  return firebaseConfig && !demo ? firebaseStore(firebaseConfig) : demoStore();
}

// ---------- Modo demo ----------
function demoStore() {
  const KEY = 'cuarenta-demo-v2';
  const load = () => JSON.parse(localStorage.getItem(KEY) || 'null') || { config: { ...DEFAULT_CONFIG }, teams: [], brackets: [] };
  let data = load();
  let admin = false;
  const subs = new Set();
  const authSubs = new Set();
  const save = () => { localStorage.setItem(KEY, JSON.stringify(data)); subs.forEach((cb) => cb(structuredClone(data))); };
  const id = () => Math.random().toString(36).slice(2, 10);
  const bracket = (bid) => data.brackets.find((x) => x.id === bid);
  window.addEventListener('storage', (e) => { if (e.key === KEY) { data = load(); subs.forEach((cb) => cb(structuredClone(data))); } });
  const authEmit = () => authSubs.forEach((cb) => cb({ user: admin ? { email: 'admin@demo' } : null, isAdmin: admin }));

  return {
    demo: true,
    subscribe(cb) { subs.add(cb); cb(structuredClone(data)); return () => subs.delete(cb); },
    onAuth(cb) { authSubs.add(cb); authEmit(); },
    async login() { admin = true; authEmit(); },
    async logout() { admin = false; authEmit(); },
    async registerTeam(t) {
      if (data.config.registrationOpen === false) throw new Error('Las inscripciones están cerradas.');
      data.teams.push({ id: id(), ...t, bracketId: null, createdAt: Date.now() }); save();
    },
    async deleteTeam(teamId) { data.teams = data.teams.filter((t) => t.id !== teamId); save(); },
    async updateConfig(patch) { Object.assign(data.config, patch); save(); },
    async createGroups(groups, configPatch) {
      for (const g of groups) {
        const bid = g.existingId || id();
        if (!g.existingId) data.brackets.push({ id: bid, kind: 'group', number: g.number, results: {}, createdAt: Date.now() });
        data.teams.forEach((t) => { if (g.teamIds.includes(t.id)) t.bracketId = bid; });
      }
      if (configPatch) Object.assign(data.config, configPatch);
      save();
    },
    async createKnockout(seeds) { data.brackets.push({ id: id(), kind: 'knockout', seeds, results: {}, createdAt: Date.now() }); save(); },
    async moveTeam(teamId, groupId) { const t = data.teams.find((x) => x.id === teamId); t.bracketId = groupId; save(); },
    async setScore(bracketId, key, score) {
      const b = bracket(bracketId);
      if (score) b.results[key] = score; else delete b.results[key];
      save();
    },
    async updateBracket(bracketId, patch) { Object.assign(bracket(bracketId), patch); save(); },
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

  const state = { config: { ...DEFAULT_CONFIG }, teams: [], brackets: [] };
  const subs = new Set();
  const emit = () => subs.forEach((cb) => cb(structuredClone(state)));
  const ts = (v) => (v && v.toMillis ? v.toMillis() : v || 0);
  const tRef = (id) => fs.doc(db, 'teams', id);
  const bRef = (id) => fs.doc(db, 'brackets', id);

  fs.onSnapshot(fs.doc(db, 'config', 'main'), (s) => { if (s.exists()) state.config = { ...DEFAULT_CONFIG, ...s.data() }; emit(); });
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
    async deleteTeam(id) { await fs.deleteDoc(tRef(id)); },
    async updateConfig(patch) { await fs.setDoc(fs.doc(db, 'config', 'main'), patch, { merge: true }); },
    async createGroups(groups, configPatch) {
      const batch = fs.writeBatch(db);
      for (const g of groups) {
        const ref = g.existingId ? bRef(g.existingId) : fs.doc(fs.collection(db, 'brackets'));
        if (!g.existingId) batch.set(ref, { kind: 'group', number: g.number, results: {}, createdAt: fs.serverTimestamp() });
        g.teamIds.forEach((id) => batch.update(tRef(id), { bracketId: ref.id }));
      }
      if (configPatch) batch.set(fs.doc(db, 'config', 'main'), configPatch, { merge: true });
      await batch.commit();
    },
    async createKnockout(seeds) {
      await fs.addDoc(fs.collection(db, 'brackets'), { kind: 'knockout', seeds, results: {}, createdAt: fs.serverTimestamp() });
    },
    async moveTeam(teamId, groupId) { await fs.updateDoc(tRef(teamId), { bracketId: groupId }); },
    async setScore(bracketId, key, score) {
      await fs.updateDoc(bRef(bracketId), { [`results.${key}`]: score || fs.deleteField() });
    },
    async updateBracket(bracketId, patch) { await fs.updateDoc(bRef(bracketId), patch); },
    async deleteBracket(bracketId) {
      const batch = fs.writeBatch(db);
      batch.delete(bRef(bracketId));
      state.teams.filter((t) => t.bracketId === bracketId).forEach((t) => batch.update(tRef(t.id), { bracketId: null }));
      await batch.commit();
    },
    async addAdmin(email) { await fs.setDoc(fs.doc(db, 'admins', email.trim().toLowerCase()), { addedAt: fs.serverTimestamp() }); },
    async listAdmins() { const s = await fs.getDocs(fs.collection(db, 'admins')); return s.docs.map((d) => d.id); },
    async removeAdmin(email) { await fs.deleteDoc(fs.doc(db, 'admins', email)); },
    async resetAll() {
      // Borra parejas, grupos y fase final; vuelve a "inscripciones abiertas, sin Start". Conserva admins y nombre.
      const batch = fs.writeBatch(db);
      state.teams.forEach((t) => batch.delete(tRef(t.id)));
      state.brackets.forEach((b) => batch.delete(bRef(b.id)));
      batch.set(fs.doc(db, 'config', 'main'), { started: false, registrationOpen: true }, { merge: true });
      await batch.commit();
    },
  };
}
