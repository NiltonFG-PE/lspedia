# Mantenimiento automático de LSPedia

En GitHub → Actions → **Mantenimiento y respaldo público LSPedia**, abrir una ejecución para leer su resumen y descargar el informe y el ZIP (14 días). La tarea está programada a las 05:23 de Perú, con ejecución manual también disponible. El flujo vive en la rama predeterminada y lee develop; no publica, borra ni reescribe contenido. Una marca roja indica que algún control existente o el respaldo no pudo completarse, no que la web esté caída. Las nuevas referencias multimedia sospechosas se informan como advertencias, incluso si la ejecución termina correctamente.

El ZIP contiene exclusivamente los siete JSON públicos enumerados en el script y un manifiesto con SHA-256, fecha UTC y revisión. Se verifica antes de entregar. No incluye archivos multimedia, bases privadas, credenciales, Apps Script ni usuarios. Los medios se comprueban por rutas locales y formato de enlace; la disponibilidad en servicios externos requiere una comprobación adicional. La auditoría de duplicados es informativa y nunca ejecuta --fix-exact.

Para recuperar datos: descargar el ZIP, identificar el archivo y comparar con la versión actual; confirmar qué cambios restaurar antes de publicar. No hay restauración automática.
