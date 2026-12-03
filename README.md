# Campeonato de Cuarenta 🃏

App web para gestionar un campeonato privado de **Cuarenta** por parejas, en **eliminación doble**.

- **Todos** pueden ver los cuadros, las partidas por jugar y el estado de cada pareja.
- **Los jugadores** inscriben su pareja (nombre + 2 jugadores).
- **Solo los administradores** dan Start, registran quién ganó cada partida y pueden deshacer un resultado.
- Al dar **Start** (el sábado) las parejas inscritas se sortean **al azar** en un cuadro de eliminación doble.
  Los "byes" (cuando el número de parejas no es potencia de 2) también se reparten por sorteo.
- Las inscripciones **siguen abiertas** después del Start. Con las parejas que lleguen tarde, el admin sortea un
  **cuadro adicional**, también en eliminación doble.
- Si hay más de un cuadro, los ganadores de cada cuadro juegan la **Final de campeones** (eliminación doble).
- Eliminación doble: una pareja queda fuera con **2 derrotas**. La gran final tiene desempate si gana la pareja
  que viene del cuadro de perdedores.

Es una página estática (HTML + JS, sin compilar) publicada con GitHub Pages. Los datos compartidos viven en
**Firebase** (gratis). Sin Firebase configurado, la app corre en **modo demo** (datos solo en tu navegador).

## Puesta en marcha (una sola vez, ~10 minutos)

1. **Crear el proyecto en Firebase**: entra a <https://console.firebase.google.com>, *Agregar proyecto*
   (puedes desactivar Google Analytics).
2. **Registrar la app web**: en el proyecto, ícono `</>` → ponle un nombre → copia el objeto `firebaseConfig`
   y pégalo en [`firebase-config.js`](firebase-config.js) en lugar de `null`.
3. **Base de datos**: menú *Firestore Database* → *Crear base de datos* → modo **producción** → región cercana
   (ej. `southamerica-east1` o `us-east1`).
4. **Reglas**: en Firestore → pestaña *Reglas*, pega el contenido de [`firestore.rules`](firestore.rules),
   cambia `TU_CORREO@gmail.com` por **tu** correo de Google y pulsa *Publicar*.
5. **Inicio de sesión**: menú *Authentication* → *Comenzar* → proveedor **Google** → habilitar.
   En *Authentication → Configuración → Dominios autorizados* agrega `TU-USUARIO.github.io`.
6. Sube el cambio de `firebase-config.js` a GitHub. En 1–2 minutos la URL pública ya usa los datos reales.
7. Entra a la URL → pestaña **Admin** → *Entrar con Google* con el correo que pusiste en las reglas.
   Desde ahí puedes agregar más administradores por correo.

> La clave `apiKey` de Firebase no es secreta: la seguridad la dan las reglas de Firestore.

## Uso el día del campeonato

1. Comparte la URL; cada pareja se inscribe en **Inscribir pareja**.
2. El sábado, en **Admin**, pulsa **▶ Start**. Se sortean los cuadros.
3. En **Cuadros → Partidas por jugar**, el admin toca la pareja que **ganó** cada partida y confirma.
4. Si llegan parejas tarde, se inscriben normalmente; en Admin aparece **Sortear cuadro adicional**.
5. Cuando todos los cuadros tengan ganador, el admin sortea la **Final de campeones**.

Errores: *deshacer* (en una partida, mientras la siguiente no se haya jugado) o *Anular cuadro*
(si el cuadro aún no tiene resultados; sus parejas vuelven a la lista de espera).

## Archivos

| Archivo | Qué hace |
|---|---|
| `bracket.js` | Lógica de eliminación doble (estructura, byes, avance, campeón) |
| `store.js` | Datos: Firebase o modo demo (localStorage) |
| `app.js` | Interfaz |
| `firestore.rules` | Quién puede leer/escribir |
| `test/bracket.test.mjs` | Simula miles de torneos de 1 a 64 parejas (`node test/bracket.test.mjs`) |
