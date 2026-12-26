# Aula de cursos (borrador de integración)

La interfaz se agrega en `miembros/cursos.html` y se abre desde «Mis cursos». Reutiliza la configuración, sesión y perfiles de la zona de miembros existente. El acceso se concede por curso y estudiante, no por ser miembro automáticamente. Los administradores activos pueden crear cursos, módulos, lecciones, recursos y matrículas. El progreso se guarda por cuenta y lección. Los planes son etiquetas administrativas: no se automatizan cobros ni asesorías.

## Activación y revisión
1. Revisar esta rama y confirmar un respaldo de la base de datos. No fusionar todavía a producción.
2. Confirmar que están aplicados `supabase/miembros-existing.sql` y `supabase/miembros-mejoras.sql`. Ejecutar `supabase/cursos.sql` desde el SQL Editor de Supabase en el proyecto correcto, preferiblemente de pruebas. No contiene claves ni reemplaza tablas existentes. No ejecutar en base equivocada.
3. Abrir la rama de pruebas, iniciar sesión como administrador y verificar que aparece «IA a tu alcance» como borrador con ocho módulos provisionales. Los contenidos finales no están decididos.
4. Crear una lección, subir dos pistas breves MP4/WebM y los subtítulos VTT; publicar curso, módulo y lección cuando estén listos. Probar sincronización, búsqueda temporal, cambio de velocidad, movimiento, tamaño, pantalla completa y cierre de la pista LSP en escritorio y móvil. La eliminación del verde usa canvas; requiere CORS para la pista externa, y el fallback conserva el fondo. Ambos videos deberían tener mismo inicio y duración.
5. Añadir texto, PDF, imagen y enlaces de Drive a un módulo y a una lección. Archivos privados se sirven con URL firmada temporal (una hora); los enlaces externos dependen del permiso del proveedor. No prometer protección absoluta ni usar enlaces públicos para material que deba permanecer privado. Un archivo de Drive enlazado puede requerir inicio de sesión en Drive. URL de YouTube no listado no es video directo y no se integra en este reproductor; una integración posterior debe usar API oficial según sus condiciones.
6. Probar con cuentas separadas: admin, estudiante autorizado, estudiante no autorizado, usuario suspendido, sesión vencida y visitante anónimo. Probar que no se descargan registros/archivos por API fuera del permiso. Verificar que estudiante no puede escribir títulos ni matrículas, ni leer progreso de otro. Probar revocación. Las URL firmadas ya emitidas pueden durar hasta su vencimiento.
7. Confirmar el almacenamiento y transferencia disponibles en el plan; límite de aplicación 25 MB por archivo, no es conveniente para horas de HD. No subir videos largos hasta acordar un alojamiento sostenible. Enlaces externos y sitios estáticos no equivalen a un sistema antipiratería.
8. Revisar subtítulos y LSP con una persona sorda; probar en teléfonos de recursos limitados. Publicar solamente después de pruebas de seguridad/funcionalidad y aprobación del propietario.

No se han aplicado migraciones ni cambios en producción. Los videos de demostración del prototipo no forman parte de esta rama. Reemplazar recursos genera un nuevo archivo; el anterior queda en Storage hasta revisión y limpieza explícita por administradores. No hay eliminación automática.

## Pruebas locales
`node --check miembros/cursos.js`, `node --check miembros/cursos-player.js`, `node --check miembros/cursos-api.js`. Probar con una base de datos de prueba antes de distribuir a estudiantes.
