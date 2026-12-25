# Mi Nevera

Inventario del refrigerador de casa. Al escanear el QR de la puerta se abre el **registro de lo que hay**, para ver qué falta y qué comprar.

## Cómo usarla

1. Entra a la página (enlace de Netlify).
2. Pulsa **Registrar** y anota cada producto: cantidad, mínimo y caducidad.
3. La pantalla **Inventario** muestra primero qué hay, qué está bajo y qué caduca.
4. **Compras** arma la lista de lo que hay que reponer.
5. **Menú** arma la semana con presupuesto, personas y gustos. Usa primero lo que hay y lo que caduca, y pasa lo que falta a **Compras**.
6. **Precios** guarda lo que pagan en Walmart, Bodega Aurrerá, Soriana o el mercado, y dice en qué tienda conviene la lista.
7. **Pregúntame** abre a Jarvis: cocina, nevera o lo que se te ocurra.
8. En **Hogar → QR**, imprime el código y pégalo en la nevera.

## Publicar

- GitHub: [Darckmoud58/mi-nevera](https://github.com/Darckmoud58/mi-nevera)
- Netlify: [conectar este repo](https://app.netlify.com/start/deploy?repository=https://github.com/Darckmoud58/mi-nevera)

En Netlify, la carpeta publicada es `public` y las funciones están en `netlify/functions`. La ruta `/api/inventario` guarda el inventario en la nube para que toda la casa vea lo mismo al escanear el QR.

Si la nube no está disponible, la app guarda una copia en el teléfono.

Para **cuentas, hogares e invitaciones** (plan Free de Supabase, $0) sigue [supabase/SETUP.md](supabase/SETUP.md). Cuando existan `SUPABASE_URL` y `SUPABASE_ANON_KEY` en Netlify, cada familia entra con correo o Google y ya no se usa el inventario público.

Para instalar o actualizar la base, corre [supabase/instalar.sql](supabase/instalar.sql): trae todo y no borra datos.

### Vercel

`vercel.json` publica `public` y las funciones de `api/`, que reutilizan las de `netlify/functions`. En Vercel agrega `GEMINI_API_KEY` y en Supabase agrega el dominio de Vercel a **Redirect URLs**.

### Precios

El presupuesto empieza con estimados generales (`public/js/recetas.js`) y los reemplaza por los precios de la familia. El comparador nunca usa estimados.

### Pruebas

`npm test`

Jarvis usa Gemini u otro modelo definido en el servidor (`GEMINI_API_KEY`). Las claves no van en el repo.

## Menú semanal y precios

- **Menú**: cuatro preguntas (personas, ciudad y tienda; presupuesto; alergias; proteínas) y arma siete días. `public/js/cocina.js` hace el plan; las recetas están en `public/js/recetas.js`.
- **Precios**: `/api/precios` consulta el servicio público de Profeco, Quién es Quién en los Precios, y guarda la respuesta 12 horas. Solo Walmart, Bodega Aurrerá y Soriana. Las reglas para reconocer cada producto están en `servidor/profeco.mjs`.
- Los precios son de referencia: tienen fecha y sucursal, y pueden cambiar. Si Profeco no responde, la app usa la última copia o un estimado, y lo dice.
- Las alergias quitan ingredientes conocidos. No detectan trazas ni reemplazan leer etiquetas.

## Jarvis

- `public/js/jarvis.js` contesta sin IA lo que está en el inventario. Lo demás va a `/api/ayuda`.
- En Vercel usa `GEMINI_API_KEY` si existe. Si no, pide la respuesta a la versión de Netlify (`JARVIS_URL` cambia esa dirección), así que ese sitio debe seguir activo.
- Límites: 60 preguntas al día por cuenta; sin cuenta, 15 por conexión y 150 entre todos (`supabase/patch-jarvis.sql`).
