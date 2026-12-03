# Campeonato de Cuarenta 🃏

App web para gestionar un campeonato privado de **Cuarenta** por parejas.

**Formato**
- **Fase de grupos**: al dar **Start** (el sábado) las parejas inscritas se sortean **al azar en grupos de 4**.
  Dentro de cada grupo juegan **todos contra todos** y **pasa 1 pareja**: la de más juegos ganados; si empatan,
  la de mejor diferencia de tantos y luego la de más tantos a favor. Si aun así hay empate, el admin elige quién pasa.
- **Fase final**: los ganadores de grupo se sortean en **eliminación simple** (semifinales y final; si no son
  potencia de 2, algunas parejas pasan directo).
- **Resultados**: cada juego se juega **al mejor de 3 mesas**. Los admins registran solo el puntaje de la
  **última mesa** (la que definió al ganador), de **0 a 40** por pareja. Ese puntaje es el que cuenta para los tantos.
- **Atrasados**: pueden inscribirse después del Start y quedan "en espera". El admin las asigna al azar
  (primero completa los grupos de menos de 4, luego arma grupos nuevos) o las mueve a mano.
  Lo estándar son 4 parejas, pero el admin puede dejar grupos de **3 o 5**.
- **Todos** pueden ver grupos, tablas y fase final; **solo los admins** cambian datos.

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
2. El sábado, en **Admin**, pulsa **▶ Start**. Se sortean los grupos de 4.
3. En **Grupos**, el admin escribe el puntaje de la última mesa de cada juego (0 a 40) y pulsa *Guardar*.
4. Si llegan parejas tarde, se inscriben normalmente; en **Admin** se asignan al azar o se mueven a mano.
5. Cuando todos los grupos tengan ganador, en **Admin** se sortea la **fase final** y los resultados se cargan en **Final**.

Errores: ✕ junto a un resultado lo borra; *Deshacer sorteo de grupos* (mientras no haya resultados);
*Anular sorteo de la fase final* (mientras no tenga resultados). Para probar sin tocar los datos reales,
abre la URL con `?demo` al final.

## Archivos

| Archivo | Qué hace |
|---|---|
| `tournament.js` | Lógica: grupos, calendario todos contra todos, tabla, fase final |
| `store.js` | Datos: Firebase o modo demo (localStorage) |
| `app.js` | Interfaz |
| `firestore.rules` | Quién puede leer/escribir |
| `test/tournament.test.mjs` | Pruebas de grupos, desempates y fase final (`node test/tournament.test.mjs`) |

## Créditos

Bandera de Quito: [Wikimedia Commons, "Flag of Quito.svg"](https://commons.wikimedia.org/wiki/File:Flag_of_Quito.svg), dominio público.
