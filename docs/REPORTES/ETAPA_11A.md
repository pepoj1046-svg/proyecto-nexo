# Etapa 11A — Correcciones de la revisión del propietario (02-12-2026)

Solo laboratorio, con datos ficticios. Sale de la demostración hecha en la PC del propietario (Windows), donde Claude recorrió el laboratorio con él. El propietario aprobó el orden de trabajo: errores, menú y resultados, textos, detalles visuales.

## Errores corregidos

| # | Defecto observado | Corrección | Prueba |
| --- | --- | --- | --- |
| 1 | Al reservar en Windows aparecía `ENVIRONMENT_CHANGED` y la página exigía volver a iniciar sesión. El reloj del sistema y el reloj monotónico se separaban más de 1 s tras unos minutos (sincronización horaria), y eso invalidaba todos los tickets de recuperación. | La tolerancia pasa a 3 s más 0,5 % del tiempo transcurrido, también para correcciones hacia atrás. La caducidad sigue calculándose con el reloj monotónico. Un retroceso, un salto grande o una suspensión siguen invalidando la época. | `11A: ordinary Windows clock drift…` y la prueba ajustada de retroceso (`tests/recovery-tickets.test.mjs`). |
| 2 | La conciliación y el horario sin personal no se podían demostrar: los tres administradores del archivo de accesos tienen permisos limitados a algunas rutas. | El laboratorio exporta siempre la cuenta `admin`, administrador de todas las asociaciones de prueba. | E2E de demostración (`npm run dev:web`). |
| 3 | El chofer veía «CANCELLED» y botones de abordaje en reservas cerradas. | Los estados se muestran en español, y las reservas canceladas, rechazadas o vencidas no ofrecen abordaje, descenso ni responsables. | `care.spec` ajustado; el resto de la suite E2E. |

## Menú y resultados

- **Menú por rol.** Sin sesión, el menú muestra «Buscar viaje», «Mis reservas», «Mi cuenta» y «Ayuda», más un grupo discreto «Personal» con «Chofer» y «Administración». Con sesión, «Chofer» y «Administración» aparecen solo si la cuenta tiene ese rol (la sesión expone `operator` y `admin`). «Administración general» (plataforma) queda en el pie de página.
- **Orden de resultados.** Primero las rutas con plazas, luego las demás y al final las suspendidas. Dentro de cada ruta van primero los trufis con plazas, sin alterar el orden de la fila, y los completos se pliegan en «Ver N trufis sin plazas».

## Textos

- **Tarjeta de reserva del pasajero.** Lleva el importe, el trufi y la fase, y el código de reserva va al final en letra pequeña. Las consultas secundarias quedan agrupadas en «Más consultas sobre esta reserva». Se eliminó «tarifa versión N».
- **Plurales.** «1 plaza» en lugar de «1 plazas».
- **Lenguaje técnico.** Se cambiaron:
  - «plazas técnicas» → «plazas»;
  - «Integrantes técnicos…» → «Abordaje por persona»;
  - «ámbito limitado» → «solo algunas rutas»;
  - «ADMIN/REVIEWER» → texto llano;
  - «Atención administrativa de prueba: LAB-…» → «Consulta a la asociación en su terminal (código …)».
- **Inicio de sesión.** Explica que al recargar o abrir otra pestaña hay que volver a iniciar sesión.

## Detalles visuales

- **Barra superior.** Ya no dice «Administración · Etapa 4».
- **Selector «Tipo de viaje».** Tiene estilo propio y conserva el nombre accesible «Modalidad».
- **Filtros de ayuda.** Ahora son «Todos los temas» y «General».
- **Celular.** El botón de intercambiar origen y destino ya no pisa el texto de ayuda.

**No se hizo:** los nombres visibles de las cuentas de prueba (`FICTICIO-WEB-…`) se mantienen. Muchas pruebas E2E los usan como evidencia de auditoría. Con datos reales, se mostrará el nombre real de la persona.
