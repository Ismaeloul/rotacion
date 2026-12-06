# Rotación

Visor local de las ofertas diarias de una cuenta de VALORANT y de los lotes destacados con su precio y fecha de fin. Requiere Windows, Node.js 22 o posterior y Riot Client para consultar la tienda real.

## Probar en Windows

1. En esta carpeta, ejecuta `npm ci` la primera vez y después `npm start` o `node server.js`.
2. Abre [el visor local](http://127.0.0.1:8787). En **Cuentas**, pulsa **Abrir Riot Client** e inicia sesión en el cliente oficial. Puedes pulsar **Detectar sesión** si ya lo tienes abierto.
3. Guarda un nombre para tu perfil y, si quieres, tu correo personal. El visor abre tu tienda de Europa y recuerda el perfil en el navegador.
4. Al volver a entrar, se muestra la última rotación guardada. Si caducó o es la primera vez, el visor consulta Riot automáticamente cuando la sesión correspondiente está disponible. **Actualizar tienda** permite repetir la consulta en cualquier momento.

El proceso escucha solo en `127.0.0.1`. Cada consulta usa la sesión local del cliente en memoria durante la petición. El navegador recibe únicamente los datos de las ofertas. Si el catálogo público falla, el visor conserva el precio y la vigencia que devuelve Riot y muestra que falta la ficha de la skin.

Ejecuta `npm test` para verificar el tratamiento de las ofertas y la caducidad.

## Cuentas

Para añadir otro perfil, cambia de sesión en Riot Client y vuelve a **Cuentas**. Usa el selector o **Ver tienda** para ver la última rotación guardada de cada perfil. En **Editar** puedes cambiar el nombre y la dirección que recibe sus avisos. Riot Client solo puede actualizar el perfil cuya sesión está activa.

Los perfiles viven en `.rotacion/accounts.json`, fuera de Git. Puedes cambiar la carpeta de datos con `ROTACION_DATA_DIR`.

## Diseño y catálogo

La interfaz activa sigue el diseño Rojo Táctico de Stitch. Las maquetas exportadas están en `stitch-rojo-tactico/`. En **Skins**, abre un pack del catálogo público. La estrella y la calidad aparecen en las skins del pack, las favoritas y las ofertas diarias. Los favoritos se guardan en el perfil seleccionado. El catálogo carga las portadas por tandas y guarda las miniaturas WebP bajo `pack-thumbnails` en la carpeta de datos.

## Avisos por correo

En **Avisos**, guarda el servidor SMTP, puerto, cifrado, usuario, remitente y contraseña de aplicación del buzón de salida de Umbrel. Los ajustes se guardan en `.rotacion/smtp.json`, fuera de Git. **Enviar correo de prueba** usa el destinatario del perfil seleccionado. Activa **Enviar avisos automáticos de favoritas** al guardar si quieres que Rotación compruebe la tienda del perfil activo de Riot Client cada 15 minutos. El visor envía un correo con las coincidencias que aún no se han avisado en esa rotación.

## Sesión guardada (sin Riot Client)

En **Cuentas › Conectar sin Riot Client**, Rotación guarda la sesión web de Riot de un perfil y consulta su tienda aunque Riot Client esté cerrado o el PC apagado. Así funciona en Umbrel.

1. Elige el perfil (o escribe el nombre de uno nuevo) y pulsa **Entrar con Riot Mobile (QR)**.
2. En Riot Mobile, pulsa el botón del código QR y escanea el de la pantalla. Desde el propio móvil, **Abrir en Riot Mobile** hace lo mismo sin escanear.
3. Confirma en el móvil. Rotación guarda la sesión y cierra la ventana.

Es el mismo inicio de sesión con QR que ofrece Riot Client: Rotación nunca ve tu contraseña ni pasa por un captcha. Riot aprueba el código y devuelve una sesión que Rotación guarda como la cookie `ssid`. El código caduca a los pocos minutos; **Generar otro código** pide uno nuevo.

Como alternativa, **Pegar la cookie a mano**: entra en Riot desde tu navegador, abre `auth.riotgames.com/userinfo`, pulsa F12, ve a **Aplicación › Cookies › auth.riotgames.com** y copia el valor de `ssid`.

La cookie da acceso a la cuenta de Riot. Se guarda cifrada (AES-256-GCM) en `.rotacion/sessions.json` y el navegador nunca la vuelve a recibir. La clave sale de la variable `ROTACION_SECRET`; si no existe, Rotación crea `.rotacion/sessions.key`. Con esa clave en la misma carpeta, el cifrado solo protege copias sueltas de `sessions.json`, así que en Umbrel conviene definir `ROTACION_SECRET`.

Riot rota la cookie en cada consulta y Rotación guarda la nueva. Aun así caduca al cabo de unas semanas: el perfil muestra «La sesión guardada caducó» y, si los avisos están activos, llega un correo para volver a conectarla. Cuando hay sesión guardada, los avisos de favoritas revisan todos los perfiles con correo, no solo el que tiene Riot Client abierto. En Windows, Riot Client sigue sirviendo de respaldo.

Riot excluye la tienda de su [API pública para desarrolladores](https://developer.riotgames.com/docs/valorant#game-policy), y esta forma de iniciar sesión es la que usa la web de Riot, no una API documentada: puede dejar de funcionar si Riot la cambia.

## Tu cuenta: skins, cartera y pase

- **Tus skins** (en Skins) lista las skins de la cuenta con el precio habitual de su edición en la tienda. Riot ya no publica el precio de cada skin. «No se vende» marca las del pase de batalla, contratos y eventos (según la lista oficial de recompensas) y las de esports o ediciones únicas: VCT, LOCK//IN, Champions, Arcane, Team Ace, Wayfinder e Ignite.
- En **Packs**, cada pack dice si ya lo tienes entero o cuántas skins tienes, y cada skin muestra su precio.
- Si una favorita sale en tu tienda o en el mercado nocturno, su carta lleva un contorno dorado y la etiqueta «Tu favorita».
- Al tocar una skin se abre su ficha con los vídeos oficiales de Riot de cada nivel y variante de color.
- La cabecera muestra el saldo de PV y radianita. **Pase** enseña el nivel del pase de batalla del acto, la experiencia que falta y todas sus recompensas.
- En el iPhone se puede añadir a la pantalla de inicio y funciona como una app.

## Versión para Umbrel

La app está en la tienda de Umbrel [Ismaeloul/umbrel-app-store](https://github.com/Ismaeloul/umbrel-app-store). Al empujar un tag `vX.Y.Z`, el CI construye la imagen `ghcr.io/ismaeloul/rotacion` que instala Umbrel.
