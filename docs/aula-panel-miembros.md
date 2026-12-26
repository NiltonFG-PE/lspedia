# Cursos autorizados en Panel LSPedia v30.0

## Flujo
En la misma zona de miembros de Proyecto, pestaña **Usuarios**, cada cuenta de miembro tiene un botón **Cursos autorizados**. Selecciona curso, modalidad grabado o grabado + asesorías, autorización y fecha final opcional. Los cambios se guardan en Supabase, no en Sheets. El plazo general de la cuenta y su estado siguen aplicándose; el permiso de un curso no cambia sus secciones existentes. Los cursos borradores no aparecen al alumno. No se habilitan automáticamente accesos al crear usuario.

## Puesta en marcha
1. Respaldar versión actual del Publicador de Proyecto y verificar proyecto Supabase existente lspedia-web. No configurar otra clave, cambiar credenciales ni crear un proyecto nuevo.
2. Aplicar primero `supabase/cursos.sql` y después `supabase/cursos-publicador.sql` en el proyecto correcto, tras revisar los esquemas y políticas.
3. Añadir el archivo de servidor `apps-script/CursosMiembrosPublicador.gs` como CursosMiembrosPublicador (utiliza funciones existentes del módulo MiembrosPublicador). Aplicar `apps-script/PublicadorCursosUI.patch` al fragmento HTML PublicadorMiembrosUI, comparando primero con la versión realmente instalada. Si fue editada fuera de GitHub, aplicar solo las adiciones del parche sin borrar cambios. No volver a copiar referencias de la hoja privada.
4. Guardar código, volver a abrir el panel en Sheets y verificar el usuario autorizado; en móvil actualizar una versión de la implementación existente sin cambiar su URL. No activar nuevas autorizaciones OAuth o servicios de pago.
5. Probar con dos usuarios de prueba: un miembro activo autorizado y otro activo sin curso; ambos conservan sus secciones previas. Verificar revocación, vencimiento, suspensión general y curso en borrador. Verificar que la función RPC se deniegue a anon y authenticated. Probar actualización concurrente desde el aula y panel: la edición antigua del panel debe rechazarse.
6. Publicar solo los archivos de aula en la rama de despliegue previamente confirmada. No fusionar main y develop completos, ya que divergen ampliamente.

El panel utiliza la clave del Publicador que ya existe para autenticar sus llamadas y la conexión Supabase de servidor ya configurada. La nueva RPC se concede únicamente a service_role. El panel no recibe ninguna clave secreta ni contraseñas de usuarios.

El código de GitHub no instala automáticamente las modificaciones de Apps Script. No se han aplicado cambios a las cuentas reales ni a la base de datos.
