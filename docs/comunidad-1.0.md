# RCCES 1.0.0 · Comunidad

## Puesta en marcha

Usar el proyecto existente. No se requieren cuentas de pago, proveedores de SMS, WhatsApp Business API ni almacenamiento nuevo. Las consultas y archivos de la aplicación consumen las cuotas existentes. Si falta capacidad, mantener desactivados los envíos y revisar las cuotas antes de habilitarlos.

1. En una base de ensayo con las migraciones anteriores, aplicar primero `20261230010000_community.sql` y luego `20261230020000_opt_in_push.sql`. La segunda prepara tablas y permisos sin programar envíos.
2. Verificar con un servidor, un coordinador y ADMIN. Probar una misa con limpieza, otra con invitado y una con dos servicios por persona. Verificar la respuesta de una cuenta ajena, la negativa, el cambio de horario y el bloqueo de fecha. Revisar los permisos de exportación y la privacidad de intenciones.
3. Mantener las variables de Supabase existentes. Para la recuperación de ADMIN comprobar la redirección de Auth a `/auth/callback` en el origen autorizado. Para el celular, ADMIN verifica al titular y genera un enlace de un uso válido por 30 minutos desde Usuarios. Entregarlo al titular en privado. La recuperación invalida el código pendiente del mismo celular.
4. Ejecutar `npm ci`, `npm run typecheck`, `node --test --test-concurrency=2 tests/*.test.mjs` y `npm run build`. PGlite omite solo la instalación y programación de pg_cron. Comprobar el programador real por separado.
5. Para revertir la interfaz, recuperar la versión anterior. Mantener las filas de respuestas, bitácora y disponibilidad. Si se revierte SQL, respaldar los datos y revisar la función preexistente `is_current_person_assigned_to_mass` antes de retirar las vistas. Desactivar previamente cualquier tarea de notificaciones.

## Operación

La confirmación cubre los servicios de una persona en una misa. Se invalida al cambiar fecha, horario o estado. Un conjunto distinto de servicios deja de coincidir con la respuesta. Un bloqueo de día prevalece sobre la confirmación. La proyección simula cuatro fechas y no crea borradores. Revisar las sustituciones antes de editar la comisión. Las asignaciones a invitados sin cuenta no tienen respuesta electrónica.

La asistencia se calcula con presentes y faltas injustificadas. La vista de lectura de avisos considera cuentas activas vinculadas según el grupo actual. La bitácora inicia con la migración y muestra los 30 últimos movimientos. La vista mensual usa el calendario mexicano de Romcal como referencia y consulta el título de la fecha seleccionada con el proveedor litúrgico de la app.

La copia TXT es estática y queda en Descargas. Las alarmas de calendario dependen de que el dispositivo importe el archivo ICS y respete sus avisos. Volver a importar si hay cambios. El PDF se obtiene con Imprimir y Guardar como PDF. Los enlaces de WhatsApp solo preparan mensajes.

## Resumen push opcional

Permanece apagado si no se configura. Usa Web Push, sin API comercial. Si hay cuota gratuita disponible, generar una sola pareja VAPID con el ejecutable local de web-push. Guardar `NEXT_PUBLIC_VAPID_KEY` como clave pública, `VAPID_PRIVATE_KEY` y `CRON_SECRET` como secretos del servidor y `VAPID_CONTACT` como contacto válido del administrador. Nunca guardar las claves en Git. Antes de publicar la clave pública, configurar la tarea diaria del proyecto existente para GET /api/recordatorios, por ejemplo a las 16 UTC con el encabezado Authorization Bearer y el secreto de cron. No se incluye ninguna tarea activa.

El resumen es genérico. Incluye cambios recientes, servicios del día siguiente, actividades próximas, cumpleaños y avisos importantes pendientes. Procesa hasta 200 dispositivos por ejecución. No garantiza un envío exactamente 24 horas antes de la misa. Los avisos de 24 horas se incluyen en el ICS. Probar permisos, baja y recepción real en dispositivos antes de habilitar el envío general.
