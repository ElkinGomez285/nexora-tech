# NEXORA TECH

Tienda React + Vite con catálogo de productos, carrito, WhatsApp, PDF y panel administrativo con Supabase Auth/RLS.

## Ejecutar localmente

PowerShell bloquea `npm.ps1` en algunas instalaciones de Windows. Usa el ejecutable `.cmd`:

```powershell
cd nexora-tech
npm.cmd install
npm.cmd run dev
```

Abre la dirección de Vite, normalmente `http://localhost:5173`.

Si aparece `ERR_CONNECTION_REFUSED`, el servidor no está encendido o se cerró la terminal. Vuelve a ejecutar `npm.cmd run dev` en la carpeta del proyecto y deja esa terminal abierta. Una dirección `localhost` solo funciona en tu computadora; para compartirla con clientes, publica con GitHub Pages siguiendo los pasos de abajo.

## Productos e imágenes

- Los datos de respaldo están en `src/data/products.js`.
- Las imágenes se guardan en `public/assets`.
- El panel permite cambiar nombre, precio, descripción, categoría, ruta de imagen, regalo y visibilidad.
- Para subir una nueva foto, agrégala a `public/assets` y luego copia su ruta, por ejemplo `/assets/foto.jpeg`, en el panel.

## Supabase y administrador seguro

El panel no contiene un usuario ni contraseña predeterminados. No uses `admin/admin12345`: una contraseña embebida en el frontend sería pública y no protegería el panel.

1. Crea un proyecto Supabase.
2. En **SQL Editor**, ejecuta `supabase/schema.sql`. Si ya lo habías ejecutado anteriormente, vuelve a ejecutar esta versión para añadir los resúmenes de productos y las métricas anónimas.
3. En **Authentication → Users**, crea una cuenta con tu correo y una contraseña fuerte. Desactiva los registros públicos.
4. Copia el UUID de esa cuenta y, desde SQL Editor, otórgale el rol:

   ```sql
   insert into public.admin_users (user_id)
   values ('UUID-DE-TU-USUARIO');
   ```

5. Copia `.env.example` a `.env.local` y completa `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` con los datos del proyecto.
6. Para GitHub Actions, añade esos mismos valores como secrets `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` en el repositorio. La clave anon/publishable se usa en el navegador; nunca expongas `service_role`.
7. El catálogo del sitio consulta los productos públicos. Pedidos con consentimiento de recordatorio se guardan en Supabase y solo usuarios incluidos en `admin_users` pueden leerlos o editarlos.
8. La misma configuración crea el conteo anónimo aproximado de visitas. Después de aplicar la actualización, los administradores pueden consultar la pestaña **Visitas**; no se guardan nombres, correos ni direcciones IP.

## Recordatorio por correo antes de la entrega

El cliente debe ingresar un correo válido y marcar el consentimiento. En el panel, programa la entrega para viernes o sábado; el recordatorio se programa para unas 24 horas antes. No se envían SMS.

Para activar los correos:

1. Configura una cuenta Resend y verifica el remitente/dominio permitido por Resend.
2. Instala Supabase CLI, inicia sesión y vincula el proyecto:

   ```powershell
   supabase login
   supabase link --project-ref TU_PROJECT_REF
   ```

3. Configura los secretos privados y despliega la función:

   ```powershell
   supabase secrets set RESEND_API_KEY=TU_API_KEY RESEND_FROM_EMAIL=tu-remitente-verificado
   supabase secrets set CRON_SECRET=UN_SECRETO_LARGO_ALEATORIO
   supabase functions deploy send-delivery-reminders --no-verify-jwt
   ```

   Supabase proporciona `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` a la función. No los añadas al frontend ni a GitHub Pages.

4. En Supabase, habilita `pg_cron`, `pg_net` y Vault. En SQL Editor guarda el URL del proyecto y el mismo `CRON_SECRET` usado arriba en Vault:

   ```sql
   select vault.create_secret('https://TU_PROJECT_REF.supabase.co', 'nexora_project_url');
   select vault.create_secret('EL_MISMO_CRON_SECRET', 'nexora_cron_secret');
   ```

5. Programa la revisión horaria:

   ```sql
   select cron.schedule(
     'nexora-email-reminders',
     '0 * * * *',
     $$
       select net.http_post(
         url := (select decrypted_secret from vault.decrypted_secrets where name = 'nexora_project_url')
           || '/functions/v1/send-delivery-reminders',
         headers := jsonb_build_object(
           'Content-Type', 'application/json',
           'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'nexora_cron_secret')
         ),
         body := '{}'::jsonb
       );
     $$
   );
   ```

   La revisión horaria envía los recordatorios pendientes; por ello el envío puede ocurrir hasta una hora después del instante programado. Comprueba el estado de la función en Supabase Logs. El envío real requiere credenciales y remitente configurados; no queda activo solo por compilar la tienda.

## Publicar gratis con GitHub Pages

El proyecto incluye `.github/workflows/deploy-pages.yml`.

1. Crea un repositorio público/privado en GitHub y sube esta carpeta a la rama `main`.
2. En **Settings → Pages**, elige **GitHub Actions** como fuente.
3. Agrega los secrets `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
4. En **Actions**, permite ejecutar workflows si GitHub lo solicita. Cada push a `main` compila y publica el sitio.
5. GitHub asignará una dirección como `https://TU-USUARIO.github.io/NOMBRE-DEL-REPOSITORIO/`. No tengo acceso a tu cuenta para crear el repositorio o publicarlo por ti. Un dominio personalizado requiere comprar uno y configurar DNS.

### Vincular `Nexora.online`

GitHub Pages no registra ni regala dominios personalizados. Para usar `https://nexora.online`:

1. Registra/comprueba que controlas `nexora.online` con un proveedor de dominios.
2. En el repositorio, ve a **Settings → Pages → Custom domain**, escribe `nexora.online` y guarda.
3. En el panel DNS de tu proveedor, configura estos registros para el dominio raíz:

   | Tipo | Nombre | Valor |
   | --- | --- | --- |
   | A | `@` | `185.199.108.153` |
   | A | `@` | `185.199.109.153` |
   | A | `@` | `185.199.110.153` |
   | A | `@` | `185.199.111.153` |
   | CNAME | `www` | `TU-USUARIO.github.io` |

4. Espera la propagación DNS. En **Settings → Pages**, activa **Enforce HTTPS** cuando GitHub lo habilite.
5. Si el proveedor aún no permite verificar/guardar el dominio o no lo has registrado, usa primero el enlace gratuito `https://TU-USUARIO.github.io/NOMBRE-DEL-REPOSITORIO/`. No agregues `Nexora.online` como custom domain en GitHub hasta tener acceso a sus DNS.

El proyecto no está publicado todavía porque esta carpeta no tiene un remoto de GitHub configurado. En VS Code, usa **Publish to GitHub** para crear/subir el repositorio, elige `main`, y después GitHub Actions ejecutará el workflow de Pages.

La dirección `https://nexora.github.io` solo es posible si tienes acceso a la cuenta GitHub cuyo usuario es exactamente `nexora` y publicas un repositorio llamado `nexora.github.io`. Si no controlas esa cuenta, utiliza la dirección `https://TU-USUARIO.github.io/NOMBRE-DEL-REPOSITORIO/` que corresponda a tu propio usuario.

### Aparecer en Google

Cuando GitHub Pages ya muestre el sitio públicamente:

1. Abre [Google Search Console](https://search.google.com/search-console/) e inicia sesión con tu cuenta de Google.
2. Añade una propiedad **Prefijo de URL** con la dirección pública exacta de Pages, por ejemplo `https://TU-USUARIO.github.io/NOMBRE-DEL-REPOSITORIO/`. Si luego conectas un dominio propio, añade ese dominio como propiedad.
3. La propiedad de NEXORA TECH se verifica con la etiqueta en `index.html`. Para otros sitios, completa el método de verificación que Google indique.
4. Envía el sitemap `https://TU-USUARIO.github.io/NOMBRE-DEL-REPOSITORIO/sitemap.xml` en Search Console y usa **Inspección de URL → Solicitar indexación** para la página principal.

La indexación puede tardar y Google decide si muestra la página y para qué búsquedas; registrarla no garantiza aparecer inmediatamente ni en los primeros resultados. `localhost` y `127.0.0.1` no son direcciones públicas y no se pueden indexar.

## Acceso de administración

Abre la dirección pública de la tienda y añade `#admin`, por ejemplo `https://TU-USUARIO.github.io/NOMBRE-DEL-REPOSITORIO/#admin`. El acceso no aparece como botón en la tienda. Se abrirá el inicio de sesión protegido de Supabase y necesitarás la cuenta que creaste y agregaste a `admin_users`.

No uses `admin` / `admin12345`: las credenciales incluidas en una página web podrían ser vistas por cualquiera. La contraseña del administrador se configura de forma privada en Supabase.

## Validar y actualizar

```powershell
npm.cmd run lint
npm.cmd run build
```

El sitio compilado queda en `dist/`. Los precios modificados desde el panel se guardan en Supabase; las imágenes nuevas se suben al repositorio y luego se publica un nuevo build.
