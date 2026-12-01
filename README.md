# OrganizaT — prototipo web

Aplicación web adaptable a móvil para organizar eventos. Incluye una API Node.js sin dependencias externas para crear enlaces de invitación y guardar confirmaciones de asistencia entre dispositivos.

## Requisitos

- Node.js 16 o posterior

## Ejecutar en local

Desde esta carpeta:

```powershell
npm start
```

Abre `http://localhost:3000`. Las invitaciones solo funcionan cuando la aplicación se sirve desde este servidor; abrir `index.html` directamente permite explorar la demo local, pero no crear enlaces que otros dispositivos puedan usar.

## Invitaciones por WhatsApp

1. Crea o selecciona un evento y pulsa «Compartir invitación».
2. OrganizaT crea un enlace privado para ese evento.
3. Pulsa «Enviar por WhatsApp», elige el grupo o los contactos y envía el mensaje preparado.
4. Cada invitado abre el enlace, escribe su nombre y confirma que se une. La lista de asistentes se actualiza en el evento del organizador.

WhatsApp no envía mensajes automáticamente: la persona organizadora siempre elige el chat y confirma el envío. El enlace funciona como invitación; cualquiera que lo reciba puede unirse mientras haya aforo.

## Publicar para invitados

El servidor y la API deben estar disponibles en una URL pública con HTTPS para que funcionen los enlaces desde los móviles de los invitados. En el servidor, configura `PUBLIC_APP_URL` con el origen público y `HOST=0.0.0.0`, y ejecuta `npm start`. Por ejemplo:

```powershell
$env:PUBLIC_APP_URL = "https://eventos.ejemplo.com"
$env:HOST = "0.0.0.0"
npm start
```

Configura el proxy o plataforma de alojamiento para enviar tanto la web como las rutas `/api/` al proceso Node.js. En local, los eventos se almacenan en `data/invitations.json`; esa carpeta está excluida de Git. Para producción, configura `DATABASE_URL` con la cadena de conexión de PostgreSQL y OrganizaT creará la tabla `invitation_events` automáticamente. Puedes desactivar SSL solo en una base local con `DATABASE_SSL=false`.

Ejemplo de configuración de producción:

```powershell
$env:DATABASE_URL = "postgresql://usuario:contraseña@servidor:5432/organizat"
$env:PUBLIC_APP_URL = "https://eventos.ejemplo.com"
$env:HOST = "0.0.0.0"
npm start
```

### Seguridad de las tablas PostgreSQL (RLS)

La aplicación accede a PostgreSQL únicamente desde el servidor de Node mediante `DATABASE_URL`; no utiliza PostgREST para consultar tablas desde el navegador. En cada arranque, después de crear las tablas, aplica de forma transaccional e idempotente [sql/enable-rls.sql](./sql/enable-rls.sql): activa RLS en las cinco tablas internas y revoca su acceso directo para `PUBLIC`, `anon` y `authenticated`. No crea políticas que permitan leer sesiones, contraseñas o eventos desde la API pública.

La conexión de Node debe ser propietaria de estas tablas o disponer de `BYPASSRLS` (como la conexión administrativa de Supabase). No configures `DATABASE_URL` con un rol público de PostgREST. Si falla la configuración, `/api/health` devuelve 503 y la API permanece bloqueada; la aplicación no continúa en un estado inseguro.

Para proteger una base ya desplegada sin esperar al siguiente reinicio, ejecuta el archivo SQL completo en el SQL Editor de tu proyecto Supabase como propietario/administrador. Este paso modifica solo las tablas de OrganizaT. Después comprueba que `rowsecurity` es `true` en las cinco tablas y vuelve a ejecutar Security Advisor:

```sql
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN ('organizers', 'organizer_sessions', 'password_reset_codes', 'invitation_events', 'push_subscriptions');
```

### Recuperación de contraseña

La pantalla de inicio de sesión incluye «¿Has olvidado tu contraseña?». El servidor genera un código de 6 cifras válido durante 10 minutos, lo almacena de forma hasheada y lo envía mediante Resend. Para activarlo en producción configura `RESEND_API_KEY` y `EMAIL_FROM`; el dominio de `EMAIL_FROM` debe estar verificado en Resend.

## Notificaciones y disponibilidad del servidor

Las notificaciones push necesitan una URL pública con HTTPS, PostgreSQL y las claves VAPID configuradas en el servidor (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y opcionalmente `VAPID_SUBJECT`). Cada persona debe permitir los avisos en su navegador; en iPhone/iPad debe abrir la web en Safari, añadirla a la pantalla de inicio y activar los avisos de la aplicación instalada.

El proceso de Node debe estar ejecutándose para responder a la API y enviar avisos. En el [render.yaml](./render.yaml) incluido el servicio está configurado con el plan gratuito de Render, que puede suspenderse tras un periodo sin tráfico; al volver a entrar suele arrancar de nuevo, pero puede haber unos segundos de espera y durante la suspensión no se pueden enviar avisos. Para evitarlo, cambia el servicio a un plan de Render que mantenga la instancia activa o usa otro alojamiento con proceso siempre encendido. La base de datos PostgreSQL debe permanecer activa en cualquier caso.

## Probar

```powershell
npm test
```

## Cuentas y eventos

### Gastos y reparto familiar

Los participantes confirmados pueden registrar sus propios tickets. El organizador también puede registrar un pago a nombre de otro asistente confirmado. La aplicación espera la confirmación del servidor antes de anunciar que se ha guardado un ticket; si falla, conserva el formulario para reintentarlo.

En **Gastos**, pulsa **Mi grupo**, uno de tus tickets o tu balance para consultar la cuota familiar, lo adelantado y el saldo. Puedes repartir la cuota entre todos los adultos y niños, hacer que los adultos cubran a los niños o introducir importes personalizados. El reparto se calcula en céntimos y la suma debe coincidir con la cuota del grupo.

El reparto interno es una ayuda privada guardada **solo en ese navegador/dispositivo**. No cambia las cuentas generales del evento ni envía notificaciones. Los tickets y las cuentas generales sí se guardan en el servidor. Los grupos con saldo cero se muestran como **Saldado**.

Las acciones propias se consideran leídas y no envían push al autor. Las credenciales de otros asistentes y del organizador no deben aparecer en las respuestas públicas de novedades, chat, fotos ni gastos.

Con `DATABASE_URL` configurado, OrganizaT crea automáticamente las tablas `organizers`, `organizer_sessions` e `invitation_events`. La pantalla principal requiere una cuenta de organizador: puedes registrarte desde la aplicación, iniciar sesión y recuperar tus eventos desde otro navegador o dispositivo. Las contraseñas se guardan como hashes `scrypt` y la sesión se mantiene mediante una cookie HttpOnly.

Los invitados no necesitan cuenta: siguen accediendo mediante el enlace `/join/...` y pueden confirmar su asistencia. Las invitaciones, tareas, votaciones y gastos del evento se guardan en PostgreSQL.

Para probarlo desde cero:

1. Configura `DATABASE_URL` y `DATABASE_SSL=true` en la misma sesión de PowerShell.
2. Ejecuta `npm start`.
3. Abre `http://localhost:3000`, pulsa «Regístrate» y crea una cuenta.
4. Crea un evento; se guardará automáticamente en Supabase.
5. Cierra el navegador, vuelve a abrir la aplicación o entra desde otro dispositivo y utiliza «Inicia sesión».

También puedes copiar `.env.example` como `.env` y completar `DATABASE_URL`. El archivo `.env` está excluido de Git y nunca debes subirlo porque contiene la contraseña de la base de datos.

Puedes comprobar la conexión publicada abriendo `https://TU-DOMINIO/api/health`. Debe responder `{"ok":true,"database":"postgresql","authentication":true}`. Si devuelve `json`, el hosting todavía no tiene configurada `DATABASE_URL`.

## Publicar la aplicación completa

GitHub Pages solo sirve `index.html`, `app.js` y `styles.css`; no ejecuta `server.js`, por lo que no puede ofrecer registro, login ni persistencia. Para una publicación funcional usa un servicio Node, por ejemplo Render. El archivo `render.yaml` ya incluye el comando de instalación y arranque. Al crear el servicio, configura `DATABASE_URL`, `DATABASE_SSL=true` y `PUBLIC_APP_URL` con la URL pública que te asigne el servicio. Después de cada cambio, vuelve a desplegar el servicio Node.
